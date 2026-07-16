import {
  baseParse,
  NodeTypes,
  type DirectiveNode,
  type ElementNode,
  type RootNode,
  type SimpleExpressionNode,
  type SourceLocation,
  type TemplateChildNode,
} from "@vue/compiler-core";

export interface FrontendPosition {
  line: number;
  column: number;
  offset: number;
}

export interface FrontendSourceLocation {
  start: FrontendPosition;
  end: FrontendPosition;
}

export interface FrontendRoot {
  children: FrontendNode[];
}

export type FrontendNode = FrontendElement | FrontendText | FrontendInterpolation;

export interface FrontendElement {
  kind: "element";
  tag: string;
  props: FrontendProp[];
  children: FrontendNode[];
  loc: FrontendSourceLocation;
}

export interface FrontendText {
  kind: "text";
  content: string;
  loc: FrontendSourceLocation;
}

export interface FrontendInterpolation {
  kind: "interpolation";
  expression: string;
  loc: FrontendSourceLocation;
}

export type FrontendProp = FrontendAttribute | FrontendDirective;

export interface FrontendAttribute {
  kind: "attribute";
  name: string;
  value: string | null;
}

export interface FrontendDirective {
  kind: "directive";
  name: string;
  argument: string | null;
  expression: string | null;
  modifiers: string[];
}

const cssModuleReferenceSource = String.raw`\$style(?:\.[A-Za-z_$][\w$]*|\[\s*(?:"[^"]+"|'[^']+')\s*\])`;

