// Channel avatar: a live channel's logo when it loads, otherwise the first two characters of its name.
import { signal, Text, View } from "nsh";
import { AppImage } from "./AppImage";

export function ChannelLogo(props: {
  name: string;
  logo?: string | null;
  size?: "sm" | "md" | "lg";
  active?: boolean;
}) {
  const failedSrc = signal<string | null>(null);
  const src = () => {
    const value = props.logo?.trim() || null;
    return value && failedSrc() !== value ? value : null;
  };
  const initials = () => Array.from(props.name.trim()).slice(0, 2).join("") || "?";
  const md = () => props.size === "md";
  const lg = () => props.size === "lg";
  return (
    <View
      class={`${lg() ? "size-16 rounded-2xl" : md() ? "size-11 rounded-[10px]" : "size-8 rounded-lg"} shrink-0 items-center justify-center overflow-hidden ${
        src()
          ? props.active
            ? "bg-primary/15 ring-1 ring-primary/40"
            : "bg-secondary"
          : `bg-primary/15 ${props.active ? "ring-1 ring-primary/40" : ""}`
      }`}
    >
      <If
        when={src()}
        else={
          <Text
            class={`${lg() ? "text-[18px]" : md() ? "text-[11px]" : "text-[10px]"} font-bold text-primary`}
            accessibilityLabel={props.name}
          >
            {initials()}
          </Text>
        }
      >
        {(value) => (
          <AppImage
            src={value()}
            style={{ objectFit: "cover" }}
            class="size-full"
            accessibilityLabel={props.name}
            onError={() => failedSrc.set(value())}
          />
        )}
      </If>
    </View>
  );
}
