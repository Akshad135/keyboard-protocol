export interface LogitechGameModeState {
  active: boolean;
  /** Control IDs advertised by the keyboard. Zero is a reserved position. */
  controls: readonly number[];
  layoutCode: number | null;
}

export const GAME_MODE_CONTROL_COUNT = 128;
export const GAME_MODE_CONTROLS_PER_PAGE = 8;

// The G915 X TKL has five factory blocks, including the Windows and menu keys.
// Use control IDs so the bitmap follows the order reported by the keyboard.
export const G915_X_TKL_FACTORY_BLOCKS: readonly number[] = [0x004f, 0x018c, 0x0159, 0x0184, 0x018a];

/** HID keyboard usages to Logitech control IDs for the G915 X TKL. */
export const G915_X_TKL_GAME_MODE_KEYS: ReadonlyMap<number, number> = new Map([
  ...Array.from({ length: 26 }, (_, index): [number, number] => [0x04 + index, 0x0122 + index]),
  ...Array.from({ length: 9 }, (_, index): [number, number] => [0x1e + index, 0x0143 + index]),
  [0x27, 0x0142], [0x28, 0x0155], [0x29, 0x014c], [0x2a, 0x0156], [0x2b, 0x010c], [0x2c, 0x0161],
  [0x2d, 0x0158], [0x2e, 0x0153], [0x2f, 0x015a], [0x30, 0x015b], [0x31, 0x011e], [0x32, 0x0169],
  [0x33, 0x015c], [0x34, 0x015d], [0x35, 0x010b], [0x36, 0x0160], [0x37, 0x015f], [0x38, 0x015e],
  [0x39, 0x010d], [0x3a, 0x00f6], [0x3b, 0x00ef], [0x3c, 0x00f0], [0x3d, 0x00f1], [0x3e, 0x00f2],
  [0x3f, 0x00f3], [0x40, 0x00f4], [0x41, 0x00f5], [0x42, 0x014d], [0x43, 0x014e], [0x44, 0x014f],
  [0x45, 0x0150], [0x46, 0x004c], [0x47, 0x004e], [0x48, 0x004d], [0x49, 0x0116], [0x4a, 0x0118],
  [0x4b, 0x011a], [0x4c, 0x0117], [0x4d, 0x0119], [0x4e, 0x011b], [0x4f, 0x00eb], [0x50, 0x00ec],
  [0x51, 0x0152], [0x52, 0x0151], [0x64, 0x016a], [0x65, 0x004f],
  [0xe0, 0x010f], [0xe1, 0x010e], [0xe2, 0x018b], [0xe3, 0x018c], [0xe4, 0x0114], [0xe5, 0x0115],
  [0xe6, 0x018d],
]);

const G915_X_TKL_SELECTABLE_CONTROLS = new Set([...G915_X_TKL_GAME_MODE_KEYS.values(), 0x00e4, 0x00e5, 0x00e6, 0x00e7]);

export function hasG915XTklGameModeControls(controls: readonly number[]): boolean {
  return controls.length === GAME_MODE_CONTROL_COUNT && G915_X_TKL_FACTORY_BLOCKS.every(id => controls.includes(id));
}

export function buildG915XTklGameModeBitmap(controls: readonly number[], disabled: readonly number[]): Uint8Array {
  if (!hasG915XTklGameModeControls(controls)) {
    throw new Error("This G915 X TKL did not report the expected Game Mode controls.");
  }
  if (disabled.some(id => !G915_X_TKL_SELECTABLE_CONTROLS.has(id) || !controls.includes(id))) {
    throw new RangeError("The selected Game Mode key is not available on this keyboard.");
  }
  const bitmap = new Uint8Array(GAME_MODE_CONTROL_COUNT / 8);
  for (const id of [...G915_X_TKL_FACTORY_BLOCKS, ...disabled]) {
    const position = controls.indexOf(id);
    bitmap[position >> 3]! |= 1 << (position & 7);
  }
  return bitmap;
}
