// Renders one normalized catalog `Section` with the layout its plugin chose. Sizes follow the active form
// factor (TV 10-foot, desktop, tablet, phone); cards are Pressable so the TV remote can focus them.
import { Scroll, signal, Text, View, windowSize } from "nsh";
import type { CollectionCard, Fact, LiveChannel, Media, MusicItem, Person, Section, Tile } from "tv-native";
import { t } from "../core/i18n";
import { musicSession } from "../core/music/session";
import { playbackSession } from "../core/playback/session";
import { sectionShowsSeeAll } from "../core/plugins/section-content";
import { AppImage } from "./AppImage";
import { ChannelLogo } from "./ChannelLogo";
import { cardLineHeight, MediaPoster, mediaMeta, posterSize } from "./MediaPoster";
import { POSTER_GRID_GAP, posterGridMetrics } from "./poster-grid-layout";
import {
  Card,
  formFactor,
  GAP,
  gutterX,
  Icon,
  ICON_NAMES,
  type IconName,
  Pressable,
  SPACE,
} from "./ui";

export interface SectionViewProps {
  section: Section;
  /** Opens another catalog list (`section.list` / `tile.list`); without it the cards are not pressable. */
  onOpenList?: (listId: string, title: string) => void;
  /** Opens a media detail page; preferred over opening the section's list when set. */
  onOpenMedia?: (media: Media) => void;
  /** Plays media that carries direct playback lines (`Media.play`). */
  onPlayMedia?: (media: Media) => void;
  /** Plays a live channel from a `live` section. */
  onPlayLive?: (channel: LiveChannel) => void;
  /** Plays a track from a `music` section with its surrounding queue. */
  onPlayMusic?: (item: MusicItem, queue: MusicItem[], index: number) => void;
  /** Opens a declarative catalog page (`Tile.page`, e.g. a topic or campaign page). */
  onOpenPage?: (pageId: string, title: string) => void;
}

const iconName = (name?: string | null): IconName | null =>
  name && (ICON_NAMES as string[]).includes(name) ? (name as IconName) : null;

function heroMeta(media: Media): string {
  const parts: string[] = [];
  if (media.year) parts.push(media.year);
  if (typeof media.rating === "number" && Number.isFinite(media.rating)) parts.push(media.rating.toFixed(1));
  if (media.subtitle) parts.push(media.subtitle);
  return parts.join(" · ");
}

function rowTitleSize(): number {
  switch (formFactor()) {
    case "tv":
      return 27;
    case "desktop":
    case "tablet":
      return 21;
    default:
      return 18;
  }
}

function heroHeight(): number {
  switch (formFactor()) {
    case "tv":
      return 348;
    case "desktop":
      return 256;
    case "tablet":
      return 244;
    default:
      return 196;
  }
}

function heroTitleSize(): number {
  switch (formFactor()) {
    case "tv":
      return 46;
    case "desktop":
      return 36;
    case "tablet":
      return 34;
    default:
      return 26;
  }
}

function backdropSize(): { w: number; h: number } {
  switch (formFactor()) {
    case "tv":
      return { w: 296, h: 166 };
    case "desktop":
      return { w: 260, h: 146 };
    case "tablet":
      return { w: 280, h: 158 };
    default:
      return { w: 196, h: 110 };
  }
}

function imageSize(): { w: number; h: number } {
  switch (formFactor()) {
    case "tv":
      return { w: 240, h: 135 };
    case "desktop":
      return { w: 200, h: 112 };
    case "tablet":
      return { w: 220, h: 124 };
    default:
      return { w: 160, h: 90 };
  }
}

