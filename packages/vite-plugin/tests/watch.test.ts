import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { build, type Plugin } from "vite-plus";
import { describe, expect, it } from "vite-plus/test";
import wxVue from "../src/index.ts";

interface CloseableWatcher {
  close(): Promise<void>;
}

function pageSource(label: string): string {
  return `<script>export default {}</script>
<template><view class="page"><text>${label}</text></view></template>
<style src="./index.css"></style>`;
}

describe("Vite+ WeChat watch build", () => {
  it("rebuilds SFC, external style and page config changes incrementally", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "wx-vue-watch-"));
    const sourceRoot = path.join(root, "src");
    const pageDirectory = path.join(sourceRoot, "pages", "index");
    const outputRoot = path.join(root, "dist");
    const pageFilename = path.join(pageDirectory, "index.vue");
    const styleFilename = path.join(pageDirectory, "index.css");
    const configFilename = path.join(pageDirectory, "index.config.json");
    await mkdir(pageDirectory, { recursive: true });
    await writeFile(path.join(sourceRoot, "App.vue"), "<script>export default {}</script>");
    await writeFile(path.join(sourceRoot, "app.ts"), "export const plugins = [];");
    await writeFile(pageFilename, pageSource("first"));
    await writeFile(styleFilename, ".page { color: red; }");
    await writeFile(configFilename, '{"navigationBarTitleText":"First"}');

    let buildCount = 0;
    const waiters = new Map<number, () => void>();
    const observer: Plugin = {
      name: "wx-vue-watch-test-observer",
      writeBundle() {
        buildCount += 1;
        waiters.get(buildCount)?.();
        waiters.delete(buildCount);
      },
    };
    const waitForBuild = (target: number): Promise<void> => {
      if (buildCount >= target) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error(`Timed out waiting for watch build ${target}`)),
          10_000,
        );
        waiters.set(target, () => {
          clearTimeout(timeout);
          resolve();
        });
      });
    };

    let watcher: CloseableWatcher | undefined;
    try {
      const firstBuild = waitForBuild(1);
      const result = await build({
        root,
        configFile: false,
        logLevel: "silent",
        plugins: [
          wxVue({
            sourceRoot: "src",
            outputRoot,
            app: { pages: ["pages/index/index"] },
          }),
          observer,
        ],
        build: { watch: { buildDelay: 10 } },
      });
      if (!("close" in result) || typeof result.close !== "function") {
        throw new Error("Expected Vite build watch mode to return a watcher");
      }
      watcher = result as CloseableWatcher;
      await firstBuild;
      expect(await readFile(path.join(outputRoot, "pages/index/index.wxml"), "utf8")).toContain(
        "first",
      );

      const secondBuild = waitForBuild(2);
      await writeFile(pageFilename, pageSource("second"));
      await secondBuild;
      expect(await readFile(path.join(outputRoot, "pages/index/index.wxml"), "utf8")).toContain(
        "second",
      );

      const thirdBuild = waitForBuild(3);
      await writeFile(styleFilename, ".page { color: blue; }");
      await thirdBuild;
      expect(await readFile(path.join(outputRoot, "pages/index/index.wxss"), "utf8")).toContain(
        "color: blue",
      );

      const fourthBuild = waitForBuild(4);
      await writeFile(configFilename, '{"navigationBarTitleText":"Second"}');
      await fourthBuild;
      expect(
        JSON.parse(await readFile(path.join(outputRoot, "pages/index/index.json"), "utf8")),
      ).toMatchObject({ navigationBarTitleText: "Second" });
    } finally {
      await watcher?.close();
      await rm(root, { recursive: true, force: true });
    }
  }, 30_000);
});
