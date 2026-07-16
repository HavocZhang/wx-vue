# `@wx-vue/vite-plugin`

Vite+ plugin that compiles Vue single-file components into native WeChat Mini Program WXML,
WXSS, JavaScript, and JSON files. Template lowering is handled by `@wx-vue/native`.

```ts
import wxVue from "@wx-vue/vite-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({ plugins: [wxVue()] });
```
