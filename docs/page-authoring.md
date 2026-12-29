# 如何编写页面与逻辑

## 新增一个页面

在 `src/pages/<name>/` 下组织（参考 `src/pages/home/`）：

```
src/pages/<name>/
├── <Name>Page.tsx      # 页面组件（最外层为 <Page>）
├── logic.ts            # 页面内纯函数/常量（可单测）
├── store.ts            # 页面状态（基于 core/store/persist.ts，可选）
└── <name>.test.tsx     # 页面单元测试
```

页面示例（`src/pages/home/HomePage.tsx`，动态首页的骨架）：

```tsx
import { computed, resource, Scroll, Text, View } from "nsh";
import type { Section } from "tv-native";
import { SectionView } from "../../components";
import { t, uiLanguage } from "../../core/i18n";
import { homeCatalog, loadHomeSections } from "../../core/plugins";
import { GAP, gutterX, isTv, TabBarSpacer } from "../../components/ui";
import { nav } from "../../router";

export function HomePage() {
  const catalog = computed(() => homeCatalog(uiLanguage()));
  const home = resource(
    () => catalog(),
    (plugin, info) => (plugin ? loadHomeSections(plugin, info.signal) : Promise.resolve<Section[]>([])),
  );
  const openList = (listId: string, title: string) => {
    const plugin = catalog();
    if (plugin) nav.openCatalogList(plugin.id, listId, title);
  };
  return (
    <Scroll class="flex-1">
      <View class={`flex-1 ${GAP.section} py-4`}>
        <View class={`flex-row items-center justify-between ${gutterX()}`}>
          <Text class="text-[22px] font-bold text-foreground">{t("main.home")}</Text>
        </View>
        <Each of={home() ?? []} key={(section) => `${section.layout}:${section.id}`}>
          {(section) => <SectionView section={section()} onOpenList={openList} />}
        </Each>
      </View>
      <If when={!isTv()}>
        <TabBarSpacer />
      </If>
    </Scroll>
  );
}
```

## 新增一个组件

- 跨页面复用的业务组件放 `src/components/`，并在 `src/components/index.ts` 导出；
- 仅单个页面使用的组件放在该页面目录下（如 `src/pages/<name>/components/`）；
- 组件只从 `src/components/ui` 取基础控件，不直接使用 `nsh/base` 控件，不硬编码颜色/圆角/字号。

```tsx
// src/components/SectionCard.tsx
import { Text, View } from "nsh";
import { Card, GAP, SectionHeader } from "./ui";

export function SectionCard(props: { title: string; description?: string }) {
  return (
    <Card padded>
      <View class={GAP.compact}>
        <SectionHeader title={props.title} />
        {props.description ? <Text class="text-[13px] text-muted-foreground">{props.description}</Text> : null}
      </View>
    </Card>
  );
}
```

## 新增一个布局（设备形态）

- 布局放 `src/layouts/`，命名 `PhoneLayout` / `TabletLayout` / `DesktopLayout` / `TvLayout`；
- 布局负责根页面的骨架（Tab、侧栏、顶栏、内容区），内容区渲染 `src/pages/` 里的页面；
- 按 `src/components/ui/layout.ts` 的 `formFactor()` 选用对应布局：`App.tsx` 用 `<If when={isTv()} else={<PhoneLayout />}><TvLayout /></If>` 在手机与 TV 之间切换（条件分支要用 `<If>`/响应式表达式，组件函数体里的一次性 `if` 不会随信号变化重跑）；
- 根 Tab 状态放在 `src/core/prefs/tabs.ts`（`rootTab` / `selectRootTab`），页面之间互相跳转（如首页空态去「插件」）也用它。

## 编写要点

