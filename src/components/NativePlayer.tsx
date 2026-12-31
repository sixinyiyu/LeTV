// TSX wrapper for the native `tv.player` component registered by ext/tv-player (Android libmpv /
// Windows libmpv). On other platforms the native name is unregistered and renders an empty view.
import { nativeComponent } from "nsh";
import type { PlayMedia } from "tv-player";

export interface NativePlayerSession {
  title: string;
  subtitle?: string;
  hasNext?: boolean;
}

export interface NativePlayerMediaAction {
  action: "play" | "pause" | "seek" | "skip" | "next";
  position?: number;
  delta?: number;
}

export interface NativePlayerProps {
  media?: PlayMedia;
  paused?: boolean;
  rate?: number;
  volume?: number;
  muted?: boolean;
  resizeMode?: string;
  quality?: "auto" | "highest" | number;
  /** Android media-session / background-playback metadata. */
  session?: NativePlayerSession | null;
}

export interface NativePlayerTrack {
  id: string;
  label: string;
  selected?: boolean;
}

export interface NativePlayerTracks {
  audio?: NativePlayerTrack[];
  text?: NativePlayerTrack[];
  textOff?: boolean;
  /** Distinct video heights, highest first; empty when the stream has only one video track. */
  video?: number[];
}

export interface NativePlayerEvents {
  progress: { currentTime: number; duration: number };
  buffer: { isBuffering: boolean };
  load: unknown;
  loadStart: unknown;
  end: unknown;
  error: { message?: string; code?: string };
  tracks: NativePlayerTracks;
  info: unknown;
  levels: { brightness?: number; volume?: number };
  /** Notification / lock-screen / headset transport actions (Android). */
  media: NativePlayerMediaAction;
}

export const NativePlayer = nativeComponent<NativePlayerProps, NativePlayerEvents>("tv.player", {
  props: ["media", "paused", "rate", "volume", "muted", "resizeMode", "quality", "session"],
  events: ["progress", "buffer", "load", "loadStart", "end", "error", "tracks", "info", "levels", "media"],
});
