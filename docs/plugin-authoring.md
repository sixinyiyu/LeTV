# 如何实现插件（能力提供者）


TV 的插件是**单个 JavaScript 文件**（ES 模块），在 `ext/tv-native` 的 QuickJS 沙箱中执行，不需要改应用或重新打包。一个插件是一个 **Provider（能力实现包）**：它通过清单中的 `provides` 声明自己实现哪些能力（Capability），但本身不是资源集，也不是配置好的源实例。内置插件（`ext/tv-native/plugins/`：`douban.js`、`tmdb.js`、`maccms.js`、`webdav.js`、`live_m3u.js`、`curated.js`）与第三方插件遵守同一份约定。

## 先分清概念

| 概念 | 含义 | 例子 |
|---|---|---|
| 能力 Capability | 宿主定义的接口契约，通过清单的 `provides` 声明；不面向普通用户单独展示 | `catalog` 资源集、`source` 影视源、`live` 直播源、`music` 音乐源、`resolver` 网页解析、`theme` 主题 |
| 插件 Provider | 实现一个或多个能力的 JS 包；设置 → 能力插件中安装、配置和删除的是它 | `douban.js`、`maccms.js`、`live_m3u.js` |
| 资源集 ResourceSet | 宿主归一化后的内容视图，包含频道、专题、布局和资源 | 豆瓣资源集、Le优选资源集、苹果 CMS 站点资源集 |
| 源 Source | 配置好的播放匹配实例，只负责给缺少播放地址的资源补全线路，不拥有布局 | 影视源、音乐源、直播源 |

布局的归属：

- 上游接口 JSON（豆瓣、TMDB、苹果 CMS）通常**不包含布局**；`catalog` Provider 负责把原始数据映射成宿主结构，并在 `home()` / `page()` / `detail()` 中选择使用哪个布局。
- 声明式资源集（如 Le优选 `letv.curated/v1`）在 JSON 中直接声明 `hero` / `grid` / `list` 等布局，`curated` Provider 按约定转换为同样的运行时资源集。
- 一个 Provider 同时实现 `catalog` 和 `source` 时（如苹果 CMS），它的两个投影分别是“带默认布局的资源集”和“无布局的影视源”，概念上不嵌套。

```text
上游 JSON ──(catalog Provider：数据映射 + 布局选择)──▶ ResourceSet（含专题、布局、资源）
ResourceSet 中没有播放地址的资源 ──(视频/音乐/直播 Source 匹配)──▶ 播放线路
间接媒体地址 ──(resolver 解析)──▶ 最终地址
```

## 插件文件结构

```js
// ==LeTVPlugin==
// {
//   "id": "hello-catalog",
//   "name": "你好资源集",
//   "version": 1,
//   "api": 2,
//   "provides": ["catalog"],
//   "description": "最小资源集插件"
// }
// ==/LeTVPlugin==

export const catalog = {
  home() {
    return [{ id: "hot", title: "热门", layout: "posters", list: "hot" }];
  },
  list(id, page) {
    return { items: [], hasMore: false };
  },
  detail(id) {
    return null;
  },
  search(keyword, page) {
    return { items: [], hasMore: false };
  },
};
```

上面只保留最小必填清单；需要多语言、联网或配置项时，再按「清单（声明块）」的表格按需添加 `hosts`、`settings`、`fields` 等字段。

## 清单（声明块）

`// ==LeTVPlugin==` 到 `// ==/LeTVPlugin==` 之间是一个 JSON 对象的各行，每行仍以 `//` 开头。宿主直接从脚本头部静态解析清单，不需要执行插件代码；插件仓库的 `index.json` 只用于分发条目，不代替插件清单。

| 字段 | 说明 |
|---|---|
| `id` / `name` / `version` / `api` | 必填；`api` 目前为 `2`，必须与应用一致 |
| `provides` | 能力数组：`catalog`、`source`、`live`、`music`、`resolver`、`theme`，至少一个 |
| `description` | 说明 |
| `hosts` | 可访问域名数组（重定向逐跳校验；不写不能联网；`["*"]` 表示用户填写的任意地址） |
| `imageReferer` | 加载插件图片时带的 Referer |
| `settings` / `fields` | 插件级配置项数组 / 实例级配置项数组（仅 `source` / `live` / `music`） |
| `matches` | `resolver` 必填，可解析地址的域名数组 |
| `login` | 扫码登录配置项：`{ "kind": "qrcode", "field": "COOKIE" }` |
| `translations` | 多语言覆盖对象，按语言提供 `name`、`description`、`settings`、`fields`、`options` |

