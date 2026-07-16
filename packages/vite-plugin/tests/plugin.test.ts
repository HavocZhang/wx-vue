import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import {
  createProjectConfig,
  discoverPageRoutes,
  formatCompilerDiagnostic,
  parseEntryConfig,
  resolveSubPackages,
} from "../src/index.ts";

describe("Vite+ WeChat plugin helpers", () => {
  it("discovers page SFCs in stable route order", async () => {
    const sourceRoot = await mkdtemp(path.join(tmpdir(), "wx-vue-pages-"));
    try {
      await mkdir(path.join(sourceRoot, "pages", "zeta"), { recursive: true });
      await mkdir(path.join(sourceRoot, "pages", "alpha"), { recursive: true });
      await mkdir(path.join(sourceRoot, "pages", "index"), { recursive: true });
      await writeFile(path.join(sourceRoot, "pages", "zeta", "index.vue"), "<template />");
      await writeFile(path.join(sourceRoot, "pages", "alpha", "index.vue"), "<template />");
      await writeFile(path.join(sourceRoot, "pages", "index", "index.vue"), "<template />");

      expect(discoverPageRoutes(sourceRoot)).toEqual([
        "pages/index/index",
        "pages/alpha/index",
        "pages/zeta/index",
      ]);
    } finally {
      await rm(sourceRoot, { recursive: true, force: true });
    }
  });

  it("formats native diagnostics with Vue filename, line and column", () => {
    expect(
      formatCompilerDiagnostic(
        "C:/project/src/pages/index.vue",
        new Error("Error: at 3:5: component <div> is not supported in the MVP"),
      ),
    ).toBe("C:/project/src/pages/index.vue:3:5: component <div> is not supported in the MVP");
  });

  it("discovers normal subpackage pages relative to the package root", async () => {
    const sourceRoot = await mkdtemp(path.join(tmpdir(), "wx-vue-subpackages-"));
    try {
      await mkdir(path.join(sourceRoot, "packages", "demo", "pages", "index"), {
        recursive: true,
      });
      await writeFile(
        path.join(sourceRoot, "packages", "demo", "pages", "index", "index.vue"),
        "<template />",
      );

      expect(resolveSubPackages(sourceRoot, [{ root: "packages/demo", name: "demo" }])).toEqual([
        { root: "packages/demo", pages: ["pages/index/index"], name: "demo" },
      ]);
    } finally {
      await rm(sourceRoot, { recursive: true, force: true });
    }
  });

  it("rejects independent subpackages until the runtime is isolated", () => {
    expect(() =>
      resolveSubPackages("C:/project/src", [
        { root: "packages/independent", pages: ["index"], independent: true },
      ]),
    ).toThrow("cannot share the Vue runtime");
  });

  it("merges project settings over safe development defaults", () => {
    expect(createProjectConfig({ appid: "wx123", projectname: "custom" })).toMatchObject({
      appid: "wx123",
      compileType: "miniprogram",
      miniprogramRoot: "./",
      projectname: "custom",
    });
  });

  it("prefixes invalid page config diagnostics with the source filename", () => {
    expect(() =>
      parseEntryConfig("C:/project/src/pages/index/index.config.json", '{"title":}'),
    ).toThrow("C:/project/src/pages/index/index.config.json:");
  });
});
