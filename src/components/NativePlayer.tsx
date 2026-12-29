// TSX wrapper for the native `tv.player` component registered by ext/tv-player (Android libmpv /
// Windows libmpv). On other platforms the native name is unregistered and renders an empty view.
import { nativeComponent } from "nsh";
import type { PlayMedia } from "tv-player";

export interface NativePlayerProps {
  media?: PlayMedia;
  paused?: boolean;
  rate?: number;
  volume?: number;
  muted?: boolean;
  resizeMode?: string;
}

export interface NativePlayerEvents {
  progress: { currentTime: number; duration: number };
  buffer: { isBuffering: boolean };
  load: unknown;
  loadStart: unknown;
  end: unknown;
  error: { message?: string; code?: string };
  tracks: unknown;
  info: unknown;
  levels: { brightness?: number; volume?: number };
}

export const NativePlayer = nativeComponent<NativePlayerProps, NativePlayerEvents>("tv.player", {
  props: ["media", "paused", "rate", "volume", "muted", "resizeMode"],
  events: ["progress", "buffer", "load", "loadStart", "end", "error", "tracks", "info", "levels"],
});
