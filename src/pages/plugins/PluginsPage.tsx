// Capability plugins: providers implementing capabilities, the home resource set selection,
// provider settings, and the plugin repositories (`index.json`) the user can add and install from.
import { cleanup, computed, resource, Scroll, signal, Text, View } from "nsh";
import { AlertDialog, Input } from "nsh/base";
import type { Capability, ConfigField, PluginManifest } from "tv-native";
import { RemoteInputButton } from "../../components/RemoteInputButton";
import {
  Badge,
  Button,
  Card,
  GAP,
  formFactor,
  formKeyboardInset,
  gutterX,
  IconButton,
  Spinner,
  TAP_THROUGH,
  TabBarSpacer,
} from "../../components/ui";
import { t, uiLanguage } from "../../core/i18n";
import { errorMessage, type PluginIndex, type PluginIndexEntry } from "../../core/lib";
import { openSettingsSection } from "../../core/prefs";
import { initialScrollOffset, rememberScrollOffset } from "../settings/scroll-memory";
import {
  addRepository,
  applyPendingPluginUpdate,
  checkPluginSource,
  chooseHomeCatalog,
  cancelHomePrefetch,
  deleteRepository,
  downloadPluginSource,
  homeCatalog,
  installPluginSource,
  isEntryInstalled,
  listPlugins,
  loadPluginRepository,
  missingSettings,
  pluginConfigOf,
  pluginRepositories,
  prefetchHomeCatalog,
  savePluginConfig,
  scheduleHomePrefetch,
  uninstallPlugin,
  type PluginInfo,
  type PluginSourceCheck,
} from "../../core/plugins";

const CAPABILITY_KEYS: Record<
  Capability,
  | "plugins.capability.catalog"
  | "plugins.capability.source"
  | "plugins.capability.resolver"
  | "plugins.capability.theme"
  | "plugins.capability.live"
  | "plugins.capability.music"
> = {
  catalog: "plugins.capability.catalog",
  source: "plugins.capability.source",
  resolver: "plugins.capability.resolver",
  theme: "plugins.capability.theme",
  live: "plugins.capability.live",
  music: "plugins.capability.music",
};

function capabilityLabel(capability: Capability): string {
  return t(CAPABILITY_KEYS[capability]);
}

function capabilityList(capabilities: readonly Capability[]): string {
  return capabilities.map(capabilityLabel).join(t("common.list_separator"));
}

/** The hosts a plugin may reach, as one line: none, any, or the list. */
function hostsText(hosts: readonly string[]): string {
  if (hosts.length === 0) return t("plugins.offline");
  if (hosts.includes("*")) return t("plugins.any_host");
  return hosts.join(", ");
}

function accessLine(hosts: readonly string[]): string {
  if (hosts.length === 0) return t("plugins.offline");
  if (hosts.includes("*")) return t("plugins.any_host");
  return t("plugins.hosts_line", { hosts: hosts.join(", ") });
}

function originLabel(plugin: PluginInfo): string {
  return plugin.origin === "builtin" ? t("plugins.origin.builtin") : t("plugins.origin.subscribed");
}

function repositoryName(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return url;
  }
}

function repositoryErrorText(error: string): string {
  switch (error) {
    case "not_index":
      return t("plugins.index.not_index");
    case "too_new":
      return t("plugins.index.too_new");
    case "too_old":
      return t("plugins.index.too_old");
    case "no_name":
      return t("plugins.index.no_name");
    case "no_plugins":
      return t("plugins.index.no_plugins");
    default:
      return t("plugins.index.load_failed");
  }
}

function sourceProblemText(problem: Extract<PluginSourceCheck, { ok: false }>): string {
  switch (problem.error) {
    case "invalid":
      return t("plugins.invalid", { reason: problem.reason });
    case "builtin_id":
      return t("plugins.builtin_id", { id: problem.id });
    case "existing_id":
      return t("plugins.existing_id", { id: problem.id });
    case "same_script":
      return t("plugins.same_script", { name: problem.name });
  }
}

function GroupTitle(props: { text: string }) {
  return <Text class="px-1 text-[13px] font-medium text-muted-foreground">{props.text}</Text>;
}

