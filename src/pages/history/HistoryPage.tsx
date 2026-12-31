// 观看历史页: watch history persisted from the player's progress events; selecting an entry opens its
// detail page, or the history can be cleared. The cards use a responsive 16:9 grid inside the native list.
import { computed, List, signal, Text, View } from "nsh";
import { AppImage } from "../../components/AppImage";
import { AlertDialog } from "nsh/base";
import {
  Button,
  Empty,
  formFactor,
  gutter,
  gutterX,
  IconButton,
  Pressable,
  TabBarSpacer,
} from "../../components/ui";
import { t } from "../../core/i18n";
import { clearHistory, watchHistory, type HistoryEntry } from "../../core/playback/history";
import { rootBackOrHome } from "../../core/prefs";
import { nav } from "../../router";

const GRID_GAP = 16;

function historyGridSpec(): { maxColumns: number; minCardWidth: number } {
  switch (formFactor()) {
    case "tv":
      return { maxColumns: 6, minCardWidth: 220 };
    case "desktop":
      return { maxColumns: 4, minCardWidth: 220 };
    case "tablet":
      return { maxColumns: 3, minCardWidth: 200 };
    default:
      return { maxColumns: 2, minCardWidth: 150 };
  }
}

function formatHistoryTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function historyMeta(entry: HistoryEntry): string {
  const parts: string[] = [];
  if (entry.episodeName) {
    parts.push(t("history.continue", { episode: entry.episodeName }));
  }
  if (entry.duration > 0) {
    parts.push(`${formatHistoryTime(entry.progress)} / ${formatHistoryTime(entry.duration)}`);
  }
  return parts.join(" · ");
}

function HistoryCard(props: { entry: HistoryEntry; width: number; onPress: () => void }) {
  const entry = () => props.entry;
  const height = () => Math.max(96, Math.round(props.width * 9 / 16));
  const pct = () => {
    const e = entry();
    return e.duration > 0 ? Math.min(100, Math.max(0, (e.progress / e.duration) * 100)) : 0;
  };
  const meta = () => historyMeta(entry());
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityLabel={entry().title}
      class="rounded-(--radius)"
    >
      <View
        class="relative overflow-hidden rounded-(--radius) bg-secondary"
        style={{ width: props.width, height: height() }}
      >
        <If when={entry().backdrop ?? entry().poster ?? null}>
          {(src) => (
            <AppImage
              src={src()}
              style={{ objectFit: "cover" }}
              class="absolute inset-0 w-full h-full"
              accessibilityLabel={entry().title}
            />
          )}
        </If>
        <View
          class="absolute inset-0"
          style={{ backgroundImage: "linear-gradient(180deg, rgba(0,0,0,0) 35%, rgba(0,0,0,0.82) 100%)" }}
        />
        <View class="absolute left-3 right-3 bottom-3 flex-col gap-0.5">
          <Text class="text-[15px] font-bold text-foreground line-clamp-1">{entry().title}</Text>
          <If when={meta()}>
            {(text) => <Text class="text-[12px] text-muted-foreground line-clamp-1">{text()}</Text>}
          </If>
        </View>
        <If when={entry().duration > 0}>
          <View class="absolute inset-x-0 bottom-0 h-1 bg-foreground/20">
            <View class="h-full bg-primary" style={{ width: `${pct()}%` }} />
          </View>
        </If>
      </View>
    </Pressable>
  );
}

export function HistoryPage() {
  const phone = () => formFactor() === "phone";
  const width = signal(0);
  const columns = computed(() => {
    const spec = historyGridSpec();
    const available = width() - gutter() * 2;
    if (available <= 0) return spec.maxColumns;
    const fitted = Math.floor((available + GRID_GAP) / (spec.minCardWidth + GRID_GAP));
    return Math.max(1, Math.min(spec.maxColumns, fitted));
  });
  const cardWidth = computed(() => {
    const available = width() - gutter() * 2;
    if (available <= 0) return phone() ? 160 : 220;
    const cols = columns();
    return Math.max(120, Math.floor((available - GRID_GAP * (cols - 1)) / cols));
  });

  const open = (pluginId: string, mediaId: string, title: string) => {
    if (pluginId && mediaId) nav.openDetail(pluginId, mediaId, title);
  };

  const clearAll = async () => {
    const picked = await AlertDialog.show({
      title: t("history.clear_confirm"),
      description: t("history.clear_description"),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "clear", label: t("history.clear"), role: "destructive" },
      ],
    });
    if (picked.action === "clear") clearHistory();
  };

  return (
    <View class="min-h-0 flex-1 flex-col">
      <View class={`flex-row items-center gap-2 ${gutterX()} pb-2 pt-4`}>
        <IconButton icon="back" label={t("common.back")} variant="ghost" onPress={() => rootBackOrHome()} />
        <Text class={`flex-1 ${phone() ? "text-[17px] font-semibold" : "text-[27px] font-bold"} text-foreground`}>{t("history.title")}</Text>
        <If when={watchHistory().length > 0}>
          <Button label={t("history.clear")} icon="trash" size="sm" variant="danger" onPress={() => void clearAll()} />
        </If>
      </View>

      <If
        when={watchHistory().length > 0}
        else={
          <View class="flex-1 items-center justify-center">
            <Empty icon="history" title={t("history.empty")} />
          </View>
        }
      >
        <List
          class="flex-1"
          each={watchHistory()}
          numColumns={columns()}
          keyExtractor={(entry) => entry.key}
          estimatedItemSize={Math.round(cardWidth() * 9 / 16) + GRID_GAP}
          contentStyle={{
            paddingHorizontal: gutter(),
            paddingTop: 4,
            paddingBottom: 24,
            rowGap: GRID_GAP,
            columnGap: GRID_GAP,
          }}
          onLayout={({ bounds }) => width.set(bounds.size.width)}
          footer={() => <If when={phone()}><TabBarSpacer /></If>}
        >
          {(entry) => (
            <HistoryCard
              entry={entry()}
              width={cardWidth()}
              onPress={() => open(entry().pluginId, entry().mediaId, entry().title)}
            />
          )}
        </List>
      </If>
    </View>
  );
}
