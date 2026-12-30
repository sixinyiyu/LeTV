import { expect, test } from "nsh/test";
import { looksLikeAggregateUrl, parseSourceAggregate } from "./aggregate";
import { sha256Hex } from "./sha256";

test("sha256Hex matches known SHA-256 vectors", () => {
  expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  expect(sha256Hex("中文直播源")).toBe("3c9ec61815c48b4c3cd2729dd24e90bda550af20dbd4d5fd401e39350ac03fdd");
  expect(sha256Hex("a".repeat(1000))).toBe("41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3");
});

test("parseSourceAggregate resolves relative item URLs and rejects malformed entries", () => {
  const digest = `sha256:${sha256Hex("playlist")}`;
  const parsed = parseSourceAggregate(
    {
      desc: "聚合直播源：A / B",
      items: [
        { name: "A", url: "live/a.m3u", digest },
        { name: "B", url: "live/b.m3u", digest: "sha256:bad" },
        { name: "", url: "live/c.m3u", digest },
      ],
    },
    "https://plugins.example.com/live.json",
  );
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) return;
  expect(parsed.aggregate.items.length).toBe(1);
  expect(parsed.aggregate.items[0]).toEqual({
    name: "A",
    url: "https://plugins.example.com/live/a.m3u",
    digest,
  });
  expect(parsed.aggregate.rejected).toBe(2);
});

test("parseSourceAggregate rejects non-aggregate documents", () => {
  expect(parseSourceAggregate({ sites: [] }, "https://example.com/config.json").ok).toBe(false);
});

test("looksLikeAggregateUrl recognizes JSON endpoints with queries and rejects playlists", () => {
  expect(looksLikeAggregateUrl("https://gh-proxy.com/https://raw.githubusercontent.com/sixinyiyu/LeTV_plugins/main/live.json")).toBe(true);
  expect(looksLikeAggregateUrl("https://plugins.example.com/live.json?raw=1")).toBe(true);
  expect(looksLikeAggregateUrl("https://plugins.example.com/live.m3u")).toBe(false);
  expect(looksLikeAggregateUrl("")).toBe(false);
});