/** One plugin-level setting (`settings`); saving writes straight to the persisted config so the home page reloads. */
function ConfigFieldEditor(props: { pluginId: string; field: ConfigField }) {
  const value = () => pluginConfigOf(props.pluginId)[props.field.name] ?? "";
  const set = (next: string) => {
    savePluginConfig(props.pluginId, { ...pluginConfigOf(props.pluginId), [props.field.name]: next });
  };

  return (
    <View class="flex-row items-center gap-2">
      <Text class="w-28 shrink-0 text-[12px] text-muted-foreground line-clamp-1">{props.field.label}</Text>
      <View class="min-w-0 flex-1">
        <If
          when={props.field.kind === "select"}
          else={
            <If
              when={props.field.kind === "bool"}
              else={
                <View class="flex-row items-center gap-2">
                  <View class="min-w-0 flex-1">
                    <Input
                      value={value()}
                      placeholder={props.field.label}
                      masked={props.field.kind === "secret"}
                      onChange={({ value: next }) => set(next)}
                      class="w-full rounded-(--radius) bg-secondary px-3 py-2 text-[14px] text-foreground"
                    />
                  </View>
                  <If when={props.field.kind !== "secret"}>
                    <RemoteInputButton onReceived={set} />
                  </If>
                </View>
              }
            >
              <Button
                label={value() === "true" ? t("plugins.enabled") : t("plugins.disabled")}
                size="sm"
                variant={value() === "true" ? "primary" : "secondary"}
                onPress={() => set(value() === "true" ? "false" : "true")}
              />
            </If>
          }
        >
          <View class="flex-row flex-wrap gap-2">
            <Each of={props.field.options} key={(option) => option.value}>
              {(option) => (
                <Button
                  label={option().label}
                  size="sm"
                  variant={value() === option().value ? "primary" : "secondary"}
                  onPress={() => set(option().value)}
                />
              )}
            </Each>
          </View>
        </If>
      </View>
    </View>
  );
}