function cssModuleClass(reference: string, modules: Readonly<Record<string, string>>): string {
  const dotted = /^\$style\.([A-Za-z_$][\w$]*)$/.exec(reference);
  const bracketed = /^\$style\[\s*(["'])([^"']+)\1\s*\]$/.exec(reference);
  const name = dotted?.[1] ?? bracketed?.[2];
  if (!name) throw new Error(`Invalid CSS Module class reference ${reference}`);
  const className = modules[name];
  if (!className) throw new Error(`Unknown CSS Module class ${name}`);
  return className;
}

function rewriteCssModuleExpression(
  expression: string,
  modules: Readonly<Record<string, string>>,
): string {
  const computedKey = new RegExp(`\\[\\s*(${cssModuleReferenceSource})\\s*\\]`, "g");
  const reference = new RegExp(cssModuleReferenceSource, "g");
  return expression
    .replace(computedKey, (match) =>
      JSON.stringify(cssModuleClass(match.slice(1, -1).trim(), modules)),
    )
    .replace(reference, (match) => JSON.stringify(cssModuleClass(match, modules)));
}

export function applyCssModuleClasses(
  root: FrontendRoot,
  modules: Readonly<Record<string, string>>,
): void {
  const exactReference = new RegExp(`^${cssModuleReferenceSource}$`);

  function visit(node: FrontendNode): void {
    if (node.kind === "interpolation") {
      if (node.expression.includes("$style")) {
        throw new Error("$style is only supported in v-bind:class expressions");
      }
      return;
    }
    if (node.kind !== "element") return;

    node.props = node.props.map((prop) => {
      if (prop.kind !== "directive" || !prop.expression?.includes("$style")) return prop;
      if (prop.name !== "bind" || prop.argument !== "class") {
        throw new Error("$style is only supported in v-bind:class expressions");
      }
      const expression = prop.expression.trim();
      if (exactReference.test(expression)) {
        return {
          kind: "attribute",
          name: "class",
          value: cssModuleClass(expression, modules),
        };
      }
      if (expression.startsWith("[")) {
        throw new Error("CSS Module array class bindings are not supported yet");
      }
      const rewritten = rewriteCssModuleExpression(expression, modules);
      if (rewritten.includes("$style")) {
        throw new Error(`Unsupported CSS Module class expression ${expression}`);
      }
      return { ...prop, expression: rewritten };
    });
    for (const child of node.children) visit(child);
  }

  for (const child of root.children) visit(child);
}

function simpleExpression(
  expression: SimpleExpressionNode | undefined,
  label: string,
): string | null {
  if (!expression) return null;
  if (!expression.isStatic && expression.type === NodeTypes.SIMPLE_EXPRESSION) {
    return expression.content.trim();
  }
  if (expression.isStatic) {
    return expression.content.trim();
  }
  throw new Error(`${label} must be a simple expression in the MVP`);
}

function normalizeLocation(location: SourceLocation): FrontendSourceLocation {
  return {
    start: { ...location.start },
    end: { ...location.end },
  };
}

function locatedError(message: string, location: SourceLocation): Error {
  return new Error(`at ${location.start.line}:${location.start.column}: ${message}`);
}

function normalizeDirective(directive: DirectiveNode): FrontendDirective {
  if (
    directive.arg &&
    (directive.arg.type !== NodeTypes.SIMPLE_EXPRESSION || !directive.arg.isStatic)
  ) {
    throw locatedError(`v-${directive.name} requires a static argument in the MVP`, directive.loc);
  }
  if (directive.exp && directive.exp.type !== NodeTypes.SIMPLE_EXPRESSION) {
    throw locatedError(
      `v-${directive.name} requires a simple expression in the MVP`,
      directive.loc,
    );
  }

  return {
    kind: "directive",
    name: directive.name,
    argument: simpleExpression(directive.arg, `v-${directive.name} argument`),
    expression: simpleExpression(directive.exp, `v-${directive.name} expression`),
    modifiers: directive.modifiers.map((modifier) =>
      typeof modifier === "string" ? modifier : modifier.content,
    ),
  };
}

function normalizeElement(element: ElementNode): FrontendElement {
  return {
    kind: "element",
    tag: element.tag,
    props: element.props.map((prop) => {
      if (prop.type === NodeTypes.ATTRIBUTE) {
        return {
          kind: "attribute",
          name: prop.name,
          value: prop.value?.content ?? null,
        };
      }
      return normalizeDirective(prop);
    }),
    children: element.children
      .map(normalizeNode)
      .filter((node): node is FrontendNode => node !== null),
    loc: normalizeLocation(element.loc),
  };
}

function normalizeNode(node: TemplateChildNode): FrontendNode | null {
  switch (node.type) {
    case NodeTypes.ELEMENT:
      return normalizeElement(node);
    case NodeTypes.TEXT:
      return { kind: "text", content: node.content, loc: normalizeLocation(node.loc) };
    case NodeTypes.INTERPOLATION: {
      if (node.content.type !== NodeTypes.SIMPLE_EXPRESSION) {
        throw locatedError("compound interpolations are not supported in the MVP", node.loc);
      }
      return {
        kind: "interpolation",
        expression: node.content.content.trim(),
        loc: normalizeLocation(node.loc),
      };
    }
    case NodeTypes.COMMENT:
      return null;
    default:
      throw locatedError(`Vue template node ${node.type} is not supported in the MVP`, node.loc);
  }
}

function normalizeRoot(root: RootNode): FrontendRoot {
  return {
    children: root.children
      .map(normalizeNode)
      .filter((node): node is FrontendNode => node !== null),
  };
}

function offsetPosition(position: FrontendPosition, origin: FrontendPosition): FrontendPosition {
  return {
    line: position.line + origin.line - 1,
    column: position.line === 1 ? position.column + origin.column - 1 : position.column,
    offset: position.offset + origin.offset,
  };
}

function offsetNode(node: FrontendNode, origin: FrontendPosition): void {
  node.loc = {
    start: offsetPosition(node.loc.start, origin),
    end: offsetPosition(node.loc.end, origin),
  };
  if (node.kind === "element") {
    for (const child of node.children) offsetNode(child, origin);
  }
}

function offsetAdapterError(error: unknown, origin: FrontendPosition): unknown {
  if (!(error instanceof Error)) return error;
  const located = /^at (\d+):(\d+):\s*(.*)$/.exec(error.message);
  if (!located) return error;
  const position = offsetPosition(
    { line: Number(located[1]), column: Number(located[2]), offset: 0 },
    origin,
  );
  return new Error(`at ${position.line}:${position.column}: ${located[3]}`, { cause: error });
}

export function normalizeTemplate(
  source: string,
  origin: FrontendPosition = { line: 1, column: 1, offset: 0 },
): FrontendRoot {
  let root: FrontendRoot;
  try {
    root = normalizeRoot(baseParse(source));
  } catch (error) {
    throw offsetAdapterError(error, origin);
  }
  for (const child of root.children) offsetNode(child, origin);
  return root;
}
