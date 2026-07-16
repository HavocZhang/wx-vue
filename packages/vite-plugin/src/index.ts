import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compileScript, parse, type SFCScriptBlock } from "@vue/compiler-sfc";
import type { Plugin } from "vite-plus";
import {
  applyCssModuleClasses,
  normalizeTemplate,
  type FrontendNode,
  type FrontendRoot,
} from "./adapter.ts";
import { assetDataUrl, compileStyles, createScopeId, type StyleBlockInput } from "./styles.ts";
import { WECHAT_BUILTIN_TAGS } from "./wechat-tags.ts";

export interface WechatAppConfig {
  pages?: string[];
  subPackages?: WechatSubPackageConfig[];
  window?: Record<string, unknown>;
}

export interface WechatSubPackageConfig {
  root: string;
  pages?: string[];
  name?: string;
  independent?: boolean;
}

export interface WechatProjectConfig {
  appid?: string;
  compileType?: string;
  miniprogramRoot?: string;
  projectname?: string;
  [key: string]: unknown;
}

export interface WxVueOptions {
  sourceRoot: string;
  outputRoot: string;
  publicDir?: string;
  sourcemap?: boolean | "inline" | "hidden";
  appEntry?: string;
  appSfc?: string;
  app: WechatAppConfig;
  project?: WechatProjectConfig;
}

export interface ResolvedWechatSubPackage {
  root: string;
  pages: string[];
  name?: string;
}

type EntryKind = "page" | "component";

interface EntryArtifact extends NativeCompileOutput {
  config: string;
  kind: EntryKind;
}

interface NativeCompileOutput {
  wxml: string;
  wxss: string;
  bindings: string[];
  events: Array<{
    id: string;
    handler: string;
    arguments: Array<
      { kind: "dataset"; key: string } | { kind: "literal"; value: unknown } | { kind: "event" }
    >;
    component: boolean;
  }>;
  models: Array<{ id: string; path: string; modifiers: string[] }>;
}

interface LocalComponent {
  outputTag: string;
  route: string;
  sourceTag: string;
}

const PAGE_VIRTUAL_PREFIX = "virtual:wx-vue:page:";
const COMPONENT_VIRTUAL_PREFIX = "virtual:wx-vue:component:";
const STUB_VIRTUAL_PREFIX = "virtual:wx-vue:stub:";
const APP_VIRTUAL_ID = "virtual:wx-vue:app.ts";
const require = createRequire(import.meta.url);
const vueEntry = require.resolve("@wx-vue/runtime/vue");
const nativeWorker = fileURLToPath(new URL("./native-worker.mjs", import.meta.url));
const builtinTags = new Set<string>([...WECHAT_BUILTIN_TAGS, "template"]);

function compileWithNative(input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [nativeWorker], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve(stdout);
      } else {
        reject(new Error(stderr.trim() || `Native compiler worker exited with code ${code}`));
      }
    });
    child.stdin.end(input);
  });
}

function virtualId(kind: EntryKind, route: string): string {
  const prefix = kind === "page" ? PAGE_VIRTUAL_PREFIX : COMPONENT_VIRTUAL_PREFIX;
  return `${prefix}${route}.ts`;
}

function parseVirtualId(id: string): { kind: EntryKind; route: string } | undefined {
  const normalized = id.startsWith("\0") ? id.slice(1) : id;
  const entries: Array<[EntryKind, string]> = [
    ["page", PAGE_VIRTUAL_PREFIX],
    ["component", COMPONENT_VIRTUAL_PREFIX],
  ];
  for (const [kind, prefix] of entries) {
    if (normalized.startsWith(prefix) && normalized.endsWith(".ts")) {
      return { kind, route: normalized.slice(prefix.length, -".ts".length) };
    }
  }
}

