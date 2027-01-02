// 音乐页: library home (recent plays + user playlists), search across configured music sources,
// recent-play history, playlist editing, and TV-remote-friendly song actions.
import { computed, effect, Scroll, signal, Text, untracked, View, type KeyEvent } from "nsh";
import { AlertDialog, Input, Sheet, type AlertDialogAction } from "nsh/base";
import type { MusicItem } from "tv-native";
import { AppImage } from "../../components/AppImage";
import {
  Button,
  Card,
  Empty,
  formFactor,
  GAP,
  gutter,
  gutterX,
  Icon,
  IconButton,
  Pressable,
  Spinner,
  TabBarSpacer,
} from "../../components/ui";
import { t, uiLanguage } from "../../core/i18n";
import { errorMessage } from "../../core/lib";
import { directMusicMedia } from "../../core/music/direct";
import {
  addTrackToMusicPlaylist,
  clearMusicRecent,
  createMusicPlaylist,
  deleteMusicPlaylist,
  findMusicPlaylist,
  findMusicSource,
  isLikelyPreviewDuration,
  isOriginalMusicVersion,
  matchMusicSources,
  moveMusicPlaylistTrack,
  musicPlaylistTitleTaken,
  musicPlaylists,
  musicPluginOf,
  musicRecent,
  musicSources,
  musicTrackKey,
  removeMusicRecent,
  removeTrackFromMusicPlaylist,
  searchMusicSource,
  updateMusicPlaylist,
  type MusicLibraryTrack,
  type MusicPlaylist,
  type MusicRecentEntry,
  type MusicSourceRecord,
} from "../../core/music";
import { MUSIC_PLAYLIST_COLORS, MUSIC_RECENT_PREVIEW_LIMIT } from "../../core/music/library";
import { startMusicPlayback, type MusicPlayItem, type MusicResolvedMedia } from "../../core/music/session";
import { openSettingsSection, rootBackOrHome } from "../../core/prefs";
import { nav } from "../../router";

interface MusicResult {
  source: MusicSourceRecord;
  pluginId: string;
  sourceName: string;
  item: MusicItem;
  resolved?: MusicResolvedMedia;
}

interface MusicSearchState {
  items: MusicResult[];
  loading: boolean;
  error: string | null;
  loaded: boolean;
}

type MusicView = "home" | "search" | "recent" | "playlist" | "add-to-playlist";

interface PlaylistFormState {
  mode: "create" | "rename";
  playlistId: string | null;
  title: string;
  colorIndex: number;
}

type TrackContext =
  | { kind: "search"; key: string; entry: MusicResult; index: number }
  | { kind: "recent"; key: string; entry: MusicRecentEntry }
  | { kind: "playlist"; key: string; playlistId: string; track: MusicLibraryTrack; index: number };

function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "";
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatPlayedAgo(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  if (diff < 60 * 1000) return t("music.time_just_now");
  if (diff < 60 * 60 * 1000) return t("music.time_minutes_ago", { count: Math.floor(diff / 60000) });
  if (diff < 24 * 60 * 60 * 1000) return t("music.time_hours_ago", { count: Math.floor(diff / 3600000) });
  if (diff < 48 * 60 * 60 * 1000) return t("music.time_yesterday");
  return t("music.time_days_ago", { count: Math.floor(diff / 86400000) });
}

function isTrackAvailable(track: MusicLibraryTrack): boolean {
  if (directMusicMedia(track.item)) return true;
  const source = findMusicSource(track.sourceId);
  return !!source && !!musicPluginOf(source, uiLanguage());
}

function trackFromEntry(entry: MusicRecentEntry): MusicLibraryTrack {
  return {
    sourceId: entry.sourceId,
    pluginId: entry.pluginId,
    sourceName: entry.sourceName,
    item: entry.item,
  };
}

function trackFromResult(entry: MusicResult): MusicLibraryTrack {
  return {
    sourceId: entry.source.id,
    pluginId: entry.pluginId,
    sourceName: entry.sourceName,
    item: entry.item,
  };
}

function toPlayItem(track: MusicLibraryTrack): MusicPlayItem {
  return {
    sourceId: track.sourceId,
    pluginId: track.pluginId,
    sourceName: track.sourceName,
    item: track.item,
  };
}

function TrackArtwork(props: { track: MusicLibraryTrack; class?: string }) {
  return (
    <View class={`items-center justify-center overflow-hidden rounded-xl bg-secondary ${props.class ?? ""}`}>
      <If when={props.track.item.artwork ?? null} else={<Icon name="music" size="md" tone="muted" />}>
        {(src: () => string) => (
          <AppImage
            src={src()}
            class="size-full"
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        )}
      </If>
    </View>
  );
}

function trackGlyph(track: MusicLibraryTrack): string {
  const chars = Array.from(track.item.title.trim());
  return (chars[0] ?? "♪").toUpperCase();
}

function PlaylistArtwork(props: { playlist: MusicPlaylist; class?: string }) {
  const artwork = () => props.playlist.tracks[0]?.item.artwork ?? null;
  const glyph = () => props.playlist.title.trim().slice(0, 1) || "♪";
  return (
    <View
      class={`items-center justify-center overflow-hidden rounded-xl ${props.class ?? ""}`}
      style={{ backgroundImage: `linear-gradient(135deg, ${props.playlist.color.c1}, ${props.playlist.color.c2})` }}
    >
      <If
        when={artwork()}
        else={
          <Text class="text-[34px] font-bold text-white/90">{glyph()}</Text>
        }
      >
        {(src: () => string) => (
          <AppImage
            src={src()}
            class="size-full"
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        )}
      </If>
    </View>
  );
}

