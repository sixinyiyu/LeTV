// 直播页: source/group/channel navigation and playback for configured live sources (M3U / IPTV).
// Layout: a player + channel browser; wide screens put groups/channels in a left column, phones show the
// player on top and grouped channels below. Playback uses the native player with `live: true` so seek and
// watch-progress history stay disabled.
import { computed, effect, List, lifecycle, resource, signal, Text, View, windowSize } from "nsh";
import { Input } from "nsh/base";
import type { PlayMedia } from "tv-player";
import type { LiveChannel, LivePlaylist } from "tv-native";
import { ChannelLogo } from "../../components/ChannelLogo";
import { NativePlayer } from "../../components/NativePlayer";
import {
  Button,
  Card,
  Empty,
  formFactor,
  GAP,
  gutter,
  gutterX,
  IconButton,
  Page,
  Pressable,
  Skeleton,
  Spinner,
  TabBarSpacer,
} from "../../components/ui";
import { t, uiLanguage } from "../../core/i18n";
import { errorMessage } from "../../core/lib";
import {
  fetchLivePlaylist,
  liveChannelKey,
  liveGroups,
  livePluginOf,
  liveSelection,
  liveSources,
  setLiveSelection,
  tvboxLiveSources,
  type LiveSelection,
  type LiveSourceRecord,
} from "../../core/live";
import { openSettingsSection, rootBackOrHome, setBottomBarHidden, setScreenOrientations } from "../../core/prefs";
import { mainRouteIsTop, nav, rootStack, type TvBoxLiveRoute } from "../../router";

/** One channel row in the channel browser. */
function ChannelRow(props: {
  channel: LiveChannel;
  number?: number;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityLabel={props.channel.name}
      class={`rounded-xl px-3 py-2 ${props.active ? "bg-primary/15" : ""}`}
    >
      <View class="flex-row items-center gap-3">
        <If when={props.number}>
          {(number) => (
            <Text class="w-8 text-right text-[11px] font-semibold text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              {String(number()).padStart(3, "0")}
            </Text>
          )}
        </If>
        <ChannelLogo
          name={props.channel.name}
          logo={props.channel.logo}
          size="sm"
          active={props.active}
        />
        <View class="min-w-0 flex-1 flex-col">
          <Text
            class={`text-[15px] ${props.active ? "font-bold text-highlight" : "font-medium text-foreground"} line-clamp-1`}
          >
            {props.channel.name}
          </Text>
          <If when={props.channel.streams.length > 1}>
            <Text class="text-[11px] text-muted-foreground">
              {t("live.lines_count", { count: props.channel.streams.length })}
            </Text>
          </If>
        </View>
        <If when={props.active}>
          <View class="size-2 shrink-0 rounded-full bg-primary" />
        </If>
      </View>
    </Pressable>
  );
}

/** A group filter button. */
function GroupChip(props: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityLabel={props.label}
      class={`rounded-full px-3 py-1.5 ${props.active ? "bg-primary" : "bg-secondary"}`}
    >
      <Text class={`text-[13px] ${props.active ? "font-bold text-primary-foreground" : "font-medium text-muted-foreground"}`}>
        {props.label}
      </Text>
    </Pressable>
  );
}

/** Drops the built-in "直播源（…）" wrapper so source switchers show only the meaningful name. */
function liveSourceLabel(name: string): string {
  const trimmed = name.trim();
  const wrapped = /^(?:直播源|Live source)\s*[（(]\s*(.*?)\s*[）)]$/i.exec(trimmed);
  return wrapped ? wrapped[1] : trimmed;
}

