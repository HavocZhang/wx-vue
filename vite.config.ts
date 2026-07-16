import { defineConfig } from "vite-plus";
import wxVue from "@wx-vue/vite-plugin";

export default defineConfig({
  create: {
    templates: [
      {
        name: "wx-vue",
        description: "Create a Vue-powered native WeChat Mini Program",
        template: "./packages/create-wx-vue",
      },
    ],
  },
  plugins: [
    wxVue({
      sourceRoot: "src",
      outputRoot: "dist",
      publicDir: "public",
      sourcemap: process.env.WX_SOURCEMAP === "true",
      project: {
        appid: process.env.WX_APPID ?? "touristappid",
        projectname: "wx-vue-example",
      },
      app: {
        subPackages: [{ root: "packages/demo", name: "demo" }],
        window: {
          navigationBarTitleText: "Wx Vue",
          navigationBarBackgroundColor: "#ffffff",
          navigationBarTextStyle: "black",
        },
      },
    }),
  ],
  fmt: {
    ignorePatterns: ["packages/native/index.js", "packages/native/index.d.ts"],
  },
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    cache: true,
  },
});