function toKebabCase(value: string): string {
  return value
    .replace(/([a-z\d])([A-Z])/g, "$1-$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .toLowerCase();
}

function toComponentTag(value: string): string {
  const kebab = toKebabCase(value);
  return kebab.includes("-") ? kebab : `local-${kebab}`;
}

export function discoverPageRoutes(sourceRoot: string): string[] {
  const pagesRoot = path.join(sourceRoot, "pages");
  if (!existsSync(pagesRoot)) return [];
  const filenames: string[] = [];

  function visit(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(filename);
      } else if (entry.isFile() && entry.name.endsWith(".vue")) {
        filenames.push(filename);
      }
    }
  }

  visit(pagesRoot);
  return filenames
    .map((filename) => routeFromFilename(sourceRoot, filename))
    .sort((left, right) => {
      if (left === "pages/index/index") return -1;
      if (right === "pages/index/index") return 1;
      return left.localeCompare(right);
    });
}

function normalizeRelativeRoute(value: string, label: string): string {
  const normalized = value.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/$/, "");
  if (
    normalized.length === 0 ||
    path.posix.isAbsolute(normalized) ||
    normalized.split("/").some((segment) => segment === ".." || segment === ".")
  ) {
    throw new Error(`${label} must be a normalized relative route`);
  }
  return normalized;
}

function discoverRoutesUnder(sourceRoot: string, routeRoot: string): string[] {
  const directory = path.resolve(sourceRoot, routeRoot);
  if (!existsSync(directory)) return [];
  const routes: string[] = [];

  function visit(currentDirectory: string): void {
    for (const entry of readdirSync(currentDirectory, { withFileTypes: true })) {
      const filename = path.join(currentDirectory, entry.name);
      if (entry.isDirectory()) {
        visit(filename);
      } else if (entry.isFile() && entry.name.endsWith(".vue")) {
        routes.push(
          path
            .relative(directory, filename)
            .replaceAll("\\", "/")
            .replace(/\.vue$/, ""),
        );
      }
    }
  }

  visit(directory);
  return routes.sort((left, right) => left.localeCompare(right));
}

export function resolveSubPackages(
  sourceRoot: string,
  configured: readonly WechatSubPackageConfig[] = [],
): ResolvedWechatSubPackage[] {
  const seenRoots = new Set<string>();
  return configured.map((subPackage) => {
    const root = normalizeRelativeRoute(subPackage.root, "Subpackage root");
    if (seenRoots.has(root)) throw new Error(`Duplicate subpackage root: ${root}`);
    seenRoots.add(root);
    if (subPackage.independent) {
      throw new Error(
        `Independent subpackage ${root} is not supported yet because it cannot share the Vue runtime`,
      );
    }
    const pages = (subPackage.pages ?? discoverRoutesUnder(sourceRoot, root)).map((page) =>
      normalizeRelativeRoute(page, `Page in subpackage ${root}`),
    );
    if (pages.length === 0) {
      throw new Error(`No page SFCs found under ${path.resolve(sourceRoot, root)}`);
    }
    return {
      root,
      pages,
      ...(subPackage.name ? { name: subPackage.name } : {}),
    };
  });
}

export function createProjectConfig(project: WechatProjectConfig = {}): WechatProjectConfig {
  return {
    appid: "touristappid",
    compileType: "miniprogram",
    miniprogramRoot: "./",
    projectname: "wx-vue-example",
    ...project,
  };
}

export function formatCompilerDiagnostic(filename: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const firstLine = message.split(/\r?\n/, 1)[0]?.replace(/^Error:\s*/, "") ?? message;
  const located = /^at (\d+):(\d+):\s*(.*)$/.exec(firstLine);
  if (located) return `${filename}:${located[1]}:${located[2]}: ${located[3]}`;
  return `${filename}: ${firstLine}`;
}

function collectCustomTags(root: FrontendRoot): string[] {
  const tags = new Set<string>();
  function visit(node: FrontendNode): void {
    if (node.kind !== "element") return;
    if (
      !builtinTags.has(node.tag) &&
      (node.tag.includes("-") || node.tag !== node.tag.toLowerCase())
    ) {
      tags.add(node.tag);
    }
    for (const child of node.children) visit(child);
  }
  for (const child of root.children) visit(child);
  return [...tags];
}

