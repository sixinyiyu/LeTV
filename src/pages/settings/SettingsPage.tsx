// Settings: two-column on TV / tablet / desktop (categories + content) and a grouped list on phone.
// 通用: TV mode + language; 资源集与频道: ChannelsPage; 影视源/直播源/音乐源/能力插件: subpages; 关于: app version.
import { appInfo, cleanup, effect, type JSX, Scroll, signal, Text, View } from "nsh";
import { Torrent } from "tv-torrent";
import { t, uiLanguage } from "../../core/i18n";
import { clearCatalogPageCache, clearHomeCache, homeCatalog, listPlugins } from "../../core/plugins";
import {
  languagePref,
  rootBack,
  selectRootTab,
  selectSettingsSection,
  setLanguagePref,
  setTvModePref,
  settingsSection,
  tvModePref,
  type LanguagePref,
  type SettingsSection,
  type TvModePref,
} from "../../core/prefs";
import {
  Button,
  Card,
  formFactor,
  GAP,
  gutterX,
  Icon,
  Pressable,
  TabBarSpacer,
} from "../../components/ui";
import { ChannelsPage } from "./ChannelsPage";
import { SourcesPage } from "../sources/SourcesPage";
import { LiveSourcesPage } from "../live/LiveSourcesPage";
import { MusicSourcesPage } from "../music/MusicSourcesPage";
import { PluginsPage } from "../plugins/PluginsPage";
import { playbackSources } from "../../core/sources";
import { initialScrollOffset, rememberScrollOffset, resetScrollMemory } from "./scroll-memory";
import { clearLivePlaylistCache, liveSources } from "../../core/live";
import { musicPlayerThemePref, musicSources, setMusicPlayerThemePref, type MusicPlayerTheme } from "../../core/music";
import { favoriteItems } from "../../core/library/favorites";

const tvModes = (): readonly { id: TvModePref; label: string }[] => [
  { id: "auto", label: t("tv.mode_auto") },
  { id: "on", label: t("tv.mode_on") },
  { id: "off", label: t("tv.mode_off") },
];

const languages = (): readonly { id: LanguagePref; label: string }[] => [
  { id: "", label: t("language.system") },
  { id: "zh", label: t("language.name.zh") },
  { id: "en", label: t("language.name.en") },
];

