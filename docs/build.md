# 构建与打包

## 环境要求

| 工具 | 版本/说明 |
|---|---|
| nsh CLI | 严格 **0.11.1**（`curl -fsSL https://nsh.dev/install.sh \| NSH_VERSION=v0.11.1 sh`，再按平台 `nsh component add <android\|ios\|web>`） |
| Rust | 由 `rust-toolchain.toml` 锁定（rustup 自动安装） |
| Node | 22+（`tools/*.mjs` 脚本；应用本身无 npm 依赖） |
| Android 构建 | Android SDK（`platforms;android-36`、`build-tools;36.0.0`、`platform-tools`、`ndk;27.1.12297006`）、JDK 17 |
| iOS 构建 | macOS + Xcode（iOS 15+，模拟器运行需 iOS simulator runtime） |
| macOS 构建 | macOS 14+ + Xcode 命令行工具 |
| Linux 构建 | Ubuntu 24.04+，`libgtk-4-dev`、`libwebkitgtk-6.0-dev`、`clang`、`libclang-dev` |
| Windows 构建 | MSVC 生成工具（VS 2022 C++）、WebView2 运行时、Inno Setup 6.6+（仅本地打安装包） |
| libclang | QuickJS bindgen 需要（Linux `libclang-dev` / macOS Xcode CLT / Windows LLVM） |
| libmpv | 仅更换/自编 LGPL `libmpv` 时需要（Android AAR 或 Windows DLL 管线） |

## 常用命令

```sh
node tools/rust-lock.mjs                # 刚 clone 或删了 .nsh/ 后：按 Cargo.lock 同步 Rust 依赖
nsh check                               # cargo check + tsc（导出 TSX 类型到 .nsh/types）
nsh build                               # 打 JS bundle
nsh test                                # 各 crate 的 cargo test + *.test.tsx 无头测试
node tools/locales.mjs                  # 校验 locales/ 中英完整性与参数一致
node tools/check-plugins.mjs            # 插件类型检查（需先跑过 nsh check）
(cd plugin-sdk && npm ci && npm test)   # 插件 SDK 测试
nsh package --target android --run      # Android 调试签名打包、安装、启动
nsh package --target ios-simulator --run# iOS 模拟器打包并启动
nsh package --target macos --run        # macOS 本地打包并启动
nsh package --target linux --run        # Linux 本地打包并启动
node tools/mpv-windows/fetch.mjs        # Windows：拉取已审计的 LGPL libmpv-2.dll
nsh run                                 # Windows：启动桌面开发宿主（支持热更新）
nsh package --target windows            # Windows：打桌面运行器与 bundle
```

## 各平台打包

| 平台 | 命令 | 产物 |
|---|---|---|
| Android | `node tools/release-android.mjs`（`--abi arm64-v8a` 指定 ABI，`--install` 覆盖安装） | `build/TV-<版本>-<abi>.apk`（arm64-v8a / armeabi-v7a / x86_64）、`update.json`、`SHA256SUMS` |
| iOS | `node tools/release-ios.mjs --simulator-only` 或 `--sign "<identity>" --profile <file>` | `build/TV-<版本>-ios-simulator.zip`；签名时 `build/TV-<版本>-ios.ipa`（未签名时 `-ios-unsigned.zip`） |
| macOS | `nsh package --target macos --out .nsh/release/macos`（可加 `--sign -` 或 `--sign "<identity>"`），再 `tar -czf` 打包 `.app` | `TV-<版本>-macos.tar.gz` |
| Linux | `nsh package --target linux --out .nsh/release/linux`（可加 `--format appimage\|deb\|rpm`） | `.tar.gz`（或 `AppImage`/`.deb`/`.rpm`） |
| Windows | `node tools/release-windows.mjs --installer`（或 `--no-installer`） | `build/TV-<版本>-windows-x86_64.zip`、`-setup.exe`、`latest.json`、`SHA256SUMS` |

说明：

- Android 需要发布密钥 `keys/tv-release.p12`（密码取 `NSH_KEYSTORE_PASSWORD` 或 `keys/tv-release.password`）与 `NSH_RUNTIME`（`tools/nsh-runtime.mjs` 生成的补丁运行时）；脚本会核对 `Cargo.lock`、重编 Java 胶水、重新生成第三方声明。
- Windows 需要 `libmpv-2.dll`（`tools/mpv-windows/fetch.mjs` 拉取并审计 LGPL）；`nsh.json` 的 `updater.publicKey` 已移除，不强制签名 `latest.json`。
- iOS 需要 macOS + Xcode；未签名时只能产出模拟器 `.app` 或未签名 `.app`（无法装真机）。
- LGPL `libmpv`：Android AAR 在 `ext/tv-player/android/mpv/`（`pack-aar.mjs` / `build.mjs`）；Windows DLL 在 `tools/mpv-windows/`（`build.mjs` / `fetch.mjs` / `audit.mjs`）。

## 本地验证说明

当前环境若未安装 `nsh` CLI，可先做静态检查：

- `node tools/locales.mjs`（文案完整性）
- 相对 import 解析检查、`src/components/ui/index.ts` 导出覆盖检查
- Rust crate 可单独 `cargo check`（`ext/*`）

`nsh check` / `nsh build` / `nsh test` 与平台打包需要在安装 nsh 0.11.1 及对应 SDK/JDK 的环境执行。

---
