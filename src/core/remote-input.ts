// Thin typed wrapper around the native one-time phone-input session (`tv-native`'s RemoteInput). The
// TV shows the URL as a QR code; the phone opens the local page and submits the text back.
import { RemoteInput } from "tv-native";

export type RemoteInputStatus = "waiting" | "received" | "expired" | "stopped" | "error";

export interface PhoneInputSession {
  id: string;
  url: string;
  expiresIn: number;
}

export interface PhoneInputPoll {
  status: RemoteInputStatus;
  text: string | null;
  message: string | null;
}

/** Opens a temporary local page and returns the URL to show as a QR code. Rejects when no local network is usable. */
export async function startPhoneInput(): Promise<PhoneInputSession> {
  const session = await RemoteInput.start();
  return { id: session.id, url: session.url, expiresIn: session.expiresIn };
}

/** Polls the session state; `text` is set once the phone submitted the form. */
export async function pollPhoneInput(id: string): Promise<PhoneInputPoll> {
  const poll = await RemoteInput.poll(id);
  return {
    status: poll.status as RemoteInputStatus,
    text: poll.text ?? null,
    message: poll.message ?? null,
  };
}

/** Stops the session and closes its local listener; safe to call more than once. */
export function stopPhoneInput(id: string): void {
  try {
    RemoteInput.stop(id);
  } catch {
    // The listener may already be gone with the app backgrounded; nothing else to release.
  }
}
