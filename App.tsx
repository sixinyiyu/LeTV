import { effect, mount, untracked, View } from "nsh";
import { NavStack } from "nsh/base";
import { BackHandler } from "nsh/mobile";
import { Window } from "nsh/desktop";
import { setLocale } from "nsh/i18n";
import { ChannelsLoader } from "./src/components/ChannelsLoader";
import { DesktopTitleBar } from "./src/components";
import { MusicMiniPlayer } from "./src/components/MusicMiniPlayer";
import { MusicPlaybackHost } from "./src/components/MusicPlaybackHost";
import { DESKTOP_TITLE_BAR_HEIGHT, formFactor, FORM, hideLaunchCover, LaunchCover } from "./src/components/ui";
import {
  activeChannel,
  languageLocale,
  languagePref,
  rootTab,
  selectChannel,
  selectRootTab,
  selectSettingsSection,
  settingsSection,
} from "./src/core/prefs";
import { installedPluginsLoaded, refreshSubscribedPlugins } from "./src/core/plugins";
import { historyLoaded, pruneExpiredHistory } from "./src/core/playback/history";
import { musicRecentLoaded, pruneExpiredMusicRecent } from "./src/core/music/library";
import { DesktopLayout, PhoneLayout, TabletLayout, TvLayout } from "./src/layouts";
import { CatalogListPage } from "./src/pages/catalog/CatalogListPage";
import { CatalogPageRoute } from "./src/pages/catalog/CatalogPageRoute";
import { MediaDetailPage } from "./src/pages/detail/MediaDetailPage";
import { EpisodesPage } from "./src/pages/episodes/EpisodesPage";
import { LivePage } from "./src/pages/live/LivePage";
import { PlayerPage } from "./src/pages/player/PlayerPage";
import { MusicPlayerPage } from "./src/pages/music/MusicPlayerPage";
import { PlaylistPage } from "./src/pages/playlist/PlaylistPage";
import { TvBoxTopicPage } from "./src/pages/tvbox/TvBoxTopicPage";
import { rootStack } from "./src/router";

function RootLayout() {
  return (
    <If
      when={formFactor() === "tv"}
      else={
        <If
          when={formFactor() === "tablet"}
          else={
            <If when={formFactor() === "desktop"} else={<PhoneLayout />}>
              <DesktopLayout />
            </If>
          }
        >
          <TabletLayout />
        </If>
      }
    >
      <TvLayout />
    </If>
  );
}

function handleRootBack(): boolean {
  // Pushed routes are handled by NavStack first; only unwind the root navigation state here.
  const routes = rootStack.routes();
  if (routes[routes.length - 1]?.name !== "main") return false;
  if (rootTab() === "settings" && settingsSection() !== "general") {
    selectSettingsSection("general");
    return true;
  }
  if (activeChannel() !== "home") {
    selectChannel("home");
    return true;
  }
  if (rootTab() !== "home") {
    selectRootTab("home");
    return true;
  }
  return false;
}

function App() {
  BackHandler.on("press", handleRootBack);

  // The launch cover is drawn above the first screen on mobile/TV; leave it once that first frame is on
  // screen, otherwise it stays over the app forever (desktop skips the cover at launch).
  effect(() => {
    const frame = requestAnimationFrame(() => hideLaunchCover());
    return () => cancelAnimationFrame(frame);
  });

  // Apply the device-local language preference ("" follows the system) to nsh's i18n.
  effect(() => {
    setLocale(languageLocale(languagePref()));
  });

  // Subscribed plugins keep fixed repository URLs; check those files at start-up and refresh changed scripts.
  effect(() => {
    if (!installedPluginsLoaded()) return;
    untracked(() => {
      void refreshSubscribedPlugins().catch((error) => {
        console.warn("checking subscribed plugin updates failed", error);
      });
    });
  });

  // Recent plays (watch history and music) expire after three months; persist the cleanup once hydrated.
  effect(() => {
    if (!historyLoaded() || !musicRecentLoaded()) return;
    untracked(() => {
      pruneExpiredHistory();
      pruneExpiredMusicRecent();
    });
  });

  return (
    <View class="flex-1 bg-background">
      <MusicPlaybackHost />
      <ChannelsLoader />
      <If when={FORM === "desktop"}>
        <DesktopTitleBar />
      </If>
      <NavStack state={rootStack} class="flex-1">
        {(route) => {
          switch (route.name) {
            case "catalog-list":
              return <CatalogListPage route={route} />;
            case "catalog-page":
              return <CatalogPageRoute route={route} />;
            case "detail":
              return <MediaDetailPage route={route} />;
            case "episodes":
              return <EpisodesPage route={route} />;
            case "tvbox-topic":
              return <TvBoxTopicPage route={route} />;
            case "tvbox-live":
              return <LivePage route={route} />;
            case "player":
              return <PlayerPage />;
            case "music-player":
              return <MusicPlayerPage />;
            case "playlist":
              return <PlaylistPage />;
            default:
              return <RootLayout />;
          }
        }}
      </NavStack>
      <MusicMiniPlayer />
      <LaunchCover />
    </View>
  );
}

function AppWindow() {
  return (
    <Window
      id="main"
      title="LeTV"
      defaultSize={{ width: 1280, height: 800 }}
      minSize={{ width: 920, height: 600 }}
      defaultPosition="center"
      restoreBounds
      titleBar={FORM === "desktop" ? { style: "hidden", height: DESKTOP_TITLE_BAR_HEIGHT } : undefined}
    >
      <App />
    </Window>
  );
}

mount(AppWindow);