/** A compact source switcher shown above the player. */
function SourceChip(props: { source: LiveSourceRecord; active: boolean; width?: number; onPress: () => void }) {
  const label = () => liveSourceLabel(props.source.name);
  const chip = (
    <Pressable
      onPress={props.onPress}
      accessibilityLabel={label()}
      class={`rounded-full px-3 py-1.5 ${props.active ? "bg-primary" : "bg-secondary"}`}
    >
      <Text class={`text-[13px] ${props.active ? "font-bold text-primary-foreground" : "font-medium text-muted-foreground"} line-clamp-1`}>
        {label()}
      </Text>
    </Pressable>
  );
  return props.width !== undefined ? <View class="flex-col" style={{ width: props.width }}>{chip}</View> : chip;
}

/** Loading skeleton mirroring the player + channel browser layout while the playlist loads. */
function LivePageSkeleton(props: { phone: boolean }) {
  const player = (
    <View class={`min-w-0 flex-col ${GAP.compact}`}>
      <Skeleton class="w-full rounded-(--radius)" style={{ aspectRatio: 16 / 9 }} />
      <View class="flex-row items-center gap-2">
        <View class="min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton class="h-5 w-1/3" round />
          <Skeleton class="h-3 w-1/2" round />
        </View>
        <Skeleton class="size-9 rounded-full" />
        <Skeleton class="size-9 rounded-full" />
      </View>
      <View class="flex-row items-center gap-2">
        <Skeleton class="h-7 w-16 rounded-full" />
        <Skeleton class="h-7 w-16 rounded-full" />
      </View>
    </View>
  );
  const browserRows = (
    <View class="flex-col gap-3">
      <Skeleton class="h-10 w-full rounded-xl" />
      <View class="flex-row flex-wrap gap-1.5">
        <Each of={[0, 1, 2, 3, 4]} key="index">
          {(_, index) => <Skeleton class={`h-7 rounded-full ${index() === 0 ? "w-16" : "w-14"}`} />}
        </Each>
      </View>
      <Each of={[0, 1, 2, 3, 4, 5, 6, 7]} key="index">
        {() => (
          <View class="flex-row items-center gap-3">
            <Skeleton class="size-8 shrink-0 rounded-lg" />
            <View class="min-w-0 flex-1 flex-col gap-1">
              <Skeleton class="h-4 w-2/3" round />
              <Skeleton class="h-3 w-1/3" round />
            </View>
          </View>
        )}
      </Each>
    </View>
  );
  return (
    <View class="min-h-0 flex-1" accessibilityElementsHidden>
      <If
        when={!props.phone}
        else={
          <View class="min-h-0 flex-1 flex-col gap-3">
            {player}
            <Card padded class="min-h-0 flex-1 flex-col">
              <View class="min-h-0 flex-1 flex-col">{browserRows}</View>
            </Card>
          </View>
        }
      >
        <View class={`min-h-0 flex-1 flex-row items-stretch ${GAP.section}`}>
          <View class="min-w-0 flex-1">{player}</View>
          <Card padded class="flex h-full w-[320px] shrink-0 flex-col">
            <View class="min-h-0 flex-1 flex-col">{browserRows}</View>
          </Card>
        </View>
      </If>
    </View>
  );
}

export interface LivePageProps {
  route?: TvBoxLiveRoute;
}

