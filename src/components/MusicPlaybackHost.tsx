// The single global music player. Keeping NativePlayer outside the routed pages means leaving the
// music page, opening another tab or backgrounding the app never unmounts the audio engine.
import { resource, untracked, View } from "nsh";
import type { PlayMedia } from "tv-player";
import { NativePlayer } from "./NativePlayer";
import { t, uiLanguage } from "../core/i18n";
import { listPlugins } from "../core/plugins";
import { findMusicSource, musicMediaSource, musicPluginOf } from "../core/music";
import { directMusicMedia } from "../core/music/direct";
import { musicQualityPref } from "../core/music/prefs";
import { musicEffectiveItem, musicSession } from "../core/music/session";
import {
  bindMusicPlaybackBridge,
  musicActivePlayback,
  musicCurrentItem,
  musicHandleEnd,
  musicHandleMediaAction,
  musicHandleNativeError,
  musicHandleNativeLoad,
  musicHandleNativeProgress,
  musicMuted,
  musicNativeSession,
  musicPaused,
  musicPlaybackKey,
  musicReplayNonce,
  setMusicNativeRef,
} from "../core/music/playback";

export function MusicPlaybackHost() {
  const playback = resource(musicPlaybackKey, async (key, info) => {
    const current = untracked(musicSession);
    const currentItem = untracked(musicCurrentItem);
    if (!current || !currentItem) return null;
    const effectiveItem = musicEffectiveItem(currentItem);
    const chosenQuality = untracked(musicQualityPref);
    const cached = effectiveItem.resolved;
    const usableCached =
      cached && cached.quality === chosenQuality && (!cached.expiresAt || cached.expiresAt - Date.now() > 60_000)
        ? cached
        : null;
    const direct = usableCached ? null : directMusicMedia(effectiveItem.item);
    let url = usableCached?.url ?? direct?.url ?? "";
    let headers: Record<string, string> = usableCached?.headers ?? direct?.headers ?? {};
    let expiresAt: number | null = usableCached?.expiresAt ?? direct?.expiresAt ?? null;
    if (!usableCached && !direct) {
      const plugins = listPlugins(uiLanguage());
      const source = findMusicSource(effectiveItem.sourceId);
      const plugin =
        plugins.find((entry) => entry.id === effectiveItem.pluginId) ??
        (source ? musicPluginOf(source, uiLanguage()) : null);
      if (!plugin) throw new Error(t("music.plugin_missing"));
      const config: Record<string, string> = source?.config ?? {};
      const resolved = await musicMediaSource(plugin, config, effectiveItem.item, chosenQuality, info.signal);
      url = resolved.url;
      headers = resolved.headers ?? {};
      expiresAt = resolved.expiresAt ?? null;
    }
    const fallbackIndex = currentItem.fallbacks?.length ? currentItem.fallbackIndex ?? 0 : -1;
    const media: PlayMedia = {
      url,
      headers,
      key: `${effectiveItem.sourceId}:${effectiveItem.item.id}:${fallbackIndex}:${chosenQuality}:${untracked(musicReplayNonce)}`,
      connections: 1,
      // MusicPage re-resolves the URL on retry; the player has no expiry/renewal callback here, so
      // keep music on the plain HTTP path instead of the native renewal/transfer path.
      renewable: false,
      expiresAt,
      subtitles: [],
      live: false,
    };
    return { key, media, item: currentItem, session: current };
  });

  bindMusicPlaybackBridge({ entry: playback, error: () => playback.error() });

  return (
    <If when={musicSession() !== null}>
      <View class="absolute bottom-0 left-0" style={{ width: 2, height: 2, pointerEvents: "none" }}>
        <NativePlayer
          testID="music-player-native"
          ref={(node) => {
            setMusicNativeRef(node);
          }}
          media={musicActivePlayback()?.media}
          paused={musicPaused()}
          muted={musicMuted()}
          resizeMode="fit"
          session={musicNativeSession()}
          onLoad={musicHandleNativeLoad}
          onProgress={({ currentTime, duration }) => musicHandleNativeProgress(currentTime, duration)}
          onEnd={musicHandleEnd}
          onError={({ message, code }) => musicHandleNativeError(message, code)}
          onMedia={musicHandleMediaAction}
          class="flex-1"
        />
      </View>
    </If>
  );
}
