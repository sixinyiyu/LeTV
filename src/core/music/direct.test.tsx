import { expect, test } from "nsh/test";
import type { MusicItem } from "tv-native";
import { directMusicMedia } from "./direct";

function track(extra: MusicItem["extra"]): MusicItem {
  return { id: "track-1", title: "Dancing Queen", artist: "ABBA", extra };
}

test("directMusicMedia returns a valid embedded URL and its headers", () => {
  const media = directMusicMedia(
    track({
      url: " https://music.example.com/dancing-queen.mp3 ",
      headers: { Referer: " https://music.example.com/ ", "": "ignored", "X-Empty": " " },
    }),
  );
  expect(media?.url).toBe("https://music.example.com/dancing-queen.mp3");
  expect(media?.headers).toEqual({ Referer: "https://music.example.com/" });
  expect(media?.expiresAt).toBe(null);
});

test("directMusicMedia ignores items without an HTTP(S) URL", () => {
  expect(directMusicMedia(track({}))).toBe(null);
  expect(directMusicMedia(track({ url: "ftp://music.example.com/a.mp3" }))).toBe(null);
  expect(directMusicMedia(track({ url: 123 }))).toBe(null);
});
