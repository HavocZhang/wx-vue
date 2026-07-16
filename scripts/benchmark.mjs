import { readFileSync, readdirSync, statSync } from "node:fs";
import { cpus, platform, release } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const BURST_ITERATIONS = 10_000;
const SEQUENTIAL_ITERATIONS = 1_000;
const MOUNT_ITERATIONS = 500;
const SAMPLES = 9;
const WARMUPS = 2;

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)];
}

function round(value, digits = 3) {
  return Number(value.toFixed(digits));
}

function createHost() {
  const host = {
    calls: 0,
    bytes: 0,
    data: {},
    setData(value) {
      host.calls += 1;
      host.bytes += Buffer.byteLength(JSON.stringify(value));
      Object.assign(host.data, value);
    },
    reset() {
      host.calls = 0;
      host.bytes = 0;
    },
  };
  return host;
}

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
}

async function loadBuiltPage() {
  let pageOptions;
  globalThis.Page = (options) => {
    pageOptions = options;
  };
  globalThis.wx = {};
  const filename = path.resolve("dist/pages/benchmark/index.js");
  await import(`${pathToFileURL(filename).href}?benchmark=${Date.now()}`);
  delete globalThis.Page;
  if (!pageOptions) throw new Error("The built benchmark page did not register");
  return pageOptions;
}

async function measureWxVue(pageOptions, mode, iterations) {
  const host = createHost();
  pageOptions.onLoad.call(host, {});
  host.reset();
  const event = { currentTarget: { dataset: { eid: "e0" } } };
  const started = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    pageOptions.__e.call(host, event);
    if (mode === "sequential") await settle();
  }
  await settle();
  const milliseconds = performance.now() - started;
  pageOptions.onUnload.call(host);
  return { milliseconds, setDataCalls: host.calls, payloadBytes: host.bytes };
}

async function measureNative(mode, iterations, batched) {
  const host = createHost();
  let count = 0;
  let queued = false;
  function increment() {
    count += 1;
    if (!batched) {
      host.setData({ count, doubled: count * 2 });
      return;
    }
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      host.setData({ count, doubled: count * 2 });
    });
  }

  const started = performance.now();
  for (let index = 0; index < iterations; index += 1) {
    increment();
    if (mode === "sequential") await settle();
  }
  await settle();
  return {
    milliseconds: performance.now() - started,
    setDataCalls: host.calls,
    payloadBytes: host.bytes,
  };
}

function measureMount(pageOptions, implementation) {
  const started = performance.now();
  if (implementation === "wx-vue") {
    for (let index = 0; index < MOUNT_ITERATIONS; index += 1) {
      const host = createHost();
      pageOptions.onLoad.call(host, {});
      pageOptions.onUnload.call(host);
    }
  } else {
    const nativeOptions = {
      data: { count: 0, doubled: 0 },
      increment() {
        const count = this.data.count + 1;
        this.setData({ count, doubled: count * 2 });
      },
    };
    for (let index = 0; index < MOUNT_ITERATIONS; index += 1) {
      Object.create(nativeOptions);
    }
  }
  return performance.now() - started;
}

async function sample(measure) {
  for (let index = 0; index < WARMUPS; index += 1) await measure();
  const values = [];
  let representative;
  for (let index = 0; index < SAMPLES; index += 1) {
    const result = await measure();
    values.push(result.milliseconds);
    representative = result;
  }
  return {
    milliseconds: round(median(values)),
    setDataCalls: representative.setDataCalls,
    payloadBytes: representative.payloadBytes,
  };
}

function collectJavaScriptClosure(entryFilename) {
  const files = new Set();
  function visit(filename) {
    const resolved = path.resolve(filename);
    if (files.has(resolved)) return;
    files.add(resolved);
    const source = readFileSync(resolved, "utf8");
    for (const match of source.matchAll(/require\(["']([^"']+)["']\)/g)) {
      if (!match[1].startsWith(".")) continue;
      let dependency = path.resolve(path.dirname(resolved), match[1]);
      if (!path.extname(dependency)) dependency += ".js";
      visit(dependency);
    }
  }
  visit(entryFilename);
  return [...files];
}

function listFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(filename));
    else if (entry.isFile()) files.push(filename);
  }
  return files;
}

function sizeOf(files) {
  const buffers = files.map((filename) => readFileSync(filename));
  return {
    rawBytes: files.reduce((total, filename) => total + statSync(filename).size, 0),
    gzipBytes: gzipSync(Buffer.concat(buffers)).length,
    files: files.map((filename) => path.relative(process.cwd(), filename).replaceAll("\\", "/")),
  };
}

function measurePackageSize() {
  const generatedRoute = path.resolve("dist/pages/benchmark/index");
  const generatedJavaScript = collectJavaScriptClosure(`${generatedRoute}.js`);
  const generatedFiles = [
    ...generatedJavaScript,
    `${generatedRoute}.json`,
    `${generatedRoute}.wxml`,
    `${generatedRoute}.wxss`,
  ];
  const nativeFiles = listFiles(path.resolve("benchmarks/native-counter/pages/benchmark"));
  const generated = sizeOf(generatedFiles);
  const native = sizeOf(nativeFiles);
  return {
    generated,
    native,
    rawRatio: round(generated.rawBytes / native.rawBytes, 2),
    gzipRatio: round(generated.gzipBytes / native.gzipBytes, 2),
    sharedRuntimeRawBytes: generatedJavaScript
      .filter((filename) => filename !== `${generatedRoute}.js`)
      .reduce((total, filename) => total + statSync(filename).size, 0),
  };
}

const pageOptions = await loadBuiltPage();
const burst = {
  iterations: BURST_ITERATIONS,
  wxVue: await sample(() => measureWxVue(pageOptions, "burst", BURST_ITERATIONS)),
  nativeDirect: await sample(() => measureNative("burst", BURST_ITERATIONS, false)),
  nativeBatched: await sample(() => measureNative("burst", BURST_ITERATIONS, true)),
};
const sequential = {
  iterations: SEQUENTIAL_ITERATIONS,
  wxVue: await sample(() => measureWxVue(pageOptions, "sequential", SEQUENTIAL_ITERATIONS)),
  nativeDirect: await sample(() => measureNative("sequential", SEQUENTIAL_ITERATIONS, false)),
  nativeBatched: await sample(() => measureNative("sequential", SEQUENTIAL_ITERATIONS, true)),
};

const wxMountSamples = [];
const nativeMountSamples = [];
for (let index = 0; index < WARMUPS + SAMPLES; index += 1) {
  const wxValue = measureMount(pageOptions, "wx-vue");
  const nativeValue = measureMount(pageOptions, "native");
  if (index >= WARMUPS) {
    wxMountSamples.push(wxValue);
    nativeMountSamples.push(nativeValue);
  }
}
const mount = {
  iterations: MOUNT_ITERATIONS,
  wxVueMilliseconds: round(median(wxMountSamples)),
  nativeMilliseconds: round(median(nativeMountSamples), 4),
};
mount.ratio = round(mount.wxVueMilliseconds / mount.nativeMilliseconds, 1);

for (const scenario of [burst, sequential]) {
  scenario.cpuRatioVsNativeDirect = round(
    scenario.wxVue.milliseconds / scenario.nativeDirect.milliseconds,
    2,
  );
  scenario.cpuRatioVsNativeBatched = round(
    scenario.wxVue.milliseconds / scenario.nativeBatched.milliseconds,
    2,
  );
}

const result = {
  methodology: {
    environment: "Node.js mock of the Mini Program setData boundary; not a device FPS benchmark",
    samples: SAMPLES,
    warmups: WARMUPS,
    statistic: "median",
  },
  system: {
    node: process.version,
    os: `${platform()} ${release()}`,
    cpu: cpus()[0]?.model ?? "unknown",
  },
  burst,
  sequential,
  mount,
  packageSize: measurePackageSize(),
};

delete globalThis.wx;
console.log(JSON.stringify(result, null, 2));
