# `@wx-vue/native`

Rust-powered Vue template lowering for wx-vue. The main package contains the napi-rs loader
and TypeScript declaration; the matching native binary is installed through a platform-specific
optional dependency.

Supported release targets:

- Windows x64 and ARM64 (MSVC)
- macOS x64 and ARM64
- Linux x64 and ARM64 (glibc)
