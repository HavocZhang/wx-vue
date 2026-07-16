# Wx Vue Mini Program

This project uses Vue single-file components, Vite+, and a Rust-backed compiler to emit a
native WeChat Mini Program.

```powershell
vp install
vp run build
vp run dev
```

Open `dist/` in WeChat Developer Tools. Set a real AppID before previewing or uploading:

```powershell
$env:WX_APPID = "wx-your-app-id"
vp run build
```

Import standard reactivity and component lifecycle APIs from `vue`. Import WeChat page/app
lifecycles, routing, and native APIs from `@wx-vue/wechat`.