function PluginCard(props: { plugin: PluginInfo; activeId: string }) {
  const active = () => props.activeId === props.plugin.id;
  const compact = () => formFactor() === "phone";
  const settings = () => props.plugin.settings ?? [];
  const fields = () => props.plugin.manifest.fields ?? [];
  const needsSetup = () =>
    props.plugin.provides.includes("catalog") && missingSettings(props.plugin).length > 0;
  const liveOnly = () => props.plugin.provides.includes("live") && !props.plugin.provides.includes("source");
  const musicOnly = () =>
    props.plugin.provides.includes("music") &&
    !props.plugin.provides.includes("source") &&
    !props.plugin.provides.includes("live");
  const sourceSection = () => (musicOnly() ? "music" : liveOnly() ? "live" : "sources");
  const sourceOpenLabel = () =>
    t(musicOnly() ? "plugins.config.open_music" : liveOnly() ? "plugins.config.open_live" : "plugins.config.open_sources");
  const canChooseHome = () => props.plugin.provides.includes("catalog") && props.plugin.id !== "maccms" && !active();
  const focusPrefetch = () => {
    if (formFactor() === "tv") scheduleHomePrefetch(props.plugin);
  };
  const blurPrefetch = () => {
    if (formFactor() === "tv") cancelHomePrefetch();
  };

  const remove = async () => {
    const picked = await AlertDialog.show({
      title: t("plugins.delete_confirm", { name: props.plugin.name }),
      description: t("plugins.delete_description"),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "delete", label: t("common.delete"), role: "destructive" },
      ],
    });
    if (picked.action === "delete") await uninstallPlugin(props.plugin.id);
  };

  const pendingUpdate = () => props.plugin.pending ?? null;
  const applyUpdate = async () => {
    const pending = pendingUpdate();
    if (!pending) return;
    const picked = await AlertDialog.show({
      title: t("plugins.update_plugin"),
      description: t("plugins.access", {
        version: pending.version,
        provides: capabilityList(props.plugin.provides),
        hosts: hostsText(pending.hosts),
      }),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "update", label: t("plugins.update_to", { version: pending.version }), role: "default" },
      ],
    });
    if (picked.action === "update") applyPendingPluginUpdate(props.plugin.id, uiLanguage());
  };

  return (
    <Card class={compact() ? "p-2.5" : "p-3"}>
      <View class="flex-col gap-1.5">
        <View class="flex-row flex-wrap items-center justify-between gap-2">
          <View class="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
            <Text class={`min-w-0 shrink ${compact() ? "text-[15px]" : "text-[16px]"} font-semibold text-foreground line-clamp-1`}>{props.plugin.name}</Text>
            <If when={active()}>
              <Badge label={t("plugins.in_use")} variant="highlight" />
            </If>
            <If when={needsSetup()}>
              <Badge label={t("plugins.needs_setup")} variant="warning" />
            </If>
          </View>
          <Text class={`shrink-0 ${compact() ? "text-[11px]" : "text-[12px]"} text-muted-foreground`}>
            {t("plugins.version_origin", { version: props.plugin.version, origin: originLabel(props.plugin) })}
          </Text>
        </View>

        <View class="flex-row flex-wrap items-start justify-between gap-2">
          <If when={props.plugin.description}>
            {(description) => (
              <Text class={`${compact() ? "min-w-0" : "min-w-[220px]"} flex-1 ${compact() ? "text-[12px]" : "text-[13px]"} text-muted-foreground line-clamp-2`}>{description()}</Text>
            )}
          </If>
          <View class="flex-row flex-wrap items-center justify-end gap-1.5">
            <Each of={props.plugin.provides} key="index">
              {(capability) => <Badge label={capabilityLabel(capability())} variant="neutral" />}
            </Each>
            <If when={canChooseHome() && settings().length === 0}>
              <Button
                label={t("media.choose_home_source")}
                accessibilityLabel={t("media.choose_home_source_named", { name: props.plugin.name })}
                size="sm"
                variant="secondary"
                onFocus={focusPrefetch}
                onBlur={blurPrefetch}
                onPress={() => {
                  chooseHomeCatalog(props.plugin.id);
                  void prefetchHomeCatalog(props.plugin);
                }}
              />
            </If>
            <If when={fields().length > 0}>
              <Button
                label={sourceOpenLabel()}
                size="sm"
                variant="secondary"
                onPress={() => openSettingsSection(sourceSection())}
              />
            </If>
            <If when={props.plugin.origin === "subscribed"}>
              <Button
                label={t("plugins.delete")}
                icon="trash"
                size="sm"
                variant="danger"
                onPress={remove}
              />
            </If>
          </View>
        </View>

        <If when={props.plugin.origin === "subscribed"}>
          <Text class="text-[12px] text-muted-foreground">{accessLine(props.plugin.hosts)}</Text>
        </If>

        <If when={pendingUpdate()}>
          {(pending) => (
            <View class="flex-row flex-wrap items-center justify-between gap-2 rounded-xl bg-secondary px-3 py-2">
              <Text class="min-w-[220px] flex-1 text-[12px] text-warning">
                {t("plugins.pending", { version: pending().version })}
              </Text>
              <Button
                label={t("plugins.update_to", { version: pending().version })}
                size="sm"
                variant="primary"
                onPress={applyUpdate}
              />
            </View>
          )}
        </If>

        <If when={settings().length > 0}>
          <View class="flex-row flex-wrap items-center gap-2">
            <View class="min-w-[220px] flex-1 flex-col gap-1.5">
              <Each of={settings()} key={(field) => field.name}>
                {(field) => <ConfigFieldEditor pluginId={props.plugin.id} field={field()} />}
              </Each>
            </View>
            <If when={canChooseHome()}>
              <Button
                label={t("media.choose_home_source")}
                accessibilityLabel={t("media.choose_home_source_named", { name: props.plugin.name })}
                size="sm"
                variant="secondary"
                onFocus={focusPrefetch}
                onBlur={blurPrefetch}
                onPress={() => {
                  chooseHomeCatalog(props.plugin.id);
                  void prefetchHomeCatalog(props.plugin);
                }}
              />
            </If>
          </View>
        </If>
      </View>
    </Card>
  );
}

