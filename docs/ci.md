# 持续集成与发布流水线

仓库包含两份 GitHub Actions 工作流（`.github/workflows/`）：

| 工作流 | 触发 | 内容 |
|---|---|---|
| `ci.yml`（CI） | `push` 到 `feature/tv`、`pull_request`、`workflow_dispatch` | `rust`：`cargo fmt --check`、`cargo clippy --all-targets -- -D warnings`（4 个 `ext/*` crate）、`tv-i18n`/`tv-torrent` 测试；`app`：`tools/locales.mjs`、`nsh check`、`nsh build`、`nsh test`、`tools/rust-lock.mjs --check`、`tools/check-plugins.mjs`；`sdk`：构建 `tv-plugin`、`npm ci`、Node/Bun 两套 SDK 测试 |
| `release.yml`（Release） | `push` tag `v*` 或 `workflow_dispatch` | 并行构建 Android（按 ABI 分别上传 `android-arm64-v8a` / `android-armeabi-v7a` / `android-x86_64` 三个 artifact，另有 `android-metadata` 存放 `update.json` 与 `SHA256SUMS`）、`ios`（模拟器 zip，配置签名 secret 时出 `.ipa`）、`macos`（`.app` tar.gz）、`linux`（`.tar.gz`）、`windows`（便携 zip + Inno Setup 安装包 + `latest.json`）；Windows 产物拆成 `windows-portable` 与 `windows-installer` 两个 artifact（见下文「如何触发」）；打 tag 时由 `draft` 任务汇总产物与合并 `SHA256SUMS` 并创建草稿 Release |

## 如何触发

**自动触发**：

- `ci.yml`：push 到 `feature/tv`、任意 PR；也可在 Actions 页面手动 Run workflow。
- `release.yml`：push 形如 `v1.3.0` 的 tag（需与 `nsh.json` 的 `version` 一致，且 `build` 大于上一个 tag），会构建全部 5 个平台并创建草稿 Release：

  ```sh
  git tag v1.3.0
  git push origin v1.3.0
  ```

**手动触发（可按平台选择）**：仓库 Actions → Release → Run workflow：

- `platforms`：要构建的平台，逗号分隔，**默认 `windows,android`**（只构建 Windows + Android）；可填任意组合：
  - 只构建 Windows：填 `windows`
  - 只构建 Android：填 `android`
  - 只构建 Linux：填 `linux`
  - 全部 5 个平台：填 `all`（等同 `android,ios,macos,linux,windows`）
- `mpv_windows_url`：可选，仅 Windows 构建用。Windows 打包需要 LGPL 的 `libmpv-2.dll`，默认由 `tools/mpv-windows/fetch.mjs` 从本仓库的 `mpv-windows` prerelease 下载 `tv-libmpv-windows-x86_64.zip`；如果默认下载源不可用或想固定版本，可填一个 HTTPS 地址（`.zip`，内含 `libmpv-2.dll`；或直接是裸 `.dll`），脚本会下载并做 PE/LGPL 审计。留空走默认。
- 手动触发的产物在各平台对应的 artifact 里，**不会创建 GitHub Release**；`draft` 任务只在 push tag 时运行：
  - `android-arm64-v8a` / `android-armeabi-v7a` / `android-x86_64`：每个 artifact 只包含对应 ABI 的一个 APK；`android-metadata`：`update.json`、`SHA256SUMS`；
  - `ios` / `macos` / `linux`：对应平台的全部产物；
  - `windows-portable`：`TV-<版本>-windows-x86_64.zip`（约 44.5 MB）、`latest.json`、`SHA256SUMS`（以及存在时的签名/说明）；
  - `windows-installer`：`TV-<版本>-windows-x86_64-setup.exe`（约 32.5 MB）。
  - 两个 Windows 包不再打进同一个 artifact：它们本身已是压缩包，合并上传会得到一个约 76 MB 的混合 zip，按需单独下载即可。

也可以不用网页触发：

```sh
# gh CLI
gh workflow run release.yml --ref feature/tv -f platforms=windows

# GitHub API
curl -X POST \
  -H "Authorization: Bearer <GITHUB_TOKEN>" \
  -H "Accept: application/vnd.github+json" \
  https://api.github.com/repos/sixinyiyu/LeTV/actions/workflows/release.yml/dispatches \
  -d '{"ref":"feature/tv","inputs":{"platforms":"windows"}}'
```

签名相关配置（在仓库 Settings → Environments → `release` 中设置）：

- `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`（Android 签名必需：push tag 时缺失会直接失败；手动 dispatch 缺失会退化为 debug 签名 APK 并打印 warning）
- `IOS_SIGN_IDENTITY`、`IOS_PROVISIONING_PROFILE_BASE64`（iOS 真机 `.ipa`，未配置则只出模拟器包）
- `MACOS_SIGN_IDENTITY`（macOS 签名，未配置时用 ad-hoc 签名 `--sign -`）
- `NSH_UPDATER_KEY`（Windows `latest.json.sig`，当前 `nsh.json` 未配置 `updater.publicKey`，可不设）

注意：`tools/release-*.mjs`、`tools/licenses.mjs`、`tools/nsh-runtime.mjs` 中硬编码了 `ext/tv-player/...` 等路径与 crate 名，接入或调整流水线时保持 `ext/` 路径不变，或同步修改这些脚本。

---