- **控件只从 `src/components/ui` 取**，不要直接用 `nsh/base` 控件或硬编码颜色/圆角/字号；颜色与圆角来自 `theme.json`（可被主题插件覆盖）。
- **文案用 `t()` / `tn()`**（`src/core/i18n.ts`），在渲染时调用而不是模块顶层缓存；新文案在 `locales/` 对应领域 JSON 中同时写 `en` 与 `zh`，改完运行 `node tools/locales.mjs` 校验。
- **列表用 `<Each>`、条件用 `<If>`**（nsh 内置全局组件），不要在 JSX 里直接 `.map`。
- **间距用 `GAP` / `PAD_X` / `PAD_Y` / `LAYOUT_SPACE`**，布局与形态适配从 `src/components/ui/layout.ts` 读取（`FORM`、`gutterX()`、`isTv()`、`posterColumns()` 等）。
- **导航**：通过 `src/router.ts` 的 `nav.push / pop / replace`；新增路由时在 `Route` 联合类型与布局/路由分发处登记。
- **状态**：用 `src/core/store/persist.ts` 的 `persisted(key, initial, parse)`，存储键带版本号（如 `letv.xxx.v1`），结构变更换新键、不做迁移。
- **页面必须包在 `Page` 中**（`src/components/ui/page.tsx`），并作为 `NavStack` 路由渲染的最外层；根布局使用 `bar="none"`。

## TV 端与遥控器操作

- **支持遥控器操作的是「可聚焦控件」**：所有 `Button` / `IconButton` / `Pressable` / `ListItem` / `Input` 都是原生可聚焦控件，nsh Android 端的焦点系统（`Focusable` / `KeyDispatch`，`KEYCODE_DPAD_*`）负责 D-pad 在它们之间移动、OK/Enter 触发；`ui/interaction.tsx` 已提供 10-foot 焦点环（3pt `focus-visible:ring-foreground`）和聚焦放大（`tvFocusStyle`：控制件 1.03 / 卡片 1.04）。
- **`TvLayout`（`src/layouts/TvLayout.tsx`）**：TV 形态不再使用手机那条「手指拖动的底部胶囊」`BottomBar`（它只响应触摸/拖拽，遥控器进不去），而是左侧竖排的 `Button` 导航（首页 / 插件 / 设置）+ 内容区；上/下在菜单项间移动，右进入页面内控件，OK 切换。
- **如何进入 TV 布局**：Android TV（`platform.idiom === "tv"`）自动进入；手机/平板上可在「设置 → 电视模式」切到 `开启`/`自动`/`关闭`（`src/core/prefs/tv-mode.ts`，设备本地，不随备份同步）。
- **桌面端窗口拖动**：Windows/macOS/Linux 用隐藏标题栏（`titleBar: { style: "hidden" }`），由 `src/components/DesktopTitleBar.tsx` 自绘顶部 44pt 标题栏并设置 `desktop={{ windowDrag: true }}`：按住可把窗口拖到另一块显示屏，双击最大化；系统的最小化/最大化/关闭按钮仍由 NSH 绘制在标题栏右侧，`titleBar()` 的 `left/right` 用来避让它们。不要在隐藏标题栏的桌面应用里省掉可拖拽区域，否则窗口无法移动。
- 首页卡片、列表项、插件管理里的按钮/输入框均为可聚焦控件；后续恢复详情/播放页时也应沿用 `Pressable` / `Button`，不要用裸 `View` 绑定 `onPress`。

## 运行与调试

```sh
nsh check     # cargo check + tsc
nsh build     # 打 JS bundle（会报 tsc 看不到的问题：未知类名、View 裸文本）
nsh test      # 各 crate 的 cargo test + *.test.tsx 无头测试
nsh run       # Windows 桌面开发宿主（支持热更新）
```

> 本机若 nsh 拉取 TypeScript 7 失败（SWG 证书拦 npmjs），可用已解压的编译器：`NSH_TSC=~/.local/share/nsh-ts7/package/lib/tsc nsh check`（`nsh test` 同样生效；`node tools/check-plugins.mjs` 用的是 `TV_TSC`）。

---
