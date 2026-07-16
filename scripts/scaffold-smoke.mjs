import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createProject } from "../packages/create-wx-vue/src/index.mjs";

const frameworkRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const vp = process.env.VP_BIN ?? "vp";

function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: "inherit", shell: false });
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(" ")} exited with code ${String(code)}`));
    });
  });
}

const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "wx-vue-scaffold-smoke-"));

try {
  const { targetDirectory } = await createProject({
    cwd: temporaryRoot,
    localFramework: frameworkRoot,
    target: "generated-app",
  });

  await run(vp, ["install"], targetDirectory);
  await run(vp, ["run", "check"], targetDirectory);
  await run(vp, ["run", "build"], targetDirectory);

  const expectedFiles = [
    "app.js",
    "app.json",
    "app.wxss",
    "pages/index/index.js",
    "pages/index/index.json",
    "pages/index/index.wxml",
    "pages/index/index.wxss",
    "project.config.json",
  ];
  for (const file of expectedFiles) await stat(path.join(targetDirectory, "dist", file));

  const projectConfig = JSON.parse(
    await readFile(path.join(targetDirectory, "dist/project.config.json"), "utf8"),
  );
  assert.equal(projectConfig.projectname, "generated-app");
  console.log(`Scaffold smoke test passed: ${targetDirectory}`);
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}
