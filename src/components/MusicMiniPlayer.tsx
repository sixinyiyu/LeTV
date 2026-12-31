// A small persistent bar shown outside the full music player while a queue is active. It gives the
// user a way back to the immersive player after leaving the page and keeps playback controllable.
import { Text, View } from "nsh";
import { AppImage } from "./AppImage";
import { formFactor, Icon, IconButton, Pressable } from "./ui";
import { t } from "../core/i18n";
import { musicSession } from "../core/music/session";
import {
  musicCanNext,
  musicCanPrev,
  musicControlsDisabled,
  musicCurrentItem,
  musicNext,
  musicPaused,
  musicPrevious,
  musicStop,
  musicTogglePlay,
} from "../core/music/playback";
import { nav, rootStack } from "../router";

export function MusicMiniPlayer() {
  const current = () => musicSession();
  const item = () => musicCurrentItem();
  const routeName = () => {
    const routes = rootStack.routes();
    return routes[routes.length - 1]?.name ?? "main";
  };
  const visible = () =>
    current() !== null &&
    routeName() !== "music-player" &&
    routeName() !== "player" &&
    routeName() !== "tvbox-live";
  const title = () => item()?.item.title ?? current()?.title ?? "";
  const artist = () => item()?.item.artist ?? "";
  const album = () => item()?.item.album ?? "";
  const artwork = () => item()?.item.artwork ?? null;
  const bottom = () => (formFactor() === "phone" ? 84 : 12);

  return (
    <If when={visible()}>
      <View class="absolute inset-x-0 px-3" style={{ bottom: bottom(), pointerEvents: "box-none" }}>
        <View
          testID="music-mini-player"
          class="mx-auto w-full max-w-[760px] flex-row items-center gap-2 rounded-2xl border border-border bg-popover px-3 py-2"
        >
          <Pressable
            class="min-w-0 flex-1 flex-row items-center gap-3"
            accessibilityLabel={t("music.open_player", { title: title() })}
            onPress={() => nav.openMusicPlayer()}
          >
            <View class="size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-secondary">
              <If when={artwork()} else={<Icon name="music" size="sm" tone="muted" />}>
                {(src: () => string) => (
                  <AppImage
                    src={src()}
                    class="size-full"
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                )}
              </If>
            </View>
            <View class="min-w-0 flex-1 flex-col">
              <Text class="text-[14px] font-semibold text-foreground line-clamp-1">{title()}</Text>
              <Text class="text-[12px] text-muted-foreground line-clamp-1">
                {artist()}
                {album() ? ` · ${album()}` : ""}
              </Text>
            </View>
          </Pressable>
          <IconButton
            icon="skip-back"
            label={t("music.previous")}
            variant="ghost"
            size="sm"
            disabled={!musicCanPrev()}
            onPress={musicPrevious}
          />
          <IconButton
            icon={musicPaused() ? "play" : "pause"}
            label={musicPaused() ? t("music.play") : t("music.pause")}
            variant="secondary"
            size="sm"
            disabled={musicControlsDisabled()}
            onPress={musicTogglePlay}
          />
          <IconButton
            icon="skip-forward"
            label={t("music.next")}
            variant="ghost"
            size="sm"
            disabled={!musicCanNext()}
            onPress={musicNext}
          />
          <IconButton icon="close" label={t("music.stop")} variant="ghost" size="sm" onPress={musicStop} />
        </View>
      </View>
    </If>
  );
}
