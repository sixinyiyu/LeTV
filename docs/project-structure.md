# 项目结构与目录约定

## 骨架结构

```
.
├── App.tsx                     # 应用入口（nsh 约定）：挂载 <Window> + 根 NavStack + 启动遮罩
├── nsh.json                    # 应用清单：包名 com.letv.app、版本、图标、Rust 扩展、schemes/fileTypes、Android 选项
├── theme.json                  # 设计 token：light/dark 两套色板 + radius / radius-artwork
├── tsconfig.json               # 继承 .nsh/tsconfig.json，排除 plugin-sdk 与 node_modules
├── Cargo.lock                  # 应用打包所用 Rust 依赖锁文件（由 tools/rust-lock.mjs 同步到 .nsh 工作区）
├── rust-toolchain.toml         # Rust 工具链锁定
├── nsh.lock                    # nsh 组件锁
├── locales/                    # 界面文案（按领域拆分的 JSON，en + zh，`_version: 2`）
├── assets/                     # 图标（Android 自适应 / Windows）与启动图
├── src/
│   ├── router.ts               # 路由与导航：Route 类型、根导航栈、nav.push/pop/replace
│   ├── layouts/                # 布局（Layout）：各设备形态的根页面结构
│   │   ├── index.ts
│   │   ├── PhoneLayout.tsx     # 手机布局：底部 Tab（首页 / 插件 / 设置）
│   │   └── TvLayout.tsx        # TV 布局：左侧可聚焦导航栏 + 内容区（遥控器 D-pad 可操作）
│   ├── pages/                  # 业务页面（Page）：每个页面一个目录
│   │   ├── home/
│   │   │   ├── HomePage.tsx    # 首页：按所选首页资源集的 Section[] 动态渲染
│   │   │   ├── logic.ts        # 页面内纯逻辑（Section 过滤、行 key）
│   │   │   └── home.test.tsx
│   │   ├── plugins/
│   │   │   └── PluginsPage.tsx # 能力插件：首页资源集、已装能力实现与配置、插件仓库（index.json）与安装
│   │   ├── catalog/
│   │   │   └── CatalogListPage.tsx # 资源集列表页（catalog.list 分页、加载更多）
│   │   └── settings/
│   │       └── SettingsPage.tsx    # 版本信息 + 电视模式切换
│   ├── components/             # 组件（Components）
│   │   ├── ui/                 # 基础控件库 / 设计系统（页面只能从这里取控件）
│   │   │   ├── index.ts        # 统一导出入口
│   │   │   ├── layout.ts       # 形态（phone/tablet/desktop/tv）、边距、列数、宽屏判断
│   │   │   ├── spacing.ts      # 4pt 语义间距体系（SPACE/GAP/PAD/LAYOUT_SPACE）
│   │   │   ├── page.tsx        # Page / PageBody / PaneLevel / DesktopChrome
│   │   │   ├── button.tsx / surface.tsx / spinner.tsx / typography.tsx / icon.tsx
│   │   │   ├── glass.tsx       # 液态玻璃 / 毛玻璃材质
│   │   │   ├── interaction.tsx / motion.ts / pending.ts / selector.ts
│   │   │   ├── tab-layout.tsx  # 手机底部 Tab 布局与滑动胶囊
│   │   │   └── launch-cover.tsx # 启动遮罩
│   │   ├── index.ts
│   │   ├── DesktopTitleBar.tsx # 桌面端自绘标题栏（desktop={{ windowDrag: true }}，可拖动窗口到其他显示屏）
│   │   ├── SectionCard.tsx     # 业务组件（跨页面复用）
│   │   └── SectionView.tsx     # 按 Section.layout 渲染 hero/posters/backdrops/row1-row4/list/live/tiles/people/images/facts/text
│   └── core/                   # 跨模块基础设施（不依赖 pages/components/layouts）
│       ├── i18n.ts             # t() / tn() / uiLanguage()
│       ├── lib/                # 纯逻辑：async / cache / error / plugin-index.ts / plugin-source.ts
│       ├── plugins/            # 能力插件注册表与持久化：store.ts（已装插件/仓库/配置/首页资源集）+ registry.ts
│       ├── store/              # 持久化基座：persist.ts（persisted()）
│       └── prefs/              # 设备偏好：tv-mode.ts、tabs.ts（根 Tab）
├── ext/                        # Rust 原生扩展（nshm native modules）
│   ├── tv-native/             # 插件运行时（QuickJS 沙箱）、Stremio、备份、片库索引文件
│   │   └── plugins/            # 内置 JS 插件：douban / tmdb / maccms / webdav / live_m3u / curated
│   ├── tv-player/             # 统一 LGPL libmpv 播放器、媒体网关、投屏、下载、去广告
│   ├── tv-torrent/            # 内置 librqbit P2P 引擎
│   └── tv-i18n/               # Rust 侧文案
├── plugin-sdk/                 # 插件作者工具（独立 npm 包）：tvp CLI、类型定义、模板、示例
├── tools/                      # 构建/发布/审计脚本（rust-lock、locales、check-plugins、release-*、mpv-windows 等）
├── tests/                      # 跨模块无头测试（tests/app.test.tsx、tests/plugins.test.tsx）
└── src/README.md               # src 目录约定与依赖方向
```

