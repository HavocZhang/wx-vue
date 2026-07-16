# create-wx-vue

Scaffold a Vue-powered native WeChat Mini Program built with Vite+ and the wx-vue Rust
compiler.

After `create-wx-vue` and the `@wx-vue/*` packages are published:

```powershell
vp create wx-vue -- my-mini-program
cd my-mini-program
vp run dev
```

The generator also accepts `--local-framework <checkout-path>` for framework development.
That mode writes `file:` dependencies for all unpublished `@wx-vue/*` packages.

```powershell
node packages/create-wx-vue/bin/create-wx-vue.mjs work/my-mini-program `
  --local-framework .
```
