# wx-vue

使用 Vue 3 生态开发原生微信小程序，由 Vite+ 驱动构建，并使用 Rust 编译模板。

wx-vue 只面向微信小程序，不尝试成为跨平台框架，也不替换 Vue 官方编译器。Vue
官方 SFC 编译器负责解析 `<script setup>`，wx-vue 将模板、样式和响应式运行时适配为
微信小程序的 WXML、WXSS、JavaScript 和 JSON。

> 当前状态：`0.1.0` 发布候选版本。源码构建、脚手架、Windows x64 原生包和本地
> tarball 安装已通过验证；npm 包尚未发布，其他五个平台二进制仍需由 CI 构建。

## 为什么做这个项目

- 使用 Vue 3 SFC、Composition API、Pinia 和 Vue 插件组织业务代码。
- 最终输出微信小程序原生文件，不在小程序中运行 WebView。
- 用 Rust 处理受约束的模板表达式和 WXML 生成。
- 保留微信生命周期、原生组件、分包、预览和上传能力。
- 通过 Vite+ 统一安装、开发、检查、测试和发布验证命令。

## 编译流程

```text
Vue SFC
  ├─ @vue/compiler-sfc ──> script/setup metadata
  ├─ Rust + napi-rs ─────> WXML template
  ├─ style compiler ─────> WXSS
  └─ wx-vue runtime ─────> reactive JavaScript + batched setData
                              │
                              └─> dist/ 原生微信小程序
```

| 包                    | 职责                                          |
| --------------------- | --------------------------------------------- |
| `create-wx-vue`       | `vp create wx-vue` 项目脚手架                 |
| `@wx-vue/vite-plugin` | SFC、页面、组件、样式和配置的 Vite+ 编译插件  |
| `@wx-vue/native`      | Rust 模板编译器及 napi-rs 平台二进制加载器    |
| `@wx-vue/runtime`     | Vue 响应式状态到小程序 `setData` 的运行时桥接 |
| `@wx-vue/wechat`      | 微信生命周期、路由、页面参数和原生 API        |

## 环境要求

- Node.js `>= 22.18.0`
- Vite+ `vp`
- Rust stable（开发编译器或本地构建原生模块时需要）
- 微信开发者工具（运行、预览和上传小程序时需要）

## 从源码运行

```powershell
vp install
vp run native:build
vp run dev
```

`vp run dev` 会持续构建。将生成的 `dist/` 目录导入微信开发者工具即可运行。

首次构建默认使用 `touristappid`。需要预览或上传时设置真实 AppID：

```powershell
$env:WX_APPID = "wx-your-app-id"
vp build
```

## 创建项目

当前 npm 包尚未发布，可以在本仓库中验证 Vite+ 本地模板：

```powershell
$frameworkRoot = (Get-Location).Path
vp create wx-vue -- my-mini-program --local-framework $frameworkRoot
```

Vite+ 会将项目创建到 monorepo 的 `packages/` 目录并自动安装依赖。也可以运行隔离的
脚手架验收，它会在临时目录中创建、安装、检查并构建一个全新项目：

```powershell
vp run scaffold:smoke
```

所有 `0.1.0` 包发布后，公开命令将是：

```powershell
vp create wx-vue -- my-mini-program
cd my-mini-program
vp run dev
```

在 npm 包实际发布前，请不要使用公开命令；Vite+ 会把 `wx-vue` 正确展开为 npm 上的
`create-wx-vue`。

## API 导入边界

标准 Vue API 始终从 `vue` 导入；微信专属能力从 `@wx-vue/wechat` 导入：

```ts
import { computed, onMounted, ref, watch } from "vue";
import { onLoad, onShow, usePageQuery, useRouter, useWx } from "@wx-vue/wechat";
```

不要从 `vue` 导入 `onLoad`、`onShow`、`onPullDownRefresh` 等微信生命周期。

## 项目约定

```text
src/
  App.vue                         小程序 App SFC
  app.ts                          Vue/Pinia 插件入口
  pages/**/index.vue              主包页面，自动发现
  pages/**/index.config.json      页面原生配置
  components/*.vue               本地 SFC 组件
  packages/<root>/pages/**/*.vue  普通分包页面
public/                           原样复制的静态文件
dist/                             微信小程序构建产物
```

最小配置：

```ts
import wxVue from "@wx-vue/vite-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [
    wxVue({
      sourceRoot: "src",
      outputRoot: "dist",
      project: {
        appid: process.env.WX_APPID ?? "touristappid",
        projectname: "my-mini-program",
      },
    }),
  ],
});
```

页面由 `src/pages/**/*.vue` 自动发现，第一个页面默认为首页。新增或删除自动发现的页面后，
需要重启 `vp run dev` 以刷新 Vite 入口图。

## 已支持能力

### Vue 与模板