`settings` / `fields` 的每一项形如 `{ "name", "kind", "label", "optional", "options" }`：`kind` 取 `text` / `secret` / `url` / `bool` / `select`；`optional: true` 仅文本类可设；`select` 的 `options` 为 `[{ "value", "label" }]`。`translations` 示例：

```json
"translations": {
  "en": {
    "name": "Douban",
    "description": "...",
    "settings": { "TOKEN": "Access token" },
    "fields": { "region": "Region" },
    "options": { "region": { "cn": "China" } }
  }
}
```

## 六个能力扩展点

| 能力 | 导出对象 | 函数 | 用途 |
|---|---|---|---|
| `catalog` 资源集 | `export const catalog` | `home()` / `channels?()` / `page?(id, options?)` / `list(id, page)` / `detail(id)` / `search(keyword, page)` / `related?(id)` | 产出带布局的资源集视图：首页专题、频道、专题页、榜单、详情、搜索、相关推荐 |
| `source` 影视源 | `export const source` | `search` / `detail` / `validate?` / `resolve?` / `browse?` | 按片名匹配影视播放线路、选集、直链、片库浏览 |
| `live` 直播源 | `export const live` | `channels()` | 返回直播频道与播放流列表 |
| `music` 音乐源 | `export const music` | `search` / `getMediaSource` / `validate?` / `getAlbumInfo?` / `getArtistWorks?` / `getTopLists?` / `getTopListDetail?` / `getLyric?` | 搜索音乐、解析音乐播放地址，补充专辑、歌手、榜单与歌词 |
| `resolver` 网页解析 | `export const resolver` | `resolve` | 把网页播放页换成媒体地址与请求头 |
| `theme` 主题 | `export const theme` | `get()` | 返回 `{ appearance, colors, shape, glass }` 覆盖主题 token |

`catalog` 的布局约定：

- `home()` 返回 `Section[]`；每个 Section 通过 `layout` 指定布局（`hero` / `posters` / `backdrops` / `row1`~`row4` / `list` / `live` / `tiles` / `people` / `images` / `facts` / `text`），`list` 按需取数据。
- Provider 可以在代码中固定默认布局（豆瓣、TMDB、苹果 CMS），也可以读取声明式资源集文件中的布局（Le优选）。布局属于资源集/专题，不属于 Source。
- 宿主只渲染约定的布局枚举；未知值回退默认布局。

`source` / `live` / `music` 的实例配置通过 `fields` 声明；它们的测试连接是顶层导出的 `validate()`。`login` 用于需要扫码登录的 Provider。

## 沙箱与宿主能力

插件运行在 QuickJS 沙箱（独立线程池、每次调用全新 `AsyncContext`，模块顶层每次重跑），可用全局对象：

- `http`（`get` / `request`，受 `hosts` 限制、逐跳重定向校验、支持缓存）
- `html`（CSS 选择器解析）、`util`（编码/哈希/JSON/XML/URL/sleep）
- `crypto`（AES/DES/3DES/RSA/随机数/编码转换）
- `storage`（按插件隔离的持久化 KV，256 KB）、`cache`（带有效期内存缓存）
- `console`、`config`（冻结的配置项）、`media`（片名识别/分类/字幕配对）

**插件不画界面**：只返回数据与描述，界面由应用内置组件渲染（`catalog` 返回的资源集中，`Section.layout` 决定用哪种内置布局：`hero`/`posters`/`backdrops`/`row1`/`row2`/`row3`/`row4`/`list`/`live`/`tiles`/`people`/`images`/`facts`/`text`）。

## 插件 SDK 与调试