export function LivePage(props: LivePageProps = {}) {
  const phone = () => formFactor() === "phone";
  const refresh = signal(0);
  const query = signal("");
  const paused = signal(false);
  const fullscreen = signal(false);
  const muted = signal(false);
  const buffering = signal(false);
  const playerError = signal<string | null>(null);
  const background = signal(false);
  const wasPlaying = signal(true);
  const pendingKey = signal<string | null>(null);
  const osd = signal<{ name: string; group: string; number: number; pending: boolean } | null>(null);
  let zapTimer: ReturnType<typeof setTimeout> | null = null;
  let osdTimer: ReturnType<typeof setTimeout> | null = null;
  const clearZapTimer = () => {
    if (zapTimer !== null) {
      clearTimeout(zapTimer);
      zapTimer = null;
    }
  };
  const clearOsdTimer = () => {
    if (osdTimer !== null) {
      clearTimeout(osdTimer);
      osdTimer = null;
    }
  };
  effect(() => () => {
    clearZapTimer();
    clearOsdTimer();
  });
  effect(() => {
    const state = lifecycle();
    if (state === "background") {
      if (background()) return;
      wasPlaying.set(!paused());
      background.set(true);
      return;
    }
    if (state === "active" && background()) {
      background.set(false);
      paused.set(!wasPlaying());
      buffering.set(true);
      playerError.set(null);
    }
  });

  const scoped = () => Boolean(props.route);
  const scopedTopicId = () => props.route?.topicId ?? "";
  const scopedSelection = signal<LiveSelection>({
    sourceId: props.route?.liveId ?? null,
    group: "",
    channel: "",
    line: 0,
  });
  const selection = () => (scoped() ? scopedSelection() : liveSelection());
  const updateSelection = (patch: Partial<LiveSelection>) => {
    if (scoped()) scopedSelection.update((current) => ({ ...current, ...patch }));
    else setLiveSelection(patch);
  };
  const sources = () => (scoped() ? tvboxLiveSources(scopedTopicId()) : liveSources());
  const sourceById = (id: string) => sources().find((source) => source.id === id) ?? null;
  const selectedSource = computed(() => {
    const id = selection().sourceId;
    return (id ? sourceById(id) : null) ?? sources()[0] ?? null;
  });
  const playlistKey = computed(() => {
    const source = selectedSource();
    return source ? `${source.id}:${refresh()}` : null;
  });
  const playlist = resource(playlistKey, async (input, info) => {
    if (!input) return null;
    const cut = input.lastIndexOf(":");
    const sourceId = input.slice(0, cut);
    const force = Number(input.slice(cut + 1)) > 0;
    const source = sourceById(sourceId);
    if (!source) return null;
    const plugin = livePluginOf(source, uiLanguage());
    if (!plugin) throw new Error(t("live.plugin_missing"));
    return {
      sourceId: source.id,
      playlist: await fetchLivePlaylist(plugin, source.config, info.signal, { force }),
    };
  });
  const loaded = computed<LivePlaylist | null>(() => {
    const value = playlist();
    return value && value.sourceId === selectedSource()?.id ? value.playlist : null;
  });

  const channels = (): LiveChannel[] => loaded()?.channels ?? [];
  const groups = computed(() => liveGroups(channels()));
  const activeGroup = () => {
    const picked = selection().group;
    return groups().includes(picked) ? picked : groups()[0] ?? "";
  };
  const filtered = computed(() =>
    channels().filter((channel) => {
      if ((channel.group ?? "") !== activeGroup()) return false;
      const keyword = query().trim().toLowerCase();
      return !keyword || channel.name.toLowerCase().includes(keyword);
    }),
  );
  const pending = computed(() => {
    const key = pendingKey();
    return key ? channels().find((channel) => liveChannelKey(channel) === key) ?? null : null;
  });
  const channelNumber = (channel: LiveChannel | null): number => {
    if (!channel) return 0;
    const key = liveChannelKey(channel);
    const index = channels().findIndex((item) => liveChannelKey(item) === key);
    return index >= 0 ? index + 1 : 0;
  };
  const showOsd = (channel: LiveChannel, isPending: boolean) => {
    osd.set({
      name: channel.name,
      group: channel.group ?? "",
      number: channelNumber(channel),
      pending: isPending,
    });
    clearOsdTimer();
    if (!isPending) {
      osdTimer = setTimeout(() => {
        osdTimer = null;
        osd.set(null);
      }, 1600);
    }
  };
  const clearPending = () => {
    clearZapTimer();
    pendingKey.set(null);
  };
  const current = computed(() => {
    const picked = selection().channel;
    return filtered().find((channel) => liveChannelKey(channel) === picked) ?? filtered()[0] ?? null;
  });
  const lineIndex = () => {
    const channel = current();
    const count = channel?.streams.length ?? 0;
    return count > 0 ? Math.min(Math.max(selection().line, 0), count - 1) : 0;
  };
  const currentStream = () => {
    const channel = current();
    return channel?.streams[lineIndex()] ?? null;
  };
  const media = computed<PlayMedia | undefined>(() => {
    const source = selectedSource();
    const channel = current();
    const stream = currentStream();
    if (!source || !channel || !stream) return undefined;
    return {
      url: stream.url,
      headers: stream.headers ?? {},
      key: `live:${source.id}:${liveChannelKey(channel)}:${stream.url}`,
      connections: 1,
      renewable: false,
      expiresAt: null,
      subtitles: [],
      live: true,
    };
  });

  const resetPlayback = () => {
    paused.set(false);
    buffering.set(true);
    playerError.set(null);
  };
  const clearPendingState = () => {
    clearPending();
    clearOsdTimer();
    osd.set(null);
  };
  const commitChannel = (channel: LiveChannel) => {
    clearZapTimer();
    pendingKey.set(null);
    updateSelection({ channel: liveChannelKey(channel), line: 0 });
    resetPlayback();
    showOsd(channel, false);
  };
  const chooseSource = (id: string) => {
    clearPendingState();
    updateSelection({ sourceId: id, group: "", channel: "", line: 0 });
    query.set("");
    resetPlayback();
  };
  const chooseGroup = (group: string) => {
    clearPendingState();
    updateSelection({ group, channel: "", line: 0 });
    query.set("");
    resetPlayback();
  };
  const chooseChannel = (channel: LiveChannel) => {
    commitChannel(channel);
  };
  const chooseLine = (index: number) => {
    clearPendingState();
    updateSelection({ line: index });
    resetPlayback();
  };
  const reload = () => {
    clearPendingState();
    updateSelection({ channel: "", line: 0 });
    resetPlayback();
    refresh.update((value) => value + 1);
  };
  const stepChannel = (offset: number) => {
    const list = filtered();
    if (list.length === 0) return;
    const base = pending() ?? current() ?? list[0]!;
    const baseKey = liveChannelKey(base);
    const index = Math.max(0, list.findIndex((channel) => liveChannelKey(channel) === baseKey));
    const next = list[(index + offset + list.length) % list.length];
    if (!next) return;
    pendingKey.set(liveChannelKey(next));
    showOsd(next, true);
    clearZapTimer();
    zapTimer = setTimeout(() => {
      zapTimer = null;
      const target = pending();
      pendingKey.set(null);
      if (target) commitChannel(target);
    }, 600);
  };

  const groupLabel = (group: string) => group || t("live.ungrouped");

  const browserHeader = (
    <View class={`flex-col ${GAP.compact}`}>
      <Input
        value={query()}
        placeholder={t("live.search_placeholder")}
        onChange={({ value }) => query.set(value)}
        class="w-full rounded-xl bg-secondary px-3 py-2 text-[14px] text-foreground"
      />
      <View class="flex-row flex-wrap gap-1.5">
        <Each of={groups()} key={(group) => group}>
          {(group) => (
            <GroupChip
              label={groupLabel(group())}
              active={activeGroup() === group()}
              onPress={() => chooseGroup(group())}
            />
          )}
        </Each>
      </View>
    </View>
  );

  const channelList = () => (
    <List
      class="flex-1"
      each={filtered()}
      keyExtractor={(channel) => liveChannelKey(channel)}
      estimatedItemSize={58}
      header={() => browserHeader}
      contentStyle={{ paddingBottom: 16, rowGap: 2 }}
      empty={() => <Text class="px-2 py-4 text-[13px] text-muted-foreground">{t("live.no_channels")}</Text>}
      footer={() => <If when={phone()}><TabBarSpacer /></If>}
    >
      {(channel) => (
        <ChannelRow
          channel={channel()}
          number={channelNumber(channel())}
          active={current() !== null && liveChannelKey(current()!) === liveChannelKey(channel())}
          onPress={() => chooseChannel(channel())}
        />
      )}
    </List>
  );

  const phoneSourceColumns = () => formFactor() === "phone";
  const sourceChipWidth = () => Math.max(0, (windowSize().width - gutter() * 2 - 8) / 2);
  const playerMeta = () =>
    phone()
      ? current()?.group ?? ""
      : [selectedSource() ? liveSourceLabel(selectedSource()!.name) : "", current()?.group ?? ""].filter(Boolean).join(" · ");
  const playerControls = (
    <View class="flex-row items-center gap-2">
      <IconButton
        icon="refresh"
        label={t("live.refresh")}
        size={phone() ? "sm" : undefined}
        variant="ghost"
        onPress={reload}
      />
      <IconButton
        icon={paused() ? "play" : "pause"}
        label={paused() ? t("playback.resume") : t("playback.pause")}
        size={phone() ? "sm" : undefined}
        variant="secondary"
        onPress={() => paused.set(!paused())}
      />
      <IconButton
        icon="minus"
        label={t("live.prev_channel")}
        size={phone() ? "sm" : undefined}
        variant="secondary"
        onPress={() => stepChannel(-1)}
      />
      <IconButton
        icon="plus"
        label={t("live.next_channel")}
        size={phone() ? "sm" : undefined}
        variant="secondary"
        onPress={() => stepChannel(1)}
      />
      <IconButton
        icon="fullscreen"
        label={t("live.fullscreen")}
        size={phone() ? "sm" : undefined}
        variant="secondary"
        disabled={!media()}
        onPress={() => fullscreen.set(true)}
      />
    </View>
  );

  const playerCard = (
    <View class={fullscreen() ? "min-h-0 flex-1 flex-col bg-player" : `flex-col ${GAP.compact}`}>
      <View
        class={
          fullscreen()
            ? "min-h-0 flex-1 overflow-hidden bg-player"
            : "w-full overflow-hidden rounded-(--radius) bg-player"
        }
        style={fullscreen() ? undefined : { aspectRatio: 16 / 9 }}
      >
        <If
          when={media()}
          else={
            <View class="flex-1 items-center justify-center">
              <Empty icon="tv" title={t("live.choose_channel")} />
            </View>
          }
        >
          <If
            when={!background()}
            else={
              <View class="flex-1 items-center justify-center">
                <Spinner size="lg" tone="foreground" />
              </View>
            }
          >
            <NativePlayer
              testID="live-player-native"
              media={media()}
              paused={paused()}
              muted={muted()}
              resizeMode="fit"
              onLoadStart={() => buffering.set(true)}
              onLoad={() => {
                buffering.set(false);
                playerError.set(null);
              }}
              onBuffer={({ isBuffering }) => buffering.set(isBuffering)}
              onEnd={() => paused.set(true)}
              onError={({ message, code }) => playerError.set(message ?? code ?? t("common.failed"))}
              class="flex-1"
            />
          </If>
        </If>
        <If when={osd()}>
          {(info) => (
            <View class="absolute inset-x-0 top-4 items-center" style={{ pointerEvents: "none" }}>
              <View class="rounded-xl border border-foreground/10 bg-scrim/80 px-4 py-2 items-center">
                <Text class="text-[24px] font-bold text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
                  {String(info().number).padStart(3, "0")}
                </Text>
                <Text class="text-[15px] font-semibold text-foreground line-clamp-1">{info().name}</Text>
                <Text class="text-[11px] text-muted-foreground">
                  {[info().group, info().pending ? t("live.switching") : ""].filter(Boolean).join(" · ")}
                </Text>
              </View>
            </View>
          )}
        </If>
        <If when={fullscreen()}>
          <View class="absolute right-4 top-4 flex-row items-center gap-2">
            <IconButton
              icon={paused() ? "play" : "pause"}
              label={paused() ? t("playback.resume") : t("playback.pause")}
              variant="scrim"
              onPress={() => paused.set(!paused())}
            />
            <IconButton
              icon="fullscreen-exit"
              label={t("live.exit_fullscreen")}
              variant="scrim"
              onPress={() => fullscreen.set(false)}
            />
          </View>
        </If>
      </View>

      <If when={!fullscreen()}>
        <If
          when={phone()}
          else={
            <View class="flex-row items-center gap-2">
              <View class="min-w-0 flex-1 flex-col">
                <Text testID="live-current-name" class="text-[20px] font-bold text-foreground line-clamp-1">
                  {current()?.name ?? t("live.title")}
                </Text>
                <View class="flex-row items-center gap-2">
                  <Text testID="live-current-group" class="min-w-0 flex-1 text-[12px] text-muted-foreground line-clamp-1">
                    {playerMeta()}
                  </Text>
                  <If when={buffering() && media()}>
                    <Text class="shrink-0 text-[12px] text-highlight">{t("live.buffering")}</Text>
                  </If>
                  <If when={playerError()}>
                    {(message) => <Text class="min-w-0 flex-1 text-[12px] text-destructive line-clamp-1">{message()}</Text>}
                  </If>
                </View>
              </View>
              {playerControls}
            </View>
          }
        >
          <View class="flex-col gap-1">
            <Text testID="live-current-name" class="text-[16px] font-semibold text-foreground line-clamp-1">
              {current()?.name ?? t("live.title")}
            </Text>
            <View class="flex-row items-center gap-2">
              <View class="min-w-0 flex-1 flex-row items-center gap-2">
                <Text testID="live-current-group" class="min-w-0 flex-1 text-[12px] text-muted-foreground line-clamp-1">
                  {playerMeta()}
                </Text>
                <If when={buffering() && media()}>
                  <Text class="shrink-0 text-[12px] text-highlight">{t("live.buffering")}</Text>
                </If>
                <If when={playerError()}>
                  {(message) => <Text class="min-w-0 flex-1 text-[12px] text-destructive line-clamp-1">{message()}</Text>}
                </If>
              </View>
              {playerControls}
            </View>
          </View>
        </If>

        <If when={(current()?.streams.length ?? 0) > 1}>
          <View class="flex-row flex-wrap items-center gap-2">
            <Text class="text-[12px] text-muted-foreground">{t("live.lines")}</Text>
            <Each of={current()?.streams ?? []} key="index">
              {(stream, index) => (
                <Button
                  label={stream().name ?? `线路${index() + 1}`}
                  size="sm"
                  variant={lineIndex() === index() ? "primary" : "secondary"}
                  onPress={() => chooseLine(index())}
                />
              )}
            </Each>
          </View>
        </If>
      </If>
    </View>
  );

  const visible = () => {
    const routes = rootStack.routes();
    if (props.route) return routes[routes.length - 1]?.name === "tvbox-live";
    return mainRouteIsTop(routes);
  };
  const goBack = () => {
    if (fullscreen()) {
      fullscreen.set(false);
      return;
    }
    if (scoped()) nav.pop();
    else rootBackOrHome();
  };

  effect(() => {
    if (!phone() || !fullscreen() || !visible()) return;
    setScreenOrientations(["landscape"]);
    setBottomBarHidden(true);
    return () => {
      setScreenOrientations(null);
      setBottomBarHidden(false);
    };
  });

  const body = (
    <If when={visible()} else={<View class="flex-1" />}>
      <View class="min-h-0 flex-1 flex-col">
      <If when={!fullscreen()}>
        <View class={`flex-row items-center gap-2 ${gutterX()} pt-3`}>
          <IconButton icon="back" label={t("common.back")} variant="ghost" onPress={goBack} />
          <View class="min-w-0 flex-1 flex-row items-baseline gap-2">
            <Text class={`${formFactor() === "phone" ? "text-[17px] font-semibold" : "text-[27px] font-bold"} text-foreground`}>{t("live.title")}</Text>
            <If when={sources().length > 1 || scoped() ? selectedSource()?.name ?? null : null}>
              {(name) => <Text class="text-[13px] text-muted-foreground line-clamp-1">{liveSourceLabel(name())}</Text>}
            </If>
          </View>
          <IconButton icon="refresh" label={t("live.refresh")} variant="ghost" onPress={reload} />
          <If when={!scoped()}>
            <IconButton
              icon="gear"
              label={t("live.sources")}
              variant="ghost"
              onPress={() => openSettingsSection("live")}
            />
          </If>
        </View>
      </If>

      <If
        when={sources().length > 0}
        else={
          <View class="flex-1 items-center justify-center">
            <Empty
              icon="tv"
              title={scoped() ? t("live.topic_empty") : t("live.empty")}
              description={scoped() ? undefined : t("live.empty_hint")}
            >
              <If when={!scoped()}>
                <Button
                  label={t("live.add_source")}
                  icon="plus"
                  variant="primary"
                  onPress={() => openSettingsSection("live")}
                />
              </If>
              <If when={scoped()}>
                <Button label={t("common.back")} variant="secondary" onPress={goBack} />
              </If>
            </Empty>
          </View>
        }
      >
        <View class={fullscreen() ? "min-h-0 flex-1 flex-col bg-player" : `min-h-0 flex-1 flex-col ${GAP.section} ${gutterX()} py-3`}>
          <If when={!fullscreen() && sources().length > 1}>
            <View class="flex-row flex-wrap items-center gap-2">
              <Each of={sources()} key={(source) => source.id}>
                {(source) => (
                  <SourceChip
                    source={source()}
                    active={selectedSource()?.id === source().id}
                    width={phoneSourceColumns() ? sourceChipWidth() : undefined}
                    onPress={() => chooseSource(source().id)}
                  />
                )}
              </Each>
            </View>
          </If>

          <If
            when={playlist.error() === undefined || loaded() !== null}
            else={
              <View class="flex-1 items-center justify-center">
                <Empty icon="alert" title={t("live.load_failed", { reason: errorMessage(playlist.error()) })}>
                  <Button label={t("common.retry")} variant="secondary" onPress={reload} />
                  <If when={!scoped()}>
                    <Button
                      label={t("live.sources")}
                      variant="ghost"
                      onPress={() => openSettingsSection("live")}
                    />
                  </If>
                </Empty>
              </View>
            }
          >
            <If
              when={!!loaded() && !playlist.loading()}
              else={<LivePageSkeleton phone={phone()} />}
            >
              <View
                class={
                  fullscreen()
                    ? "min-h-0 flex-1 flex-col bg-player"
                    : phone()
                      ? "min-h-0 flex-1 flex-col gap-3"
                      : `min-h-0 flex-1 flex-row items-stretch ${GAP.section}`
                }
              >
                <View class={fullscreen() ? "min-h-0 flex-1" : phone() ? "w-full" : "min-w-0 flex-1"}>
                  {playerCard}
                </View>
                <If when={!fullscreen()}>
                  <Card padded class={phone() ? "min-h-0 flex-1 flex-col" : "flex h-full w-[320px] shrink-0 flex-col"}>
                    <View class="min-h-0 flex-1 flex-col">{channelList()}</View>
                  </Card>
                </If>
              </View>
            </If>
          </If>
        </View>
      </If>
      </View>
    </If>
  );

  if (props.route && (formFactor() === "phone" || formFactor() === "tablet")) {
    return (
      <Page
        title={t("live.title")}
        bar="none"
        popOnBack={!fullscreen()}
        onBackPress={() => {
          if (fullscreen()) {
            fullscreen.set(false);
            return;
          }
          nav.pop();
        }}
      >
        {body}
      </Page>
    );
  }
  return body;
}
