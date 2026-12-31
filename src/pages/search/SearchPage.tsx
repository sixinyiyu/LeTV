// 搜索页: keyword search on the home catalog plugin or all catalog plugins (Catalog.search),
// recent searches persisted locally, bounded results in a virtualized poster grid; selecting a result opens its detail page.
import { effect, Scroll, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import type { Media } from "tv-native";
import { VirtualPosterGrid } from "../../components/VirtualPosterGrid";
import {
  Button,
  Chip,
  Empty,
  formFactor,
  GAP,
  gutterX,
  IconButton,
  Spinner,
  TabBarSpacer,
} from "../../components/ui";
import { t, uiLanguage } from "../../core/i18n";
import { errorMessage } from "../../core/lib";
import { addSearchHistory, clearSearchHistory, recentSearches } from "../../core/library/search-history";
import { catalogPlugins, homeCatalog, searchCatalog, type PluginInfo } from "../../core/plugins";
import { rootBackOrHome } from "../../core/prefs";
import { nav } from "../../router";

type SearchScope = "home" | "global";

interface SearchState {
  items: Media[];
  hasMore: boolean;
  loading: boolean;
  error: string | null;
  loaded: boolean;
  searched: number;
  totalSources: number;
  failedSources: number;
  capped: boolean;
}

const EMPTY_STATE: SearchState = {
  items: [],
  hasMore: false,
  loading: false,
  error: null,
  loaded: false,
  searched: 0,
  totalSources: 0,
  failedSources: 0,
  capped: false,
};
const GLOBAL_SEARCH_CONCURRENCY = 6;
const GLOBAL_SEARCH_PER_SOURCE = 8;
const GLOBAL_SEARCH_MAX_RESULTS = 60;
const GLOBAL_SEARCH_TIMEOUT_MS = 6_000;
const GLOBAL_SEARCH_BUDGET_MS = 15_000;
const RESULT_ID_SEPARATOR = "\u001f";

/** A stable key used to merge the same title returned by multiple catalog plugins. */
function resultKey(media: Media): string {
  const title = (media.title ?? "").trim().toLowerCase().replace(/\s+/g, "");
  return `${media.kind ?? ""}|${title}|${media.year ?? ""}`;
}

export function SearchPage() {
  const keyword = signal("");
  const query = signal("");
  const scope = signal<SearchScope>("home");
  const pageNumber = signal(1);
  const state = signal<SearchState>({ ...EMPTY_STATE });
  let controller: AbortController | null = null;
  let generation = 0;

  async function runGlobal(text: string, request: AbortController, seq: number) {
    const language = uiLanguage();
    const home = homeCatalog(language);
    const pluginsById = new Map<string, PluginInfo>();
    if (home) pluginsById.set(home.id, home);
    for (const plugin of catalogPlugins(language)) {
      if (!pluginsById.has(plugin.id)) pluginsById.set(plugin.id, plugin);
    }
    const plugins = [...pluginsById.values()];
    if (plugins.length === 0) {
      state.update((current) => ({ ...current, loading: false, error: t("search.no_catalog"), loaded: true, items: [] }));
      return;
    }
    state.update((current) => ({ ...current, totalSources: plugins.length }));

    const items: Media[] = [];
    const seen = new Map<string, number>();
    const baseSource = new Map<string, string>();
    const primaryPlugin = new Map<string, string>();
    const contributors = new Map<string, Set<string>>();
    let cursor = 0;
    let searched = 0;
    let failed = 0;
    let capped = false;
    let lastError: string | null = null;
    const deadline = Date.now() + GLOBAL_SEARCH_BUDGET_MS;

    const merge = (plugin: PluginInfo, media: Media) => {
      if (items.length >= GLOBAL_SEARCH_MAX_RESULTS) {
        capped = true;
        return;
      }
      const key = resultKey(media);
      const existingIndex = seen.get(key);
      if (existingIndex !== undefined) {
        const sources = contributors.get(key) ?? new Set<string>();
        if (!sources.has(plugin.id)) {
          sources.add(plugin.id);
          contributors.set(key, sources);
          const preferHome = plugin.id === home?.id && primaryPlugin.get(key) !== plugin.id;
          if (preferHome) {
            primaryPlugin.set(key, plugin.id);
            baseSource.set(key, plugin.name);
          }
          const label = baseSource.get(key) ?? plugin.name;
          const existing = items[existingIndex]!;
          items[existingIndex] = {
            ...existing,
            ...(preferHome ? { id: `${plugin.id}${RESULT_ID_SEPARATOR}${media.id}` } : {}),
            badges: [sources.size > 1 ? `${label} +${sources.size - 1}` : label],
          };
        }
        return;
      }
      seen.set(key, items.length);
      baseSource.set(key, plugin.name);
      primaryPlugin.set(key, plugin.id);
      contributors.set(key, new Set([plugin.id]));
      items.push({
        ...media,
        id: `${plugin.id}${RESULT_ID_SEPARATOR}${media.id}`,
        badges: [plugin.name],
      });
    };

    const runSource = async (plugin: PluginInfo) => {
      if (seq !== generation || request.signal.aborted) return;
      const sourceRequest = new AbortController();
      const abortSource = () => sourceRequest.abort();
      request.signal.addEventListener("abort", abortSource, { once: true });
      const timer = setTimeout(() => sourceRequest.abort(), GLOBAL_SEARCH_TIMEOUT_MS);
      try {
        const result = await searchCatalog(plugin, text, 1, sourceRequest.signal);
        if (seq !== generation || request.signal.aborted) return;
        for (const media of result.items.slice(0, GLOBAL_SEARCH_PER_SOURCE)) merge(plugin, media);
      } catch (error) {
        if (seq !== generation || request.signal.aborted) return;
        failed += 1;
        lastError = errorMessage(error);
      } finally {
        clearTimeout(timer);
        request.signal.removeEventListener("abort", abortSource);
        if (seq === generation && !request.signal.aborted) {
          searched += 1;
          state.update((current) => ({
            ...current,
            items: [...items],
            searched,
            failedSources: failed,
            capped,
          }));
        }
      }
    };

    const worker = async () => {
      while (true) {
        if (seq !== generation || request.signal.aborted) return;
        if (items.length >= GLOBAL_SEARCH_MAX_RESULTS || Date.now() >= deadline) {
          capped = true;
          state.update((current) => ({ ...current, capped: true }));
          return;
        }
        const index = cursor;
        cursor += 1;
        if (index >= plugins.length) return;
        await runSource(plugins[index]!);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(GLOBAL_SEARCH_CONCURRENCY, plugins.length) }, () => worker()),
    );
    if (seq !== generation || request.signal.aborted) return;

    const timedOut = items.length === 0 && capped && searched < plugins.length && failed === 0;
    state.update((current) => ({
      ...current,
      items: [...items],
      hasMore: false,
      loading: false,
      error: items.length === 0 && failed > 0 && lastError ? lastError : timedOut ? t("search.timeout") : null,
      loaded: true,
      searched,
      failedSources: failed,
      capped,
    }));
  }

  async function run(target: number, reset: boolean) {
    const text = query().trim();
    if (!text) return;
    controller?.abort();
    const request = new AbortController();
    controller = request;
    const seq = ++generation;
    state.update((current) => ({
      ...current,
      loading: true,
      error: reset ? null : current.error,
      items: reset ? [] : current.items,
      loaded: reset ? false : current.loaded,
      hasMore: reset ? false : current.hasMore,
      searched: reset ? 0 : current.searched,
      totalSources: reset ? 0 : current.totalSources,
      failedSources: reset ? 0 : current.failedSources,
      capped: reset ? false : current.capped,
    }));
    if (scope() === "global") {
      await runGlobal(text, request, seq);
      return;
    }
    const plugin = homeCatalog(uiLanguage());
    if (!plugin) {
      state.update((current) => ({
        ...current,
        loading: false,
        error: t("search.no_catalog"),
        loaded: true,
        items: [],
        hasMore: false,
      }));
      return;
    }
    try {
      const result = await searchCatalog(plugin, text, target, request.signal);
      if (seq !== generation) return;
      pageNumber.set(target);
      state.update((current) => ({
        ...current,
        items: reset ? result.items : [...current.items, ...result.items],
        hasMore: result.hasMore,
        loading: false,
        error: null,
        loaded: true,
      }));
    } catch (error) {
      if (seq !== generation) return;
      state.update((current) => ({ ...current, loading: false, error: errorMessage(error), loaded: true }));
    }
  }

  const submit = (text?: string) => {
    const value = (text ?? keyword()).trim();
    if (!value) return;
    keyword.set(value);
    addSearchHistory(value);
    query.set(value);
    untracked(() => void run(1, true));
  };

  const clear = () => {
    keyword.set("");
    query.set("");
    state.set({ ...EMPTY_STATE });
  };

  const changeScope = (next: SearchScope) => {
    if (scope() === next) return;
    scope.set(next);
    if (query().trim()) untracked(() => void run(1, true));
  };

  const openMedia = (media: Media) => {
    const split = media.id.indexOf(RESULT_ID_SEPARATOR);
    if (split > 0) {
      nav.openDetail(media.id.slice(0, split), media.id.slice(split + 1), media.title);
      return;
    }
    const plugin = homeCatalog(uiLanguage());
    if (plugin) nav.openDetail(plugin.id, media.id, media.title);
  };

  const resultMeta = () => {
    const current = state();
    if (scope() === "home") return t("common.count", { count: current.items.length });
    if (current.capped) {
      return t("search.global_partial", {
        done: current.searched,
        total: current.totalSources,
        count: current.items.length,
      });
    }
    if (current.loading) {
      return t("search.global_progress", {
        done: current.searched,
        total: current.totalSources,
        count: current.items.length,
      });
    }
    return t("search.global_done", { total: current.totalSources, count: current.items.length });
  };

  // Abort an in-flight search when the page goes away.
  effect(() => () => {
    generation++;
    controller?.abort();
    controller = null;
  });

  const loadMore = () => {
    if (scope() === "global") return;
    if (state().loading || state().error !== null || !state().hasMore) return;
    void run(pageNumber() + 1, false);
  };

  return (
    <View class="min-h-0 flex-1 flex-col">
      <View class={`flex-col ${GAP.compact} ${gutterX()} pb-2 pt-4`}>
        <View class="flex-row items-center gap-2">
          <IconButton icon="back" label={t("common.back")} variant="ghost" onPress={() => rootBackOrHome()} />
          <Text class={`${formFactor() === "phone" ? "text-[17px] font-semibold" : "text-[27px] font-bold"} text-foreground`}>{t("search.title")}</Text>
        </View>

        <View class="flex-row items-center gap-2">
          <View class="min-w-0 flex-1">
            <Input
              value={keyword()}
              placeholder={t("search.placeholder")}
              onChange={({ value }) => keyword.set(value)}
              onSubmit={({ text }) => submit(text)}
              returnKeyType="search"
              class="w-full rounded-full bg-secondary px-4 py-3 text-[15px] text-foreground"
            />
          </View>
          <Button label={t("main.search")} icon="search" variant="primary" onPress={() => submit()} />
        </View>
        <View class="flex-row flex-wrap items-center gap-2">
          <Chip
            label={t("search.scope_home")}
            accessibilityLabel={t("search.scope_home")}
            selected={scope() === "home"}
            onPress={() => changeScope("home")}
          />
          <Chip
            label={t("search.scope_global")}
            accessibilityLabel={t("search.scope_global")}
            selected={scope() === "global"}
            onPress={() => changeScope("global")}
          />
          <If when={scope() === "home" && homeCatalog(uiLanguage())?.name}>
            {(name) => <Text class="text-[12px] text-muted-foreground line-clamp-1">{name()}</Text>}
          </If>
        </View>
      </View>

      {/* recent searches / hint */}
      <If when={query().trim() === ""}>
        <Scroll class="flex-1">
          <View class={`flex-col ${GAP.compact} ${gutterX()} py-3`}>
            <If
              when={recentSearches().length > 0}
              else={<Empty icon="search" title={t("search.empty_hint")} />}
            >
              <View class="flex-row items-center justify-between">
                <Text class="text-[15px] font-semibold text-muted-foreground">{t("search.recent")}</Text>
                <Button label={t("search.clear_recent")} size="sm" variant="ghost" onPress={clearSearchHistory} />
              </View>
              <View class="flex-row flex-wrap items-center gap-2">
                <Each of={recentSearches()} key="index">
                  {(term) => (
                    <Button label={term()} size="sm" variant="secondary" onPress={() => submit(term())} />
                  )}
                </Each>
              </View>
            </If>
          </View>
          <TabBarSpacer />
        </Scroll>
      </If>

      {/* results */}
      <If when={query().trim() !== ""}>
        <If when={state().loading && state().items.length === 0}>
          <View class="flex-1 items-center justify-center gap-3">
            <Spinner size="md" tone="muted" />
            <Text class="text-[15px] text-muted-foreground">
              {scope() === "global" && state().totalSources > 0
                ? t("search.global_progress", {
                    done: state().searched,
                    total: state().totalSources,
                    count: state().items.length,
                  })
                : t("common.loading")}
            </Text>
          </View>
        </If>

        <If when={state().error !== null && state().items.length === 0}>
          <View class="flex-1 items-center justify-center">
            <Empty icon="alert" title={t("search.failed")} description={state().error ?? undefined}>
              <Button label={t("common.retry")} variant="secondary" onPress={() => void run(1, true)} />
            </Empty>
          </View>
        </If>

        <If when={state().loaded && state().error === null && state().items.length === 0}>
          <View class="flex-1 items-center justify-center">
            <Empty icon="film" title={t("search.not_found")}>
              <Button label={t("search.clear_recent")} variant="secondary" onPress={clear} />
            </Empty>
          </View>
        </If>

        <If when={state().items.length > 0}>
          <View class={`flex-row items-center justify-between ${gutterX()} pb-1`}>
            <Text class="text-[15px] font-semibold text-muted-foreground">{t("search.results")}</Text>
            <Text class="text-[12px] text-muted-foreground">{resultMeta()}</Text>
          </View>
          <VirtualPosterGrid
            items={state().items}
            onOpen={openMedia}
            onLoadMore={loadMore}
            loading={state().loading}
            hasMore={state().hasMore}
            error={state().error}
            onRetry={() => void run(1, true)}
            showEnd={!state().hasMore && !(scope() === "global" && state().capped)}
          />
        </If>
      </If>
    </View>
  );
}
