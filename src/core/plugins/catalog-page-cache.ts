// Last successful `Catalog.page()` result per catalog plugin/page/options. Kept device-local so
// opening a static collection page is instant and still works when the plugin's catalog refresh
// times out; a later successful load replaces the entry.
import type { CatalogPage, PageAction, PageBenefit, PageChip, PageSort } from "tv-native";
import { persisted } from "../store/persist";
import { parseSection } from "./home-cache";
import { homeCacheKey, type PluginInfo } from "./registry";

export const CATALOG_PAGE_CACHE_STORAGE_KEY = "letv.catalog-page-cache.v1";

export interface CatalogPageCacheEntry {
  page: CatalogPage;
  savedAt: number;
}

export type CatalogPageCacheMap = Record<string, CatalogPageCacheEntry>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function parseChips(raw: unknown): PageChip[] {
  if (!Array.isArray(raw)) return [];
  const out: PageChip[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string") continue;
    const chip: PageChip = { id: item.id, title: typeof item.title === "string" ? item.title : "" };
    const list = text(item.list);
    if (list) chip.list = list;
    if (typeof item.default === "boolean") chip.default = item.default;
    out.push(chip);
  }
  return out;
}

function parseSorts(raw: unknown): PageSort[] {
  if (!Array.isArray(raw)) return [];
  const out: PageSort[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string") continue;
    const sort: PageSort = { id: item.id, title: typeof item.title === "string" ? item.title : "" };
    if (typeof item.default === "boolean") sort.default = item.default;
    out.push(sort);
  }
  return out;
}

function parseActions(raw: unknown): PageAction[] {
  if (!Array.isArray(raw)) return [];
  const out: PageAction[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string") continue;
    const action: PageAction = { id: item.id, label: typeof item.label === "string" ? item.label : "" };
    if (typeof item.primary === "boolean") action.primary = item.primary;
    const url = text(item.url);
    if (url) action.url = url;
    const page = text(item.page);
    if (page) action.page = page;
    out.push(action);
  }
  return out;
}

function parseBenefits(raw: unknown): PageBenefit[] {
  if (!Array.isArray(raw)) return [];
  const out: PageBenefit[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.title !== "string") continue;
    const benefit: PageBenefit = { title: item.title };
    const icon = text(item.icon);
    if (icon) benefit.icon = icon;
    const description = text(item.description);
    if (description) benefit.description = description;
    out.push(benefit);
  }
  return out;
}

function parseCatalogPage(raw: unknown): CatalogPage | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || typeof raw.template !== "string" || typeof raw.title !== "string") return null;
  const countdownEnd =
    typeof raw.countdownEnd === "number" && Number.isFinite(raw.countdownEnd) ? raw.countdownEnd : null;
  return {
    id: raw.id,
    template: raw.template,
    title: raw.title,
    subtitle: text(raw.subtitle),
    description: text(raw.description),
    backdrop: text(raw.backdrop),
    poster: text(raw.poster),
    chips: parseChips(raw.chips),
    sorts: parseSorts(raw.sorts),
    countdownEnd,
    actions: parseActions(raw.actions),
    benefits: parseBenefits(raw.benefits),
    sections: Array.isArray(raw.sections)
      ? raw.sections.map(parseSection).filter((section): section is NonNullable<typeof section> => section !== null)
      : [],
    text: text(raw.text),
  };
}

function parseCache(raw: unknown): CatalogPageCacheMap | null {
  if (!isRecord(raw)) return null;
  const out: CatalogPageCacheMap = {};
  for (const [key, entry] of Object.entries(raw)) {
    if (!isRecord(entry)) continue;
    const page = parseCatalogPage(entry.page);
    if (!page) continue;
    out[key] = {
      page,
      savedAt: typeof entry.savedAt === "number" && Number.isFinite(entry.savedAt) ? entry.savedAt : 0,
    };
  }
  return out;
}

const store = persisted<CatalogPageCacheMap>(CATALOG_PAGE_CACHE_STORAGE_KEY, {}, parseCache);

function optionsKey(options: Record<string, string>): string {
  return Object.keys(options)
    .sort()
    .map((key) => `${key}=${options[key] ?? ""}`)
    .join("&");
}

/** Stable cache key for one catalog page, including its plugin config/language and chip/sort options. */
export function catalogPageCacheKey(plugin: PluginInfo, pageId: string, options: Record<string, string> = {}): string {
  return `${homeCacheKey(plugin)}|${pageId}|${optionsKey(options)}`;
}

/** The cached page for `plugin`/`pageId`/`options`, or null when none was saved. */
export function cachedCatalogPage(
  plugin: PluginInfo,
  pageId: string,
  options: Record<string, string> = {},
): CatalogPage | null {
  const entry = store.get()[catalogPageCacheKey(plugin, pageId, options)];
  return entry ? entry.page : null;
}

/** Remembers a successful `Catalog.page()` result (ignores empty/null pages). */
export function saveCatalogPage(
  plugin: PluginInfo,
  pageId: string,
  options: Record<string, string>,
  page: CatalogPage,
): void {
  const key = catalogPageCacheKey(plugin, pageId, options);
  store.update((current) => ({ ...current, [key]: { page, savedAt: Date.now() } }));
}

/** Clears every cached catalog page (for tests or the settings cache reset). */
export function clearCatalogPageCache(): void {
  if (Object.keys(store.get()).length > 0) store.set({});
}

/** Removes every cached page of one plugin (e.g. after deleting its settings or plugin). */
export function removeCatalogPageCache(pluginId: string): void {
  const prefix = `${pluginId}|`;
  store.update((current) => {
    const keys = Object.keys(current).filter((key) => key.startsWith(prefix));
    if (keys.length === 0) return current;
    const next = { ...current };
    for (const key of keys) delete next[key];
    return next;
  });
}
