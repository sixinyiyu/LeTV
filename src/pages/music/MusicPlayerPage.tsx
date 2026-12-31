// 音频播放页: native audio playback with an ambient cover backdrop, synced/word-level lyrics,
// an immersive full-screen lyric stage, playback modes, quality selection and a queue drawer.
import { computed, effect, List, resource, signal, Text, untracked, View, type KeyEvent } from "nsh";
import { Slider } from "nsh/base";
import { AppImage } from "../../components/AppImage";
import {
  Button,
  Empty,
  gutterX,
  IconButton,
  type IconName,
  Page,
  Pressable,
  Spinner,
  wideLayout,
} from "../../components/ui";
import { t, uiLanguage } from "../../core/i18n";
import {
  fetchLrclibLyrics,
  findMusicSource,
  musicPluginOf,
  musicPlaybackModePref,
  musicPlayerThemePref,
  musicQualityPref,
  onlineLyricsPref,
  parseLyrics,
  resolveMusicLyrics,
  setMusicPlayerThemePref,
  type MusicPlaybackMode,
  type MusicPlayerTheme,
  type MusicQuality,
} from "../../core/music";
import { directMusicMedia } from "../../core/music/direct";
import { musicSession, type MusicPlayItem } from "../../core/music/session";
import {
  musicCanNext as canNext,
  musicCanPrev as canPrev,
  musicControlsDisabled as controlsDisabled,
  musicCurrentItem,
  musicCurrentTime as currentTime,
  musicCycleMode,
  musicCycleQuality,
  musicDuration as duration,
  musicFallbackBusy as fallbackBusy,
  musicLoaded,
  musicNext,
  musicPaused as paused,
  musicPlaybackError as playbackError,
  musicPlaybackLoading as playbackLoading,
  musicPrevious,
  musicRetry,
  musicSeekDisabled as seekDisabled,
  musicSwitchTo,
  musicSeekTo,
  musicTogglePlay,
} from "../../core/music/playback";
import { listPlugins } from "../../core/plugins";
import { nav } from "../../router";
import { ImmersiveLyrics, MusicLyricsPanel } from "./MusicLyrics";

const CONTROLS_HIDE_DELAY_MS = 3000;

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function qualityLabel(quality: MusicQuality): string {
  switch (quality) {
    case "low":
      return t("music.quality_low");
    case "high":
      return t("music.quality_high");
    case "super":
      return t("music.quality_super");
    default:
      return t("music.quality_standard");
  }
}

function modeLabel(mode: MusicPlaybackMode): string {
  switch (mode) {
    case "repeat-one":
      return t("music.mode_repeat_one");
    case "shuffle":
      return t("music.mode_shuffle");
    default:
      return t("music.mode_sequential");
  }
}

function modeIcon(mode: MusicPlaybackMode): IconName {
  if (mode === "repeat-one") return "repeat-one";
  if (mode === "shuffle") return "shuffle";
  return "repeat";
}

function themeLabel(theme: MusicPlayerTheme): string {
  switch (theme) {
    case "dark":
      return t("music.theme_dark");
    case "light":
      return t("music.theme_light");
    default:
      return t("music.theme_ambient");
  }
}

function nextTheme(theme: MusicPlayerTheme): MusicPlayerTheme {
  if (theme === "ambient") return "dark";
  if (theme === "dark") return "light";
  return "ambient";
}

function Artwork(props: { src: string | null; large?: boolean; light?: boolean }) {
  return (
    <View
      class={`${props.large ? "size-[260px]" : "size-[168px]"} items-center justify-center overflow-hidden rounded-2xl ${
        props.light ? "bg-secondary" : "bg-scrim-foreground/10"
      }`}
    >
      <If
        when={props.src}
        else={
          <Text class={`text-[64px] ${props.light ? "text-muted-foreground" : "text-scrim-foreground/25"}`}>♪</Text>
        }
      >
        {(src) => (
          <AppImage
            src={src()}
            class="size-full rounded-2xl"
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        )}
      </If>
    </View>
  );
}