function HeroBanner(props: {
  section: Section;
  onOpenList?: (listId: string, title: string) => void;
  onOpenMedia?: (media: Media) => void;
  onPlayMedia?: (media: Media) => void;
}) {
  const slide = signal(0);
  const total = () => props.section.media.length;
  const active = () => Math.min(Math.max(0, slide()), Math.max(0, total() - 1));
  const media = () => props.section.media[active()] ?? null;
  const copy = () => props.section.title;
  const openable = () =>
    media() !== null &&
    (!!props.onOpenMedia || (!!props.onPlayMedia && (media()?.play?.length ?? 0) > 0) || (!!props.section.list && !!props.onOpenList));
  const open = () => {
    const first = media();
    if (first && (first.play?.length ?? 0) > 0 && props.onPlayMedia) props.onPlayMedia(first);
    else if (first && props.onOpenMedia) props.onOpenMedia(first);
    else if (props.section.list) props.onOpenList?.(props.section.list, props.section.title);
  };

  return (
    <View class="relative w-full overflow-hidden rounded-(--radius) bg-secondary" style={{ height: heroHeight() }}>
      <If
        when={media()?.backdrop ?? media()?.poster ?? null}
        else={
          <View class="absolute inset-0 items-center justify-center">
            <Icon name="film" size="xl" tone="muted" />
          </View>
        }
      >
        {(src) => (
          <AppImage
            src={src()}
            style={{ objectFit: "cover" }}
            class="absolute inset-0 w-full h-full"
            accessibilityLabel={media()?.title ?? ""}
          />
        )}
      </If>
      <View
        class="absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(90deg, rgba(5,8,11,0.96) 0%, rgba(5,8,11,0.78) 36%, rgba(5,8,11,0.16) 72%, rgba(5,8,11,0.45) 100%)",
        }}
      />
      <View
        class="absolute inset-x-0 bottom-0"
        style={{ height: "45%", backgroundImage: "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.55) 100%)" }}
      />
      <If when={media() !== null}>
        {() => (
          <View
            class={`absolute inset-y-0 left-0 flex-col justify-center gap-2 ${formFactor() === "phone" ? "px-4" : "px-10"}`}
            style={{ maxWidth: "72%" }}
          >
            <If when={copy().trim().length > 0}>
              <Text class="text-[14px] font-semibold text-primary">{copy()}</Text>
            </If>
            <Text class="font-bold text-foreground line-clamp-2" style={{ fontSize: heroTitleSize() }}>
              {media()?.title ?? ""}
            </Text>
            <If when={heroMeta(media()!)}>
              {(meta) => <Text class="text-[13px] text-muted-foreground">{meta()}</Text>}
            </If>
            <If when={media()?.overview ?? null}>
              {(overview) => (
                <Text class="text-[14px] text-muted-foreground line-clamp-2" style={{ maxWidth: 640 }}>
                  {overview()}
                </Text>
              )}
            </If>
            <If when={openable()}>
              <View class="flex-row items-center gap-2 pt-1">
                <Pressable onPress={open} accessibilityLabel={t("detail.view")} class="rounded-full bg-primary px-5 py-2">
                  <Text class="text-[14px] font-bold text-primary-foreground">{t("detail.view")}</Text>
                </Pressable>
              </View>
            </If>
            <If when={total() > 1}>
              <View class="flex-row items-center gap-1 pt-1">
                <Each of={props.section.media} key={(item, index) => `${index}:${item.id}`}>
                  {(item, index) => (
                    <Pressable
                      onPress={() => slide.set(index())}
                      accessibilityLabel={`${index() + 1} / ${total()}`}
                      class="rounded-full p-1"
                    >
                      <View
                        class="rounded-full"
                        classList={{ "bg-primary": index() === active(), "bg-foreground/30": index() !== active() }}
                        style={{ width: index() === active() ? 18 : 6, height: 6 }}
                      />
                    </Pressable>
                  )}
                </Each>
              </View>
            </If>
          </View>
        )}
      </If>
    </View>
  );
}

function PosterRow(props: { media: Media[]; onPress?: (media: Media) => void }) {
  return (
    <Scroll horizontal class="w-full" scrollbar={false}>
      <View class={`flex-row ${GAP.element} py-1`}>
        <Each of={props.media} key={(item) => item.id}>
          {(item) =>
            props.onPress ? (
              <Pressable onPress={() => props.onPress?.(item())} accessibilityLabel={item().title} class="rounded-(--radius)">
                <MediaPoster media={item()} />
              </Pressable>
            ) : (
              <MediaPoster media={item()} />
            )
          }
        </Each>
      </View>
    </Scroll>
  );
}

function BackdropCard(props: { media: Media; onPress?: () => void }) {
  const size = () => backdropSize();
  const body = (
    <View class="flex-col gap-1.5" style={{ width: size().w }}>
      <View
        class="overflow-hidden items-center justify-center rounded-(--radius) bg-secondary"
        style={{ width: size().w, height: size().h }}
      >
        <If
          when={props.media.backdrop ?? props.media.poster ?? null}
          else={<Icon name="film" size="lg" tone="muted" />}
        >
          {(src) => (
            <AppImage
              src={src()}
              style={{ objectFit: "cover" }}
              class="w-full h-full"
              accessibilityLabel={props.media.title}
            />
          )}
        </If>
      </View>
      <View style={{ height: cardLineHeight(14) * 2 }}>
        <Text class="text-[14px] font-semibold text-foreground line-clamp-2">{props.media.title}</Text>
      </View>
      <View style={{ height: cardLineHeight(12) }}>
        <If when={mediaMeta(props.media)}>
          {(meta) => <Text class="text-[12px] text-muted-foreground line-clamp-1">{meta()}</Text>}
        </If>
      </View>
    </View>
  );
  return props.onPress ? (
    <Pressable onPress={props.onPress} accessibilityLabel={props.media.title} class="rounded-(--radius)">
      {body}
    </Pressable>
  ) : (
    body
  );
}

function BackdropRow(props: { media: Media[]; onPress?: (media: Media) => void }) {
  return (
    <Scroll horizontal class="w-full" scrollbar={false}>
      <View class={`flex-row ${GAP.element} py-1`}>
        <Each of={props.media} key={(item) => item.id}>
          {(item) => <BackdropCard media={item()} onPress={props.onPress ? () => props.onPress?.(item()) : undefined} />}
        </Each>
      </View>
    </Scroll>
  );
}

function TileChip(props: { tile: Tile; onPress?: () => void }) {
  const body = (
    <View class={`flex-row items-center gap-2 rounded-full bg-secondary px-4 py-2`}>
      <If when={iconName(props.tile.icon)}>{(name) => <Icon name={name()} size="sm" tone="muted" />}</If>
      <Text class="text-[14px] font-medium text-foreground">{props.tile.title}</Text>
    </View>
  );
  return props.onPress ? (
    <Pressable onPress={props.onPress} accessibilityLabel={props.tile.title} class="rounded-full">
      {body}
    </Pressable>
  ) : (
    body
  );
}

