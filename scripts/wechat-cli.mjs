import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HELP = `Usage:
  node scripts/wechat-cli.mjs preview [--qr-format terminal|image|base64] [--qr-output file]
  node scripts/wechat-cli.mjs upload --version 0.1.0 --desc "release description"

Environment:
  WX_APPID         Used by vite.config.ts when project.config.json is generated.
  WX_DEVTOOLS_CLI  Optional absolute path to the WeChat DevTools CLI.`;

export function parseArguments(argv) {
  const values = argv.filter((value) => value !== "--");
  const command = values.shift();
  if (command === "--help" || command === "-h" || command === undefined) {
    return { command: "help" };
  }
  if (command !== "preview" && command !== "upload") {
    throw new Error(`Unknown WeChat CLI command: ${command}`);
  }

  const options = { command };
  for (let index = 0; index < values.length; index += 1) {
    const flag = values[index];
    const value = values[index + 1];
    if (!flag?.startsWith("--") || value === undefined || value.startsWith("--")) {
      throw new Error(`Expected a value after ${flag}`);
    }
    const key = flag.slice(2);
    if (!["version", "desc", "qr-format", "qr-output", "info-output"].includes(key)) {
      throw new Error(`Unknown option: ${flag}`);
    }
    options[key] = value;
    index += 1;
  }
  return options;
}

export function buildCliArguments(options, projectPath) {
  if (options.command === "preview") {
    const format = options["qr-format"] ?? "terminal";
    if (!["terminal", "image", "base64"].includes(format)) {
      throw new Error(`Unsupported QR format: ${format}`);
    }
    const result = ["preview", "--project", projectPath, "--qr-format", format];
    if (options["qr-output"]) result.push("--qr-output", path.resolve(options["qr-output"]));
    if (options["info-output"]) {
      result.push("--info-output", path.resolve(options["info-output"]));
    }
    return result;
  }

  if (!options.version || !options.desc) {
    throw new Error("Upload requires both --version and --desc");
  }
  const result = [
    "upload",
    "--project",
    projectPath,
    "--version",
    options.version,
    "--desc",
    options.desc,
  ];
  if (options["info-output"]) {
    result.push("--info-output", path.resolve(options["info-output"]));
  }
  return result;
}

export function assertPublishableProject(projectConfig) {
  if (
    typeof projectConfig.appid !== "string" ||
    projectConfig.appid.length === 0 ||
    projectConfig.appid === "touristappid"
  ) {
    throw new Error("A real AppID is required. Set WX_APPID, rebuild, and run the command again.");
  }
}

export function findWechatCli(environment = process.env) {
  const programFiles = environment.ProgramFiles;
  const programFilesX86 = environment["ProgramFiles(x86)"];
  const localAppData = environment.LOCALAPPDATA;
  const candidates = [
    environment.WX_DEVTOOLS_CLI,
    programFilesX86 && path.join(programFilesX86, "Tencent", "微信web开发者工具", "cli.bat"),
    programFiles && path.join(programFiles, "Tencent", "微信开发者工具", "cli.bat"),
    localAppData && path.join(localAppData, "微信开发者工具", "cli.bat"),
    "/Applications/wechatwebdevtools.app/Contents/MacOS/cli",
  ].filter(Boolean);
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error("WeChat DevTools CLI was not found. Set WX_DEVTOOLS_CLI to its absolute path.");
  }
  return path.resolve(found);
}

export function resolveCliInvocation(cliPath) {
  if (process.platform === "win32" && cliPath.toLowerCase().endsWith(".bat")) {
    const directory = path.dirname(cliPath);
    const node = path.join(directory, "node.exe");
    const script = path.join(directory, "cli.js");
    if (existsSync(node) && existsSync(script)) {
      return { executable: node, prefix: [script] };
    }
  }
  return { executable: cliPath, prefix: [] };
}

function run() {
  const options = parseArguments(process.argv.slice(2));
  if (options.command === "help") {
    console.log(HELP);
    return;
  }

  const projectPath = path.resolve("dist");
  const configFilename = path.join(projectPath, "project.config.json");
  if (!existsSync(configFilename)) throw new Error("dist/project.config.json does not exist");
  const projectConfig = JSON.parse(readFileSync(configFilename, "utf8"));
  assertPublishableProject(projectConfig);

  const cliPath = findWechatCli();
  const invocation = resolveCliInvocation(cliPath);
  const arguments_ = [...invocation.prefix, ...buildCliArguments(options, projectPath)];
  const result = spawnSync(invocation.executable, arguments_, {
    cwd: process.cwd(),
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    run();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