function TrackMeta(props: { title: string; artist: string; album: string; large?: boolean; light?: boolean }) {
  return (
    <View class="w-full flex-col items-center gap-1 px-2">
      <Text
        class={`${props.large ? "text-[28px]" : "text-[21px]"} font-bold ${
          props.light ? "text-foreground" : "text-scrim-foreground"
        } text-center line-clamp-2`}
      >
        {props.title}
      </Text>
      <If when={props.artist}>
        {(artist) => (
          <Text
            class={`${props.large ? "text-[16px]" : "text-[14px]"} ${
              props.light ? "text-muted-foreground" : "text-scrim-foreground/65"
            } text-center line-clamp-1`}
          >
            {artist()}
          </Text>
        )}
      </If>
      <If when={props.album}>
        {(album) => (
          <Text
            class={`text-[12px] ${
              props.light ? "text-muted-foreground" : "text-scrim-foreground/40"
            } text-center line-clamp-1`}
          >
            {album()}
          </Text>
        )}
      </If>
    </View>
  );
}

function ProgressBar(props: {
  time: number;
  duration: number;
  disabled?: boolean;
  onSeek: (seconds: number) => void;
  light?: boolean;
}) {
  const max = () => (props.duration > 0 ? props.duration : 1);
  const value = () => Math.min(props.time, max());
  return (
    <View class="w-full flex-col gap-1">
      <Slider
        value={value()}
        min={0}
        max={max()}
        step={1}
        disabled={props.disabled || props.duration <= 0}
        onChangeEnd={({ value: next }) => {
          if (typeof next === "number") props.onSeek(next);
        }}
        accessibilityLabel={t("music.progress")}
        trackClass="h-6 justify-center"
        indicatorClass={`h-1.5 rounded-full ${props.light ? "bg-foreground/15" : "bg-scrim-foreground/25"}`}
        rangeClass="rounded-full bg-primary"
        thumbClass={`size-4 rounded-full ${props.light ? "bg-foreground" : "bg-scrim-foreground"}`}
        class="w-full"
      />
      <View class="flex-row items-center justify-between">
        <Text
          class={`text-[12px] ${props.light ? "text-muted-foreground" : "text-scrim-foreground/55"}`}
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {formatTime(props.time)}
        </Text>
        <Text
          class={`text-[12px] ${props.light ? "text-muted-foreground" : "text-scrim-foreground/55"}`}
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {formatTime(props.duration)}
        </Text>
      </View>
    </View>
  );
}

function Transport(props: {
  paused: boolean;
  canPrev: boolean;
  canNext: boolean;
  canSeek: boolean;
  disabled: boolean;
  compact: boolean;
  onPrev: () => void;
  onNext: () => void;
  onToggle: () => void;
  onSeekBy: (seconds: number) => void;
  light?: boolean;
}) {
  return (
    <View class="flex-row items-center justify-center gap-2">
      <IconButton
        icon="skip-back"
        label={t("music.previous")}
        variant={props.light ? "secondary" : "scrim"}
        size={props.compact ? "sm" : "md"}
        disabled={props.disabled || !props.canPrev}
        onPress={props.onPrev}
      />
      <Button
        label={t("music.back_10")}
        size="sm"
        variant="secondary"
        disabled={props.disabled || !props.canSeek}
        onPress={() => props.onSeekBy(-10)}
      />
      <IconButton
        icon={props.paused ? "play" : "pause"}
        label={props.paused ? t("music.play") : t("music.pause")}
        variant="glass"
        size={props.compact ? "md" : "lg"}
        tone="on-primary"
        disabled={props.disabled}
        class="bg-primary hover:bg-primary/90 active:bg-primary/80"
        onPress={props.onToggle}
      />
      <Button
        label={t("music.forward_10")}
        size="sm"
        variant="secondary"
        disabled={props.disabled || !props.canSeek}
        onPress={() => props.onSeekBy(10)}
      />
      <IconButton
        icon="skip-forward"
        label={t("music.next")}
        variant={props.light ? "secondary" : "scrim"}
        size={props.compact ? "sm" : "md"}
        disabled={props.disabled || !props.canNext}
        onPress={props.onNext}
      />
    </View>
  );
}