function RecentCard(props: {
  entry: MusicRecentEntry;
  unavailable: boolean;
  onPress: () => void;
  onLongPress: () => void;
  onFocus: () => void;
  onBlur: () => void;
}) {
  const item = () => props.entry.item;
  return (
    <Pressable
      class="w-[214px] shrink-0 rounded-(--radius)"
      accessibilityLabel={t("music.play_track", { title: item().title })}
      onPress={props.onPress}
      onLongPress={props.onLongPress}
      onFocus={props.onFocus}
      onBlur={props.onBlur}
    >
      <View class="flex-row items-center gap-3 rounded-2xl border border-border bg-card px-3 py-2.5">
        <If
          when={item().artwork ?? null}
          else={<View class="h-10 w-1 shrink-0 rounded-full bg-primary" />}
        >
          <TrackArtwork track={props.entry} class="size-10 shrink-0" />
        </If>
        <View class="min-w-0 flex-1 flex-col gap-0.5">
          <Text class="text-[14px] font-semibold text-foreground line-clamp-1">{item().title}</Text>
          <Text class="text-[12px] text-muted-foreground line-clamp-1">
            {item().artist ?? t("music.unknown_artist")} · {props.entry.sourceName}
          </Text>
          <View class="flex-row items-center gap-1.5">
            <Text class="min-w-0 text-[11px] text-muted-foreground line-clamp-1">
              {formatPlayedAgo(props.entry.playedAt)}
            </Text>
            <If when={props.unavailable}>
              <Text class="shrink-0 text-[10px] text-destructive">{t("music.track_unavailable")}</Text>
            </If>
          </View>
        </View>
      </View>
    </Pressable>
  );
}

function PlaylistCard(props: { playlist: MusicPlaylist; onPress: () => void; onFocus: () => void; onBlur: () => void }) {
  return (
    <Pressable
      class="w-[220px] shrink-0 rounded-(--radius)"
      accessibilityLabel={t("music.open_playlist", { title: props.playlist.title })}
      onPress={props.onPress}
      onFocus={props.onFocus}
      onBlur={props.onBlur}
    >
      <View class="flex-col gap-2 rounded-2xl border border-border bg-card p-3">
        <PlaylistArtwork playlist={props.playlist} class="h-[120px] w-full" />
        <View class="flex-row items-center gap-2">
          <Text class="min-w-0 flex-1 text-[15px] font-semibold text-foreground line-clamp-1">
            {props.playlist.title}
          </Text>
          <Text class="text-[12px] text-muted-foreground">
            {t("music.playlist_count", { count: props.playlist.tracks.length })}
          </Text>
        </View>
        <Text class="text-[12px] text-muted-foreground line-clamp-1">
          {props.playlist.description || t("music.playlist_empty_hint")}
        </Text>
      </View>
    </Pressable>
  );
}

function TrackRow(props: {
  track: MusicLibraryTrack;
  trailing?: string;
  unavailable?: boolean;
  accessibilityLabel: string;
  onPress: () => void;
  onLongPress: () => void;
  onFocus: () => void;
  onBlur: () => void;
}) {
  const phone = () => formFactor() === "phone";
  const item = () => props.track.item;
  const duration = () => formatDuration(item().duration);
  return (
    <Pressable
      class="w-full rounded-(--radius)"
      accessibilityLabel={props.accessibilityLabel}
      onPress={props.onPress}
      onLongPress={props.onLongPress}
      onFocus={props.onFocus}
      onBlur={props.onBlur}
    >
      <Card padded>
        <View class="flex-row items-center gap-3">
          <If
            when={item().artwork ?? null}
            else={
              <View class="h-14 w-7 shrink-0 items-center justify-center">
                <View class="size-7 items-center justify-center rounded-lg bg-secondary">
                  <Text class="text-[13px] font-bold text-muted-foreground">{trackGlyph(props.track)}</Text>
                </View>
              </View>
            }
          >
            <TrackArtwork track={props.track} class="size-14 shrink-0" />
          </If>
          <View class="min-w-0 flex-1 flex-col gap-0.5">
            <Text class={`${phone() ? "text-[15px]" : "text-[16px]"} font-semibold text-foreground line-clamp-1`}>{item().title}</Text>
            <Text class="text-[13px] text-muted-foreground line-clamp-1">
              {item().artist ?? t("music.unknown_artist")}
            </Text>
            <Text class="text-[12px] text-muted-foreground line-clamp-1">
              {props.track.sourceName}
              {duration() ? ` · ${duration()}` : ""}
              {props.unavailable ? ` · ${t("music.track_unavailable")}` : ""}
            </Text>
          </View>
          <If when={props.trailing ?? null}>
            {(text: () => string) => (
              <Text class="text-[12px] text-muted-foreground shrink-0">{text()}</Text>
            )}
          </If>
        </View>
      </Card>
    </Pressable>
  );
}