function PersonCard(props: { person: Person }) {
  const avatar = () => (formFactor() === "phone" ? 56 : 72);
  const initials = () => Array.from(props.person.name.trim()).slice(0, 2).join("") || "?";
  return (
    <View class="items-center gap-1" style={{ width: formFactor() === "phone" ? 76 : 96 }}>
      <View
        class="overflow-hidden items-center justify-center rounded-full bg-primary/15"
        style={{ width: avatar(), height: avatar() }}
      >
        <If
          when={props.person.avatar ?? null}
          else={
            <Text
              class={`${formFactor() === "phone" ? "text-[18px]" : "text-[22px]"} font-bold text-primary`}
              accessibilityLabel={props.person.name}
            >
              {initials()}
            </Text>
          }
        >
          {(src) => (
            <AppImage
              src={src()}
              style={{ objectFit: "cover" }}
              class="w-full h-full"
              accessibilityLabel={props.person.name}
            />
          )}
        </If>
      </View>
      <Text class="text-[13px] font-medium text-foreground text-center line-clamp-2">{props.person.name}</Text>
      <If when={props.person.role ?? null}>
        {(role) => <Text class="text-[12px] text-muted-foreground text-center line-clamp-1">{role()}</Text>}
      </If>
    </View>
  );
}

function ImagesRow(props: { images: string[] }) {
  const size = () => imageSize();
  return (
    <Scroll horizontal class="w-full" scrollbar={false}>
      <View class={`flex-row ${GAP.element} py-1`}>
        <Each of={props.images} key="index">
          {(src) => (
            <View
              class="overflow-hidden items-center justify-center rounded-(--radius) bg-secondary"
              style={{ width: size().w, height: size().h }}
            >
              <AppImage src={src()} style={{ objectFit: "cover" }} class="w-full h-full" />
            </View>
          )}
        </Each>
      </View>
    </Scroll>
  );
}

function FactsList(props: { facts: Fact[] }) {
  return (
    <Card padded>
      <View class={GAP.compact}>
        <Each of={props.facts} key="index">
          {(fact) => (
            <View class="flex-row items-start gap-3">
              <Text class="w-[84px] shrink-0 text-[13px] text-muted-foreground">{fact().label}</Text>
              <Text class="flex-1 text-[13px] text-foreground">{fact().value}</Text>
            </View>
          )}
        </Each>
      </View>
    </Card>
  );
}


function chunkRows<T>(items: T[], cols: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));
  return rows;
}

/**
 * Poster grid used by the `row1`..`row4` layouts. `row1` stays one fixed column; the other grids
 * measure their container: phones/tablets shrink to fit, while desktop/TV rows keep cards near the
 * poster base size, start from the left and wrap after the computed columns.
 */
function MediaGrid(props: { media: Media[]; cols: number; layout: Section["layout"]; ranked?: boolean; onPress?: (media: Media) => void }) {
  const width = signal(0);
  const adaptive = () => props.layout === "row2" || props.layout === "row3" || props.layout === "row4";
  const metrics = () => posterGridMetrics(width(), props.cols, formFactor(), posterSize(), POSTER_GRID_GAP);
  const columns = () => (adaptive() ? metrics().columns : props.cols);
  const cardWidth = () => (adaptive() ? metrics().cardWidth ?? undefined : undefined);
  const rows = () => chunkRows(props.media, columns());
  return (
    <View class={`flex-col ${GAP.element}`} onLayout={({ bounds }) => width.set(bounds.size.width)}>
      <Each of={rows()} key="index">
        {(row, rowIndex) => (
          <View class={`flex-row items-start ${GAP.element}`}>
            <Each of={row()} key={(item) => item.id}>
              {(item, index) => {
                const offset = () => rowIndex() * columns() + index();
                const body = (
                  <MediaPoster media={item()} width={cardWidth()} rank={props.ranked ? offset() + 1 : undefined} />
                );
                return props.onPress ? (
                  <Pressable onPress={() => props.onPress?.(item())} accessibilityLabel={item().title} class="rounded-(--radius)">
                    {body}
                  </Pressable>
                ) : (
                  body
                );
              }}
            </Each>
          </View>
        )}
      </Each>
    </View>
  );
}

function mediaListPosterWidth(): number {
  switch (formFactor()) {
    case "tv":
      return 108;
    case "desktop":
      return 92;
    case "tablet":
      return 100;
    default:
      return 84;
  }
}