export function MusicPlayerPage() {
  const session = () => musicSession();
  const item = (): MusicPlayItem | null => musicCurrentItem();
  const wide = () => wideLayout();
  const quality = () => musicQualityPref();
  const mode = () => musicPlaybackModePref();
  const theme = () => musicPlayerThemePref();
  const ambient = () => theme() === "ambient";
  const light = () => theme() === "light";
  const onlineLyrics = () => onlineLyricsPref();

  const immersive = signal(false);
  const showQueue = signal(false);
  const controlsVisible = signal(true);
  let controlsTimer: ReturnType<typeof setTimeout> | null = null;

  const lyricsKey = () => {
    const current = session();
    const currentItem = item();
    return current && currentItem
      ? `${currentItem.sourceId}:${currentItem.item.id}:${onlineLyrics() ? 1 : 0}`
      : null;
  };
  const lyrics = resource(lyricsKey, async (key, info) => {
    const currentItem = untracked(item);
    if (!currentItem) return null;
    if (directMusicMedia(currentItem.item)) {
      const resolved = untracked(onlineLyrics)
        ? await fetchLrclibLyrics(currentItem.item, info.signal).catch(() => null)
        : null;
      return { key, resolved };
    }
    const plugins = listPlugins(uiLanguage());
    const source = findMusicSource(currentItem.sourceId);
    const plugin =
      plugins.find((entry) => entry.id === currentItem.pluginId) ??
      (source ? musicPluginOf(source, uiLanguage()) : null);
    if (!plugin) return { key, resolved: null };
    const config: Record<string, string> = source?.config ?? {};
    const resolved = await resolveMusicLyrics(plugin, config, currentItem.item, untracked(onlineLyrics), info.signal);
    return { key, resolved };
  });
  const activeLyrics = computed(() => {
    const entry = lyrics();
    const key = lyricsKey();
    return entry && key !== null && entry.key === key ? entry.resolved : null;
  });

  const parsedLyrics = computed(() => {
    const resolved = activeLyrics();
    if (!resolved) return null;
    return parseLyrics(resolved.rawLrc, resolved.translation, resolved.wordSync);
  });
  const hasSyncedLyrics = () => {
    const parsed = parsedLyrics();
    return Boolean(parsed && parsed.synced && parsed.lines.length > 0);
  };
  /** Controls stay pinned while the music is not actively playing or the user is interacting with a panel. */
  const controlsPinned = () =>
    !session() || !musicLoaded() || paused() || fallbackBusy() || playbackLoading() || playbackError() !== null || showQueue();
  const controlsShown = () => controlsVisible() || controlsPinned();
  const clearControlsTimer = () => {
    if (controlsTimer !== null) {
      clearTimeout(controlsTimer);
      controlsTimer = null;
    }
  };
  const scheduleControlsHide = () => {
    clearControlsTimer();
    if (controlsPinned()) return;
    controlsTimer = setTimeout(() => {
      controlsTimer = null;
      if (!controlsPinned()) controlsVisible.set(false);
    }, CONTROLS_HIDE_DELAY_MS);
  };
  const showControls = () => {
    if (!controlsVisible()) controlsVisible.set(true);
    scheduleControlsHide();
  };
  const toggleControls = () => {
    if (controlsPinned()) return;
    if (controlsShown()) {
      clearControlsTimer();
      controlsVisible.set(false);
    } else {
      showControls();
    }
  };
  const handleKeyDown = (e: KeyEvent) => {
    // TV remotes usually have a menu key (Android KEYCODE_MENU arrives as
    // ContextMenu): use it to toggle the controls instead of only revealing them.
    if (e.key === "ContextMenu" || e.key === "Menu") {
      toggleControls();
      return;
    }
    showControls();
  };
  effect(() => {
    // Re-arm or cancel auto-hide when playback state changes (pause, loading, error, queue, track).
    controlsPinned();
    scheduleControlsHide();
    return clearControlsTimer;
  });

  const next = () => {
    showControls();
    musicNext();
  };
  const previous = () => {
    showControls();
    musicPrevious();
  };
  const seekTo = (value: number) => {
    showControls();
    musicSeekTo(value);
  };
  const seekBy = (offset: number) => seekTo(currentTime() + offset);
  const togglePlay = () => {
    showControls();
    musicTogglePlay();
  };
  const cycleQuality = () => {
    showControls();
    musicCycleQuality();
  };
  const cycleMode = () => {
    showControls();
    musicCycleMode();
  };
  const cycleTheme = () => {
    showControls();
    setMusicPlayerThemePref(nextTheme(theme()));
  };

  const title = () => item()?.item.title ?? session()?.title ?? "";
  const artist = () => item()?.item.artist ?? "";
  const album = () => item()?.item.album ?? "";
  const artwork = () => item()?.item.artwork ?? null;

  return (
    <Page
      title={title()}
      bar="none"
      popOnBack={!immersive() && !showQueue()}
      onBackPress={() => {
        if (showQueue()) {
          showQueue.set(false);
          return;
        }
        if (immersive()) {
          immersive.set(false);
          return;
        }
      }}
    >
      <View
        testID="music-player"
        class={`flex-1 flex-col overflow-hidden ${light() ? "bg-background" : "bg-player"}`}
        onMouseEnter={() => showControls()}
        onMouseMove={() => showControls()}
        onKeyDown={handleKeyDown}
      >
        <Pressable
          accessibilityLabel={t("music.toggle_controls")}
          class="flex-1 flex-col"
          onPress={toggleControls}
        >
        {/* Ambient theme: a full-bleed blurred cover gives each track its own color. */}
        <If when={ambient() ? artwork() : null}>
          {(src) => (
            <View class="absolute inset-0 overflow-hidden" style={{ pointerEvents: "none" }}>
              <AppImage
                src={src()}
                class="absolute inset-0"
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  filter: immersive() ? "blur(72px) saturate(1.35) brightness(0.62)" : "blur(56px) saturate(1.3) brightness(0.7)",
                  opacity: immersive() ? 0.62 : 0.42,
                }}
              />
            </View>
          )}
        </If>
        <If when={ambient()}>
          <>
            <View
              class="absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(180deg, rgba(0,0,0,0.52) 0%, rgba(0,0,0,0.26) 40%, rgba(0,0,0,0.88) 100%)",
                pointerEvents: "none",
              }}
            />
            <View
              class="absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(90deg, rgba(0,0,0,0.5) 0%, rgba(0,0,0,0.06) 55%, rgba(0,0,0,0.42) 100%)",
                pointerEvents: "none",
              }}
            />
          </>
        </If>

        <If when={!session()}>
          <View class="flex-1 items-center justify-center">
            <Empty icon="mic" title={t("music.empty")}>
              <Button label={t("common.back")} variant="secondary" onPress={() => nav.pop()} />
            </Empty>
          </View>
        </If>

        <If when={session() !== null}>
          {() => (
            <>
              <If when={controlsShown()}>
                <View
                  class={`flex-row items-center justify-between gap-3 ${gutterX()} ${wide() ? "pt-5 pb-2" : "pt-4 pb-1"}`}
                >
                  <View class="min-w-0 flex-1 flex-row items-center gap-2">
                    <IconButton
                      icon={immersive() ? "fullscreen-exit" : "back"}
                      label={immersive() ? t("music.exit_fullscreen") : t("common.back")}
                      variant={light() ? "secondary" : "scrim"}
                      size={wide() ? "md" : "sm"}
                      onPress={() => {
                        if (immersive()) immersive.set(false);
                        else nav.pop();
                      }}
                    />
                    <View class="min-w-0 flex-1 flex-col">
                      <If when={immersive()}>
                        <Text
                          class={`text-[15px] font-semibold line-clamp-1 ${
                            light() ? "text-foreground" : "text-scrim-foreground/85"
                          }`}
                        >
                          {title()}
                          {artist() ? ` · ${artist()}` : ""}
                        </Text>
                      </If>
                      <If when={!immersive()}>
                        <Text
                          class={`${wide() ? "text-[20px]" : "text-[17px]"} font-bold ${
                            light() ? "text-foreground" : "text-scrim-foreground"
                          } line-clamp-1`}
                        >
                          {t("music.now_playing")}
                        </Text>
                      </If>
                    </View>
                  </View>
                  <View class="flex-row items-center gap-2">
                    <IconButton
                      icon="sun"
                      label={t("music.theme_button", { theme: themeLabel(theme()) })}
                      variant={light() ? "secondary" : "scrim"}
                      size={wide() ? "md" : "sm"}
                      onPress={cycleTheme}
                    />
                    <IconButton
                      icon="list"
                      label={t("music.playlist")}
                      variant={light() ? "secondary" : "scrim"}
                      size={wide() ? "md" : "sm"}
                      onPress={() => {
                        showControls();
                        showQueue.set(true);
                      }}
                    />
                    <If when={!immersive()}>
                      <IconButton
                        icon="fullscreen"
                        label={t("music.fullscreen")}
                        variant={light() ? "secondary" : "scrim"}
                        size={wide() ? "md" : "sm"}
                        onPress={() => {
                          showControls();
                          showQueue.set(false);
                          immersive.set(true);
                        }}
                      />
                    </If>
                  </View>
                </View>
              </If>

              {/* Normal player: cover + metadata beside synced lyrics on wide screens. */}
              <If when={!immersive()}>
                <View
                  class={`min-h-0 flex-1 ${
                    wide() ? "flex-row items-stretch gap-10 px-12" : "flex-col gap-2 px-4"
                  }`}
                >
                  <If when={wide()}>
                    <View class="w-[38%] max-w-[440px] min-w-[320px] flex-col items-center justify-center gap-5">
                      <Artwork src={artwork()} large light={light()} />
                      <TrackMeta title={title()} artist={artist()} album={album()} large light={light()} />
                    </View>
                    <View class="min-h-0 flex-1 flex-col py-1">
                      <MusicLyricsPanel
                        loading={lyrics.loading()}
                        lyrics={parsedLyrics()}
                        origin={activeLyrics()?.origin ?? null}
                        time={currentTime()}
                        onSeek={seekTo}
                        light={light()}
                      />
                    </View>
                  </If>
                  <If when={!wide()}>
                    <View class="w-full flex-col items-center gap-2 pt-1">
                      <Artwork src={artwork()} light={light()} />
                      <TrackMeta title={title()} artist={artist()} album={album()} light={light()} />
                    </View>
                    <View class="min-h-0 w-full flex-1">
                      <MusicLyricsPanel
                        loading={lyrics.loading()}
                        lyrics={parsedLyrics()}
                        origin={activeLyrics()?.origin ?? null}
                        time={currentTime()}
                        onSeek={seekTo}
                        light={light()}
                      />
                    </View>
                  </If>
                </View>

                <If when={controlsShown()}>
                  <View class={`${gutterX()} pb-5 pt-2`}>
                  <ProgressBar
                    time={currentTime()}
                    duration={duration()}
                    disabled={controlsDisabled()}
                    onSeek={seekTo}
                    light={light()}
                  />
                  <If when={wide()}>
                    <View class="flex-row items-center justify-between gap-3 pt-2">
                      <View class="w-[220px] flex-row items-center gap-2">
                        <Button
                          label={qualityLabel(quality())}
                          icon="gauge"
                          size="sm"
                          variant="secondary"
                          onPress={cycleQuality}
                        />
                        <Button
                          label={modeLabel(mode())}
                          icon={modeIcon(mode())}
                          size="sm"
                          variant="secondary"
                          onPress={cycleMode}
                        />
                      </View>
                      <View class="flex-1 flex-row items-center justify-center">
                        <Transport
                          paused={paused()}
                          canPrev={canPrev()}
                          canNext={canNext()}
                          canSeek={!seekDisabled()}
                          disabled={controlsDisabled()}
                          compact={false}
                          onPrev={previous}
                          onNext={next}
                          onToggle={togglePlay}
                          onSeekBy={seekBy}
                          light={light()}
                        />
                      </View>
                      <View class="w-[220px]" />
                    </View>
                  </If>
                  <If when={!wide()}>
                    <View class="flex-row items-center justify-between gap-2 pt-1">
                      <Button
                        label={qualityLabel(quality())}
                        icon="gauge"
                        size="sm"
                        variant="secondary"
                        onPress={cycleQuality}
                      />
                      <Button
                        label={modeLabel(mode())}
                        icon={modeIcon(mode())}
                        size="sm"
                        variant="secondary"
                        onPress={cycleMode}
                      />
                    </View>
                    <View class="pt-2">
                      <Transport
                        paused={paused()}
                        canPrev={canPrev()}
                        canNext={canNext()}
                        canSeek={!seekDisabled()}
                        disabled={controlsDisabled()}
                        compact
                        onPrev={previous}
                        onNext={next}
                        onToggle={togglePlay}
                        onSeekBy={seekBy}
                        light={light()}
                      />
                    </View>
                  </If>
                </View>
                </If>
              </If>

              {/* Immersive full-screen stage: large centered lyrics, or cover art when there are none. */}
              <If when={immersive()}>
                <View class="min-h-0 flex-1 flex-col">
                  <If when={hasSyncedLyrics() || (lyrics.loading() && !parsedLyrics())}>
                    <ImmersiveLyrics
                      loading={lyrics.loading()}
                      lyrics={parsedLyrics()}
                      time={currentTime()}
                      compact={!wide()}
                      light={light()}
                    />
                  </If>
                  <If when={!lyrics.loading() && !hasSyncedLyrics()}>
                    <View class="flex-1 items-center justify-center px-8">
                      <View class="flex-col items-center gap-5">
                        <Artwork src={artwork()} large light={light()} />
                        <TrackMeta title={title()} artist={artist()} album={album()} large light={light()} />
                      </View>
                    </View>
                  </If>
                  <If when={controlsShown()}>
                    <View class={`${gutterX()} pb-5 pt-2`}>
                    <ProgressBar
                      time={currentTime()}
                      duration={duration()}
                      disabled={controlsDisabled()}
                      onSeek={seekTo}
                      light={light()}
                    />
                    <View class="pt-2">
                      <Transport
                        paused={paused()}
                        canPrev={canPrev()}
                        canNext={canNext()}
                        canSeek={!seekDisabled()}
                        disabled={controlsDisabled()}
                        compact={!wide()}
                        onPrev={previous}
                        onNext={next}
                        onToggle={togglePlay}
                        onSeekBy={seekBy}
                        light={light()}
                      />
                    </View>
                    </View>
                  </If>
                </View>
              </If>
            </>
          )}
        </If>

        {/* resolving / playback error overlays */}
        <If when={fallbackBusy()}>
          <View class="absolute inset-0 items-center justify-center" style={{ pointerEvents: "none" }}>
            <View class="flex-row items-center gap-3 rounded-2xl bg-scrim px-5 py-4">
              <Spinner size="md" tone="on-scrim" />
              <Text class="text-[15px] text-scrim-foreground">{t("music.matching")}</Text>
            </View>
          </View>
        </If>
        <If when={playbackLoading()}>
          <View class="absolute inset-0 items-center justify-center" style={{ pointerEvents: "none" }}>
            <View class="flex-row items-center gap-3 rounded-2xl bg-scrim px-5 py-4">
              <Spinner size="md" tone="on-scrim" />
              <Text class="text-[15px] text-scrim-foreground">{t("music.resolving")}</Text>
            </View>
          </View>
        </If>
        <If when={playbackError()}>
          {(reason) => (
            <View class="absolute inset-0 items-center justify-center bg-scrim px-6">
              <View class="w-full max-w-[520px] flex-col items-center gap-3">
                <Text class="text-center text-[16px] font-semibold text-scrim-foreground">
                  {t("music.play_failed", { reason: reason() })}
                </Text>
                <View class="flex-row items-center gap-2">
                  <Button
                    label={t("common.retry")}
                    variant="primary"
                    onPress={musicRetry}
                  />
                  <Button label={t("common.back")} variant="secondary" onPress={() => nav.pop()} />
                </View>
              </View>
            </View>
          )}
        </If>

        {/* Queue drawer: same overlay pattern as the video player so the audio surface stays alive. */}
        <If when={showQueue() && session() !== null}>
          {() => {
            const s = () => session()!;
            const side = () => wide();
            return (
              <View class={`absolute inset-0 ${side() ? "flex-row" : "flex-col justify-end"} bg-scrim`}>
                <Pressable
                  class="flex-1"
                  onPress={() => showQueue.set(false)}
                  accessibilityLabel={t("common.close")}
                >
                  <View class="flex-1" />
                </Pressable>
                <View
                  class={`bg-background ${
                    side()
                      ? "h-full w-[420px] border-l border-border"
                      : "max-h-[72%] w-full rounded-t-2xl border-t border-border"
                  }`}
                >
                  <View class="flex-row items-center justify-between border-b border-border px-5 py-4">
                    <View class="min-w-0 flex-1 flex-col gap-0.5">
                      <Text class="text-[18px] font-bold text-foreground">{t("music.playlist")}</Text>
                      <Text class="text-[12px] text-muted-foreground line-clamp-1">
                        {t("music.playlist_count", { count: s().items.length })}
                      </Text>
                    </View>
                    <IconButton
                      icon="close"
                      label={t("common.close")}
                      variant="ghost"
                      onPress={() => showQueue.set(false)}
                    />
                  </View>
                  <List
                    class="flex-1"
                    each={s().items}
                    keyExtractor={(entry, index) => `${index}:${entry.item.id}`}
                    estimatedItemSize={62}
                    contentStyle={{ padding: 12, rowGap: 4 }}
                  >
                    {(entry, index) => (
                      <Pressable
                        onPress={() => {
                          musicSwitchTo(index());
                          showQueue.set(false);
                        }}
                        accessibilityLabel={entry().item.title}
                        class={`rounded-xl ${index() === s().index ? "bg-primary/10" : ""}`}
                      >
                        <View class="flex-row items-center gap-3 px-3 py-2.5">
                          <Text class="w-7 text-[13px] font-bold text-muted-foreground">
                            {String(index() + 1).padStart(2, "0")}
                          </Text>
                          <View class="min-w-0 flex-1 flex-col">
                            <Text class="text-[15px] font-semibold text-foreground line-clamp-1">
                              {entry().item.title}
                            </Text>
                            <Text class="text-[12px] text-muted-foreground line-clamp-1">
                              {entry().item.artist ?? t("music.unknown_artist")}
                              {entry().item.album ? ` · ${entry().item.album}` : ""}
                            </Text>
                          </View>
                          <If when={index() === s().index}>
                            <Text class="text-[12px] font-bold text-primary">{t("music.playing")}</Text>
                          </If>
                        </View>
                      </Pressable>
                    )}
                  </List>
                </View>
              </View>
            );
          }}
        </If>
        </Pressable>
      </View>
    </Page>
  );
}