/** One plugin of a repository, with "download and add" (confirming the hosts it may reach first). */
function RepositoryEntryRow(props: { repositoryUrl: string; entry: PluginIndexEntry }) {
  const busy = signal(false);
  const message = signal<string | null>(null);
  const installed = () => isEntryInstalled(props.repositoryUrl, props.entry);

  async function add() {
    if (busy()) return;
    busy.set(true);
    message.set(null);
    try {
      const downloaded = await downloadPluginSource(props.entry.url);
      if (!downloaded.ok) {
        message.set(
          downloaded.error === "too_large"
            ? t("plugins.too_large")
            : t("plugins.install_failed", { reason: downloaded.reason }),
        );
        return;
      }
      const checked = checkPluginSource(downloaded.source, uiLanguage());
      if (!checked.ok) {
        message.set(sourceProblemText(checked));
        return;
      }
      const manifest: PluginManifest = checked.manifest;
      const picked = await AlertDialog.show({
        title: t("plugins.add_confirm", { name: manifest.name }),
        description: t("plugins.access", {
          version: manifest.version,
          provides: capabilityList(manifest.provides),
          hosts: hostsText(manifest.hosts),
        }),
        actions: [
          { id: "cancel", label: t("common.cancel"), role: "cancel" },
          { id: "add", label: t("common.add"), role: "default" },
        ],
      });
      if (picked.action === "add") {
        installPluginSource(downloaded.source, manifest, {
          repositoryUrl: props.repositoryUrl,
          url: props.entry.url,
        });
      }
    } catch (error) {
      message.set(t("plugins.install_failed", { reason: errorMessage(error) }));
    } finally {
      busy.set(false);
    }
  }

  return (
    <View class={`flex-col ${GAP.compact}`}>
      <View class="flex-row items-center gap-3">
        <View class="min-w-0 flex-1 flex-col gap-0.5">
          <View class="flex-row flex-wrap items-center gap-2">
            <Text class="min-w-0 shrink text-[14px] font-medium text-foreground line-clamp-1">{props.entry.name}</Text>
            <Each of={props.entry.provides} key="index">
              {(capability) => <Badge label={capabilityLabel(capability())} variant="neutral" />}
            </Each>
          </View>
          <If when={props.entry.description}>
            {(description) => <Text class="text-[12px] text-muted-foreground line-clamp-2">{description()}</Text>}
          </If>
        </View>
        <If
          when={installed()}
          else={
            <Button
              label={busy() ? t("plugins.downloading") : t("plugins.download_add")}
              size="sm"
              variant="secondary"
              busy={busy()}
              onPress={add}
            />
          }
        >
          <Badge label={t("plugins.installed")} variant="success" />
        </If>
      </View>
      <If when={message()}>{(text) => <Text class="text-[12px] text-destructive">{text()}</Text>}</If>
    </View>
  );
}

/** One added repository: its index (name, description, plugins) loaded on open, with refresh and delete. */
function RepositoryCard(props: { url: string }) {
  const repository = resource(
    () => `${props.url}::${uiLanguage()}`,
    (_key: string, info) => loadPluginRepository(props.url, uiLanguage(), info.signal),
  );

  const loaded = (): PluginIndex | null => {
    const result = repository();
    return result && result.ok ? result.index : null;
  };
  const failure = (): string | null => {
    const result = repository();
    return result && !result.ok ? result.error : null;
  };
  const name = () => loaded()?.name ?? repositoryName(props.url);

  const remove = async () => {
    const picked = await AlertDialog.show({
      title: t("plugins.index.delete_confirm", { name: name() }),
      description: t("plugins.index.delete_description"),
      actions: [
        { id: "cancel", label: t("common.cancel"), role: "cancel" },
        { id: "delete", label: t("common.delete"), role: "destructive" },
      ],
    });
    if (picked.action === "delete") deleteRepository(props.url);
  };

  return (
    <Card padded>
      <View class={`flex-col ${GAP.compact}`}>
        <View class="flex-row items-center gap-2">
          <View class="min-w-0 flex-1 flex-col">
            <Text class="text-[15px] font-semibold text-foreground line-clamp-1">{name()}</Text>
            <Text class="text-[12px] text-muted-foreground line-clamp-1">{props.url}</Text>
          </View>
          <IconButton icon="refresh" label={t("common.refresh")} size="sm" onPress={() => repository.refetch()} />
          <Button label={t("plugins.index.delete")} icon="trash" size="sm" variant="danger" onPress={remove} />
        </View>

        <If when={repository() === undefined && repository.loading()}>
          <View class="flex-row items-center gap-2">
            <Spinner size="sm" tone="muted" />
            <Text class="text-[13px] text-muted-foreground">{t("common.loading")}</Text>
          </View>
        </If>

        <If when={failure() !== null}>
          <Text class="text-[13px] text-destructive">{repositoryErrorText(failure() ?? "")}</Text>
        </If>

        <If when={loaded() !== null}>
          <View class={`flex-col ${GAP.compact}`}>
            <If when={loaded()?.description ?? null}>
              {(description) => <Text class="text-[13px] text-muted-foreground">{description()}</Text>}
            </If>
            <If when={(loaded()?.plugins.length ?? 0) === 0}>
              <Text class="text-[13px] text-muted-foreground">{t("plugins.index.empty")}</Text>
            </If>
            <If when={(loaded()?.plugins.length ?? 0) > 0}>
              <View class={`flex-col ${GAP.element}`}>
                <Each of={loaded()?.plugins ?? []} key={(entry) => entry.url}>
                  {(entry) => <RepositoryEntryRow repositoryUrl={props.url} entry={entry()} />}
                </Each>
              </View>
            </If>
          </View>
        </If>
      </View>
    </Card>
  );
}

