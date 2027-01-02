// 音频播放页: native audio playback with an ambient cover backdrop, synced/word-level lyrics,
// an immersive full-screen lyric stage, playback modes, quality selection and a queue drawer.
import { computed, effect, List, resource, Scroll, signal, Text, untracked, View, type KeyEvent } from "nsh";
import { Slider } from "nsh/base";
import { AppImage } from "../../components/AppImage";
import {
  Button,
  Chip,
  Empty,
  gutterX,
  IconButton,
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
  MUSIC_PLAYBACK_MODES,
  MUSIC_QUALITIES,
  musicPlaybackModePref,
  musicPlayerThemePref,
  musicQualityPref,
  onlineLyricsPref,
  parseLyrics,
  resolveMusicLyrics,
  setMusicPlaybackModePref,
  setMusicPlayerThemePref,
  setMusicQualityPref,
  type MusicPlaybackMode,
  type MusicPlayerTheme,
  type MusicQuality,
} from "../../core/music";
import { directMusicMedia } from "../../core/music/direct";
import {
  musicSession,
  musicSourceOptions,
  type MusicPlayItem,
} from "../../core/music/session";
import {
  musicCanNext as canNext,
  musicCanPrev as canPrev,
  musicControlsDisabled as controlsDisabled,
  musicCurrentItem,
  musicCurrentTime as currentTime,
  musicDuration as duration,
  musicFallbackBusy as fallbackBusy,
  musicLoaded,
  musicRefreshSources as refreshSources,
  musicSelectSource as selectSource,
  musicSourceFeedback as sourceFeedback,
  musicSwitchSource as switchSource,
  musicNext,
  musicPaused as paused,
  musicPlaybackError as playbackError,
  musicPlaybackLoading as playbackLoading,
  musicPrevious,
  musicRetry,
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

function themeLabel(theme: MusicPlayerTheme): string {
  return theme === "dark" ? t("music.theme_dark") : t("music.theme_ambient");
}

function Artwork(props: { src: string | null; large?: boolean }) {
  return (
    <View
      class={`${props.large ? "size-[260px]" : "size-[168px]"} items-center justify-center overflow-hidden rounded-2xl bg-scrim-foreground/10`}
    >
      <If
        when={props.src}
        else={<Text class="text-[64px] text-scrim-foreground/25">♪</Text>}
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

function TrackMeta(props: { title: string; artist: string; large?: boolean }) {
  return (
    <View class="w-full flex-col items-center gap-1 px-2">
      <Text
        class={`${props.large ? "text-[28px]" : "text-[21px]"} font-bold text-scrim-foreground text-center line-clamp-2`}
      >
        {props.title}
      </Text>
      <If when={props.artist}>
        {(artist) => (
          <Text
            class={`${props.large ? "text-[16px]" : "text-[14px]"} text-scrim-foreground/65 text-center line-clamp-1`}
          >
            {artist()}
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
  warm?: boolean;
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
        indicatorClass="h-1.5 rounded-full bg-scrim-foreground/25"
        rangeClass={`rounded-full ${props.warm ? "bg-warning" : "bg-primary"}`}
        thumbClass={`size-4 rounded-full ${props.warm ? "bg-warning" : "bg-scrim-foreground"}`}
        class="w-full"
      />
      <View class="flex-row items-center justify-between">
        <Text
          class="text-[12px] text-scrim-foreground/55"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {formatTime(props.time)}
        </Text>
        <Text
          class="text-[12px] text-scrim-foreground/55"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {formatTime(props.duration)}
        </Text>
      </View>
    </View>
  );
}

function ChoiceChips<T extends string>(props: {
  value: T;
  choices: readonly { id: T; label: string }[];
  onChoose: (id: T) => void;
}) {
  return (
    <View class="flex-row flex-wrap items-center gap-2">
      <Each of={props.choices} key={(choice) => choice.id}>
        {(choice) => (
          <Chip
            label={choice().label}
            accessibilityLabel={choice().label}
            selected={props.value === choice().id}
            onPress={() => props.onChoose(choice().id)}
          />
        )}
      </Each>
    </View>
  );
}

function ThemeOption(props: {
  value: MusicPlayerTheme;
  selected: boolean;
  preview: string;
  name: string;
  hint: string;
  onSelect: (value: MusicPlayerTheme) => void;
}) {
  return (
    <Pressable
      accessibilityLabel={props.name}
      class={`flex-row items-center gap-3 rounded-2xl border p-3 ${
        props.selected ? "border-primary bg-primary/10" : "border-border bg-background"
      }`}
      onPress={() => props.onSelect(props.value)}
    >
      <View
        class="h-16 w-24 flex-col justify-end gap-1 overflow-hidden rounded-xl border border-foreground/10 p-2"
        style={{ backgroundImage: props.preview }}
      >
        <View
          class="h-1.5 w-10 rounded-full"
          style={{ backgroundColor: props.value === "dark" ? "#26e27a" : "#ffc45a" }}
        />
        <View class="h-1 w-14 rounded-full bg-white/35" />
      </View>
      <View class="min-w-0 flex-1 flex-col gap-0.5">
        <Text class="text-[15px] font-bold text-foreground">{props.name}</Text>
        <Text class="text-[12px] text-muted-foreground line-clamp-2">{props.hint}</Text>
      </View>
      <If when={props.selected}>
        <View class="size-6 items-center justify-center rounded-full bg-primary">
          <Text class="text-[13px] font-bold text-primary-foreground">✓</Text>
        </View>
      </If>
    </Pressable>
  );
}

function Transport(props: {
  paused: boolean;
  canPrev: boolean;
  canNext: boolean;
  disabled: boolean;
  compact: boolean;
  onPrev: () => void;
  onNext: () => void;
  onToggle: () => void;
  onPlaylist?: () => void;
  warm?: boolean;
}) {
  return (
    <View class="w-full flex-row items-center justify-center gap-2">
      <IconButton
        icon="skip-back"
        label={t("music.previous")}
        variant="scrim"
        size={props.compact ? "sm" : "md"}
        disabled={props.disabled || !props.canPrev}
        onPress={props.onPrev}
      />
      <IconButton
        icon={props.paused ? "play" : "pause"}
        label={props.paused ? t("music.play") : t("music.pause")}
        variant={props.paused ? "scrim" : "glass"}
        size={props.compact ? "md" : "lg"}
        tone={props.paused ? "on-scrim" : "on-primary"}
        disabled={props.disabled}
        class={
          props.paused
            ? props.warm
              ? "border-warning/70"
              : "border-primary/70"
            : props.warm
              ? "bg-warning hover:bg-warning/90 active:bg-warning/80"
              : "bg-primary hover:bg-primary/90 active:bg-primary/80"
        }
        onPress={props.onToggle}
      />
      <IconButton
        icon="skip-forward"
        label={t("music.next")}
        variant="scrim"
        size={props.compact ? "sm" : "md"}
        disabled={props.disabled || !props.canNext}
        onPress={props.onNext}
      />
      <If when={props.onPlaylist ?? null}>
        {(onPlaylist) => (
          <View class="absolute right-0">
            <IconButton
              icon="list"
              label={t("music.playlist")}
              variant="secondary"
              size={props.compact ? "sm" : "md"}
              onPress={onPlaylist()}
            />
          </View>
        )}
      </If>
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
  const onlineLyrics = () => onlineLyricsPref();

  const immersive = signal(false);
  const showQueue = signal(false);
  const showTheme = signal(false);
  const showSettings = signal(false);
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
    !session() || !musicLoaded() || paused() || fallbackBusy() || playbackLoading() || playbackError() !== null || showQueue() || showTheme() || showSettings();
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
  const togglePlay = () => {
    showControls();
    musicTogglePlay();
  };
  const openTheme = () => {
    showControls();
    showQueue.set(false);
    showSettings.set(false);
    showTheme.set(true);
  };
  const openSettings = () => {
    showControls();
    showQueue.set(false);
    showTheme.set(false);
    showSettings.set(true);
  };
  const chooseQuality = (next: MusicQuality) => {
    showControls();
    setMusicQualityPref(next);
  };
  const chooseMode = (next: MusicPlaybackMode) => {
    showControls();
    setMusicPlaybackModePref(next);
  };
  const chooseTheme = (next: MusicPlayerTheme) => {
    setMusicPlayerThemePref(next);
    showTheme.set(false);
  };
  const queuePosition = () => {
    const current = session();
    return current && current.items.length > 1 ? `${current.index + 1} / ${current.items.length}` : null;
  };
  const themeHint = (value: MusicPlayerTheme) =>
    value === "dark" ? t("music.theme_dark_hint") : t("music.theme_ambient_hint");
  const themePreview = (value: MusicPlayerTheme) =>
    value === "dark"
      ? "linear-gradient(135deg, #000000 0%, #12151a 100%)"
      : "linear-gradient(135deg, #ffc45a 0%, #d67c3e 46%, #1a2338 100%)";

  const sourceOptions = () => {
    const current = item();
    return current ? musicSourceOptions(current) : { items: [] as MusicPlayItem[], currentIndex: 0 };
  };
  const sourceMeta = (entry: MusicPlayItem) => {
    const parts: string[] = [];
    const seconds = entry.item.duration ?? 0;
    if (seconds > 0) parts.push(formatTime(seconds));
    parts.push(qualityLabel(entry.resolved?.quality ?? quality()));
    return parts.join(" · ");
  };

  const title = () => item()?.item.title ?? session()?.title ?? "";
  const artist = () => item()?.item.artist ?? "";
  const artwork = () => item()?.item.artwork ?? null;

  return (
    <Page
      title={title()}
      bar="none"
      popOnBack={!immersive() && !showQueue() && !showTheme() && !showSettings()}
      onBackPress={() => {
        if (showQueue()) {
          showQueue.set(false);
          return;
        }
        if (showTheme()) {
          showTheme.set(false);
          return;
        }
        if (showSettings()) {
          showSettings.set(false);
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
        class="flex-1 flex-col overflow-hidden bg-player"
        onMouseEnter={() => showControls()}
        onMouseMove={() => showControls()}
        onKeyDown={handleKeyDown}
      >
        <Pressable
          accessibilityLabel={t("music.toggle_controls")}
          class="flex-1 flex-col"
          onPress={toggleControls}
        >
        {/* Polar-night-gold theme: deep midnight base with warm amber light pools. */}
        <If when={ambient()}>
          <>
            <View class="absolute inset-0" style={{ backgroundColor: "#070910", pointerEvents: "none" }} />
            <View
              class="absolute inset-0"
              style={{
                backgroundImage:
                  "radial-gradient(ellipse at 16% 16%, rgba(255,196,90,0.30) 0%, rgba(255,196,90,0.10) 32%, rgba(7,9,16,0) 68%)",
                pointerEvents: "none",
              }}
            />
            <View
              class="absolute inset-0"
              style={{
                backgroundImage:
                  "radial-gradient(ellipse at 86% 80%, rgba(214,124,62,0.26) 0%, rgba(160,90,48,0.08) 38%, rgba(7,9,16,0) 72%)",
                pointerEvents: "none",
              }}
            />
            <View
              class="absolute inset-0"
              style={{
                backgroundImage:
                  "radial-gradient(ellipse at 76% 8%, rgba(54,72,124,0.24) 0%, rgba(7,9,16,0) 58%)",
                pointerEvents: "none",
              }}
            />
            <View
              class="absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(180deg, rgba(4,5,9,0.34) 0%, rgba(4,5,9,0.10) 38%, rgba(4,5,9,0.78) 100%)",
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
                      variant="ghost"
                      tone="on-scrim"
                      size={wide() ? "md" : "sm"}
                      onPress={() => {
                        if (immersive()) immersive.set(false);
                        else nav.pop();
                      }}
                    />
                    <View class="min-w-0 flex-1 flex-col">
                      <If when={immersive()}>
                        <Text class="text-[15px] font-semibold text-scrim-foreground/85 line-clamp-1">
                          {title()}
                          {artist() ? ` · ${artist()}` : ""}
                        </Text>
                      </If>
                      <If when={!immersive()}>
                        <Text
                          class={`${wide() ? "text-[20px]" : "text-[17px]"} font-bold text-scrim-foreground line-clamp-1`}
                        >
                          {queuePosition() ?? t("music.now_playing")}
                        </Text>
                      </If>
                    </View>
                  </View>
                  <View class="flex-row items-center gap-2">
                    <IconButton
                      icon="gear"
                      label={t("playback.settings")}
                      variant="scrim"
                      tone="on-scrim"
                      size={wide() ? "md" : "sm"}
                      onPress={openSettings}
                    />
                    <Pressable
                      accessibilityLabel={t("music.theme_button", { theme: themeLabel(theme()) })}
                      class={`${wide() ? "size-11" : "size-9"} items-center justify-center rounded-full`}
                      onPress={openTheme}
                    >
                      <View
                        class="size-5 rounded-full border border-scrim-foreground/40"
                        style={{ backgroundImage: themePreview(theme()) }}
                      />
                    </Pressable>
                    <If when={wide()}>
                      <IconButton
                        icon="list"
                        label={t("music.playlist")}
                        variant="scrim"
                        tone="on-scrim"
                        size="md"
                        onPress={() => {
                          showControls();
                          showSettings.set(false);
                          showTheme.set(false);
                          showQueue.set(true);
                        }}
                      />
                    </If>
                    <If when={wide() && !immersive()}>
                      <IconButton
                        icon="fullscreen"
                        label={t("music.fullscreen")}
                        variant="scrim"
                        tone="on-scrim"
                        size="md"
                        onPress={() => {
                          showControls();
                          showQueue.set(false);
                          showTheme.set(false);
                          showSettings.set(false);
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
                      <Artwork src={artwork()} large />
                      <TrackMeta title={title()} artist={artist()} large />
                    </View>
                    <View class="min-h-0 flex-1 flex-col py-1">
                      <MusicLyricsPanel
                        loading={lyrics.loading()}
                        lyrics={parsedLyrics()}
                        origin={activeLyrics()?.origin ?? null}
                        time={currentTime()}
                        warm={ambient()}
                      />
                    </View>
                  </If>
                  <If when={!wide()}>
                    <View class="w-full flex-col items-center gap-2 pt-1">
                      <Artwork src={artwork()} />
                      <TrackMeta title={title()} artist={artist()} />
                    </View>
                    <View class="min-h-0 w-full flex-1">
                      <MusicLyricsPanel
                        loading={lyrics.loading()}
                        lyrics={parsedLyrics()}
                        origin={activeLyrics()?.origin ?? null}
                        time={currentTime()}
                        warm={ambient()}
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
                    warm={ambient()}
                  />
                  <If when={wide()}>
                    <View class="pt-2">
                      <Transport
                        paused={paused()}
                        canPrev={canPrev()}
                        canNext={canNext()}
                        disabled={controlsDisabled()}
                        compact={false}
                        onPrev={previous}
                        onNext={next}
                        onToggle={togglePlay}
                        warm={ambient()}
                      />
                    </View>
                  </If>
                  <If when={!wide()}>
                    <View class="pt-2">
                      <Transport
                        paused={paused()}
                        canPrev={canPrev()}
                        canNext={canNext()}
                        disabled={controlsDisabled()}
                        compact
                        onPrev={previous}
                        onNext={next}
                        onToggle={togglePlay}
                        onPlaylist={() => {
                          showControls();
                          showSettings.set(false);
                          showTheme.set(false);
                          showQueue.set(true);
                        }}
                        warm={ambient()}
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
                      warm={ambient()}
                    />
                  </If>
                  <If when={!lyrics.loading() && !hasSyncedLyrics()}>
                    <View class="flex-1 items-center justify-center px-8">
                      <View class="flex-col items-center gap-5">
                        <Artwork src={artwork()} large />
                        <TrackMeta title={title()} artist={artist()} large />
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
                      warm={ambient()}
                    />
                    <View class="pt-2">
                      <Transport
                        paused={paused()}
                        canPrev={canPrev()}
                        canNext={canNext()}
                        disabled={controlsDisabled()}
                        compact={!wide()}
                        onPrev={previous}
                        onNext={next}
                        onToggle={togglePlay}
                        warm={ambient()}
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
                  <Button
                    label={t("music.switch_source")}
                    variant="secondary"
                    busy={fallbackBusy()}
                    onPress={() => void switchSource()}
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
                      : "h-[60%] w-full rounded-t-2xl border-t border-border"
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

        {/* Theme chooser: two preview cards instead of cycling on every tap. */}
        <If when={showTheme()}>
          <View class={`absolute inset-0 ${wide() ? "flex-row justify-end" : "flex-col justify-end"} bg-scrim`}>
            <Pressable
              class="flex-1"
              onPress={() => showTheme.set(false)}
              accessibilityLabel={t("common.close")}
            >
              <View class="flex-1" />
            </Pressable>
            <View
              class={`bg-background ${
                wide()
                  ? "h-full w-[380px] border-l border-border p-5"
                  : "w-full rounded-t-2xl border-t border-border p-5"
              }`}
            >
              <View class="flex-row items-center justify-between pb-4">
                <Text class="text-[18px] font-bold text-foreground">{t("music.theme")}</Text>
                <IconButton
                  icon="close"
                  label={t("common.close")}
                  variant="ghost"
                  onPress={() => showTheme.set(false)}
                />
              </View>
              <View class="flex-col gap-3">
                <ThemeOption
                  value="ambient"
                  selected={theme() === "ambient"}
                  preview={themePreview("ambient")}
                  name={t("music.theme_ambient")}
                  hint={themeHint("ambient")}
                  onSelect={chooseTheme}
                />
                <ThemeOption
                  value="dark"
                  selected={theme() === "dark"}
                  preview={themePreview("dark")}
                  name={t("music.theme_dark")}
                  hint={themeHint("dark")}
                  onSelect={chooseTheme}
                />
              </View>
            </View>
          </View>
        </If>

        {/* Playback settings: quality and playback order live here rather than crowding the transport bar. */}
        <If when={showSettings()}>
          <View class={`absolute inset-0 ${wide() ? "flex-row justify-end" : "flex-col justify-end"} bg-scrim`}>
            <Pressable
              class="flex-1"
              onPress={() => showSettings.set(false)}
              accessibilityLabel={t("common.close")}
            >
              <View class="flex-1" />
            </Pressable>
            <View
              class={`bg-background ${
                wide()
                  ? "h-full w-[380px] border-l border-border p-5"
                  : "w-full rounded-t-2xl border-t border-border p-5"
              }`}
            >
              <View class="flex-row items-center justify-between pb-4">
                <Text class="text-[18px] font-bold text-foreground">{t("playback.settings")}</Text>
                <IconButton
                  icon="close"
                  label={t("common.close")}
                  variant="ghost"
                  onPress={() => showSettings.set(false)}
                />
              </View>
              <View class="flex-col gap-5">
                <View class="flex-col gap-2">
                  <Text class="text-[12px] font-semibold text-muted-foreground">
                    {t("music.quality_setting")}
                  </Text>
                  <ChoiceChips
                    value={quality()}
                    choices={MUSIC_QUALITIES.map((id) => ({ id, label: qualityLabel(id) }))}
                    onChoose={chooseQuality}
                  />
                </View>
                <View class="flex-col gap-2">
                  <Text class="text-[12px] font-semibold text-muted-foreground">
                    {t("music.playback_mode")}
                  </Text>
                  <ChoiceChips
                    value={mode()}
                    choices={MUSIC_PLAYBACK_MODES.map((id) => ({ id, label: modeLabel(id) }))}
                    onChoose={chooseMode}
                  />
                </View>
                <View class="flex-col gap-2">
                  <View class="flex-row items-center justify-between gap-2">
                    <Text class="text-[12px] font-semibold text-muted-foreground">
                      {t("music.source_setting")}
                    </Text>
                    <Button
                      label={t("music.switch_source")}
                      size="sm"
                      variant="secondary"
                      busy={fallbackBusy()}
                      onPress={() => void refreshSources()}
                    />
                  </View>
                  <Scroll class="max-h-[260px]">
                    <View class="flex-col gap-2">
                      <Each
                        of={sourceOptions().items}
                        key={(entry, index) => `${entry.sourceId}:${entry.item.id}:${index}`}
                      >
                        {(entry, index) => {
                          const selected = () => index() === sourceOptions().currentIndex;
                          return (
                            <Pressable
                              accessibilityLabel={entry().sourceName}
                              class={`flex-row items-center gap-3 rounded-2xl border px-3 py-2.5 ${
                                selected() ? "border-primary bg-primary/10" : "border-border bg-secondary/40"
                              }`}
                              onPress={() => selectSource(index())}
                            >
                              <View class="size-8 shrink-0 items-center justify-center rounded-full bg-background">
                                <Text
                                  class={`text-[15px] ${selected() ? "text-primary" : "text-muted-foreground"}`}
                                >
                                  ♪
                                </Text>
                              </View>
                              <View class="min-w-0 flex-1 flex-col gap-0.5">
                                <Text
                                  class={`text-[15px] font-semibold line-clamp-1 ${
                                    selected() ? "text-primary" : "text-foreground"
                                  }`}
                                >
                                  {entry().sourceName}
                                </Text>
                                <Text class="text-[12px] text-muted-foreground line-clamp-1">
                                  {sourceMeta(entry())}
                                </Text>
                              </View>
                              <If when={selected()}>
                                <Text class="text-[12px] font-bold text-primary">{t("music.playing")}</Text>
                              </If>
                            </Pressable>
                          );
                        }}
                      </Each>
                    </View>
                  </Scroll>
                  <If when={sourceFeedback()}>
                    {(message) => <Text class="text-[12px] text-muted-foreground">{message()}</Text>}
                  </If>
                </View>
              </View>
            </View>
          </View>
        </If>
        </Pressable>
      </View>
    </Page>
  );
}