export function MusicPage() {
  const phone = () => formFactor() === "phone";
  const keyword = signal("");
  const query = signal("");
  const view = signal<MusicView>("home");
  const activePlaylistId = signal<string | null>(null);
  const pendingAdd = signal<MusicLibraryTrack | null>(null);
  const addReturnView = signal<MusicView>("home");
  const searchTargetPlaylistId = signal<string | null>(null);
  const focusedTrack = signal<TrackContext | null>(null);
  const state = signal<MusicSearchState>({ items: [], loading: false, error: null, loaded: false });
  const matchingId = signal<string | null>(null);
  const notice = signal<string | null>(null);
  const feedback = signal<string | null>(null);
  const playlistForm = signal<PlaylistFormState | null>(null);
  const playlistFormError = signal<string | null>(null);
  let controller: AbortController | null = null;
  let generation = 0;

  const sourceCount = () => musicSources().length;
  const recentPreview = computed(() => musicRecent().slice(0, MUSIC_RECENT_PREVIEW_LIMIT));
  const activePlaylist = computed(() => {
    const id = activePlaylistId();
    return id ? findMusicPlaylist(id) : null;
  });
  const searchTargetPlaylist = computed(() => {
    const id = searchTargetPlaylistId();
    return id ? findMusicPlaylist(id) : null;
  });

  function clearTransient() {
    notice.set(null);
    feedback.set(null);
  }

  function onKeywordChange(value: string) {
    keyword.set(value);
    if (!value.trim()) {
      query.set("");
      if (view() === "search" && !searchTargetPlaylistId()) view.set("home");
    }
  }

  function goBack() {
    clearTransient();
    const current = view();
    if (current === "add-to-playlist") {
      pendingAdd.set(null);
      const back = addReturnView();
      view.set(back === "add-to-playlist" ? "home" : back);
      return;
    }
    if (current === "search" && searchTargetPlaylistId()) {
      const targetId = searchTargetPlaylistId();
      searchTargetPlaylistId.set(null);
      query.set("");
      keyword.set("");
      activePlaylistId.set(targetId);
      view.set("playlist");
      return;
    }
    if (current !== "home") {
      query.set("");
      keyword.set("");
      searchTargetPlaylistId.set(null);
      activePlaylistId.set(null);
      view.set("home");
      return;
    }
    rootBackOrHome();
  }

  async function runSearch(text: string) {
    const value = text.trim();
    if (!value) return;
    controller?.abort();
    const request = new AbortController();
    controller = request;
    const seq = ++generation;
    const sources = musicSources();
    if (sources.length === 0) {
      state.set({ items: [], loading: false, error: null, loaded: true });
      return;
    }
    state.update((current) => ({ ...current, loading: true, error: null, items: [], loaded: false }));
    notice.set(null);
    try {
      const settled = await Promise.allSettled(
        sources.map(async (source) => {
          const plugin = musicPluginOf(source, uiLanguage());
          if (!plugin) throw new Error(t("music.plugin_missing"));
          const page = await searchMusicSource(plugin, source.config, value, 1, "music", request.signal);
          return { source, pluginId: plugin.id, page };
        }),
      );
      if (seq !== generation) return;
      const items: MusicResult[] = [];
      const errors: string[] = [];
      const wantsShortClip = /(铃声|彩铃|片段|试听|剪辑|短版)/.test(value);
      for (const result of settled) {
        if (result.status === "fulfilled") {
          const { source, pluginId, page } = result.value;
          for (const item of page.items ?? []) {
            // Hide karaoke/instrumental/preview variants from cross-source search unless the
            // user explicitly searched for one of those versions.
            if (!isOriginalMusicVersion(value, item.title)) continue;
            if (!wantsShortClip && isLikelyPreviewDuration(item.duration)) continue;
            items.push({ source, pluginId, sourceName: source.name, item });
          }
        } else if (!request.signal.aborted) {
          const message = errorMessage(result.reason);
          if (message) errors.push(message);
        }
      }
      state.set({
        items,
        loading: false,
        error: items.length === 0 && errors.length > 0 ? errors[0] : null,
        loaded: true,
      });
    } catch (error) {
      if (seq !== generation) return;
      state.set({ items: [], loading: false, error: errorMessage(error), loaded: true });
    }
  }

  const submit = (text?: string) => {
    const value = (text ?? keyword()).trim();
    if (!value) return;
    keyword.set(value);
    query.set(value);
    view.set("search");
    feedback.set(null);
    untracked(() => void runSearch(value));
  };

  const playList = (entries: MusicResult[], selectedIndex = 0) => {
    const items: MusicPlayItem[] = entries.map((entry) => ({
      sourceId: entry.source.id,
      pluginId: entry.pluginId,
      sourceName: entry.sourceName,
      item: entry.item,
      resolved: entry.resolved,
    }));
    feedback.set(null);
    startMusicPlayback(entries[selectedIndex]?.item.title ?? t("music.title"), items, selectedIndex);
    nav.openMusicPlayer();
  };

  async function matchAndPlay(entry: MusicResult) {
    const key = `${entry.source.id}:${entry.item.id}`;
    matchingId.set(key);
    notice.set(null);
    try {
      const candidates = await matchMusicSources(
        {
          title: entry.item.title,
          artist: entry.item.artist ?? null,
          album: entry.item.album ?? null,
          duration: entry.item.duration ?? null,
        },
        uiLanguage(),
      );
      if (candidates.length === 0) {
        notice.set(t("music.match_none"));
        return;
      }
      const fallbackArtwork = entry.item.artwork ?? null;
      const entries: MusicResult[] = candidates.map((candidate) => {
        const source = musicSources().find((item) => item.id === candidate.sourceId);
        return {
          source: source!,
          pluginId: candidate.pluginId,
          sourceName: candidate.sourceName,
          item: fallbackArtwork ? { ...candidate.item, artwork: fallbackArtwork } : candidate.item,
          resolved: candidate.resolved,
        };
      });
      playList(entries, 0);
    } catch (error) {
      notice.set(t("music.match_failed", { reason: errorMessage(error) }));
    } finally {
      matchingId.set(null);
    }
  }

  async function matchAndPlayLibraryTrack(track: MusicLibraryTrack) {
    const key = musicTrackKey(track);
    matchingId.set(key);
    notice.set(null);
    try {
      const candidates = await matchMusicSources(
        {
          title: track.item.title,
          artist: track.item.artist ?? null,
          album: track.item.album ?? null,
          duration: track.item.duration ?? null,
        },
        uiLanguage(),
      );
      if (candidates.length === 0) {
        notice.set(t("music.match_none"));
        return;
      }
      const fallbackArtwork = track.item.artwork ?? null;
      const items: MusicPlayItem[] = candidates.map((candidate) => ({
        sourceId: candidate.sourceId,
        pluginId: candidate.pluginId,
        sourceName: candidate.sourceName,
        item: fallbackArtwork ? { ...candidate.item, artwork: fallbackArtwork } : candidate.item,
        resolved: candidate.resolved,
      }));
      startMusicPlayback(track.item.title, items, 0);
      nav.openMusicPlayer();
    } catch (error) {
      notice.set(t("music.match_failed", { reason: errorMessage(error) }));
    } finally {
      matchingId.set(null);
    }
  }

  function playLibraryTracks(tracks: MusicLibraryTrack[], selectedKey: string) {
    const selected = tracks.find((track) => musicTrackKey(track) === selectedKey) ?? tracks[0] ?? null;
    if (!selected) return;
    // Old recent/playlist entries may still point at a 30-second preview source; rematch them
    // against configured sources instead of replaying a clipped URL.
    if (!isTrackAvailable(selected) || (isLikelyPreviewDuration(selected.item.duration) && musicSources().length > 0)) {
      void matchAndPlayLibraryTrack(selected);
      return;
    }
    const available = tracks.filter(isTrackAvailable);
    const items = available.map(toPlayItem);
    const index = Math.max(0, items.findIndex((item) => musicTrackKey(item) === selectedKey));
    feedback.set(null);
    startMusicPlayback(selected.item.title, items, index);
    nav.openMusicPlayer();
  }

  const playRecentEntry = (entry: MusicRecentEntry) => {
    playLibraryTracks(musicRecent(), musicTrackKey(entry));
  };
  const playRecentAll = () => {
    const first = musicRecent().find(isTrackAvailable) ?? musicRecent()[0];
    if (first) playLibraryTracks(musicRecent(), musicTrackKey(first));
  };
  const playPlaylist = (playlist: MusicPlaylist) => {
    const first = playlist.tracks.find(isTrackAvailable) ?? playlist.tracks[0];
    if (first) playLibraryTracks(playlist.tracks, musicTrackKey(first));
  };

  function setFeedbackWithTarget(playlist: MusicPlaylist, track: MusicLibraryTrack, result: "added" | "exists") {
    feedback.set(
      result === "added"
        ? t("music.playlist_added", { title: track.item.title, name: playlist.title })
        : t("music.playlist_already_added", { title: track.item.title, name: playlist.title }),
    );
  }

  function addToPlaylist(playlistId: string, track: MusicLibraryTrack): boolean {
    const playlist = findMusicPlaylist(playlistId);
    if (!playlist) return false;
    const result = addTrackToMusicPlaylist(playlistId, track);
    if (result === "missing") return false;
    setFeedbackWithTarget(playlist, track, result);
    return true;
  }

  function openAddToPlaylist(track: MusicLibraryTrack) {
    const current = view();
    if (current !== "add-to-playlist") addReturnView.set(current);
    pendingAdd.set(track);
    view.set("add-to-playlist");
    clearTransient();
  }

  function finishAddToPlaylist() {
    pendingAdd.set(null);
    const back = addReturnView();
    view.set(back === "add-to-playlist" ? "home" : back);
  }

  function pickPlaylistForPending(playlist: MusicPlaylist) {
    const track = pendingAdd();
    if (!track) return;
    addToPlaylist(playlist.id, track);
    finishAddToPlaylist();
  }

  function openRecentView() {
    clearTransient();
    query.set("");
    searchTargetPlaylistId.set(null);
    view.set("recent");
  }

  function openPlaylist(playlist: MusicPlaylist) {
    clearTransient();
    query.set("");
    searchTargetPlaylistId.set(null);
    activePlaylistId.set(playlist.id);
    view.set("playlist");
  }

  function startAddSongs(playlist: MusicPlaylist) {
    clearTransient();
    activePlaylistId.set(playlist.id);
    searchTargetPlaylistId.set(playlist.id);
    query.set("");
    keyword.set("");
    view.set("search");
  }

  function openPlaylistForm(mode: PlaylistFormState["mode"], playlist?: MusicPlaylist) {
    playlistFormError.set(null);
    const colorIndex = playlist
      ? Math.max(0, MUSIC_PLAYLIST_COLORS.findIndex((color) => color.c1 === playlist.color.c1 && color.c2 === playlist.color.c2))
      : musicPlaylists().length % MUSIC_PLAYLIST_COLORS.length;
    playlistForm.set({
      mode,
      playlistId: playlist?.id ?? null,
      title: playlist?.title ?? "",
      colorIndex,
    });
  }

  function closePlaylistForm() {
    playlistForm.set(null);
    playlistFormError.set(null);
  }

  function submitPlaylistForm() {
    const form = playlistForm();
    if (!form) return;
    const title = form.title.trim();
    if (!title) {
      playlistFormError.set(t("music.playlist_name_empty"));
      return;
    }
    if (musicPlaylistTitleTaken(title, form.playlistId ?? undefined)) {
      playlistFormError.set(t("music.playlist_name_duplicate", { name: title }));
      return;
    }
    const color = MUSIC_PLAYLIST_COLORS[form.colorIndex % MUSIC_PLAYLIST_COLORS.length];
    if (form.mode === "create") {
      const playlist = createMusicPlaylist(title, "", color);
      if (!playlist) {
        playlistFormError.set(t("music.playlist_name_duplicate", { name: title }));
        return;
      }
      const pending = pendingAdd();
      const attach = view() === "add-to-playlist" && pending;
      closePlaylistForm();
      if (attach && pending) {
        addToPlaylist(playlist.id, pending);
        finishAddToPlaylist();
        return;
      }
      activePlaylistId.set(playlist.id);
      view.set("playlist");
      feedback.set(t("music.playlist_created", { name: playlist.title }));
      return;
    }
    if (!form.playlistId) {
      closePlaylistForm();
      return;
    }
    if (updateMusicPlaylist(form.playlistId, { title, color })) {
      feedback.set(t("music.playlist_renamed", { name: title }));
    }
    closePlaylistForm();
  }

  async function deletePlaylist(playlist: MusicPlaylist) {
    const picked = await AlertDialog.show({
      title: t("music.playlist_delete_confirm", { name: playlist.title }),
      description: t("music.playlist_delete_description"),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "delete", label: t("common.delete"), role: "destructive" },
      ],
    });
    if (picked.action !== "delete") return;
    deleteMusicPlaylist(playlist.id);
    activePlaylistId.set(null);
    view.set("home");
    feedback.set(t("music.playlist_deleted", { name: playlist.title }));
  }

  async function clearRecent() {
    const picked = await AlertDialog.show({
      title: t("music.recent_clear_confirm"),
      description: t("music.recent_clear_description"),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "clear", label: t("music.recent_clear"), role: "destructive" },
      ],
    });
    if (picked.action !== "clear") return;
    clearMusicRecent();
    feedback.set(t("music.recent_cleared"));
  }

  async function openSearchActions(entry: MusicResult, index: number) {
    const track = trackFromResult(entry);
    const target = searchTargetPlaylist();
    const actions: AlertDialogAction[] = [
      { id: "play", label: t("music.play"), role: "default" },
      {
        id: "add",
        label: target ? t("music.playlist_add_to_named", { name: target.title }) : t("music.playlist_add_to"),
        role: "default",
      },
      { id: "match", label: t("music.match_source"), role: "default" },
      { id: "cancel", label: t("common.cancel"), role: "cancel" },
    ];
    const picked = await AlertDialog.show({
      title: entry.item.title,
      description: `${entry.item.artist ?? t("music.unknown_artist")} · ${entry.sourceName}`,
      presentation: "actionSheet",
      actions,
    });
    if (picked.action === "play") {
      playList(state().items, index);
    } else if (picked.action === "add") {
      if (target) {
        addToPlaylist(target.id, track);
      } else {
        openAddToPlaylist(track);
      }
    } else if (picked.action === "match") {
      void matchAndPlay(entry);
    }
  }

  async function openRecentActions(entry: MusicRecentEntry) {
    const key = musicTrackKey(entry);
    const picked = await AlertDialog.show({
      title: entry.item.title,
      description: `${entry.item.artist ?? t("music.unknown_artist")} · ${entry.sourceName} · ${formatPlayedAgo(entry.playedAt)}`,
      presentation: "actionSheet",
      actions: [
        { id: "play", label: t("music.play"), role: "default" },
        { id: "add", label: t("music.playlist_add_to"), role: "default" },
        { id: "delete", label: t("music.recent_delete"), role: "destructive" },
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
      ],
    });
    if (picked.action === "play") {
      playRecentEntry(entry);
    } else if (picked.action === "add") {
      openAddToPlaylist(trackFromEntry(entry));
    } else if (picked.action === "delete") {
      const confirmed = await AlertDialog.show({
        title: t("music.recent_delete_confirm"),
        description: t("music.recent_delete_description", { title: entry.item.title }),
        actions: [
          { id: "cancel", label: t("common.cancel"), role: "cancel" },
          { id: "delete", label: t("common.delete"), role: "destructive" },
        ],
      });
      if (confirmed.action === "delete") {
        removeMusicRecent(key);
        feedback.set(t("music.recent_deleted", { title: entry.item.title }));
      }
    }
  }

  async function openPlaylistTrackActions(playlistId: string, track: MusicLibraryTrack, index: number) {
    const playlist = findMusicPlaylist(playlistId);
    if (!playlist) return;
    const actions: AlertDialogAction[] = [
      { id: "play", label: t("music.play"), role: "default" },
      { id: "add", label: t("music.playlist_add_to"), role: "default" },
    ];
    if (index > 0) actions.push({ id: "up", label: t("music.playlist_move_up"), role: "default" });
    if (index < playlist.tracks.length - 1) {
      actions.push({ id: "down", label: t("music.playlist_move_down"), role: "default" });
    }
    actions.push({ id: "remove", label: t("music.playlist_remove_track"), role: "destructive" });
    actions.push({ id: "cancel", label: t("common.cancel"), role: "cancel" });

    const picked = await AlertDialog.show({
      title: track.item.title,
      description: `${track.item.artist ?? t("music.unknown_artist")} · ${playlist.title}`,
      presentation: "actionSheet",
      actions,
    });
    if (picked.action === "play") {
      playLibraryTracks(playlist.tracks, musicTrackKey(track));
    } else if (picked.action === "add") {
      openAddToPlaylist(track);
    } else if (picked.action === "up") {
      moveMusicPlaylistTrack(playlist.id, index, index - 1);
    } else if (picked.action === "down") {
      moveMusicPlaylistTrack(playlist.id, index, index + 1);
    } else if (picked.action === "remove") {
      if (removeTrackFromMusicPlaylist(playlist.id, musicTrackKey(track))) {
        feedback.set(t("music.playlist_track_removed", { title: track.item.title }));
      }
    }
  }

  async function openTrackActions(ctx: TrackContext) {
    if (ctx.kind === "search") {
      await openSearchActions(ctx.entry, ctx.index);
    } else if (ctx.kind === "recent") {
      await openRecentActions(ctx.entry);
    } else {
      await openPlaylistTrackActions(ctx.playlistId, ctx.track, ctx.index);
    }
  }

  function handleKeyDown(e: KeyEvent) {
    if (e.repeat) return;
    if (e.key === "m" || e.key === "M" || e.key === "ContextMenu" || e.key === "Menu") {
      const ctx = focusedTrack();
      if (ctx) void openTrackActions(ctx);
    }
  }

  effect(() => () => {
    generation++;
    controller?.abort();
    controller = null;
  });

  return (
    <View class="min-h-0 flex-1 flex-col" onKeyDown={handleKeyDown}>
      <View class={`flex-col ${GAP.compact} ${gutterX()} pb-2 pt-4`}>
        <View class="flex-row items-center gap-2">
          <IconButton
            icon="back"
            label={view() === "home" ? t("common.back") : t("music.go_back_library")}
            variant="ghost"
            onPress={goBack}
          />
          <View class="min-w-0 flex-1 flex-col">
            <Text class={`${formFactor() === "phone" ? "text-[17px] font-semibold" : "text-[27px] font-bold"} text-foreground`}>{t("music.title")}</Text>
            <Text class="text-[13px] text-muted-foreground">
              {sourceCount() > 0 ? t("music.sources_line", { count: sourceCount() }) : t("music.no_sources")}
            </Text>
          </View>
          <Button
            label={t("music.manage_sources")}
            icon="gear"
            size="sm"
            variant="secondary"
            onPress={() => openSettingsSection("music")}
          />
        </View>

        <If when={view() !== "add-to-playlist"}>
          <View class="flex-row items-center gap-2">
            <View class="min-w-0 flex-1">
              <Input
                value={keyword()}
                placeholder={t("music.search_placeholder")}
                onChange={({ value }) => onKeywordChange(value)}
                onSubmit={({ text }) => submit(text)}
                returnKeyType="search"
                class="w-full rounded-full bg-secondary px-4 py-3 text-[15px] text-foreground"
              />
            </View>
            <Button
              label={t("main.search")}
              icon={phone() ? undefined : "search"}
              size={phone() ? "sm" : "md"}
              variant="primary"
              class="shrink-0"
              onPress={() => submit()}
            />
          </View>
        </If>

        <If when={feedback()}>
          {(text) => <Text class="px-1 text-[13px] text-primary line-clamp-2">{text()}</Text>}
        </If>
        <If when={notice()}>
          {(text) => <Text class="px-1 text-[13px] text-destructive line-clamp-2">{text()}</Text>}
        </If>
      </View>

      <If when={sourceCount() === 0}>
        <View class="flex-1 items-center justify-center">
          <Empty icon="mic" title={t("music.no_sources")} description={t("music.no_sources_hint")}>
            <Button label={t("music.manage_sources")} variant="primary" onPress={() => openSettingsSection("music")} />
          </Empty>
        </View>
      </If>

      <If when={sourceCount() > 0 && view() === "home"}>
        <Scroll class="flex-1">
          <View class={`flex-col ${GAP.section} py-3`}>
            <If when={recentPreview().length > 0}>
              <View class="flex-col gap-2">
                <View class={`flex-row items-center gap-2 ${gutterX()}`}>
                  <Text class={`min-w-0 flex-1 ${phone() ? "text-[17px]" : "text-[20px]"} font-bold text-foreground line-clamp-1`}>
                    {t("music.recent_title")}
                  </Text>
                  <Button
                    label={t("music.recent_play_all")}
                    icon="play"
                    size="sm"
                    variant="secondary"
                    onPress={playRecentAll}
                  />
                  <If when={musicRecent().length > MUSIC_RECENT_PREVIEW_LIMIT}>
                    <Button
                      label={t("music.recent_view_all")}
                      icon="forward"
                      size="sm"
                      variant="ghost"
                      onPress={openRecentView}
                    />
                  </If>
                </View>
                <Scroll horizontal class="w-full" scrollbar={false}>
                  <View class="flex-row gap-3" style={{ paddingHorizontal: gutter(), paddingVertical: 4 }}>
                    <Each of={recentPreview()} key={(entry) => musicTrackKey(entry)}>
                      {(entry) => (
                        <RecentCard
                          entry={entry()}
                          unavailable={!isTrackAvailable(entry())}
                          onPress={() => playRecentEntry(entry())}
                          onLongPress={() => void openRecentActions(entry())}
                          onFocus={() =>
                            focusedTrack.set({
                              kind: "recent",
                              key: `recent:${musicTrackKey(entry())}`,
                              entry: entry(),
                            })
                          }
                          onBlur={() => focusedTrack.set(null)}
                        />
                      )}
                    </Each>
                  </View>
                </Scroll>
              </View>
            </If>

            <View class="flex-col gap-2">
              <View class={`flex-row items-center gap-2 ${gutterX()}`}>
                <Text class={`min-w-0 flex-1 ${phone() ? "text-[17px]" : "text-[20px]"} font-bold text-foreground line-clamp-1`}>
                  {t("music.playlists_title")}
                </Text>
                <Button
                  label={t("music.playlist_new")}
                  icon="plus"
                  size="sm"
                  variant="secondary"
                  onPress={() => openPlaylistForm("create")}
                />
              </View>
              <If
                when={musicPlaylists().length > 0}
                else={
                  <View class={gutterX()}>
                    <Card padded>
                      <View class="flex-col gap-2">
                        <Text class="text-[15px] font-semibold text-foreground">{t("music.playlists_empty")}</Text>
                        <Text class="text-[13px] text-muted-foreground">{t("music.playlists_empty_hint")}</Text>
                      </View>
                    </Card>
                  </View>
                }
              >
                <Scroll horizontal class="w-full" scrollbar={false}>
                  <View class="flex-row gap-3" style={{ paddingHorizontal: gutter(), paddingVertical: 4 }}>
                    <Each of={musicPlaylists()} key={(playlist) => playlist.id}>
                      {(playlist) => (
                        <PlaylistCard
                          playlist={playlist()}
                          onPress={() => openPlaylist(playlist())}
                          onFocus={() => focusedTrack.set(null)}
                          onBlur={() => focusedTrack.set(null)}
                        />
                      )}
                    </Each>
                  </View>
                </Scroll>
              </If>
            </View>
          </View>
          <TabBarSpacer />
          <View class="h-16" />
        </Scroll>
      </If>

      <If when={sourceCount() > 0 && view() === "search"}>
        <If when={searchTargetPlaylist()}>
          {(playlist: () => MusicPlaylist) => (
            <View class={`${gutterX()} pb-2`}>
              <Card padded>
                <Text class="text-[13px] font-semibold text-primary">
                  {t("music.playlist_add_songs_hint", { name: playlist().title })}
                </Text>
              </Card>
            </View>
          )}
        </If>

        <If when={query().trim() === ""}>
          <Scroll class="flex-1">
            <View class={`flex-col ${GAP.compact} ${gutterX()} py-3`}>
              <Card padded>
                <View class={`flex-col ${GAP.compact}`}>
                  <Text class="text-[15px] font-semibold text-foreground">{t("music.search_hint_title")}</Text>
                  <Text class="text-[13px] text-muted-foreground">{t("music.search_hint")}</Text>
                </View>
              </Card>
            </View>
            <TabBarSpacer />
          </Scroll>
        </If>

        <If when={query().trim() !== ""}>
          <If when={state().loading && state().items.length === 0}>
            <View class="flex-1 items-center justify-center gap-3">
              <Spinner size="md" tone="muted" />
              <Text class="text-[15px] text-muted-foreground">{t("music.loading")}</Text>
            </View>
          </If>

          <If when={!state().loading && state().error !== null && state().items.length === 0}>
            <View class="flex-1 items-center justify-center">
              <Empty icon="alert" title={t("music.failed")} description={state().error ?? undefined}>
                <Button label={t("common.retry")} variant="secondary" onPress={() => void runSearch(query())} />
              </Empty>
            </View>
          </If>

          <If when={state().loaded && !state().loading && state().error === null && state().items.length === 0}>
            <View class="flex-1 items-center justify-center">
              <Empty icon="mic" title={t("music.no_results")} description={query()} />
            </View>
          </If>

          <If when={state().items.length > 0}>
            <View class={`flex-row items-center justify-between ${gutterX()} pb-1`}>
              <Text class="text-[15px] font-semibold text-muted-foreground">{t("music.results")}</Text>
              <Text class="text-[12px] text-muted-foreground">{t("common.count", { count: state().items.length })}</Text>
            </View>
            <View class={`${gutterX()} pb-1`}>
              <Text class="text-[12px] text-muted-foreground">{t("music.track_more_hint")}</Text>
            </View>
            <Scroll class="flex-1">
              <View class={`flex-col ${GAP.compact} ${gutterX()} pb-4`}>
                <Each of={state().items} key={(entry, index) => `${entry.source.id}:${entry.item.id}:${index}`}>
                  {(entry, index) => {
                    const trackKey = () => `${entry().source.id}:${entry().item.id}:${index()}`;
                    return (
                      <Pressable
                        class="w-full rounded-(--radius)"
                        accessibilityLabel={t("music.play_track", { title: entry().item.title })}
                        onPress={() => playList(state().items, index())}
                        onLongPress={() => void openSearchActions(entry(), index())}
                        onFocus={() =>
                          focusedTrack.set({
                            kind: "search",
                            key: `search:${trackKey()}`,
                            entry: entry(),
                            index: index(),
                          })
                        }
                        onBlur={() => focusedTrack.set(null)}
                      >
                        <Card padded>
                          <View class="flex-row items-center gap-3">
                            <TrackArtwork track={trackFromResult(entry())} class="size-14 shrink-0" />
                            <View class="min-w-0 flex-1 flex-col gap-0.5">
                              <Text class={`${phone() ? "text-[15px]" : "text-[16px]"} font-semibold text-foreground line-clamp-1`}>
                                {entry().item.title}
                              </Text>
                              <Text class="text-[13px] text-muted-foreground line-clamp-1">
                                {entry().item.artist ?? t("music.unknown_artist")}
                              </Text>
                              <Text class="text-[12px] text-muted-foreground line-clamp-1">
                                {entry().sourceName}
                                {entry().item.duration ? ` · ${formatDuration(entry().item.duration)}` : ""}
                              </Text>
                            </View>
                            <If when={matchingId() === trackKey()}>
                              <View class="flex-row items-center gap-1.5">
                                <Spinner size="sm" tone="muted" />
                                <Text class="text-[12px] text-muted-foreground">{t("music.matching")}</Text>
                              </View>
                            </If>
                          </View>
                        </Card>
                      </Pressable>
                    );
                  }}
                </Each>
              </View>
              <TabBarSpacer />
            </Scroll>
          </If>
        </If>
      </If>

      <If when={sourceCount() > 0 && view() === "recent"}>
        <View class={`flex-col gap-1 ${gutterX()} pb-2`}>
          <View class="flex-row items-center gap-2">
            <Text class={`min-w-0 flex-1 ${phone() ? "text-[18px]" : "text-[22px]"} font-semibold text-foreground line-clamp-1`}>{t("music.recent_title")}</Text>
            <If when={musicRecent().length > 0}>
              <Button
                label={t("music.recent_play_all")}
                icon="play"
                size="sm"
                variant="secondary"
                onPress={playRecentAll}
              />
              <Button
                label={t("music.recent_clear")}
                icon="trash"
                size="sm"
                variant="danger"
                onPress={() => void clearRecent()}
              />
            </If>
          </View>
          <Text class="text-[12px] text-muted-foreground">
            {t("music.recent_summary", { count: musicRecent().length, shown: MUSIC_RECENT_PREVIEW_LIMIT })}
          </Text>
          <Text class="text-[12px] text-muted-foreground">{t("music.track_more_hint")}</Text>
        </View>
        <If
          when={musicRecent().length > 0}
          else={
            <View class="flex-1 items-center justify-center">
              <Empty icon="history" title={t("music.recent_empty")} description={t("music.recent_empty_hint")}>
                <Button label={t("music.go_back_library")} variant="secondary" onPress={goBack} />
              </Empty>
            </View>
          }
        >
          <Scroll class="flex-1">
            <View class={`flex-col ${GAP.compact} ${gutterX()} pb-4`}>
              <Each of={musicRecent()} key={(entry) => musicTrackKey(entry)}>
                {(entry) => (
                  <TrackRow
                    track={entry()}
                    trailing={formatPlayedAgo(entry().playedAt)}
                    unavailable={!isTrackAvailable(entry())}
                    accessibilityLabel={t("music.play_track", { title: entry().item.title })}
                    onPress={() => playRecentEntry(entry())}
                    onLongPress={() => void openRecentActions(entry())}
                    onFocus={() =>
                      focusedTrack.set({
                        kind: "recent",
                        key: `recent:${musicTrackKey(entry())}`,
                        entry: entry(),
                      })
                    }
                    onBlur={() => focusedTrack.set(null)}
                  />
                )}
              </Each>
            </View>
            <TabBarSpacer />
            <View class="h-16" />
          </Scroll>
        </If>
      </If>

      <If when={sourceCount() > 0 && view() === "playlist"}>
        <If
          when={activePlaylist()}
          else={
            <View class="flex-1 items-center justify-center">
              <Empty icon="list" title={t("music.playlists_empty")} description={t("music.playlists_empty_hint")}>
                <Button label={t("music.go_back_library")} variant="secondary" onPress={goBack} />
              </Empty>
            </View>
          }
        >
          {(playlist: () => MusicPlaylist) => (
            <Scroll class="flex-1">
              <View class={`flex-col ${GAP.compact} ${gutterX()} py-3`}>
                <View class="flex-row items-start gap-4">
                  <PlaylistArtwork playlist={playlist()} class="h-[132px] w-[132px] shrink-0" />
                  <View class="min-w-0 flex-1 flex-col gap-1.5">
                    <Text class={`${phone() ? "text-[19px]" : "text-[24px]"} font-bold text-foreground line-clamp-1`}>{playlist().title}</Text>
                    <Text class="text-[13px] text-muted-foreground">
                      {t("music.playlist_count", { count: playlist().tracks.length })}
                    </Text>
                    <Text class="text-[13px] text-muted-foreground line-clamp-2">
                      {playlist().description || t("music.playlist_empty_hint")}
                    </Text>
                    <View class="flex-row flex-wrap items-center gap-2 pt-1">
                      <Button
                        label={t("music.playlist_play_all")}
                        icon="play"
                        variant="primary"
                        disabled={playlist().tracks.length === 0}
                        onPress={() => playPlaylist(playlist())}
                      />
                      <Button
                        label={t("music.playlist_add_songs")}
                        icon="plus"
                        variant="secondary"
                        onPress={() => startAddSongs(playlist())}
                      />
                      <Button
                        label={t("music.playlist_rename")}
                        icon="edit"
                        size="sm"
                        variant="ghost"
                        onPress={() => openPlaylistForm("rename", playlist())}
                      />
                      <Button
                        label={t("music.playlist_delete")}
                        icon="trash"
                        size="sm"
                        variant="danger"
                        onPress={() => void deletePlaylist(playlist())}
                      />
                    </View>
                  </View>
                </View>

                <Text class="text-[12px] text-muted-foreground">{t("music.track_more_hint")}</Text>

                <If
                  when={playlist().tracks.length > 0}
                  else={
                    <Card padded>
                      <View class="flex-col gap-2">
                        <Text class="text-[15px] font-semibold text-foreground">{t("music.playlist_empty")}</Text>
                        <Text class="text-[13px] text-muted-foreground">{t("music.playlist_empty_hint")}</Text>
                      </View>
                    </Card>
                  }
                >
                  <View class={`flex-col ${GAP.compact}`}>
                    <Each of={playlist().tracks} key={(track, index) => `${musicTrackKey(track)}:${index}`}>
                      {(track, index) => (
                        <TrackRow
                          track={track()}
                          trailing={String(index() + 1).padStart(2, "0")}
                          unavailable={!isTrackAvailable(track())}
                          accessibilityLabel={t("music.play_track", { title: track().item.title })}
                          onPress={() => playLibraryTracks(playlist().tracks, musicTrackKey(track()))}
                          onLongPress={() => void openPlaylistTrackActions(playlist().id, track(), index())}
                          onFocus={() =>
                            focusedTrack.set({
                              kind: "playlist",
                              key: `playlist:${playlist().id}:${musicTrackKey(track())}:${index()}`,
                              playlistId: playlist().id,
                              track: track(),
                              index: index(),
                            })
                          }
                          onBlur={() => focusedTrack.set(null)}
                        />
                      )}
                    </Each>
                  </View>
                </If>
              </View>
              <TabBarSpacer />
              <View class="h-16" />
            </Scroll>
          )}
        </If>
      </If>

      <If when={sourceCount() > 0 && view() === "add-to-playlist"}>
        <Scroll class="flex-1">
          <View class={`flex-col ${GAP.compact} ${gutterX()} py-3`}>
            <Text class={`${phone() ? "text-[18px]" : "text-[22px]"} font-semibold text-foreground`}>{t("music.playlist_pick_title")}</Text>
            <Text class="text-[13px] text-muted-foreground">
              {pendingAdd()
                ? t("music.playlist_pick_hint", { title: pendingAdd()!.item.title })
                : ""}
            </Text>

            <If
              when={musicPlaylists().length > 0}
              else={
                <Card padded>
                  <View class="flex-col gap-2">
                    <Text class="text-[15px] font-semibold text-foreground">{t("music.playlists_empty")}</Text>
                    <Text class="text-[13px] text-muted-foreground">{t("music.playlist_pick_empty")}</Text>
                    <View class="flex-row">
                      <Button
                        label={t("music.playlist_new")}
                        icon="plus"
                        variant="primary"
                        onPress={() => openPlaylistForm("create")}
                      />
                    </View>
                  </View>
                </Card>
              }
            >
              <View class={`flex-col ${GAP.compact} pt-1`}>
                <Each of={musicPlaylists()} key={(playlist) => playlist.id}>
                  {(playlist) => (
                    <Pressable
                      class="w-full rounded-(--radius)"
                      accessibilityLabel={t("music.playlist_add_to_named", { name: playlist().title })}
                      onPress={() => pickPlaylistForPending(playlist())}
                      onFocus={() => focusedTrack.set(null)}
                      onBlur={() => focusedTrack.set(null)}
                    >
                      <Card padded>
                        <View class="flex-row items-center gap-3">
                          <PlaylistArtwork playlist={playlist()} class="size-12 shrink-0" />
                          <View class="min-w-0 flex-1 flex-col gap-0.5">
                            <Text class={`${phone() ? "text-[15px]" : "text-[16px]"} font-semibold text-foreground line-clamp-1`}>
                              {playlist().title}
                            </Text>
                            <Text class="text-[12px] text-muted-foreground">
                              {t("music.playlist_count", { count: playlist().tracks.length })}
                            </Text>
                          </View>
                          <Icon name="plus" size="md" tone="muted" />
                        </View>
                      </Card>
                    </Pressable>
                  )}
                </Each>
                <View class="flex-row pt-2">
                  <Button
                    label={t("music.playlist_new")}
                    icon="plus"
                    variant="secondary"
                    onPress={() => openPlaylistForm("create")}
                  />
                </View>
              </View>
            </If>
          </View>
          <TabBarSpacer />
          <View class="h-16" />
        </Scroll>
      </If>

      <If when={playlistForm()}>
        {(form: () => PlaylistFormState) => (
          <Sheet
            open={true}
            accessibilityLabel={form().mode === "rename" ? t("music.playlist_rename") : t("music.playlist_new")}
            onOpenChange={({ open }) => {
              if (!open) closePlaylistForm();
            }}
            onCancel={closePlaylistForm}
            popupClass="rounded-t-3xl bg-background p-6"
            backdropClass="bg-black/60"
            footer={
              <View class="flex-row items-center justify-end gap-2">
                <Button label={t("common.cancel")} variant="ghost" onPress={closePlaylistForm} />
                <Button
                  label={form().mode === "rename" ? t("common.save") : t("music.playlist_create")}
                  variant="primary"
                  onPress={submitPlaylistForm}
                />
              </View>
            }
          >
            <View class="flex-col gap-4">
              <Text class={`${phone() ? "text-[18px]" : "text-[22px]"} font-bold text-foreground`}>
                {form().mode === "rename" ? t("music.playlist_rename") : t("music.playlist_new")}
              </Text>
              <Input
                testID="music-playlist-name-input"
                value={form().title}
                placeholder={t("music.playlist_name_placeholder")}
                accessibilityLabel={t("music.playlist_name_placeholder")}
                autoFocus={true}
                onChange={({ value }) =>
                  playlistForm.update((current) => (current ? { ...current, title: value } : current))
                }
                onSubmit={() => submitPlaylistForm()}
                returnKeyType="done"
                class="w-full rounded-xl bg-secondary px-4 py-3 text-[16px] text-foreground"
              />
              <View class="flex-col gap-2">
                <Text class="text-[13px] text-muted-foreground">{t("music.playlist_color")}</Text>
                <View class="flex-row items-center gap-3">
                  <Each of={MUSIC_PLAYLIST_COLORS} key={(color) => `${color.c1}:${color.c2}`}>
                    {(color, index) => (
                      <Pressable
                        class="rounded-2xl"
                        accessibilityLabel={t("music.playlist_color_option", { index: index() + 1 })}
                        onPress={() =>
                          playlistForm.update((current) =>
                            current ? { ...current, colorIndex: index() } : current,
                          )
                        }
                      >
                        <View
                          class={`h-14 w-14 items-center justify-center rounded-2xl border-2 ${
                            form().colorIndex === index() ? "border-primary" : "border-transparent"
                          }`}
                          style={{ backgroundImage: `linear-gradient(135deg, ${color().c1}, ${color().c2})` }}
                        >
                          <If when={form().colorIndex === index()}>
                            <Icon name="check" size="md" tone="on-primary" />
                          </If>
                        </View>
                      </Pressable>
                    )}
                  </Each>
                </View>
              </View>
              <If when={playlistFormError()}>
                {(error: () => string) => <Text class="text-[13px] text-destructive">{error()}</Text>}
              </If>
            </View>
          </Sheet>
        )}
      </If>
    </View>
  );
}
