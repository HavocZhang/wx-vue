import { describe, expect, it } from "vite-plus/test";
import { applyCssModuleClasses, normalizeTemplate } from "../src/adapter.ts";

describe("Vue template adapter", () => {
  it("normalizes Vue nodes without exposing the Vue AST to Rust", () => {
    expect(
      normalizeTemplate(
        '<view class="page"><text>{{ count }}</text><button @tap="increment">增加</button></view>',
      ),
    ).toMatchObject({
      children: [
        {
          kind: "element",
          tag: "view",
          props: [{ kind: "attribute", name: "class", value: "page" }],
          children: [
            {
              kind: "element",
              tag: "text",
              props: [],
              children: [{ kind: "interpolation", expression: "count" }],
            },
            {
              kind: "element",
              tag: "button",
              props: [
                {
                  kind: "directive",
                  name: "on",
                  argument: "tap",
                  expression: "increment",
                  modifiers: [],
                },
              ],
              children: [{ kind: "text", content: "增加" }],
            },
          ],
        },
      ],
    });
  });

  it("preserves structural and model directives for Rust", () => {
    const root = normalizeTemplate(
      '<view v-if="visible"><input v-model.trim="name" /><view v-for="(item, index) in items" :key="item.id">{{ item.title }}</view></view>',
    );

    expect(root.children[0]).toMatchObject({
      kind: "element",
      props: [{ kind: "directive", name: "if", expression: "visible" }],
      children: [
        {
          kind: "element",
          props: [
            {
              kind: "directive",
              name: "model",
              expression: "name",
              modifiers: ["trim"],
            },
          ],
        },
        {
          kind: "element",
          props: [
            {
              kind: "directive",
              name: "for",
              expression: "(item, index) in items",
            },
            {
              kind: "directive",
              name: "bind",
              argument: "key",
              expression: "item.id",
            },
          ],
          children: [{ kind: "interpolation", expression: "item.title" }],
        },
      ],
    });
  });

  it("preserves event calls and named slots", () => {
    const root = normalizeTemplate(
      '<SummaryCard @change="handle($event)"><template #footer><text>footer</text></template></SummaryCard>',
    );

    expect(root.children[0]).toMatchObject({
      kind: "element",
      tag: "SummaryCard",
      props: [
        {
          kind: "directive",
          name: "on",
          argument: "change",
          expression: "handle($event)",
        },
      ],
      children: [
        {
          kind: "element",
          tag: "template",
          props: [
            {
              kind: "directive",
              name: "slot",
              argument: "footer",
            },
          ],
        },
      ],
    });
  });

  it("preserves v-show and capture event modifiers for native codegen", () => {
    const root = normalizeTemplate(
      '<scroll-view v-show="visible" @touchstart.capture.stop="handleTouch" />',
    );

    expect(root.children[0]).toMatchObject({
      kind: "element",
      tag: "scroll-view",
      props: [
        { kind: "directive", name: "show", expression: "visible" },
        {
          kind: "directive",
          name: "on",
          argument: "touchstart",
          expression: "handleTouch",
          modifiers: ["capture", "stop"],
        },
      ],
    });
  });

  it("preserves Vue source locations for native diagnostics", () => {
    const root = normalizeTemplate("<view>\n  <div>{{ value }}</div>\n</view>");
    const child = root.children[0];

    expect(child?.loc.start).toMatchObject({ line: 1, column: 1 });
    if (child?.kind !== "element") throw new Error("Expected root element");
    expect(child.children[0]?.loc.start).toMatchObject({ line: 2, column: 3 });
  });

  it("reports adapter errors at their Vue source location", () => {
    expect(() => normalizeTemplate('<view>\n  <text :[name]="value" />\n</view>')).toThrow(
      "at 2:9: v-bind requires a static argument in the MVP",
    );
  });

  it("offsets template locations to the containing SFC", () => {
    const root = normalizeTemplate("\n  <view />\n", { line: 5, column: 11, offset: 48 });

    expect(root.children[0]?.loc.start).toMatchObject({ line: 6, column: 3, offset: 51 });
  });

  it("rewrites default CSS Module class references for native codegen", () => {
    const root = normalizeTemplate(
      `<view :class="$style.card">
        <text :class="{ [$style.active]: selected }" />
        <text :class="selected ? $style.active : ''" />
      </view>`,
    );

    applyCssModuleClasses(root, {
      card: "wxm-test-card",
      active: "wxm-test-active",
    });

    expect(root.children[0]).toMatchObject({
      props: [{ kind: "attribute", name: "class", value: "wxm-test-card" }],
      children: [
        {
          props: [
            {
              kind: "directive",
              name: "bind",
              argument: "class",
              expression: '{ "wxm-test-active": selected }',
            },
          ],
        },
        {
          props: [
            {
              kind: "directive",
              name: "bind",
              argument: "class",
              expression: "selected ? \"wxm-test-active\" : ''",
            },
          ],
        },
      ],
    });
  });

  it("reports unknown default CSS Module classes", () => {
    const root = normalizeTemplate('<view :class="$style.missing" />');
    expect(() => applyCssModuleClasses(root, { present: "wxm-test-present" })).toThrow(
      "Unknown CSS Module class missing",
    );
  });
});