export function PluginsPage(props: { onBack?: () => void }) {
  const plugins = computed(() => listPlugins(uiLanguage()));
  const activeCatalog = computed(() => homeCatalog(uiLanguage()));
  const wide = () => formFactor() !== "phone";
  const phone = () => formFactor() === "phone";
  const offset = initialScrollOffset("settings.plugins");

  cleanup(() => cancelHomePrefetch());

  const repositoryInput = signal("");
  const repositoryMessage = signal<string | null>(null);

  const submitRepository = () => {
    const result = addRepository(repositoryInput());
    if (!result.ok) {
      repositoryMessage.set(
        result.error === "url_required"
          ? t("plugins.url_required")
          : result.error === "url_scheme"
            ? t("plugins.url_scheme")
            : t("plugins.repo.duplicate"),
      );
      return;
    }
    repositoryMessage.set(null);
    repositoryInput.set("");
  };

  return (
    <Scroll
      class="flex-1"
      contentOffset={offset > 0 ? { y: offset } : undefined}
      onScroll={(event) => rememberScrollOffset("settings.plugins", event.offset.y)}
      scrollEventThrottle={100}
      style={formKeyboardInset() > 0 ? { marginBottom: formKeyboardInset() } : undefined}
      keyboardShouldPersistTaps={TAP_THROUGH}
      keyboardDismissMode="on-drag"
    >
      <View class={`${GAP.section} py-4`}>
        <View class={`flex-row items-center gap-2 ${gutterX()}`}>
          <If when={props.onBack}>
            {(onBack) => <IconButton icon="back" label={t("common.back")} variant="ghost" onPress={() => onBack()()} />}
          </If>
          <View class="min-w-0 flex-1 flex-col gap-1">
            <Text class={`${phone() ? "text-[17px] font-semibold" : "text-[27px] font-bold"} text-foreground`}>{t("plugins.title")}</Text>
            <Text class="text-[13px] text-muted-foreground">{t("plugins.subtitle")}</Text>
          </View>
        </View>

        <View class={`${gutterX()} ${wide() ? "flex-row items-start" : "flex-col"} ${GAP.section}`}>
          <View class={`${wide() ? "flex-1 min-w-0" : "w-full"} flex-col ${GAP.section}`}>
            <View class={`flex-col ${GAP.compact}`}>
              <GroupTitle text={t("plugins.section.installed")} />
              <View class={`flex-col ${GAP.compact}`}>
                <Each of={plugins()} key={(plugin) => plugin.id}>
                  {(plugin) => <PluginCard plugin={plugin()} activeId={activeCatalog()?.id ?? ""} />}
                </Each>
              </View>
            </View>
          </View>

          <View class={`${wide() ? "flex-1 min-w-0" : "w-full"} flex-col ${GAP.section}`}>
            <View class={`flex-col ${GAP.compact}`}>
              <GroupTitle text={t("plugins.indexes")} />
              <Card padded>
                <View class={`flex-col ${GAP.compact}`}>
                  <View class="flex-row items-center gap-2">
                    <View class="min-w-0 flex-1">
                      <Input
                        value={repositoryInput()}
                        placeholder={t("plugins.repo.url_placeholder")}
                        onChange={({ value }) => {
                          repositoryInput.set(value);
                          repositoryMessage.set(null);
                        }}
                        class="w-full rounded-(--radius) bg-secondary px-3 py-2 text-[14px] text-foreground"
                      />
                    </View>
                    <RemoteInputButton
                      onReceived={(text) => {
                        repositoryInput.set(text);
                        repositoryMessage.set(null);
                      }}
                    />
                  </View>
                  <Button label={t("plugins.repo.add")} icon="plus" variant="primary" onPress={submitRepository} />
                  <If when={repositoryMessage()}>
                    {(message) => <Text class="text-[13px] text-destructive">{message()}</Text>}
                  </If>
                </View>
              </Card>
            </View>

            <View class={`flex-col ${GAP.element}`}>
              <Each of={pluginRepositories()} key={(repository) => repository.url}>
                {(repository) => <RepositoryCard url={repository().url} />}
              </Each>
            </View>
          </View>
        </View>
      </View>
      <If when={phone()}>
        <TabBarSpacer />
      </If>
    </Scroll>
  );
}