### 目录职责速览

| 目录 | 职责 | 说明 |
|---|---|---|
| `src/router.ts` | 路由与导航 | `Route` 类型 + 根导航栈（`createNavStack`）+ `nav.push/pop/replace` |
| `src/layouts/` | **布局（Layout）** | 各设备形态（手机 / 平板 / 桌面 / TV）的**根页面结构**：Tab、侧栏、顶栏、内容区如何摆放。当前有 `PhoneLayout`（底部 Tab：首页 / 音乐 / 直播 / 设置）与 `TvLayout`（左侧可聚焦按钮导航，遥控器 D-pad 可操作）；`App.tsx` 用 `<If when={isTv()}>` 在两者间切换（`formFactor()` 跟随 `tv-mode.ts`，设置页可手动切换电视模式） |
| `src/pages/` | **业务页面（Pages）** | 每个页面一个目录（如 `pages/home/`、`pages/settings/`）：页面组件 + 页面内逻辑 + 测试。页面最外层必须是 `Page`（`NavStack` 要求） |
| `src/components/` | **组件（Components）** | 分两层：`components/ui/` 是基础控件库/设计系统（页面与业务组件只从这里取控件与布局 token）；`components/*.tsx` 是跨页面复用的业务组件（如 `SectionCard`）。页面内专用的组件可放页面目录下 |
| `src/core/` | 跨模块基础设施 | `i18n.ts`（文案）、`lib/`（纯逻辑：缓存/异步/错误/插件仓库 index 解析与下载）、`plugins/`（能力插件注册表、安装/卸载、首页资源集、配置持久化）、`store/`（持久化基座 `persisted()`）、`prefs/`（设备本地偏好） |

### 依赖方向（单向）

- `App.tsx` / `src/router.ts` / `src/layouts/**` → `src/pages/**`、`src/components/**`、`src/core/**`
- `src/pages/**` → 自身、`src/components/**`（含 `components/ui/**`）、`src/core/**`
- `src/core/**` → 不依赖 `pages`、`components`、`layouts`
- `src/components/ui/**` → 不依赖 `pages`、`layouts`、业务组件；只依赖 `src/core` 的纯函数与偏好
- `src/components/**`（业务组件）→ `src/components/ui/**`、`src/core/**`；不依赖 `pages`、`layouts`

### 其他约定

- 根目录 `App.tsx`、`nsh.json`、`theme.json`、`locales/`、`tsconfig.json` 为 nsh 约定，保持原位。
- `ext/`（Rust extensions）、`plugin-sdk/`、`tools/` 路径保持不变（构建与发布脚本引用）。
- 测试文件使用 `*.test.tsx`（`nsh test` 自动发现）：页面/组件单元测试放对应目录内，跨模块流程测试放 `tests/`。
- 页面最外层必须是 `Page`（`NavStack` 要求）。

---
