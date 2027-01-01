// Transient app-chrome state for screens that temporarily take over the phone shell: full-screen
// live playback hides the floating tab bar and locks the screen to landscape while it is open.
import { signal } from "nsh";

export type ScreenOrientation =
  | "portrait"
  | "portrait-upside-down"
  | "landscape"
  | "landscape-left"
  | "landscape-right";

const orientations = signal<ScreenOrientation[] | null>(null);
const bottomBar = signal(false);

/** The orientations currently forced on phone/tablet pages, or null for the app default. */
export const screenOrientations = (): ScreenOrientation[] | null => orientations();

/** Forces (or clears) the page orientations; pages below pick the most recently shown setting. */
export function setScreenOrientations(next: ScreenOrientation[] | null): void {
  orientations.set(next);
}

/** Whether the floating phone bottom tab bar is temporarily hidden. */
export const bottomBarHidden = (): boolean => bottomBar();

export function setBottomBarHidden(hidden: boolean): void {
  bottomBar.set(hidden);
}