/** Rich vertical list for the `list` layout: poster, title, rating, meta, overview and a play cue. */
function MediaList(props: { media: Media[]; onPress?: (media: Media) => void }) {
  const posterWidth = () => mediaListPosterWidth();
  const posterHeight = () => Math.round(posterWidth() * 1.5);
  const metaOf = (media: Media) =>
    [media.year, media.subtitle].map((value) => value?.trim()).filter(Boolean).join(" · ");
  const ratingOf = (media: Media) =>
    typeof media.rating === "number" && Number.isFinite(media.rating) ? media.rating.toFixed(1) : "";
  return (
    <View class="flex-col gap-2">
      <Each of={props.media} key={(item) => item.id}>
        {(item, index) => {
          const body = (
            <View class="flex-row items-start gap-3 rounded-(--radius) bg-secondary/35 p-3">
              <Text class="w-6 shrink-0 pt-1 text-center text-[13px] font-bold text-muted-foreground">
                {String(index() + 1).padStart(2, "0")}
              </Text>
              <View
                class="relative shrink-0 overflow-hidden items-center justify-center rounded-md bg-secondary"
                style={{ width: posterWidth(), height: posterHeight() }}
              >
                <If when={item().poster ?? item().backdrop ?? null} else={<Icon name="film" size="lg" tone="muted" />}>
                  {(src) => (
                    <AppImage
                      src={src()}
                      style={{ objectFit: "cover" }}
                      class="w-full h-full"
                      accessibilityLabel={item().title}
                    />
                  )}
                </If>
              </View>
              <View class="min-w-0 flex-1 flex-col gap-1">
                <View class="flex-row items-center gap-2">
                  <Text class="min-w-0 flex-1 text-[16px] font-bold text-foreground line-clamp-1">{item().title}</Text>
                  <If when={ratingOf(item())}>
                    {(rating) => <Text class="shrink-0 text-[13px] font-bold text-primary">{rating()}</Text>}
                  </If>
                </View>
                <If when={metaOf(item())}>
                  {(meta) => <Text class="text-[12px] text-muted-foreground line-clamp-1">{meta()}</Text>}
                </If>
                <If when={item().overview ?? null}>
                  {(overview) => (
                    <Text class="text-[12px] text-muted-foreground line-clamp-2">{overview()}</Text>
                  )}
                </If>
              </View>
            </View>
          );
          return props.onPress ? (
            <Pressable onPress={() => props.onPress?.(item())} accessibilityLabel={item().title} class="rounded-(--radius)">
              {body}
            </Pressable>
          ) : (
            body
          );
        }}
      </Each>
    </View>
  );
}

function formatMusicDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function musicMeta(item: MusicItem): string {
  return [item.artist, item.album].map((value) => value?.trim()).filter(Boolean).join(" · ");
}

function MusicCard(props: { item: MusicItem; width?: number; onPress?: () => void }) {
  const size = () => posterSize();
  const width = () => props.width ?? size().w;
  const body = (
    <View class="shrink-0" style={{ width: width() }}>
      <View
        class="relative overflow-hidden items-center justify-center rounded-(--radius) bg-secondary"
        style={{ width: width(), height: width() }}
      >
        <If when={props.item.artwork ?? null} else={<Icon name="music" size="lg" tone="muted" />}>
          {(src) => (
            <AppImage
              src={src()}
              style={{ objectFit: "cover" }}
              class="w-full h-full"
              accessibilityLabel={props.item.title}
            />
          )}
        </If>
        <View class="absolute top-1 left-1 rounded-full bg-scrim/75 px-1.5 py-0.5">
          <Text class="text-[10px] font-bold text-primary">{t("music.title")}</Text>
        </View>
        <If when={props.item.duration ?? null}>
          {(seconds) => (
            <View class="absolute bottom-1 right-1 rounded bg-scrim/75 px-1.5 py-0.5">
              <Text class="text-[10px] text-foreground">{formatMusicDuration(seconds())}</Text>
            </View>
          )}
        </If>
      </View>
      <View class="mt-1.5" style={{ height: cardLineHeight(size().title) * 2 }}>
        <Text class="font-semibold text-foreground line-clamp-2" style={{ fontSize: size().title }}>
          {props.item.title}
        </Text>
      </View>
      <View style={{ height: cardLineHeight(size().sub) }}>
        <If when={musicMeta(props.item)}>
          {(meta) => (
            <Text class="text-muted-foreground line-clamp-1" style={{ fontSize: size().sub }}>
              {meta()}
            </Text>
          )}
        </If>
      </View>
    </View>
  );
  return props.onPress ? (
    <Pressable onPress={props.onPress} accessibilityLabel={props.item.title} class="rounded-(--radius)">
      {body}
    </Pressable>
  ) : (
    body
  );
}

/** Square cover grid for a `music` section; cards stretch to fill the container like poster grids. */
function MusicGrid(props: {
  items: MusicItem[];
  cols: number;
  onPlay?: (item: MusicItem, queue: MusicItem[], index: number) => void;
}) {
  const width = signal(0);
  const metrics = () => {
    const base = posterSize().w;
    return posterGridMetrics(width(), props.cols, formFactor(), { w: base, h: base }, POSTER_GRID_GAP);
  };
  const rows = () => chunkRows(props.items, metrics().columns);
  return (
    <View class={`flex-col ${GAP.element}`} onLayout={({ bounds }) => width.set(bounds.size.width)}>
      <Each of={rows()} key="index">
        {(row, rowIndex) => (
          <View class={`flex-row items-start ${GAP.element}`}>
            <Each of={row()} key={(item) => item.id}>
              {(item, index) => {
                const offset = () => rowIndex() * metrics().columns + index();
                return (
                  <MusicCard
                    item={item()}
                    width={metrics().cardWidth ?? undefined}
                    onPress={props.onPlay ? () => props.onPlay?.(item(), props.items, offset()) : undefined}
                  />
                );
              }}
            </Each>
          </View>
        )}
      </Each>
    </View>
  );
}

function collectionCardWidth(): number {
  switch (formFactor()) {
    case "tv":
      return 420;
    case "desktop":
      return 380;
    case "tablet":
      return 320;
    default:
      return 260;
  }
}