- `plugin-sdk/` 是独立的 npm 包（`tvp` CLI）：提供脚手架、TypeScript 打包、类型检查（`tv-plugin.d.ts`）、真沙箱测试、开发服务；模板在 `plugin-sdk/templates/`，示例在 `plugin-sdk/examples/quark/`。
- 命令行运行器：`cargo run --manifest-path ext/tv-native/Cargo.toml --features cli --bin tv-plugin -- <插件.js> <调用> [参数...]`。
- 插件类型检查：`node tools/check-plugins.mjs`（检查内置插件与示例）。
- 新增内置插件：在 `ext/tv-native/plugins/` 加 JS 文件，在 `ext/tv-native/src/application/builtins.rs` 的 `SCRIPTS` 登记，并补对应测试。
- 扩展点/宿主能力改动：`ext/tv-native/src/domain/plugin.rs`（`Capability` 与清单解析）→ `ext/tv-native/src/application/*.rs`（调用与返回值整理）→ `ext/tv-native/src/infrastructure/script/host/`（宿主能力）→ 同步 `plugin-sdk/tv-plugin.d.ts`、`tools/check-plugins.mjs`。按约定**只新增可选能力时不升 `api`**，改动既有语义才升版本。

## 在应用内安装远程插件（插件仓库）与动态首页

骨架恢复的远程/动态插件链路（无需改应用或重新打包）：

1. **插件仓库**：用户在「能力插件」页面添加仓库地址（`index.json`，目录地址会自动补 `/index.json`）。格式即 `plugin-sdk/src/commands/publish.mjs` 写出的 `INDEX_FORMAT = 2`：
   ```json
   {
     "tvPluginIndex": 2,
     "name": "仓库名",
     "description": "可选",
     "plugins": [
       { "url": "foo.js", "name": "插件名", "name:en": "Name", "description": "说明", "provides": ["catalog"] }
     ]
   }
   ```
   读取规则在 `src/core/lib/plugin-index.ts`（`INDEX_FORMAT` / `CAPABILITIES` 被 `plugin-sdk/test/{mirrors,publish}.test.mjs` 镜像校验）；`url` 相对仓库地址解析；缺少地址/名称/已知扩展点的条目跳过；格式过新/过旧/缺 name/缺 plugins 分别给出 `plugins.index.*` 提示。下载大小上限 `MAX_SIZE = 512 * 1024`（脚本）、`MAX_INDEX_SIZE = 1MB`（index）。
2. **安装/删除**：点仓库条目的「下载并添加」→ 下载脚本 → 用原生 `Plugins.manifest(source, language)` 校验并从清单读 `hosts`/`provides`/`version` → 系统确认框展示 `plugins.access` 文案（版本、能力、可访问域名）→ 确认后把脚本正文存入 `letv.plugins.v1`（`core/plugins/store.ts`，`persisted()`）。id 与内置插件/已装插件冲突时给出对应提示。删除远程插件时同时清理配置并调用 `Plugins.clearStorage(id)`。
3. **插件级配置**：`settings` 配置项（text/secret/url/select/bool）显示在插件卡片里，直接持久化到 `letv.plugin-configs.v1`；调用插件时作为 `PluginRef.config` 传入。
4. **首页资源集**：`letv.plugin-home-catalog.v1` 记录所选 `catalog` 资源集实现 id；默认 `douban`，其次第一个可用的 `catalog` 插件。必填配置未填时首页显示「需要配置」并引导到能力插件页。
5. **动态首页**：`HomePage` 用 `resource` 调 `Catalog.home(PluginRef)`（带取消票据，AbortSignal 触发 `Plugins.cancel`），拿到带布局的资源集视图 `Section[]` 后，交给 `src/components/SectionView.tsx` 按 `layout` 渲染版式：`hero` / `posters` / `backdrops` / `row1` / `row2` / `row3` / `row4` / `list` / `live` / `tiles` / `people` / `images` / `facts` / `text`；空行自动跳过。行内的「查看全部」/ 分类 tile 走 `nav.openCatalogList(...)` 打开 `CatalogListPage`，用 `Catalog.list(plugin, listId, page)` 分页并支持「加载更多」。
6. **启动更新**：已安装的远程插件在每次应用启动且本地记录加载完成后，会重新请求各自固定的订阅地址；脚本内容变化且 id 相同、且不需要新增可访问域名时自动替换安装内容，保留配置、仓库来源与地址。若新脚本声明了安装版本未授权的新域名，则记录为待确认更新，在「能力插件」卡片中展示「更新到版本 X」按钮，用户确认新的访问权限后再应用。
7. **尚未恢复**：媒体详情页（`Catalog.detail`）、搜索、影视源（`Sources.*`）、网页解析与主题插件页面不在本次范围内。

---
