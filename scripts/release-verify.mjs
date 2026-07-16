import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createProject } from "../packages/create-wx-vue/src/index.mjs";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const version = "0.1.0";
const npm = "npm";
const vp = process.env.VP_BIN ?? "vp";
const platformTargets = {
  "darwin-arm64": "darwin-arm64",
  "darwin-x64": "darwin-x64",
  "linux-arm64": "linux-arm64-gnu",
  "linux-x64": "linux-x64-gnu",
  "win32-arm64": "win32-arm64-msvc",
  "win32-x64": "win32-x64-msvc",
};

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

function run(command, args, cwd, capture = false) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: capture ? "utf8" : undefined,
    stdio: capture ? "pipe" : "inherit",
    shell: false,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const details = capture
      ? `\n${String(result.stdout ?? "")}\n${String(result.stderr ?? "")}`
      : "";
    throw new Error(`${command} ${args.join(" ")} exited with ${String(result.status)}${details}`);
  }
  return result.stdout ?? "";
}

async function verifyVersions() {
  const runtime = await readJson(path.join(root, "packages/runtime/package.json"));
  const wechat = await readJson(path.join(root, "packages/wechat/package.json"));
  const plugin = await readJson(path.join(root, "packages/vite-plugin/package.json"));
  const native = await readJson(path.join(root, "packages/native/package.json"));
  const creator = await readJson(path.join(root, "packages/create-wx-vue/package.json"));

  for (const manifest of [runtime, wechat, plugin, native, creator]) {
    assert.equal(manifest.version, version, `${manifest.name} version must match ${version}`);
    assert.equal(manifest.private, undefined, `${manifest.name} must be publishable`);
  }
  assert.equal(wechat.dependencies["@wx-vue/runtime"], version);
  assert.equal(plugin.dependencies["@wx-vue/native"], version);
  assert.equal(plugin.dependencies["@wx-vue/runtime"], version);

  for (const [name, dependencyVersion] of Object.entries(native.optionalDependencies)) {
    assert.equal(dependencyVersion, version, `${name} version must match ${version}`);
  }

  for (const target of native.napi.targets) {
    const directory = target
      .replace("x86_64-pc-windows-msvc", "win32-x64-msvc")
      .replace("aarch64-pc-windows-msvc", "win32-arm64-msvc")
      .replace("x86_64-apple-darwin", "darwin-x64")
      .replace("aarch64-apple-darwin", "darwin-arm64")
      .replace("x86_64-unknown-linux-gnu", "linux-x64-gnu")
      .replace("aarch64-unknown-linux-gnu", "linux-arm64-gnu");
    const platformManifest = await readJson(
      path.join(root, "packages/native/npm", directory, "package.json"),
    );
    assert.equal(platformManifest.name, `@wx-vue/native-${directory}`);
    assert.equal(platformManifest.version, version);
  }

  const cargoManifest = await readFile(path.join(root, "packages/native/Cargo.toml"), "utf8");
  assert.match(cargoManifest, new RegExp(`^version = "${version.replaceAll(".", "\\.")}"$`, "m"));
  const loader = await readFile(path.join(root, "packages/native/index.js"), "utf8");
  assert.match(loader, new RegExp(`expected ${version.replaceAll(".", "\\.")}`));
}

async function packPackage(packageDirectory, tarballDirectory, requiredFiles, allowSource = false) {
  const output = run(
    npm,
    [
      "pack",
      path.resolve(root, packageDirectory),
      "--pack-destination",
      tarballDirectory,
      "--json",
      "--ignore-scripts",
    ],
    root,
    true,
  );
  const parsed = JSON.parse(output);
  const metadata = Array.isArray(parsed)
    ? parsed[0]
    : parsed.files
      ? parsed
      : Object.values(parsed)[0];
  const files = new Set(metadata.files.map((entry) => entry.path));
  for (const requiredFile of requiredFiles) {
    assert(files.has(requiredFile), `${metadata.name} tarball is missing ${requiredFile}`);
  }
  if (!allowSource) {
    assert(![...files].some((file) => file.includes("/src/")), `${metadata.name} leaked src`);
  }
  assert(![...files].some((file) => file.includes("/tests/")), `${metadata.name} leaked tests`);
  return path.join(tarballDirectory, metadata.filename);
}

function fileSpecifier(file) {
  return `file:${file.replaceAll("\\", "/")}`;
}

function sortDependencies(dependencies) {
  return Object.fromEntries(
    Object.entries(dependencies).sort(([left], [right]) => left.localeCompare(right)),
  );
}

async function verifyTarballInstall(temporaryRoot, tarballs, platformPackageName) {
  const { targetDirectory } = await createProject({ cwd: temporaryRoot, target: "release-app" });
  const manifestPath = path.join(targetDirectory, "package.json");
  const manifest = await readJson(manifestPath);
  manifest.dependencies["@wx-vue/runtime"] = fileSpecifier(tarballs.runtime);
  manifest.dependencies["@wx-vue/wechat"] = fileSpecifier(tarballs.wechat);
  manifest.devDependencies["@wx-vue/native"] = fileSpecifier(tarballs.native);
  manifest.devDependencies[platformPackageName] = fileSpecifier(tarballs.platform);
  manifest.devDependencies["@wx-vue/vite-plugin"] = fileSpecifier(tarballs.plugin);
  manifest.dependencies = sortDependencies(manifest.dependencies);
  manifest.devDependencies = sortDependencies(manifest.devDependencies);
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  run(vp, ["install"], targetDirectory);
  run(vp, ["run", "check"], targetDirectory);
  run(vp, ["run", "build"], targetDirectory);
  await stat(path.join(targetDirectory, "dist/app.js"));
  await stat(path.join(targetDirectory, "dist/pages/index/index.wxml"));
}

const platformTarget = platformTargets[`${process.platform}-${process.arch}`];
if (!platformTarget)
  throw new Error(`Unsupported release verification host ${process.platform}-${process.arch}`);

const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "wx-vue-release-"));
try {
  await verifyVersions();
  const tarballDirectory = path.join(temporaryRoot, "tarballs");
  await mkdir(tarballDirectory);
  const platformPackageName = `@wx-vue/native-${platformTarget}`;
  const tarballs = {
    runtime: await packPackage("packages/runtime", tarballDirectory, [
      "dist/index.js",
      "dist/index.d.ts",
      "dist/vue.js",
    ]),
    wechat: await packPackage("packages/wechat", tarballDirectory, [
      "dist/index.js",
      "dist/index.d.ts",
    ]),
    platform: await packPackage(`packages/native/npm/${platformTarget}`, tarballDirectory, [
      `wx_vue_native.${platformTarget}.node`,
    ]),
    native: await packPackage("packages/native", tarballDirectory, ["index.js", "index.d.ts"]),
    plugin: await packPackage("packages/vite-plugin", tarballDirectory, [
      "dist/index.js",
      "dist/index.d.ts",
      "dist/native-worker.mjs",
    ]),
  };
  await packPackage(
    "packages/create-wx-vue",
    tarballDirectory,
    ["bin/create-wx-vue.mjs", "template/src/pages/index/index.vue"],
    true,
  );
  await verifyTarballInstall(temporaryRoot, tarballs, platformPackageName);
  console.log(`Release verification passed for ${version} on ${platformTarget}`);
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}