function CollectionTile(props: {
  collection: CollectionCard;
  onPress?: () => void;
  /** Explicit card width for responsive grids; omitted keeps the form factor's fixed shelf width. */
  width?: number;
  /** Two-column phone cards trade some artwork height and type scale for readable labels. */
  compact?: boolean;
}) {
  const isMusic = () => props.collection.kind === "music";
  const isLive = () => props.collection.kind === "live";
  const images = () => {
    const list = props.collection.images ?? [];
    if (list.length > 0) return list;
    return props.collection.image ? [props.collection.image] : [];
  };
  const cover = () => props.collection.image || images()[0] || null;
  const badge = () =>
    isLive() ? t("home.collection.live") : isMusic() ? t("home.collection.music") : t("home.collection.movie");
  const badgeIcon = () => (isLive() ? "tv" : isMusic() ? "music" : "film");
  const badgeClass = () => (isLive() ? "bg-destructive" : "bg-primary");
  const badgeTextClass = () => (isLive() ? "text-white" : "text-primary-foreground");
  const badgeIconTone = () => (isLive() ? "on-scrim" : "on-primary");
  const compact = () => props.compact ?? false;
  const width = () => props.width ?? collectionCardWidth();
  const height = () => Math.round(width() * (compact() ? 0.64 : 0.56));
  const body = (
    <View class="relative overflow-hidden rounded-(--radius) bg-secondary" style={{ width: width(), height: height() }}>
      <If
        when={isLive()}
        else={
          <If
            when={isMusic()}
            else={
              <View class="absolute inset-0 flex-row">
                <If
                  when={images().length > 0}
                  else={
                    <View class="flex-1 items-center justify-center">
                      <Icon name="film" size="xl" tone="muted" />
                    </View>
                  }
                >
                  {() => (
                    <Each of={images().slice(0, 3)} key="index">
                      {(src) => (
                        <View class="flex-1 h-full overflow-hidden">
                          <AppImage src={src()} style={{ objectFit: "cover" }} class="w-full h-full" />
                        </View>
                      )}
                    </Each>
                  )}
                </If>
              </View>
            }
          >
            {() => (
              <>
                <If
                  when={cover()}
                  else={
                    <View class="absolute inset-0 items-center justify-center">
                      <Icon name="music" size="xl" tone="muted" />
                    </View>
                  }
                >
                  {(src) => (
                    <AppImage
                      src={src()}
                      style={{ objectFit: "cover" }}
                      class="absolute inset-0 w-full h-full"
                      accessibilityLabel={props.collection.title}
                    />
                  )}
                </If>
              </>
            )}
          </If>
        }
      >
        {() => (
          <If
            when={images().length > 0}
            else={
              <View class="absolute inset-0 items-center justify-center">
                <Icon name="tv" size="xl" tone="muted" />
              </View>
            }
          >
            {() => (
              <View class="absolute inset-0 flex-row items-center justify-center gap-3 px-5">
                <Each of={images().slice(0, 3)} key="index">
                  {(src) => (
                    <View class="flex-1 h-20 overflow-hidden items-center justify-center rounded-xl bg-secondary">
                      <AppImage src={src()} style={{ objectFit: "cover" }} class="w-full h-full" />
                    </View>
                  )}
                </Each>
              </View>
            )}
          </If>
        )}
      </If>
      <View
        class="absolute inset-0"
        style={{
          backgroundImage: isMusic() || isLive()
            ? "linear-gradient(180deg, rgba(5,8,11,0.18) 0%, rgba(5,8,11,0.88) 100%)"
            : "linear-gradient(180deg, rgba(5,8,11,0.04) 0%, rgba(5,8,11,0.88) 100%)"
        }}
      />
      <View class={`absolute top-2 left-2 flex-row items-center gap-1 rounded-full px-2 py-0.5 ${badgeClass()}`}>
        <Icon name={badgeIcon()} size="sm" tone={badgeIconTone()} />
        <Text class={`text-[11px] font-bold ${badgeTextClass()}`}>{badge()}</Text>
      </View>
      <View class="absolute inset-x-0 bottom-0 flex-col gap-0.5 p-3">
        <Text class={`${compact() ? "text-[15px]" : "text-[17px]"} font-bold text-foreground line-clamp-1`}>
          {props.collection.title}
        </Text>
        <If when={props.collection.subtitle ?? null}>
          {(subtitle) => (
            <Text class={`${compact() ? "text-[11px]" : "text-[12px]"} text-muted-foreground line-clamp-1`}>
              {subtitle()}
            </Text>
          )}
        </If>
      </View>
    </View>
  );
  return props.onPress ? (
    <Pressable onPress={props.onPress} accessibilityLabel={props.collection.title} class="rounded-(--radius)">
      {body}
    </Pressable>
  ) : (
    body
  );
}

