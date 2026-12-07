import { M484_COMMAND, M484_PAYLOAD_SIZE } from "./packets.ts";
import { M484_MATRIX_COLUMNS, M484_MATRIX_ROWS } from "./matrix.ts";

export interface M484RawHallRow {
  /** Zero-based matrix row. Samples are unsigned sensor counts, not travel. */
  row: number;
  samples: Uint16Array;
}

export function decodeM484RawHallRow(frame: Uint8Array): M484RawHallRow | undefined {
  if (frame.length !== M484_PAYLOAD_SIZE || frame[0] !== M484_COMMAND.rawHall
    || frame[1] !== 0 || frame[2] !== 0 || frame[4] !== M484_MATRIX_COLUMNS * 2) return;
  const row = frame[3]! - 1;
  if (row < 0 || row >= M484_MATRIX_ROWS) return;
  const samples = new Uint16Array(M484_MATRIX_COLUMNS);
  for (let column = 0; column < M484_MATRIX_COLUMNS; column++) {
    samples[column] = (frame[5 + column * 2]! << 8) | frame[6 + column * 2]!;
  }
  return { row, samples };
}
