// 收藏页: media added from a detail page, persisted in `letv.favorites.v1`; selecting an entry opens its
// detail page and the heart button removes it from the list. The list uses compact two-column cards on wide screens.
import { computed, List, signal, Text, View } from "nsh";
import { AlertDialog } from "nsh/base";
import { AppImage } from "../../components/AppImage";
import {
  Button,
  Card,
  Empty,
  formFactor,
  gutter,
  gutterX,
  IconButton,
  Pressable,
  TabBarSpacer,
} from "../../components/ui";
import { t, uiLanguage } from "../../core/i18n";
import { clearFavorites, favoriteItems, removeFavorite, type FavoriteRecord } from "../../core/library/favorites";
import { findPluginById, homeCatalog } from "../../core/plugins";
import { rootBackOrHome } from "../../core/prefs";
import { nav } from "../../router";

const LIST_GAP = 12;

function favoriteMeta(record: FavoriteRecord): string {
  const media = record.media;
  const rating = typeof media.rating === "number" && Number.isFinite(media.rating) ? media.rating.toFixed(1) : null;
  return [media.year, rating].filter(Boolean).join(" · ");
}

export function FavoritesPage() {
  const phone = () => formFactor() === "phone";
  const width = signal(0);
  const columns = computed(() => {
    if (phone()) return 1;
    const available = width() - gutter() * 2;
    return available > 0 && available < 760 ? 1 : 2;
  });
  const cardWidth = computed(() => {
    const available = width() - gutter() * 2;
    if (available <= 0) return phone() ? 320 : 520;
    const cols = columns();
    return Math.max(240, Math.floor((available - LIST_GAP * (cols - 1)) / cols));
  });

  const open = async (record: FavoriteRecord) => {
    const pluginId = record.pluginId ?? homeCatalog(uiLanguage())?.id ?? "";
    if (!pluginId || !findPluginById(uiLanguage(), pluginId)) {
      const picked = await AlertDialog.show({
        title: t("favorites.unavailable_title"),
        description: pluginId
          ? t("favorites.unavailable_description", { title: record.media.title })
          : t("favorites.no_source"),
        actions: [
          { id: "cancel", label: t("common.cancel"), role: "cancel" },
          { id: "remove", label: t("common.remove"), role: "destructive" },
        ],
      });
      if (picked.action === "remove") removeFavorite(record.media.id);
      return;
    }
    nav.openDetail(pluginId, record.media.id, record.media.title);
  };

  const clearAll = async () => {
    const picked = await AlertDialog.show({
      title: t("favorites.clear_confirm"),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "clear", label: t("favorites.clear"), role: "destructive" },
      ],
    });
    if (picked.action === "clear") clearFavorites();
  };

  return (
    <View class="min-h-0 flex-1 flex-col">
      <View class={`flex-row items-center gap-2 ${gutterX()} pb-2 pt-4`}>
        <IconButton icon="back" label={t("common.back")} variant="ghost" onPress={() => rootBackOrHome()} />
        <Text class={`flex-1 ${phone() ? "text-[17px] font-semibold" : "text-[27px] font-bold"} text-foreground`}>{t("favorites.title")}</Text>
        <If when={favoriteItems().length > 0}>
          <Button label={t("favorites.clear")} icon="trash" size="sm" variant="danger" onPress={() => void clearAll()} />
        </If>
      </View>

      <If
        when={favoriteItems().length > 0}
        else={
          <View class="flex-1 items-center justify-center">
            <Empty icon="heart" title={t("favorites.empty")} />
          </View>
        }
      >
        <List
          class="flex-1"
          each={favoriteItems()}
          numColumns={columns()}
          keyExtractor={(record) => record.media.id}
          estimatedItemSize={108}
          contentStyle={{
            paddingHorizontal: gutter(),
            paddingTop: 4,
            paddingBottom: 24,
            rowGap: LIST_GAP,
            columnGap: LIST_GAP,
          }}
          onLayout={({ bounds }) => width.set(bounds.size.width)}
          footer={() => <If when={phone()}><TabBarSpacer /></If>}
        >
          {(record) => {
            const media = () => record().media;
            return (
              <View style={{ width: cardWidth() }}>
                <Card class="p-2.5">
                  <View class="flex-row items-center gap-3">
                    <Pressable
                      onPress={() => void open(record())}
                      accessibilityLabel={media().title}
                      class="min-w-0 flex-1 rounded-(--radius)"
                    >
                      <View class="flex-row items-center gap-3">
                        <View class="w-[64px] h-[84px] shrink-0 overflow-hidden items-center justify-center rounded-(--radius) bg-secondary">
                          <If when={media().poster ?? media().backdrop ?? null}>
                            {(src) => (
                              <AppImage src={src()} style={{ objectFit: "cover" }} class="w-full h-full" />
                            )}
                          </If>
                        </View>
                        <View class="min-w-0 flex-1 flex-col gap-0.5">
                          <Text class="text-[15px] font-semibold text-foreground line-clamp-1">{media().title}</Text>
                          <If when={favoriteMeta(record())}>
                            {(meta) => <Text class="text-[12px] text-muted-foreground line-clamp-1">{meta()}</Text>}
                          </If>
                          <If when={media().overview ?? null}>
                            {(overview) => (
                              <Text class="text-[12px] text-muted-foreground line-clamp-1">{overview()}</Text>
                            )}
                          </If>
                        </View>
                      </View>
                    </Pressable>
                    <IconButton
                      icon="heart"
                      label={t("favorites.remove_label", { name: media().title })}
                      tone="highlight"
                      variant="ghost"
                      onPress={() => removeFavorite(media().id)}
                    />
                  </View>
                </Card>
              </View>
            );
          }}
        </List>
      </If>
    </View>
  );
}