- `<script setup lang="ts">`
- `ref`、`computed`、`watch`、`onMounted`
- Pinia、Vue 插件和 provide/inject
- 插值和受约束的算术、比较、逻辑、三元表达式
- `v-if` / `v-else-if` / `v-else`、`v-show`
- 带 `:key` 的 `v-for`
- `v-model`、通用 `v-bind`、动态 class/style
- 事件参数以及 `.stop` / `.capture` 修饰符

### 微信能力

- App、Page 和组件 page-lifetime 生命周期
- `onLoad`、`onShow`、`onReady`、`onHide`、`onUnload`
- 下拉刷新、触底、滚动、尺寸变化、Tab 点击
- 分享给好友、分享朋友圈、添加收藏
- `usePageQuery()`、`useApp()`、`useWx()`
- `useRouter()` 的 `push`、`replace`、`back`
- 普通分包及自动页面发现
- 常用微信原生组件和 Skyline 布局/列表标签

### 组件与样式

- 本地 SFC 组件、props、emits
- 默认插槽和命名插槽
- 递归生成 `usingComponents`
- `<style scoped>` 的微信原生样式隔离
- `<style src>`、CSS `@import`
- 相对 `url(...)` 资源内联为 Data URL
- 默认 CSS Modules 的直接、对象条件和三元 class 引用
- 可选的 Vue 官方样式预处理器（项目需安装对应依赖）

### 开发体验

- `.vue`、外部样式和页面配置的增量 watch 构建
- 编译错误保留原始文件名、行号和列号
- `public/` 静态文件原样复制
- 微信开发者工具 CLI 预览和上传封装
- 发布包版本、内容、原生加载和 tarball 安装验证

## 当前限制

- 不支持依赖 DOM、Web Component 或浏览器环境的 Vue 库。
- 模板表达式不是任意 JavaScript，只接受编译器允许的受限表达式。
- 暂不支持 scoped slots。
- 独立分包不能共享 Vue 运行时，因此会被拒绝。
- 暂不支持命名 CSS Modules、数组 class 表达式和脚本侧 `useCssModule()`。
- 新增或删除自动发现页面后必须重启开发构建。
- npm 包尚未发布；macOS、Linux 和 Windows ARM64 二进制仍需 CI 生成。

## 预览与上传

命令会先执行生产构建，并拒绝使用 `touristappid`：

```powershell
$env:WX_APPID = "wx-your-app-id"
vp run wx:preview
vp run wx:upload -- --version 0.1.0 --desc "first test build"
```

可用 `WX_DEVTOOLS_CLI` 显式指定微信开发者工具 CLI。预览二维码可以通过
`--qr-format image --qr-output preview.png` 输出为图片。

## 性能基准

```powershell
vp run benchmark
```

当前示例的共享运行时为约 `66.93 KB`，gzip 后约 `24.93 KB`。同一事件循环中的
10,000 次响应式写入会合并为一次 `setData`；分散更新的纯 JavaScript 调度开销在当前
Node 基准中约为手写原生的 `3.3x`。

这些数字只衡量 Node 服务层调度、mock `setData` 和包体，不代表真机 FPS、首屏耗时或
内存表现。完整测试环境、方法和限制见 [PERFORMANCE.md](./PERFORMANCE.md)。

## 验证

| 命令                    | 验证内容                          |
| ----------------------- | --------------------------------- |
| `vp check`              | 格式、lint 和 TypeScript          |
| `vp test --run`         | Runtime 与 Vite 插件测试          |
| `vp run native:test`    | Rust 编译器测试                   |
| `vp build`              | 示例项目生产构建                  |
| `vp run smoke:build`    | App、页面、路由、组件和响应式产物 |
| `vp run scaffold:smoke` | 全新脚手架项目的安装与构建        |
| `vp run ready`          | 日常完整门禁                      |

## 发布验证

三个 JavaScript 包发布编译后的 ESM 与 TypeScript 声明。`@wx-vue/native` 使用 napi-rs
标准结构，主包通过 `optionalDependencies` 加载六个平台包：

- Windows x64 / ARM64（MSVC）
- macOS x64 / ARM64
- Linux x64 / ARM64（glibc）

本机发布门禁：

```powershell
vp run release:build
vp run release:verify
vp run ready
```

`release:verify` 会检查统一版本、tarball 文件边界和原生包版本，然后从本地 tarball
安装一个全新项目并完成类型检查与微信生产构建。以上命令不会执行 npm 发布。

正式发布时必须先由 CI 构建全部六个平台二进制，再依次发布平台包、
`@wx-vue/native`、`@wx-vue/runtime`、`@wx-vue/wechat`、`@wx-vue/vite-plugin`，最后发布
`create-wx-vue`。

## 仓库结构

```text
packages/
  create-wx-vue/  项目生成器与模板
  native/         Rust/napi-rs 模板编译器
  runtime/        Vue 小程序运行时
  vite-plugin/    Vite+ 编译插件
  wechat/         微信专属 API
src/              功能与兼容性示例项目
benchmarks/       手写原生对照项目
scripts/          构建、发布、微信 CLI 和基准脚本
```

## License

[MIT](./LICENSE)