function CollectionsRow(props: {
  collections: CollectionCard[];
  onOpenPage?: (pageId: string, title: string) => void;
}) {
  const measured = signal(0);
  const grid = () => formFactor() === "phone" || formFactor() === "tablet";
  const columns = () => Math.min(2, Math.max(1, props.collections.length));
  // Fall back to the window-derived content width until the first layout pass reports the real one.
  const available = () => {
    if (measured() > 0) return measured();
    const gutter = formFactor() === "tablet" ? 96 : 32;
    return Math.max(1, windowSize().width - gutter);
  };
  const tileWidth = () => {
    const raw = (available() - SPACE.element * (columns() - 1)) / columns();
    // A single collection on a tablet should read as a card, not a full-width billboard.
    return formFactor() === "tablet" ? Math.min(raw, 520) : raw;
  };
  return (
    <If
      when={grid()}
      else={
        <Scroll horizontal class="w-full" scrollbar={false}>
          <View class={`flex-row ${GAP.element} py-1`}>
            <Each of={props.collections} key={(item) => item.id}>
              {(item) => (
                <CollectionTile
                  collection={item()}
                  onPress={
                    item().page && props.onOpenPage
                      ? () => props.onOpenPage?.(item().page ?? "", item().title)
                      : undefined
                  }
                />
              )}
            </Each>
          </View>
        </Scroll>
      }
    >
      <View class={`flex-col ${GAP.element}`} onLayout={({ bounds }) => measured.set(bounds.size.width)}>
        <Each of={chunkRows(props.collections, columns())} key="index">
          {(row) => (
            <View class={`flex-row items-start ${GAP.element}`}>
              <Each of={row()} key={(item) => item.id}>
                {(item) => (
                  <CollectionTile
                    collection={item()}
                    width={tileWidth()}
                    compact={tileWidth() < 200}
                    onPress={
                      item().page && props.onOpenPage
                        ? () => props.onOpenPage?.(item().page ?? "", item().title)
                        : undefined
                    }
                  />
                )}
              </Each>
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}

function LiveTrackList(props: {
  channels: LiveChannel[];
  onPlay?: (channel: LiveChannel) => void;
}) {
  const phone = () => formFactor() === "phone";
  const isPlaying = (channel: LiveChannel) => playbackSession()?.mediaId === `live:${channel.name}`;
  const metaOf = (channel: LiveChannel) =>
    [channel.group?.trim(), t("home.collection.live_status")].filter(Boolean).join(" · ");
  return (
    <View class={`flex-col ${phone() ? "gap-2" : "gap-3"}`}>
      <Each of={props.channels} key={(channel) => channel.name}>
        {(channel, index) => {
          const active = () => isPlaying(channel());
          const body = (
            <View
              classList={{
                "border-primary/40 bg-primary/8": active(),
                "border-border bg-card": !active(),
              }}
              class={`flex-row items-center rounded-(--radius) border ${
                phone() ? "gap-3 px-3 py-2.5" : "gap-4 px-4 py-3"
              }`}
            >
              <View class={`${phone() ? "w-6" : "w-7"} shrink-0 items-center justify-center`}>
                <If
                  when={active()}
                  else={
                    <Text class="text-[13px] font-bold text-muted-foreground">
                      {String(index() + 1).padStart(2, "0")}
                    </Text>
                  }
                >
                  {() => (
                    <View class="h-5 flex-row items-end gap-0.5">
                      <View class="w-1 rounded-full bg-primary" style={{ height: 10 }} />
                      <View class="w-1 rounded-full bg-primary" style={{ height: 18 }} />
                      <View class="w-1 rounded-full bg-primary" style={{ height: 13 }} />
                    </View>
                  )}
                </If>
              </View>
              <ChannelLogo
                name={channel().name}
                logo={channel().logo}
                size={phone() ? "md" : "lg"}
                active={active()}
              />
              <View class="min-w-0 flex-1 flex-col gap-1">
                <View class="flex-row items-center gap-2">
                  <Text
                    class={`min-w-0 ${
                      phone() ? "text-[15px] font-semibold" : "text-[17px] font-bold"
                    } text-foreground line-clamp-1`}
                  >
                    {channel().name}
                  </Text>
                  <If when={active()}>
                    <View class="rounded-full bg-primary/15 px-2 py-0.5">
                      <Text class="text-[11px] font-bold text-primary">{t("home.collection.playing")}</Text>
                    </View>
                  </If>
                </View>
                <If when={metaOf(channel())}>
                  {(meta) => <Text class="text-[12px] text-muted-foreground line-clamp-1">{meta()}</Text>}
                </If>
              </View>
              <View
                class={`shrink-0 flex-row items-center gap-1.5 rounded-full ${
                  phone() ? "px-3 py-1.5" : "px-4 py-2"
                } ${active() ? "bg-primary" : "bg-primary/15"}`}
              >
                <Icon name={active() ? "pause" : "play"} size="sm" tone={active() ? "on-primary" : "foreground"} />
                <Text
                  class={`${phone() ? "text-[12px]" : "text-[13px]"} font-bold ${
                    active() ? "text-primary-foreground" : "text-primary"
                  }`}
                >
                  {active() ? t("home.collection.playing") : t("home.collection.play")}
                </Text>
              </View>
            </View>
          );
          return props.onPlay ? (
            <Pressable
              onPress={() => props.onPlay?.(channel())}
              accessibilityLabel={channel().name}
              class="rounded-(--radius)"
            >
              {body}
            </Pressable>
          ) : (
            body
          );
        }}
      </Each>
    </View>
  );
}

function MusicTrackList(props: {
  items: MusicItem[];
  onPlay?: (item: MusicItem, queue: MusicItem[], index: number) => void;
}) {
  const playAt = (index: number) => props.onPlay?.(props.items[index], props.items, index);
  const activeId = () => {
    const current = musicSession();
    return current ? current.items[current.index]?.item.id ?? null : null;
  };
  return (
    <View class="flex-col gap-2">
      <Each of={props.items} key={(item) => item.id}>
        {(item, index) => {
          const active = () => activeId() === item().id;
          const body = (
            <View
              classList={{
                "bg-primary/10": active(),
                "bg-secondary/35": !active(),
              }}
              class="flex-row items-center gap-3 rounded-(--radius) px-3 py-2"
            >
              <View class="w-6 shrink-0 items-center justify-center">
                <If
                  when={active()}
                  else={
                    <Text class="text-center text-[12px] text-muted-foreground">
                      {String(index() + 1).padStart(2, "0")}
                    </Text>
                  }
                >
                  <View class="h-4 flex-row items-end gap-0.5" testID={`music-track-active-${item().id}`}>
                    <View class="w-1 rounded-full bg-primary" style={{ height: 8 }} />
                    <View class="w-1 rounded-full bg-primary" style={{ height: 14 }} />
                    <View class="w-1 rounded-full bg-primary" style={{ height: 10 }} />
                  </View>
                </If>
              </View>
              <View class="size-11 shrink-0 overflow-hidden items-center justify-center rounded-md bg-secondary">
                <If when={item().artwork ?? null} else={<Icon name="music" size="sm" tone="muted" />}>
                  {(src) => (
                    <AppImage
                      src={src()}
                      style={{ objectFit: "cover" }}
                      class="w-full h-full"
                      accessibilityLabel={item().title}
                    />
                  )}
                </If>
              </View>
              <View class="min-w-0 flex-1 flex-col">
                <Text class="text-[15px] font-semibold text-foreground line-clamp-1">{item().title}</Text>
                <If when={musicMeta(item())}>
                  {(meta) => <Text class="text-[12px] text-muted-foreground line-clamp-1">{meta()}</Text>}
                </If>
              </View>
              <If when={item().duration ?? null}>
                {(seconds) => (
                  <Text class="shrink-0 text-[12px] text-muted-foreground">{formatMusicDuration(seconds())}</Text>
                )}
              </If>
            </View>
          );
          return props.onPlay ? (
            <Pressable
              onPress={() => playAt(index())}
              accessibilityLabel={item().title}
              class="rounded-(--radius)"
            >
              {body}
            </Pressable>
          ) : (
            body
          );
        }}
      </Each>
    </View>
  );
}

function LiveCard(props: { channel: LiveChannel; onPress?: () => void }) {
  const body = (
    <View class="flex-row items-center gap-3 rounded-(--radius) bg-secondary p-3">
      <ChannelLogo name={props.channel.name} logo={props.channel.logo} size="md" />
      <View class="min-w-0 flex-1 flex-col">
        <Text class="text-[14px] font-semibold text-foreground line-clamp-1">{props.channel.name}</Text>
        <If when={props.channel.group ?? null}>
          {(group) => <Text class="text-[12px] text-muted-foreground line-clamp-1">{group()}</Text>}
        </If>
      </View>
    </View>
  );
  return props.onPress ? (
    <Pressable onPress={props.onPress} accessibilityLabel={props.channel.name} class="rounded-(--radius)">
      {body}
    </Pressable>
  ) : (
    body
  );
}

function LiveGrid(props: { channels: LiveChannel[]; cols: number; onPress?: (channel: LiveChannel) => void }) {
  const rows = () => chunkRows(props.channels, props.cols);
  return (
    <View class={`flex-col ${GAP.element}`}>
      <Each of={rows()} key="index">
        {(row) => (
          <View class={`flex-row items-stretch ${GAP.element}`}>
            <Each of={row()} key={(channel) => `${channel.group ?? ""}:${channel.name}`}>
              {(channel) => (
                <View class="flex-1 min-w-0">
                  <LiveCard channel={channel()} onPress={props.onPress ? () => props.onPress?.(channel()) : undefined} />
                </View>
              )}
            </Each>
          </View>
        )}
      </Each>
    </View>
  );
}

function HeaderRow(props: {
  title: string;
  subtitle?: string | null;
  listId: string | null;
  onOpenList?: (listId: string, title: string) => void;
  showAll?: boolean;
  onPlayAll?: () => void;
}) {
  const openable = () => !!props.listId && !!props.onOpenList && props.showAll !== false;
  return (
    <View class="flex-row items-center justify-between gap-3">
      <View class="min-w-0 flex-1 flex-col">
        <Text class="font-bold text-foreground line-clamp-1" style={{ fontSize: rowTitleSize() }}>
          {props.title}
        </Text>
        <If when={props.subtitle ?? null}>
          {(subtitle) => <Text class="text-[12px] text-muted-foreground line-clamp-1">{subtitle()}</Text>}
        </If>
      </View>
      <View class="shrink-0 flex-row items-center gap-3">
        <If when={props.onPlayAll}>
          {(playAll) => (
            <Pressable
              onPress={() => playAll()()}
              accessibilityLabel={t("home.collection.play_all")}
              class="flex-row items-center gap-1 rounded-full px-2 py-1"
            >
              <Icon name="play" size="sm" tone="highlight" />
              <Text class="text-[13px] font-semibold text-primary">{t("home.collection.play_all")}</Text>
            </Pressable>
          )}
        </If>
        <If when={openable()}>
          <Pressable
            onPress={() => props.onOpenList?.(props.listId ?? "", props.title)}
            accessibilityLabel={t("common.see_all")}
          >
            <Text class="text-[13px] text-muted-foreground">{t("common.see_all")}</Text>
          </Pressable>
        </If>
      </View>
    </View>
  );
}

export function SectionView(props: SectionViewProps) {
  const openSection = () => {
    if (props.section.list) props.onOpenList?.(props.section.list, props.section.title);
  };
  const openable = () => !!props.section.list && !!props.onOpenList;
  const openItem = (media: Media) => {
    if ((media.play?.length ?? 0) > 0 && props.onPlayMedia) props.onPlayMedia(media);
    else if (props.onOpenMedia) props.onOpenMedia(media);
    else openSection();
  };
  const rowPress = () =>
    props.onOpenMedia || props.onPlayMedia || openable() ? openItem : undefined;
  const gridCols = () => {
    switch (props.section.layout) {
      case "row2":
        return 2;
      case "row3":
        return 3;
      case "row4":
        return 4;
      default:
        return 1;
    }
  };
  const gridLayout = () =>
    props.section.layout === "row1" ||
    props.section.layout === "row2" ||
    props.section.layout === "row3" ||
    props.section.layout === "row4";
  const showsSeeAll = () => !!props.onOpenList && sectionShowsSeeAll(props.section);
  const playAllMusic = () => {
    if (props.section.music.length === 0) return;
    props.onPlayMusic?.(props.section.music[0], props.section.music, 0);
  };

  return (
    <View class={`flex-col ${GAP.element} ${gutterX()}`}>
      <If when={props.section.layout !== "hero" && props.section.title.trim().length > 0}>
        <HeaderRow
          title={props.section.title}
          subtitle={props.section.subtitle ?? null}
          listId={props.section.list ?? null}
          onOpenList={props.onOpenList}
          showAll={showsSeeAll()}
          onPlayAll={
            props.section.layout === "musiclist" && props.section.music.length > 0 && props.onPlayMusic
              ? playAllMusic
              : undefined
          }
        />
      </If>
      <If
        when={
          props.section.layout === "hero" &&
          props.section.title.trim().length > 0 &&
          (!props.section.list || !props.onOpenList)
        }
      >
        <HeaderRow
          title={props.section.title}
          subtitle={props.section.subtitle ?? null}
          listId={props.section.list ?? null}
          onOpenList={props.onOpenList}
          showAll={showsSeeAll()}
        />
      </If>

      <If when={props.section.layout === "hero"}>
        <HeroBanner
          section={props.section}
          onOpenList={props.onOpenList}
          onOpenMedia={props.onOpenMedia}
          onPlayMedia={props.onPlayMedia}
        />
      </If>

      <If when={props.section.layout === "posters"}>
        <PosterRow media={props.section.media} onPress={rowPress()} />
      </If>

      <If when={props.section.layout === "backdrops"}>
        <BackdropRow media={props.section.media} onPress={rowPress()} />
      </If>

      <If when={gridLayout()}>
        <MediaGrid
          media={props.section.media}
          cols={gridCols()}
          layout={props.section.layout}
          ranked={props.section.ranked}
          onPress={rowPress()}
        />
      </If>

      <If when={props.section.layout === "list"}>
        <MediaList media={props.section.media} onPress={rowPress()} />
      </If>

      <If when={props.section.layout === "collections"}>
        <CollectionsRow collections={props.section.collections} onOpenPage={props.onOpenPage} />
      </If>

      <If when={props.section.layout === "music"}>
        <MusicGrid
          items={props.section.music}
          cols={props.section.columns ?? 4}
          onPlay={props.onPlayMusic}
        />
      </If>

      <If when={props.section.layout === "musiclist"}>
        <MusicTrackList items={props.section.music} onPlay={props.onPlayMusic} />
      </If>

      <If when={props.section.layout === "live"}>
        <LiveGrid
          channels={props.section.live}
          cols={props.section.columns ?? 4}
          onPress={props.onPlayLive}
        />
      </If>

      <If when={props.section.layout === "livelist"}>
        <LiveTrackList channels={props.section.live} onPlay={props.onPlayLive} />
      </If>

      <If when={props.section.layout === "tiles"}>
        <View class={`flex-row flex-wrap ${GAP.compact}`}>
          <Each of={props.section.tiles} key={(tile) => `${tile.list}|${tile.page ?? ""}|${tile.title}`}>
            {(tile) => (
              <TileChip
                tile={tile()}
                onPress={
                  tile().page && props.onOpenPage
                    ? () => props.onOpenPage?.(tile().page ?? "", tile().title)
                    : props.onOpenList
                      ? () => props.onOpenList?.(tile().list, tile().title)
                      : undefined
                }
              />
            )}
          </Each>
        </View>
      </If>

      <If when={props.section.layout === "people"}>
        <Scroll horizontal class="w-full" scrollbar={false}>
          <View class={`flex-row ${GAP.element} py-1`}>
            <Each of={props.section.people} key="index">
              {(person) => <PersonCard person={person()} />}
            </Each>
          </View>
        </Scroll>
      </If>

      <If when={props.section.layout === "images"}>
        <ImagesRow images={props.section.images} />
      </If>

      <If when={props.section.layout === "facts"}>
        <View>
          <FactsList facts={props.section.facts} />
        </View>
      </If>

      <If when={props.section.layout === "text"}>
        <View>
          <Card padded>
            <Text class="text-[14px] text-foreground">{props.section.text ?? ""}</Text>
          </Card>
        </View>
      </If>
    </View>
  );
}
