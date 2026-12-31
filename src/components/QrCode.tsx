// A QR matrix drawn on a Canvas with a white quiet zone, so it scans from the TV in dark and light themes.
import { Canvas, View } from "nsh";
import type { QrMatrix } from "tv-native";

const QUIET_ZONE = 4;

export function QrCode(props: { matrix: QrMatrix; size?: number }) {
  const size = () => props.size ?? 232;
  return (
    <View
      testID="remote-input-qr"
      class="items-center justify-center overflow-hidden rounded-2xl bg-white p-2"
    >
      <Canvas
        style={{ width: size(), height: size() }}
        draw={(cx, canvas) => {
          const matrix = props.matrix;
          const total = matrix.size + QUIET_ZONE * 2;
          const extent = Math.min(canvas.width, canvas.height);
          const cell = Math.max(1, Math.floor(extent / total));
          const drawn = cell * total;
          const offsetX = (canvas.width - drawn) / 2;
          const offsetY = (canvas.height - drawn) / 2;
          cx.fillStyle = "#ffffff";
          cx.fillRect(0, 0, canvas.width, canvas.height);
          cx.fillStyle = "#000000";
          for (let row = 0; row < matrix.size; row += 1) {
            for (let column = 0; column < matrix.size; column += 1) {
              if (matrix.modules[row * matrix.size + column] !== "1") continue;
              cx.fillRect(
                offsetX + (QUIET_ZONE + column) * cell,
                offsetY + (QUIET_ZONE + row) * cell,
                cell,
                cell,
              );
            }
          }
        }}
      />
    </View>
  );
}
