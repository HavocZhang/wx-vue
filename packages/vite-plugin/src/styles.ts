import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { compileStyleAsync } from "@vue/compiler-sfc";
import postcss, { type AtRule, type Declaration } from "postcss";

type PreprocessLang = "less" | "sass" | "scss" | "styl" | "stylus";

export interface StyleBlockInput {
  content: string;
  lang?: string;
  loc?: { start: { line: number; column: number } };
  module?: string | boolean;
  scoped?: boolean;
  src?: string;
}

export interface CompileStylesOptions {
  blocks: readonly StyleBlockInput[];
  filename: string;
  scopeId: string;
  addDependency(filename: string): void;
  resolveAsset(filename: string): Promise<string>;
}

export interface CompiledStyles {
  code: string;
  modules: Record<string, string>;
  scoped: boolean;
}

const preprocessLanguages = new Set<PreprocessLang>(["less", "sass", "scss", "styl", "stylus"]);
const assetMediaTypes: Record<string, string> = {
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

export function createScopeId(entry: string): string {
  const hash = createHash("sha256").update(entry).digest("hex").slice(0, 8);
  return `data-v-${hash}`;
}

export function assetDataUrl(filename: string, source: Uint8Array): string {
  const mediaType =
    assetMediaTypes[path.extname(filename).toLowerCase()] ?? "application/octet-stream";
  return `data:${mediaType};base64,${Buffer.from(source).toString("base64")}`;
}

function preprocessLanguage(lang: string | undefined): PreprocessLang | undefined {
  if (!lang || lang === "css") return;
  if (!preprocessLanguages.has(lang as PreprocessLang)) {
    throw new Error(`Unsupported style language ${JSON.stringify(lang)}`);
  }
  return lang as PreprocessLang;
}

function importFilename(parameters: string, ownerFilename: string): string {
  const quoted = /^(?:url\(\s*)?(["'])([^"']+)\1\s*\)?$/.exec(parameters.trim());
  if (!quoted) {
    throw new Error(`${ownerFilename}: CSS @import only supports a single quoted relative path`);
  }
  const request = quoted[2];
  if (!request.startsWith(".")) {
    throw new Error(
      `${ownerFilename}: CSS @import path ${JSON.stringify(request)} must be relative`,
    );
  }
  return path.resolve(path.dirname(ownerFilename), request);
}

function shouldResolveAsset(url: string): boolean {
  const normalized = url.trim().toLowerCase();
  return !(
    normalized.length === 0 ||
    normalized.startsWith("#") ||
    normalized.startsWith("data:") ||
    normalized.startsWith("http:") ||
    normalized.startsWith("https:") ||
    normalized.startsWith("var(") ||
    normalized.startsWith("__wx_vue_asset_")
  );
}

function formatStyleError(
  filename: string,
  error: unknown,
  origin?: { line: number; column: number },
): string {
  if (typeof error === "object" && error !== null) {
    const syntaxError = error as {
      column?: unknown;
      file?: unknown;
      line?: unknown;
      reason?: unknown;
    };
    if (
      typeof syntaxError.reason === "string" &&
      typeof syntaxError.line === "number" &&
      typeof syntaxError.column === "number"
    ) {
      const errorFilename =
        typeof syntaxError.file === "string" ? syntaxError.file.replaceAll("\\", "/") : filename;
      const useOrigin = origin && path.resolve(errorFilename) === path.resolve(filename);
      const line = useOrigin ? origin.line + syntaxError.line - 1 : syntaxError.line;
      const column =
        useOrigin && syntaxError.line === 1
          ? origin.column + syntaxError.column - 1
          : syntaxError.column;
      return `${errorFilename}:${line}:${column}: ${syntaxError.reason}`;
    }
  }
  const message = error instanceof Error ? error.message : String(error);
  return message.startsWith(filename) ? message : `${filename}: ${message}`;
}

async function rewriteDeclarationUrls(
  declaration: Declaration,
  ownerFilename: string,
  options: CompileStylesOptions,
): Promise<void> {
  const expression = /url\(\s*(?:(["'])(.*?)\1|([^)]*?))\s*\)/g;
  let output = "";
  let offset = 0;
  for (const match of declaration.value.matchAll(expression)) {
    const index = match.index;
    const request = (match[2] ?? match[3] ?? "").trim();
    output += declaration.value.slice(offset, index);
    if (request.startsWith("/")) {
      throw new Error(
        `${ownerFilename}: WXSS cannot load local absolute URL ${JSON.stringify(request)}; use a relative URL so it can be inlined`,
      );
    }
    if (!shouldResolveAsset(request)) {
      output += match[0];
      offset = index + match[0].length;
      continue;
    }

    const suffixIndex = request.search(/[?#]/);
    const source = suffixIndex === -1 ? request : request.slice(0, suffixIndex);
    const suffix = suffixIndex === -1 ? "" : request.slice(suffixIndex);
    const filename = path.resolve(path.dirname(ownerFilename), source);
    options.addDependency(filename);
    const resolved = await options.resolveAsset(filename);
    const resolvedSuffix = resolved.startsWith("data:")
      ? suffix.includes("#")
        ? suffix.slice(suffix.indexOf("#"))
        : ""
      : suffix;
    output += `url("${resolved}${resolvedSuffix}")`;
    offset = index + match[0].length;
  }
  declaration.value = output + declaration.value.slice(offset);
}

async function resolvePlainCss(
  source: string,
  ownerFilename: string,
  options: CompileStylesOptions,
  stack: readonly string[],
  origin?: { line: number; column: number },
): Promise<string> {
  let root;
  try {
    root = postcss.parse(source, { from: ownerFilename });
  } catch (error) {
    throw new Error(formatStyleError(ownerFilename, error, origin), { cause: error });
  }
  const declarations: Declaration[] = [];
  root.walkDecls((declaration) => {
    declarations.push(declaration);
  });
  for (const declaration of declarations) {
    await rewriteDeclarationUrls(declaration, ownerFilename, options);
  }

  const imports: AtRule[] = [];
  root.walkAtRules("import", (rule) => {
    imports.push(rule);
  });
  for (const rule of imports) {
    const filename = importFilename(rule.params, ownerFilename);
    if (stack.includes(filename)) {
      throw new Error(`Circular CSS @import: ${[...stack, filename].join(" -> ")}`);
    }
    options.addDependency(filename);
    const importedSource = await readFile(filename, "utf8");
    const importedCss = await resolvePlainCss(importedSource, filename, options, [
      ...stack,
      filename,
    ]);
    const importedRoot = postcss.parse(importedCss, { from: filename });
    rule.replaceWith(...importedRoot.nodes.map((node) => node.clone()));
  }

  return root.toString();
}

async function blockSource(
  block: StyleBlockInput,
  ownerFilename: string,
  addDependency: (filename: string) => void,
): Promise<{ filename: string; source: string }> {
  if (!block.src) return { filename: ownerFilename, source: block.content };
  if (!block.src.startsWith(".")) {
    throw new Error(`${ownerFilename}: <style src> must use a relative path`);
  }
  const filename = path.resolve(path.dirname(ownerFilename), block.src);
  addDependency(filename);
  return { filename, source: await readFile(filename, "utf8") };
}

export async function compileStyles(options: CompileStylesOptions): Promise<CompiledStyles> {
  const output: string[] = [];
  const modules: Record<string, string> = {};
  let scoped = false;

  for (const block of options.blocks) {
    if (typeof block.module === "string") {
      throw new Error(`${options.filename}: Named CSS Modules are not supported yet`);
    }

    const input = await blockSource(block, options.filename, (filename) => {
      options.addDependency(filename);
    });
    const preprocessLang = preprocessLanguage(block.lang);
    const source = preprocessLang
      ? input.source
      : await resolvePlainCss(
          input.source,
          input.filename,
          options,
          [input.filename],
          input.filename === options.filename ? block.loc?.start : undefined,
        );
    const result = await compileStyleAsync({
      source,
      filename: input.filename,
      id: options.scopeId,
      scoped: false,
      preprocessLang,
      modules: block.module === true,
      modulesOptions:
        block.module === true
          ? {
              generateScopedName: (name) =>
                `wxm-${options.scopeId.replace(/^data-v-/, "")}-${name}`,
            }
          : undefined,
    });
    if (result.errors.length > 0) {
      throw new Error(
        result.errors
          .map((error) =>
            formatStyleError(
              input.filename,
              error,
              input.filename === options.filename ? block.loc?.start : undefined,
            ),
          )
          .join("\n"),
      );
    }
    for (const dependency of result.dependencies) options.addDependency(dependency);
    for (const [name, className] of Object.entries(result.modules ?? {})) {
      const existing = modules[name];
      if (existing && existing !== className) {
        throw new Error(`${input.filename}: CSS Module class ${name} has conflicting outputs`);
      }
      modules[name] = className;
    }
    output.push(
      preprocessLang
        ? await resolvePlainCss(result.code, input.filename, options, [input.filename])
        : result.code,
    );
    scoped ||= Boolean(block.scoped);
  }

  return { code: output.join("\n"), modules, scoped };
}
