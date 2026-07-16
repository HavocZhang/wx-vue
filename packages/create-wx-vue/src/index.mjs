import { cp, mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_TARGET = "wx-vue-app";
const FRAMEWORK_VERSION = "^0.1.0";
const TEMPLATE_DIR = fileURLToPath(new URL("../template", import.meta.url));
const REQUIRED_LOCAL_PACKAGES = ["native", "runtime", "vite-plugin", "wechat"];

const help = `Create a Vue-powered native WeChat Mini Program.

Usage:
  create-wx-vue [target-directory] [options]

Options:
  --local-framework <path>  Use framework packages from a local wx-vue checkout
  --help                    Show this help

With Vite+ after the package is published:
  vp create wx-vue -- my-mini-program
`;

function parseArgs(args) {
  let target;
  let localFramework;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--help" || argument === "-h") return { help: true };
    if (argument === "--local-framework") {
      localFramework = args[index + 1];
      if (!localFramework || localFramework.startsWith("-")) {
        throw new Error("--local-framework requires a directory path");
      }
      index += 1;
      continue;
    }
    if (argument.startsWith("-")) throw new Error(`unknown option: ${argument}`);
    if (target) throw new Error("only one target directory can be provided");
    target = argument;
  }

  return { help: false, localFramework, target: target ?? DEFAULT_TARGET };
}

function normalizePackageName(targetDirectory) {
  const name = path.basename(targetDirectory).trim().toLowerCase();
  const normalized = name
    .replace(/^[._]+/, "")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return normalized || DEFAULT_TARGET;
}

async function assertEmptyTarget(targetDirectory) {
  try {
    const targetStat = await stat(targetDirectory);
    if (!targetStat.isDirectory()) throw new Error("target path exists and is not a directory");
    if ((await readdir(targetDirectory)).length > 0) {
      throw new Error(`target directory is not empty: ${targetDirectory}`);
    }
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
}

async function resolveLocalPackages(frameworkRoot) {
  if (!frameworkRoot) return undefined;
  const root = path.resolve(frameworkRoot);
  const packageDirectories = {};

  for (const packageName of REQUIRED_LOCAL_PACKAGES) {
    const packageDirectory = path.join(root, "packages", packageName);
    try {
      await stat(path.join(packageDirectory, "package.json"));
    } catch {
      throw new Error(`local framework package is missing: ${packageDirectory}`);
    }
    packageDirectories[packageName] = packageDirectory.replaceAll("\\", "/");
  }

  return packageDirectories;
}

function fileDependency(directory) {
  return `file:${directory}`;
}

function createPackageJson(packageName, localPackages) {
  const dependencies = {
    "@wx-vue/wechat": localPackages ? fileDependency(localPackages.wechat) : FRAMEWORK_VERSION,
    vue: "3.5.40",
  };
  const devDependencies = {
    "@types/node": "^26.1.1",
    ...(localPackages
      ? {
          "@wx-vue/native": fileDependency(localPackages.native),
          "@wx-vue/runtime": fileDependency(localPackages.runtime),
        }
      : {}),
    "@wx-vue/vite-plugin": localPackages
      ? fileDependency(localPackages["vite-plugin"])
      : FRAMEWORK_VERSION,
    typescript: "^6.0.2",
    vite: "npm:@voidzero-dev/vite-plus-core@0.2.4",
    "vite-plus": "0.2.4",
  };

  return {
    name: packageName,
    version: "0.0.0",
    private: true,
    type: "module",
    scripts: {
      build: "vp build",
      check: "vp check",
      dev: "vp build --watch",
    },
    dependencies,
    devDependencies,
    overrides: {
      vite: "npm:@voidzero-dev/vite-plus-core@0.2.4",
    },
    devEngines: {
      packageManager: {
        name: "npm",
        version: "12.0.1",
        onFail: "download",
      },
    },
    engines: {
      node: ">=22.18.0",
    },
  };
}

export async function createProject(options = {}) {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const target = options.target ?? DEFAULT_TARGET;
  const targetDirectory = path.resolve(cwd, target);
  const packageName = normalizePackageName(targetDirectory);
  const localPackages = await resolveLocalPackages(options.localFramework);

  await assertEmptyTarget(targetDirectory);
  await mkdir(targetDirectory, { recursive: true });
  await cp(TEMPLATE_DIR, targetDirectory, { recursive: true });
  await rename(path.join(targetDirectory, "_gitignore"), path.join(targetDirectory, ".gitignore"));
  await writeFile(
    path.join(targetDirectory, "package.json"),
    `${JSON.stringify(createPackageJson(packageName, localPackages), null, 2)}\n`,
  );

  const configPath = path.join(targetDirectory, "vite.config.ts");
  const config = await readFile(configPath, "utf8");
  await writeFile(configPath, config.replaceAll("__PROJECT_NAME__", packageName));

  return { packageName, targetDirectory };
}

export async function runCli(args = process.argv.slice(2), cwd = process.cwd()) {
  const parsed = parseArgs(args);
  if (parsed.help) {
    console.log(help);
    return;
  }

  const result = await createProject({
    cwd,
    localFramework: parsed.localFramework,
    target: parsed.target,
  });
  console.log(`Created ${result.packageName} in ${result.targetDirectory}`);
}