function routeFromFilename(sourceRoot: string, filename: string): string {
  const relative = path.relative(sourceRoot, filename);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Local component ${filename} must be inside ${sourceRoot}`);
  }
  return relative.replaceAll("\\", "/").replace(/\.vue$/, "");
}

function findLocalComponents(
  script: SFCScriptBlock,
  template: FrontendRoot,
  sourceFilename: string,
  sourceRoot: string,
): LocalComponent[] {
  const imports = Object.values(script.imports ?? {}).filter((binding) => !binding.isType);

  return collectCustomTags(template).map((sourceTag) => {
    const sourceTagKebab = toKebabCase(sourceTag);
    const binding = imports.find(
      (candidate) =>
        candidate.local === sourceTag || toKebabCase(candidate.local) === sourceTagKebab,
    );
    if (!binding) {
      throw new Error(
        `Custom component <${sourceTag}> in ${sourceFilename} must be imported from a local .vue file`,
      );
    }
    if (!binding.source.startsWith(".") || !binding.source.endsWith(".vue")) {
      throw new Error(`Component ${binding.local} must use an explicit relative .vue import`);
    }

    const filename = path.resolve(path.dirname(sourceFilename), binding.source);
    return {
      sourceTag,
      outputTag: toComponentTag(sourceTag),
      route: routeFromFilename(sourceRoot, filename),
    };
  });
}

export function parseEntryConfig(filename: string, source: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch (error) {
    throw new Error(`${filename}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${filename} must contain a JSON object`);
  }
  return value as Record<string, unknown>;
}

async function readEntryConfig(filename: string): Promise<Record<string, unknown>> {
  try {
    return parseEntryConfig(filename, await readFile(filename, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

function mergeEntryConfig(
  kind: EntryKind,
  config: Record<string, unknown>,
  components: readonly LocalComponent[],
): string {
  const existing = config.usingComponents;
  if (
    existing !== undefined &&
    (typeof existing !== "object" || existing === null || Array.isArray(existing))
  ) {
    throw new Error("usingComponents must be a JSON object");
  }
  const usingComponents = {
    ...(existing as Record<string, unknown> | undefined),
    ...Object.fromEntries(
      components.map((component) => [component.outputTag, `/${component.route}`]),
    ),
  };
  const result: Record<string, unknown> = { ...config };
  if (kind === "component") {
    const existingOptions = config.options;
    if (
      existingOptions !== undefined &&
      (typeof existingOptions !== "object" ||
        existingOptions === null ||
        Array.isArray(existingOptions))
    ) {
      throw new Error("component options must be a JSON object");
    }
    result.component = true;
    result.options = {
      ...(existingOptions as Record<string, unknown> | undefined),
      multipleSlots: true,
    };
  }
  if (Object.keys(usingComponents).length > 0) result.usingComponents = usingComponents;
  return `${JSON.stringify(result, null, 2)}\n`;
}

export default function wxVue(options: WxVueOptions): Plugin {
  let root = process.cwd();
  let pages: string[] = [];
  let subPackages: ResolvedWechatSubPackage[] = [];
  let allPageRoutes: string[] = [];
  const artifacts = new Map<string, EntryArtifact>();
  const emittedComponents = new Set<string>();
  let appWxss = "";

  function sourceRoot(): string {
    return path.resolve(root, options.sourceRoot);
  }

  function sourceFilename(route: string): string {
    return path.resolve(sourceRoot(), `${route}.vue`);
  }

  function appSfcFilename(): string {
    return path.resolve(sourceRoot(), options.appSfc ?? "App.vue");
  }

  function appEntryFilename(): string {
    return path.resolve(sourceRoot(), options.appEntry ?? "app.ts").replaceAll("\\", "/");
  }

  return {
    name: "vite-plugin-wx-vue",
    enforce: "pre",

    config() {
      pages = options.app.pages?.length ? [...options.app.pages] : discoverPageRoutes(sourceRoot());
      if (pages.length === 0) {
        throw new Error(`No page SFCs found under ${path.join(sourceRoot(), "pages")}`);
      }
      subPackages = resolveSubPackages(sourceRoot(), options.app.subPackages);
      allPageRoutes = [
        ...pages,
        ...subPackages.flatMap((subPackage) =>
          subPackage.pages.map((page) => `${subPackage.root}/${page}`),
        ),
      ];
      const input = Object.fromEntries(
        allPageRoutes.map((page) => [page, virtualId("page", page)]),
      );
      input.app = APP_VIRTUAL_ID;

      return {
        appType: "custom",
        publicDir: options.publicDir ?? "public",
        define: {
          __VUE_OPTIONS_API__: "false",
          __VUE_PROD_DEVTOOLS__: "false",
          __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
        },
        resolve: {
          alias: [{ find: "vue", replacement: vueEntry }],
        },
        build: {
          target: "es2018",
          outDir: options.outputRoot,
          emptyOutDir: true,
          modulePreload: false,
          sourcemap: options.sourcemap ?? false,
          rollupOptions: {
            input,
            output: {
              format: "cjs",
              entryFileNames: "[name].js",
              chunkFileNames: "common/[name]-[hash].js",
              assetFileNames: "assets/[name]-[hash][extname]",
            },
          },
        },
      };
    },

    configResolved(config) {
      root = config.root;
    },

    buildStart() {
      artifacts.clear();
      emittedComponents.clear();
      appWxss = "";
    },

    async resolveId(id, importer) {
      if (
        id === APP_VIRTUAL_ID ||
        id.startsWith(PAGE_VIRTUAL_PREFIX) ||
        id.startsWith(COMPONENT_VIRTUAL_PREFIX) ||
        id.startsWith(STUB_VIRTUAL_PREFIX)
      ) {
        return `\0${id}`;
      }

      const normalizedImporter = importer?.startsWith("\0") ? importer.slice(1) : importer;
      if (normalizedImporter === APP_VIRTUAL_ID && id.startsWith(".")) {
        return this.resolve(id, appSfcFilename(), { skipSelf: true });
      }

      const importerEntry = importer ? parseVirtualId(importer) : undefined;
      if (importerEntry && id.startsWith(".")) {
        const importerFilename = sourceFilename(importerEntry.route);
        if (id.endsWith(".vue")) {
          const filename = path.resolve(path.dirname(importerFilename), id);
          return `\0${STUB_VIRTUAL_PREFIX}${routeFromFilename(sourceRoot(), filename)}.ts`;
        }
        return this.resolve(id, importerFilename, { skipSelf: true });
      }
    },

    async load(id) {
      const compileSfcStyles = (
        blocks: readonly StyleBlockInput[],
        filename: string,
        scopeId: string,
      ) =>
        compileStyles({
          blocks,
          filename,
          scopeId,
          addDependency: (dependency) => this.addWatchFile(dependency),
          resolveAsset: async (assetFilename) => {
            const absoluteFilename = path.resolve(assetFilename);
            return assetDataUrl(absoluteFilename, await readFile(absoluteFilename));
          },
        });

      if (id === `\0${APP_VIRTUAL_ID}`) {
        const filename = appSfcFilename();
        this.addWatchFile(filename);
        const source = await readFile(filename, "utf8");
        const { descriptor, errors } = parse(source, { filename, sourceMap: true });
        if (errors.length > 0) throw errors[0];
        if (!descriptor.script && !descriptor.scriptSetup) {
          throw new Error(`${filename} requires a <script> block`);
        }
        if (descriptor.styles.some((style) => style.scoped)) {
          throw new Error(`${filename}: App.vue styles are global and cannot be scoped`);
        }
        if (descriptor.styles.some((style) => style.module)) {
          throw new Error(`${filename}: App.vue cannot use CSS Modules without a template`);
        }
        appWxss = (await compileSfcStyles(descriptor.styles, filename, createScopeId("app"))).code;
        const script = compileScript(descriptor, {
          id: Buffer.from("app").toString("hex"),
          genDefaultAs: "__sfc__",
        });
        return `${script.content}\nimport { plugins as __plugins } from ${JSON.stringify(
          appEntryFilename(),
        )};\nimport { registerApp as __register } from "@wx-vue/runtime";\n__register(__sfc__, __plugins);`;
      }

      if (id.startsWith(`\0${STUB_VIRTUAL_PREFIX}`)) {
        return "export default {};";
      }

      const entry = parseVirtualId(id);
      if (!entry || !id.startsWith("\0")) return;

      const filename = sourceFilename(entry.route);
      const appFilename = appEntryFilename();
      this.addWatchFile(filename);
      const source = await readFile(filename, "utf8");
      const { descriptor, errors } = parse(source, {
        filename,
        sourceMap: true,
      });

      if (errors.length > 0) throw errors[0];
      if (!descriptor.template) throw new Error(`${filename} requires a <template> block`);
      if (!descriptor.script && !descriptor.scriptSetup) {
        throw new Error(`${filename} requires a <script> block`);
      }

      const script = compileScript(descriptor, {
        id: Buffer.from(`${entry.kind}:${entry.route}`).toString("hex"),
        genDefaultAs: "__sfc__",
      });
      let template: FrontendRoot;
      try {
        template = normalizeTemplate(descriptor.template.content, descriptor.template.loc.start);
      } catch (error) {
        throw new Error(formatCompilerDiagnostic(filename, error), { cause: error });
      }
      const components = findLocalComponents(script, template, filename, sourceRoot());
      const scopeId = createScopeId(`${entry.kind}:${entry.route}`);
      const compiledStyles = await compileSfcStyles(descriptor.styles, filename, scopeId);
      applyCssModuleClasses(template, compiledStyles.modules);

      for (const component of components) {
        if (emittedComponents.has(component.route)) continue;
        emittedComponents.add(component.route);
        this.emitFile({
          type: "chunk",
          id: virtualId("component", component.route),
          fileName: `${component.route}.js`,
        });
      }

      let nativeResult: NativeCompileOutput;
      try {
        nativeResult = JSON.parse(
          await compileWithNative(
            JSON.stringify({
              root: template,
              styles: compiledStyles.code ? [compiledStyles.code] : [],
              components: Object.fromEntries(
                components.map((component) => [component.sourceTag, component.outputTag]),
              ),
              nativeTags: WECHAT_BUILTIN_TAGS,
            }),
          ),
        ) as NativeCompileOutput;
      } catch (error) {
        throw new Error(formatCompilerDiagnostic(filename, error), { cause: error });
      }
      const configFilename = filename.replace(/\.vue$/, ".config.json");
      this.addWatchFile(configFilename);
      const config = await readEntryConfig(configFilename);
      artifacts.set(`${entry.kind}:${entry.route}`, {
        ...nativeResult,
        wxml: `<block wx:if="{{__wxVueReady}}">${nativeResult.wxml}</block>`,
        kind: entry.kind,
        config: mergeEntryConfig(entry.kind, config, components),
      });

      const register = entry.kind === "page" ? "registerPage" : "registerComponent";
      return `${script.content}\nimport { plugins as __plugins } from ${JSON.stringify(
        appFilename,
      )};\nimport { ${register} as __register } from "@wx-vue/runtime";\n__register(__sfc__, ${JSON.stringify(
        {
          bindings: nativeResult.bindings,
          events: nativeResult.events,
          models: nativeResult.models,
        },
      )}, __plugins);`;
    },

    generateBundle() {
      for (const page of allPageRoutes) {
        if (!artifacts.has(`page:${page}`)) {
          throw new Error(`Configured page ${page} was not compiled`);
        }
      }
      for (const route of emittedComponents) {
        if (!artifacts.has(`component:${route}`)) {
          throw new Error(`Local component ${route} was not compiled`);
        }
      }

      for (const [key, artifact] of artifacts) {
        const route = key.slice(key.indexOf(":") + 1);
        this.emitFile({ type: "asset", fileName: `${route}.wxml`, source: artifact.wxml });
        this.emitFile({
          type: "asset",
          fileName: `${route}.wxss`,
          source: artifact.wxss,
        });
        this.emitFile({ type: "asset", fileName: `${route}.json`, source: artifact.config });
      }

      this.emitFile({
        type: "asset",
        fileName: "app.wxss",
        source: appWxss,
      });
      this.emitFile({
        type: "asset",
        fileName: "package.json",
        source: '{"type":"commonjs"}\n',
      });
      this.emitFile({
        type: "asset",
        fileName: "app.json",
        source: `${JSON.stringify(
          {
            ...options.app,
            pages,
            ...(subPackages.length > 0 ? { subPackages } : {}),
          },
          null,
          2,
        )}\n`,
      });
      this.emitFile({
        type: "asset",
        fileName: "project.config.json",
        source: `${JSON.stringify(createProjectConfig(options.project), null, 2)}\n`,
      });
    },
  };
}
