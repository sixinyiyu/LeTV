// Aggregate source files (`live.json` / `music.json` / `tvbox.json`): a list of named source
// files with their SHA-256 digests. URLs are resolved against the aggregate address so mirrors
// (e.g. gh-proxy) keep working, and every item's content is verified before importing.
import { errorMessage } from "./error";
import { MAX_INDEX_SIZE, fetchLimitedText } from "./plugin-source";
import { sha256Hex } from "./sha256";

/** Largest aggregate index file accepted. */
export const MAX_AGGREGATE_SIZE = MAX_INDEX_SIZE;
/** Largest individual live playlist accepted while verifying an aggregate item. */
export const MAX_AGGREGATE_LIVE_BYTES = 8 * 1024 * 1024;
/** Largest individual TVBox config accepted while verifying an aggregate item. */
export const MAX_AGGREGATE_TVBOX_BYTES = 4 * 1024 * 1024;
/** Largest individual music plugin accepted while verifying an aggregate item. */
export const MAX_AGGREGATE_MUSIC_BYTES = 512 * 1024;

export interface SourceAggregateItem {
  name: string;
  url: string;
  digest: string;
}

export interface SourceAggregate {
  desc: string;
  items: SourceAggregateItem[];
  /** Entries that were malformed and therefore skipped while parsing. */
  rejected: number;
}

export type SourceAggregateResult =
  | { ok: true; aggregate: SourceAggregate }
  | { ok: false; error: "not_aggregate" };

const SHA256_DIGEST = /^sha256:[0-9a-f]{64}$/;

function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Whether `raw` has the aggregate envelope (`desc` string + `items` array). */
export function isSourceAggregate(raw: unknown): raw is Record<string, unknown> {
  const root = recordOf(raw);
  return root !== null && typeof root.desc === "string" && Array.isArray(root.items);
}

/** Whether an address looks like an aggregate JSON document (used to route the regular live/music forms). */
export function looksLikeAggregateUrl(url: string): boolean {
  const value = url.trim();
  if (!value) return false;
  try {
    return new URL(value).pathname.toLowerCase().endsWith(".json");
  } catch {
    return /\.json(?:[?#]|$)/i.test(value);
  }
}

function resolveItemUrl(baseUrl: string, rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const resolved = new URL(rawUrl, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

/**
 * Validates an aggregate envelope and resolves item addresses against `aggregateUrl`.
 * Malformed entries are skipped and counted in `rejected`; the rest remain importable.
 */
export function parseSourceAggregate(raw: unknown, aggregateUrl: string): SourceAggregateResult {
  if (!isSourceAggregate(raw)) return { ok: false, error: "not_aggregate" };
  const root = raw;
  const desc = textOf(root.desc);
  const items: SourceAggregateItem[] = [];
  let rejected = 0;
  for (const value of root.items as unknown[]) {
    const item = recordOf(value);
    if (!item) {
      rejected += 1;
      continue;
    }
    const name = textOf(item.name);
    const url = resolveItemUrl(aggregateUrl, textOf(item.url));
    const digest = textOf(item.digest).toLowerCase();
    if (!name || !url || !SHA256_DIGEST.test(digest)) {
      rejected += 1;
      continue;
    }
    items.push({ name, url, digest });
  }
  return { ok: true, aggregate: { desc, items, rejected } };
}

/** Fetches and parses an aggregate JSON document. */
export async function fetchAggregateDocument(url: string, signal?: AbortSignal): Promise<unknown> {
  let responseText: string;
  try {
    responseText = await fetchLimitedText(url, MAX_AGGREGATE_SIZE, signal);
  } catch (error) {
    throw new Error(errorMessage(error));
  }
  try {
    return JSON.parse(responseText) as unknown;
  } catch {
    throw new Error("invalid aggregate JSON");
  }
}

/** Fetches and parses an aggregate document, failing when it is not an aggregate. */
export async function fetchSourceAggregate(url: string, signal?: AbortSignal): Promise<SourceAggregate> {
  const parsed = parseSourceAggregate(await fetchAggregateDocument(url, signal), url);
  if (!parsed.ok) throw new Error("invalid aggregate");
  return parsed.aggregate;
}

/** Downloads an aggregate item and verifies its declared SHA-256 digest. */
export async function fetchVerifiedAggregateItem(
  item: SourceAggregateItem,
  limit: number,
  signal?: AbortSignal,
): Promise<string> {
  const text = await fetchLimitedText(item.url, limit, signal);
  const digest = `sha256:${sha256Hex(text)}`;
  if (digest !== item.digest) {
    throw new Error(`digest mismatch for ${item.name}`);
  }
  return text;
}
