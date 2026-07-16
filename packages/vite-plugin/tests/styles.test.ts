import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { assetDataUrl, compileStyles, createScopeId } from "../src/styles.ts";

describe("Vue SFC style compiler", () => {
  it("inlines relative imports, scopes selectors and resolves each asset from its owner", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "wx-vue-styles-"));
    const pageFilename = path.join(directory, "pages", "index.vue");
    const sharedFilename = path.join(directory, "styles", "shared.css");
    const pageAsset = path.join(directory, "pages", "page.svg");
    const sharedAsset = path.join(directory, "styles", "shared.svg");
    await mkdir(path.dirname(pageFilename), { recursive: true });
    await mkdir(path.dirname(sharedFilename), { recursive: true });
    await writeFile(
      sharedFilename,
      '.shared { background-image: url("./shared.svg"); color: #334155; }',
    );
    await writeFile(pageAsset, "page");
    await writeFile(sharedAsset, "shared");

    const dependencies: string[] = [];
    const assets: string[] = [];
    try {
      const result = await compileStyles({
        blocks: [
          {
            content:
              '@import "../styles/shared.css"; .page { background-image: url("./page.svg"); }',
            scoped: true,
          },
        ],
        filename: pageFilename,
        scopeId: "data-v-test",
        addDependency(filename) {
          dependencies.push(filename);
        },
        async resolveAsset(filename) {
          assets.push(filename);
          return `/compiled/${path.basename(filename)}`;
        },
      });

      expect(result.scoped).toBe(true);
      expect(result.code).toContain(".shared");
      expect(result.code).toContain(".page");
      expect(result.code).not.toContain("[data-v-test]");
      expect(result.code).toContain('url("/compiled/shared.svg")');
      expect(result.code).toContain('url("/compiled/page.svg")');
      expect(dependencies).toEqual(
        expect.arrayContaining([sharedFilename, sharedAsset, pageAsset]),
      );
      expect(assets).toEqual([pageAsset, sharedAsset]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("keeps remote and data URLs unchanged", async () => {
    const result = await compileStyles({
      blocks: [
        {
          content:
            '.remote { background: url("https://example.com/public.svg"); } .inline { background: url(data:image/svg+xml;base64,PHN2Zy8+); }',
        },
      ],
      filename: path.join(tmpdir(), "public-assets.vue"),
      scopeId: "data-v-public",
      addDependency() {},
      async resolveAsset() {
        throw new Error("remote and data URLs must not be emitted");
      },
    });

    expect(result.code).toContain('url("https://example.com/public.svg")');
    expect(result.code).toContain("url(data:image/svg+xml;base64,PHN2Zy8+)");
  });

  it("rejects local absolute URLs because WXSS cannot load them", async () => {
    await expect(
      compileStyles({
        blocks: [{ content: '.page { background: url("/assets/local.svg"); }' }],
        filename: path.join(tmpdir(), "absolute.vue"),
        scopeId: "data-v-absolute",
        addDependency() {},
        async resolveAsset() {
          return "";
        },
      }),
    ).rejects.toThrow("local absolute URL");
  });

  it("encodes local style assets as typed data URLs", () => {
    expect(assetDataUrl("icon.svg", Buffer.from("<svg/>"))).toBe(
      "data:image/svg+xml;base64,PHN2Zy8+",
    );
  });

  it("loads relative style src files as watched dependencies", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "wx-vue-style-src-"));
    const filename = path.join(directory, "page.vue");
    const styleFilename = path.join(directory, "page.css");
    await writeFile(styleFilename, ".external { color: #0f172a; }");
    const dependencies: string[] = [];
    try {
      const result = await compileStyles({
        blocks: [{ content: "", src: "./page.css" }],
        filename,
        scopeId: "data-v-external",
        addDependency(dependency) {
          dependencies.push(dependency);
        },
        async resolveAsset() {
          return "";
        },
      });

      expect(result.code).toContain(".external");
      expect(dependencies).toContain(styleFilename);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("compiles default CSS Modules to deterministic native-safe classes", async () => {
    const result = await compileStyles({
      blocks: [{ content: ".page { color: #0f172a; }", module: true }],
      filename: path.join(tmpdir(), "module.vue"),
      scopeId: "data-v-module",
      addDependency() {},
      async resolveAsset() {
        return "";
      },
    });

    expect(result.modules).toEqual({ page: "wxm-module-page" });
    expect(result.code).toContain(".wxm-module-page");
  });

  it("rejects named CSS Modules until they have explicit runtime semantics", async () => {
    await expect(
      compileStyles({
        blocks: [{ content: ".page {}", module: "classes" }],
        filename: path.join(tmpdir(), "named-module.vue"),
        scopeId: "data-v-module",
        addDependency() {},
        async resolveAsset() {
          return "";
        },
      }),
    ).rejects.toThrow("Named CSS Modules are not supported yet");
  });

  it("creates deterministic valid scope IDs", () => {
    expect(createScopeId("page:pages/index/index")).toMatch(/^data-v-[a-f\d]{8}$/);
    expect(createScopeId("page:pages/index/index")).toBe(createScopeId("page:pages/index/index"));
  });

  it("maps root style syntax errors back to the containing Vue SFC", async () => {
    const filename = "C:/project/src/pages/index.vue";
    await expect(
      compileStyles({
        blocks: [
          {
            content: ".page {",
            loc: { start: { line: 12, column: 8 } },
          },
        ],
        filename,
        scopeId: "data-v-error",
        addDependency() {},
        async resolveAsset() {
          return "";
        },
      }),
    ).rejects.toThrow(`${filename}:12:8: Unclosed block`);
  });
});
