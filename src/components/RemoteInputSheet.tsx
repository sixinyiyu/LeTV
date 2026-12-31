// Modal that shows a QR code for one-time phone input. While it is open, the native side serves a
// minimal form on the local network; a phone submission closes the sheet and hands the text back.
import { effect, signal, Text, View } from "nsh";
import { Sheet } from "nsh/base";
import { Plugins, type QrMatrix } from "tv-native";
import { t } from "../core/i18n";
import { errorMessage } from "../core/lib";
import { pollPhoneInput, startPhoneInput, stopPhoneInput } from "../core/remote-input";
import { QrCode } from "./QrCode";
import { Button, Spinner } from "./ui";

type Status = "starting" | "waiting" | "expired" | "error";

const POLL_INTERVAL = 350;

export function RemoteInputSheet(props: { onClose: () => void; onReceived: (text: string) => void }) {
  const nonce = signal(0);
  const status = signal<Status>("starting");
  const url = signal<string | null>(null);
  const matrix = signal<QrMatrix | null>(null);
  const failure = signal<string | null>(null);
  let activeId: string | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  const stop = () => {
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
    if (activeId) {
      stopPhoneInput(activeId);
      activeId = null;
    }
  };

  effect(() => {
    nonce();
    stop();
    let cancelled = false;
    let polling = false;

    const begin = async () => {
      await Promise.resolve();
      if (cancelled) return;
      status.set("starting");
      url.set(null);
      matrix.set(null);
      failure.set(null);
      let created;
      try {
        created = await startPhoneInput();
      } catch (error) {
        if (cancelled) return;
        status.set("error");
        failure.set(errorMessage(error));
        return;
      }
      if (cancelled) {
        stopPhoneInput(created.id);
        return;
      }
      activeId = created.id;
      url.set(created.url);
      try {
        matrix.set(Plugins.qrcode(created.url));
      } catch (error) {
        stop();
        status.set("error");
        failure.set(errorMessage(error));
        return;
      }
      status.set("waiting");
      timer = setInterval(() => {
        void pollOnce();
      }, POLL_INTERVAL);
    };

    const pollOnce = async () => {
      const id = activeId;
      if (!id || polling) return;
      polling = true;
      try {
        const polled = await pollPhoneInput(id);
        if (activeId !== id) return;
        if (polled.status === "received") {
          const text = (polled.text ?? "").trim();
          stop();
          if (text) {
            props.onReceived(text);
            props.onClose();
          } else {
            status.set("error");
            failure.set(t("remote_input.empty"));
          }
        } else if (polled.status === "expired" || polled.status === "stopped") {
          stop();
          status.set("expired");
          failure.set(t("remote_input.expired"));
        } else if (polled.status === "error") {
          stop();
          status.set("error");
          failure.set(polled.message ?? t("remote_input.bad_request"));
        }
      } catch (error) {
        if (activeId !== id) return;
        stop();
        status.set("error");
        failure.set(errorMessage(error));
      } finally {
        polling = false;
      }
    };

    void begin();
    return () => {
      cancelled = true;
      stop();
    };
  });

  const retry = () => nonce.update((value) => value + 1);

  return (
    <Sheet
      open={true}
      accessibilityLabel={t("remote_input.title")}
      onOpenChange={({ open }) => {
        if (!open) props.onClose();
      }}
      onCancel={props.onClose}
      popupClass="rounded-t-3xl bg-background p-6"
      backdropClass="bg-black/60"
      footer={
        <View class="flex-row items-center justify-center">
          <Button label={t("common.close")} variant="ghost" onPress={props.onClose} />
        </View>
      }
    >
      <View class="flex-col items-center gap-4">
        <Text role="header" class="text-[22px] font-bold text-foreground">
          {t("remote_input.title")}
        </Text>
        <Text class="text-center text-[14px] text-muted-foreground">{t("remote_input.hint")}</Text>
        <If when={status() === "waiting" && matrix() !== null}>
          <View class="flex-col items-center gap-2">
            <QrCode matrix={matrix() as QrMatrix} />
            <Text testID="remote-input-url" class="text-[12px] text-muted-foreground">
              {url() ?? ""}
            </Text>
          </View>
        </If>
        <If when={status() === "starting" || status() === "waiting"}>
          <View class="flex-row items-center gap-2">
            <Spinner size="sm" />
            <Text class="text-[14px] text-muted-foreground">{t("remote_input.waiting")}</Text>
          </View>
        </If>
        <If when={status() === "expired" || status() === "error"}>
          <View class="flex-col items-center gap-3">
            <Text testID="remote-input-failure" class="text-center text-[14px] text-muted-foreground">
              {failure() ?? ""}
            </Text>
            <Button label={t("remote_input.retry")} variant="secondary" size="sm" onPress={retry} />
          </View>
        </If>
      </View>
    </Sheet>
  );
}
