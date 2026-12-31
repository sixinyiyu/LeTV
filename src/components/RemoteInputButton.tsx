// "Enter on phone" affordance shown beside long text fields on TV. Opens the QR sheet and hands the
// submitted text to the field; hidden on phones and desktops, where typing already works.
import { signal } from "nsh";
import { t } from "../core/i18n";
import { RemoteInputSheet } from "./RemoteInputSheet";
import { Button, isTv } from "./ui";

export function RemoteInputButton(props: { onReceived: (text: string) => void; disabled?: boolean }) {
  const open = signal(false);
  return (
    <>
      <If when={isTv()}>
        <Button
          label={t("remote_input.open")}
          icon="scan"
          variant="secondary"
          size="sm"
          disabled={props.disabled}
          onPress={() => open.set(true)}
        />
      </If>
      <If when={open()}>
        <RemoteInputSheet
          onClose={() => open.set(false)}
          onReceived={(text) => {
            props.onReceived(text);
            open.set(false);
          }}
        />
      </If>
    </>
  );
}
