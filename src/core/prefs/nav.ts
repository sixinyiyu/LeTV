// The root navigation shared by every layout: bottom tabs (phone), top channels (TV/tablet/desktop),
// and the active content channel while `rootTab` is "home". Not persisted: the app opens on home.
import { signal } from "nsh";

/** The root sections of the phone's bottom tab bar. */
export type RootTab = "home" | "live" | "music" | "settings" | "search" | "history" | "favorites";

/** A content channel id declared by the current catalog plugin (besides 首页). */
export type ChannelId = string;

/** What the home tab currently shows: the dynamic home page or one content channel. */
export type HomeView = "home" | ChannelId;

export type SettingsSection = "general" | "channels" | "sources" | "live" | "music" | "plugins" | "about";

interface RootLocation {
  tab: RootTab;
  channel: HomeView;
  section: SettingsSection;
}

const tab = signal<RootTab>("home");
const channel = signal<HomeView>("home");
const settingsRequest = signal<{ section: SettingsSection; seq: number }>({ section: "general", seq: 0 });

// Root-level navigation history (tabs, channels and settings sections are state switches rather than
// pushed router pages). Every explicit navigation records the page it came from, so the system back
// gesture and the in-page back arrows walk the real path instead of always jumping home.
const backStack: RootLocation[] = [];
const HISTORY_LIMIT = 50;

/** The active root tab (reactive). */
export const rootTab = (): RootTab => tab();

/** The active home view: "home" or a content channel (reactive). */
export const activeChannel = (): HomeView => channel();

/** Which section the settings page should show (e.g. "sources" when sent from the episodes page). */
export const settingsSection = (): SettingsSection => settingsRequest().section;

function currentLocation(): RootLocation {
  return { tab: tab(), channel: channel(), section: settingsSection() };
}

function sameLocation(left: RootLocation, right: RootLocation): boolean {
  return left.tab === right.tab && left.channel === right.channel && left.section === right.section;
}

function applyLocation(location: RootLocation): void {
  if (channel() !== location.channel) channel.set(location.channel);
  if (tab() !== location.tab) tab.set(location.tab);
  if (settingsRequest().section !== location.section) {
    settingsRequest.update((current) => ({ section: location.section, seq: current.seq + 1 }));
  }
}

function navigate(next: RootLocation): void {
  const current = currentLocation();
  if (sameLocation(current, next)) return;
  backStack.push(current);
  if (backStack.length > HISTORY_LIMIT) backStack.shift();
  applyLocation(next);
}

/** Switches the root tab; any tab change returns the home tab to the dynamic home page. */
export function selectRootTab(next: RootTab): void {
  const current = currentLocation();
  navigate({
    tab: next,
    channel: "home",
    // Opening Settings from another tab (or from a channel) lands on its root; re-tapping the
    // already-active Settings tab keeps the current section, like the original tab bar did.
    section: next === "settings" && current.tab !== "settings" ? "general" : current.section,
  });
}

/** Switches the visible settings section without changing the root tab. */
export function selectSettingsSection(section: SettingsSection): void {
  const current = currentLocation();
  navigate({ ...current, section });
}

/** Opens settings at `section` (switching the root tab to settings). */
export function openSettingsSection(section: SettingsSection): void {
  navigate({ tab: "settings", channel: "home", section });
}

/** Opens a top-navigation channel (keeps the root tab on "home"). */
export function selectChannel(next: HomeView): void {
  const current = currentLocation();
  navigate({ ...current, tab: "home", channel: next });
}

/** Returns the home content channel to the dynamic home page without switching the root tab. */
export function resetActiveChannel(): void {
  if (channel() !== "home") channel.set("home");
}

/** Goes back to the previous root page. Returns false when there is no previous root page (exit). */
export function rootBack(): boolean {
  const previous = backStack.pop();
  if (!previous) return false;
  applyLocation(previous);
  return true;
}

/** In-page back arrows: use the previous root page, falling back to the home tab when none exists. */
export function rootBackOrHome(): void {
  if (rootBack()) return;
  applyLocation({ tab: "home", channel: "home", section: settingsSection() });
}