const musicThemes = (): readonly { id: MusicPlayerTheme; label: string }[] => [
  { id: "ambient", label: t("music.theme_ambient") },
  { id: "dark", label: t("music.theme_dark") },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0 ? `${Math.round(value)} B` : `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

function ChoiceButtons<T extends string>(props: {
  value: T;
  choices: readonly { id: T; label: string }[];
  onChoose: (id: T) => void;
  /** Phones share the row width evenly so three language choices never wrap onto a second line. */
  stretch?: boolean;
}) {
  return (
    <View class={`flex-row items-center gap-2 ${props.stretch ? "" : "flex-wrap"}`}>
      <Each of={props.choices} key={(choice) => choice.id}>
        {(choice) => (
          <Button
            label={choice().label}
            size="sm"
            variant={props.value === choice().id ? "primary" : "secondary"}
            fill={props.stretch}
            onPress={() => props.onChoose(choice().id)}
          />
        )}
      </Each>
    </View>
  );
}

function SettingRow(props: { title: string; hint?: string; children: JSX.Element }) {
  return (
    <View class="flex-row items-center justify-between gap-4 py-3">
      <View class="min-w-0 flex-1 flex-col gap-0.5">
        <Text class="text-[15px] font-semibold text-foreground">{props.title}</Text>
        <If when={props.hint}>{(hint) => <Text class="text-[12px] text-muted-foreground">{hint()}</Text>}</If>
      </View>
      {props.children}
    </View>
  );
}

function StorageCacheSettings() {
  const magnetUsage = signal<{ bytes: number; limitBytes: number } | null>(null);
  const message = signal("");
  const clearingMagnet = signal(false);

  effect(() => {
    let active = true;
    try {
      void Torrent.cacheUsage().then(
        (usage) => {
          if (active) magnetUsage.set({ bytes: usage.bytes, limitBytes: usage.limitBytes });
        },
        () => {
          if (active) magnetUsage.set(null);
        },
      );
    } catch {
      magnetUsage.set(null);
    }
    return () => {
      active = false;
    };
  });

  const clearContent = () => {
    clearHomeCache();
    clearCatalogPageCache();
    clearLivePlaylistCache();
    message.set(t("settings.cache_cleared"));
  };

  const clearMagnet = () => {
    if (clearingMagnet()) return;
    clearingMagnet.set(true);
    message.set("");
    try {
      void Torrent.clearCache().then(
        () => {
          clearingMagnet.set(false);
          magnetUsage.update((current) => ({ bytes: 0, limitBytes: current?.limitBytes ?? 0 }));
          message.set(t("settings.magnet_cache_cleared"));
        },
        (error) => {
          clearingMagnet.set(false);
          message.set(t("settings.cache_clear_failed"));
          console.warn("clearing torrent cache failed", error);
        },
      );
    } catch (error) {
      clearingMagnet.set(false);
      message.set(t("settings.cache_clear_failed"));
      console.warn("clearing torrent cache failed", error);
    }
  };

  const magnetHint = () => {
    const usage = magnetUsage();
    return usage
      ? t("settings.magnet_cache_line", {
          size: formatBytes(usage.bytes),
          limit: formatBytes(usage.limitBytes),
        })
      : t("settings.magnet_cache_hint");
  };

  return (
    <View class={`flex-col ${GAP.compact}`}>
      <Text class="text-[15px] font-semibold text-muted-foreground">{t("settings.storage_cache")}</Text>
      <SettingRow title={t("settings.content_cache")} hint={t("settings.content_cache_hint")}>
        <Button label={t("settings.clear_cache")} size="sm" variant="secondary" onPress={clearContent} />
      </SettingRow>
      <SettingRow title={t("settings.magnet_cache")} hint={magnetHint()}>
        <Button
          label={t("settings.clear_magnet_cache")}
          size="sm"
          variant="secondary"
          busy={clearingMagnet()}
          onPress={clearMagnet}
        />
      </SettingRow>
      <If when={message()}>{(text) => <Text class="text-[12px] text-muted-foreground">{text()}</Text>}</If>
    </View>
  );
}

function EntryRow(props: { title: string; hint: string; onPress: () => void }) {
  return (
    <Pressable onPress={props.onPress} accessibilityLabel={props.title} class="rounded-xl">
      <View class="flex-row items-center gap-3 py-3">
        <View class="min-w-0 flex-1 flex-col gap-0.5">
          <Text class="text-[15px] font-semibold text-foreground">{props.title}</Text>
          <Text class="text-[12px] text-muted-foreground line-clamp-1">{props.hint}</Text>
        </View>
        <Icon name="forward" size="sm" tone="muted" />
      </View>
    </Pressable>
  );
}

function CategoryButton(props: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityLabel={props.label}
      class={`rounded-xl px-4 py-3 ${props.active ? "bg-primary/15" : ""}`}
    >
      <Text class={`text-[16px] ${props.active ? "font-bold text-foreground" : "font-medium text-muted-foreground"}`}>
        {props.label}
      </Text>
    </Pressable>
  );
}

function PhoneSettings(props: {
  version: string;
  homeName: string;
  pluginCount: number;
  sourceCount: number;
  liveSourceCount: number;
  musicSourceCount: number;
  favoriteCount: number;
  onChannels: () => void;
  onSources: () => void;
  onLive: () => void;
  onMusic: () => void;
  onPlugins: () => void;
}) {
  return (
    <View class={`flex-col ${GAP.section} ${gutterX()}`}>
      <Card padded>
        <View class={`flex-col ${GAP.compact}`}>
          <Text class="text-[15px] font-semibold text-muted-foreground">{t("settings.general")}</Text>
          <View class="flex-col gap-1">
            <Text class="text-[14px] font-semibold text-foreground">{t("tv.mode")}</Text>
            <ChoiceButtons stretch value={tvModePref()} choices={tvModes()} onChoose={setTvModePref} />
          </View>
          <View class="flex-col gap-1">
            <Text class="text-[14px] font-semibold text-foreground">{t("language.title")}</Text>
            <ChoiceButtons stretch value={languagePref()} choices={languages()} onChoose={setLanguagePref} />
          </View>
          <View class="flex-col gap-1">
            <Text class="text-[14px] font-semibold text-foreground">{t("music.theme")}</Text>
            <Text class="text-[12px] text-muted-foreground">{t("music.theme_hint")}</Text>
            <ChoiceButtons
              stretch
              value={musicPlayerThemePref()}
              choices={musicThemes()}
              onChoose={setMusicPlayerThemePref}
            />
          </View>
        </View>
      </Card>

      <Card padded>
        <View class={`flex-col ${GAP.compact}`}>
          <EntryRow
            title={t("settings.home_channels")}
            hint={t("settings.home_source_line", { name: props.homeName })}
            onPress={props.onChannels}
          />
          <EntryRow
            title={t("settings.sources")}
            hint={t("settings.sources_line", { count: props.sourceCount })}
            onPress={props.onSources}
          />
          <EntryRow
            title={t("settings.live_sources")}
            hint={t("settings.live_sources_line", { count: props.liveSourceCount })}
            onPress={props.onLive}
          />
          <EntryRow
            title={t("settings.music_sources")}
            hint={t("settings.music_sources_line", { count: props.musicSourceCount })}
            onPress={props.onMusic}
          />
          <EntryRow
            title={t("favorites.title")}
            hint={props.favoriteCount > 0 ? t("favorites.count", { count: props.favoriteCount }) : t("favorites.empty")}
            onPress={() => selectRootTab("favorites")}
          />
          <EntryRow
            title={t("settings.plugins")}
            hint={t("settings.plugins_line", { count: props.pluginCount })}
            onPress={props.onPlugins}
          />
          <View class="pt-1">
            <Text class="text-[14px] font-semibold text-foreground">LeTV</Text>
            {props.version ? (
              <Text class="text-[12px] text-muted-foreground">{t("about.version", { version: props.version })}</Text>
            ) : null}
          </View>
        </View>
      </Card>
      <Card padded>
        <StorageCacheSettings />
      </Card>
    </View>
  );
}

function SettingsRoot(props: {
  section: () => SettingsSection;
  onSection: (section: SettingsSection) => void;
  onChannels: () => void;
  onSources: () => void;
  onLive: () => void;
  onMusic: () => void;
}) {
  const phone = () => formFactor() === "phone";
  const section = () => props.section();
  const version = appInfo().version ?? "";
  const homeName = () => homeCatalog(uiLanguage())?.name ?? t("channels.no_source");
  const pluginCount = () => listPlugins(uiLanguage()).length;
  const sourceCount = () => playbackSources().length;
  const liveSourceCount = () => liveSources().length;
  const musicSourceCount = () => musicSources().length;
  const favoriteCount = () => favoriteItems().length;
  const offset = initialScrollOffset("settings.root");

  return (
    <Scroll
      class="flex-1"
      contentOffset={offset > 0 ? { y: offset } : undefined}
      onScroll={(event) => rememberScrollOffset("settings.root", event.offset.y)}
      scrollEventThrottle={100}
    >
      <View class={`${GAP.section} py-4`}>
        <View class={`flex-row items-center justify-between ${gutterX()}`}>
          <View class="min-w-0 flex-1 flex-row items-center gap-2">
            <Text class="text-[27px] font-bold text-foreground">{t("settings.title")}</Text>
            <Text class="text-[13px] text-muted-foreground">LeTV</Text>
          </View>
        </View>

        <If
          when={!phone()}
          else={
            <PhoneSettings
              version={version}
              homeName={homeName()}
              pluginCount={pluginCount()}
              sourceCount={sourceCount()}
              liveSourceCount={liveSourceCount()}
              musicSourceCount={musicSourceCount()}
              favoriteCount={favoriteCount()}
              onChannels={props.onChannels}
              onSources={props.onSources}
              onLive={props.onLive}
              onMusic={props.onMusic}
              onPlugins={() => props.onSection("plugins")}
            />
          }
        >
          <View class={`flex-row items-start ${GAP.section} ${gutterX()}`}>
            <View class="w-[230px] shrink-0 flex-col gap-1">
              <CategoryButton
                label={t("settings.general")}
                active={section() === "general"}
                onPress={() => props.onSection("general")}
              />
              <CategoryButton label={t("settings.home_channels")} active={false} onPress={props.onChannels} />
              <CategoryButton label={t("settings.sources")} active={false} onPress={props.onSources} />
              <CategoryButton label={t("settings.live_sources")} active={false} onPress={props.onLive} />
              <CategoryButton label={t("settings.music_sources")} active={false} onPress={props.onMusic} />
              <CategoryButton label={t("settings.plugins")} active={false} onPress={() => props.onSection("plugins")} />
              <CategoryButton
                label={t("settings.about")}
                active={section() === "about"}
                onPress={() => props.onSection("about")}
              />
            </View>

            <View class="min-w-0 flex-1">
              <Card padded>
                <If
                  when={section() === "general"}
                  else={
                    <View class={`flex-col ${GAP.compact}`}>
                      <Text class="text-[15px] font-semibold text-muted-foreground">{t("settings.about")}</Text>
                      <Text class="text-[22px] font-bold text-foreground">LeTV</Text>
                      <If when={!!version}>
                        {(v) => (
                          <Text class="text-[13px] text-muted-foreground">
                            {t("about.version", {
                              version: `${v()}${appInfo().build ? ` (build ${appInfo().build})` : ""}`,
                            })}
                          </Text>
                        )}
                      </If>
                      <View class="pt-3">
                        <StorageCacheSettings />
                      </View>
                    </View>
                  }
                >
                  <View class={`flex-col ${GAP.compact}`}>
                    <Text class="text-[15px] font-semibold text-muted-foreground">{t("settings.general")}</Text>
                    <SettingRow title={t("tv.mode")} hint={t("settings.tv_mode_hint")}>
                      <ChoiceButtons value={tvModePref()} choices={tvModes()} onChoose={setTvModePref} />
                    </SettingRow>
                    <SettingRow title={t("language.title")} hint={t("settings.language_hint")}>
                      <ChoiceButtons value={languagePref()} choices={languages()} onChoose={setLanguagePref} />
                    </SettingRow>
                    <SettingRow title={t("music.theme")} hint={t("music.theme_hint")}>
                      <ChoiceButtons
                        value={musicPlayerThemePref()}
                        choices={musicThemes()}
                        onChoose={setMusicPlayerThemePref}
                      />
                    </SettingRow>
                    <EntryRow
                      title={t("settings.home_channels")}
                      hint={t("settings.home_source_line", { name: homeName() })}
                      onPress={props.onChannels}
                    />
                    <EntryRow
                      title={t("settings.sources")}
                      hint={t("settings.sources_line", { count: sourceCount() })}
                      onPress={props.onSources}
                    />
                    <EntryRow
                      title={t("settings.live_sources")}
                      hint={t("settings.live_sources_line", { count: liveSourceCount() })}
                      onPress={props.onLive}
                    />
                    <EntryRow
                      title={t("settings.music_sources")}
                      hint={t("settings.music_sources_line", { count: musicSourceCount() })}
                      onPress={props.onMusic}
                    />
                    <EntryRow
                      title={t("favorites.title")}
                      hint={favoriteCount() > 0 ? t("favorites.count", { count: favoriteCount() }) : t("favorites.empty")}
                      onPress={() => selectRootTab("favorites")}
                    />
                    <EntryRow
                      title={t("settings.plugins")}
                      hint={t("settings.plugins_line", { count: pluginCount() })}
                      onPress={() => props.onSection("plugins")}
                    />
                  </View>
                </If>
              </Card>
            </View>
          </View>
        </If>
      </View>
      <If when={phone()}>
        <TabBarSpacer />
      </If>
    </Scroll>
  );
}

export function SettingsPage() {
  cleanup(() => resetScrollMemory());
  const section = () => settingsSection();
  const setSection = (next: SettingsSection) => selectSettingsSection(next);
  const goBack = () => {
    if (!rootBack()) setSection("general");
  };
  return (
    <If
      when={section() === "plugins"}
      else={
        <If
          when={section() === "channels"}
          else={
            <If
              when={section() === "sources"}
              else={
                <If
                  when={section() === "live"}
                  else={
                    <If
                      when={section() === "music"}
                      else={
                        <SettingsRoot
                          section={section}
                          onSection={setSection}
                          onChannels={() => setSection("channels")}
                          onSources={() => setSection("sources")}
                          onLive={() => setSection("live")}
                          onMusic={() => setSection("music")}
                        />
                      }
                    >
                      <MusicSourcesPage onBack={goBack} />
                    </If>
                  }
                >
                  <LiveSourcesPage onBack={goBack} />
                </If>
              }
            >
              <SourcesPage onBack={goBack} />
            </If>
          }
        >
          <ChannelsPage onBack={goBack} />
        </If>
      }
    >
      <PluginsPage onBack={goBack} />
    </If>
  );
}
