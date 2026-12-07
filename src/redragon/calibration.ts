import { M484_COMMAND, M484_MAGNETIC, matchesM484Reply } from "./packets.ts";
import { M484_MATRIX_COLUMNS, M484_MATRIX_ROWS } from "./matrix.ts";

export type M484CalibrationReport =
  | { kind: "progress"; indices: readonly number[] }
  | { kind: "finished" }
  | { kind: "failed"; status: 2 | 4 };

/** Vendor's all-key calibration response: status at 6, column mask at 7..28.
 * The legacy length byte is not established by a live capture. Do not interpret
 * a generic magnetic acknowledgement or the separate per-key opcode as progress.
 */
export function decodeM484CalibrationReport(frame: Uint8Array): M484CalibrationReport | undefined {
  if (!matchesM484Reply(frame, M484_COMMAND.magnetic) || frame[5] !== M484_MAGNETIC.calibrateAll) return;
  const status = frame[6];
  if (status === 0) return { kind: "finished" };
  if (status === 2 || status === 4) return { kind: "failed", status };
  if (status !== 1) return;
  const indices: number[] = [];
  for (let column = 0; column < M484_MATRIX_COLUMNS; column++) {
    for (let row = 0; row < M484_MATRIX_ROWS; row++) {
      if (frame[7 + column]! & (1 << row)) indices.push(row * M484_MATRIX_COLUMNS + column);
    }
  }
  return { kind: "progress", indices };
}
export function m484CalibrationRequest(stop: boolean): number[] {
  return [M484_COMMAND.magnetic, 0, 0, 0, 0x18, M484_MAGNETIC.calibrateAll, stop ? 1 : 0];
}
