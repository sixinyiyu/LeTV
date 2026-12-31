<p align="center">
  <img src="assets/icon/windows.png" alt="LeTV" width="128">
</p>

<p align="center">
  <a href="https://github.com/sixinyiyu/LeTV/releases"><img alt="Release" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fsixinyiyu%2FLeTV%2FHEAD%2Fnsh.json&query=%24.version&label=release&prefix=v&color=03a767&style=flat-square"></a>
  <a href="https://github.com/sixinyiyu/LeTV/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/sixinyiyu/LeTV/ci.yml?branch=feature/tv&style=flat-square&label=CI"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square"></a>
  <img alt="Android 8.0+" src="https://img.shields.io/badge/Android-8.0%2B-3ddc84?style=flat-square&logo=android&logoColor=white">
  <img alt="Android TV" src="https://img.shields.io/badge/Android_TV-Leanback-0f9d58?style=flat-square&logo=android&logoColor=white">
  <img alt="Windows 10+" src="https://img.shields.io/badge/Windows-10%2B-0078d4?style=flat-square&logo=windows&logoColor=white">
  <img alt="nsh 0.12.0" src="https://img.shields.io/badge/nsh-0.12.0-5ee37e?style=flat-square">
</p>

# LeTV

基于 [Native Shell（NSH）](https://github.com/longbridge/nsh) **0.12.0**（TSX + nshm Rust，mixed 模式）的跨端媒体应用，面向 Android / Android TV / Windows，提供插件化资源集、影视源、直播源、音乐源、网页解析、主题与多平台播放能力；~~macOS / iOS 多媒体播放~~暂不支持。

## 功能概览

- **能力插件**：单个 JS 文件即可扩展资源集（`catalog`）、影视源（`source`）、直播源（`live`）、音乐源（`music`）、网页解析（`resolver`）与主题（`theme`），支持应用内安装插件仓库条目。
- **资源集与首页**：豆瓣、TMDB、苹果 CMS、Le优选等资源集；首页按 `Section[]` 动态渲染多种布局。
- **播放与媒体库**：统一播放器、详情页、剧集与线路匹配、收藏、播放历史、下载与投屏。
- **直播与音乐**：M3U / IPTV 直播源解析，音乐搜索、播放、歌词与榜单。
- **多端适配**：Android 手机 / 平板、Windows 桌面与 Android TV 布局，TV 端支持遥控器 D-pad 操作；~~macOS / iOS 多媒体播放~~暂不支持。

## 项目文档

- [项目结构与目录约定](docs/project-structure.md)
- [如何编写页面与逻辑](docs/page-authoring.md)
- [如何实现插件（能力提供者）](docs/plugin-authoring.md)
- [构建与打包](docs/build.md)
- [持续集成与发布流水线](docs/ci.md)
- [Le优选声明式资源集 JSON 格式（letv.curated/v1）](docs/curated-catalog.md)
- [src 目录约定](src/README.md)

## 快速开始

```sh
node tools/rust-lock.mjs                # 首次 clone 或删除 .nsh/ 后同步 Rust 依赖
nsh check                               # cargo check + tsc
nsh test                                # Rust 测试 + 前端无头测试
node tools/check-plugins.mjs            # 插件类型检查（需先跑过 nsh check）
(cd plugin-sdk && npm ci && npm test)   # 插件 SDK 测试
```

完整环境要求、各平台打包命令与发布说明见 [构建与打包](docs/build.md)。

## 许可证

Apache License 2.0，详见 [LICENSE](LICENSE)。
