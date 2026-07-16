import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createProject } from "../src/index.mjs";

const frameworkRoot = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)));

void test("creates a standalone template with local framework dependencies", async () => {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "create-wx-vue-test-"));
  try {
    const result = await createProject({
      cwd: temporaryRoot,
      localFramework: frameworkRoot,
      target: "My Mini Program",
    });
    const packageJson = JSON.parse(
      await readFile(path.join(result.targetDirectory, "package.json"), "utf8"),
    );
    const page = await readFile(
      path.join(result.targetDirectory, "src/pages/index/index.vue"),
      "utf8",
    );

    assert.equal(result.packageName, "my-mini-program");
    assert.match(packageJson.dependencies["@wx-vue/wechat"], /^file:/);
    assert.match(packageJson.devDependencies["@wx-vue/native"], /^file:/);
    assert.match(packageJson.devDependencies["@wx-vue/runtime"], /^file:/);
    assert.match(packageJson.devDependencies["@wx-vue/vite-plugin"], /^file:/);
    assert.equal(packageJson.devEngines.packageManager.name, "npm");
    assert.match(page, /from "vue"/);
    assert.match(page, /from "@wx-vue\/wechat"/);
    await readFile(path.join(result.targetDirectory, ".gitignore"), "utf8");
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});

void test("refuses to overwrite a non-empty target", async () => {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "create-wx-vue-test-"));
  const target = path.join(temporaryRoot, "existing");
  try {
    await mkdir(target);
    await writeFile(path.join(target, "keep.txt"), "user data\n");
    await assert.rejects(
      createProject({ cwd: temporaryRoot, target: "existing" }),
      /target directory is not empty/,
    );
    assert.equal(await readFile(path.join(target, "keep.txt"), "utf8"), "user data\n");
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});
