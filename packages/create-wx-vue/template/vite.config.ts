import wxVue from "@wx-vue/vite-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [
    wxVue({
      sourceRoot: "src",
      outputRoot: "dist",
      sourcemap: process.env.WX_SOURCEMAP === "true",
      project: {
        appid: process.env.WX_APPID ?? "touristappid",
        projectname: "__PROJECT_NAME__",
      },
      app: {
        window: {
          navigationBarTitleText: "Wx Vue",
          navigationBarBackgroundColor: "#ffffff",
          navigationBarTextStyle: "black",
        },
      },
    }),
  ],
  fmt: {},
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
});
