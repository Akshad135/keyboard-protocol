import { REDRAGON_K721WRB_LAYOUT } from "./layout.ts";
import type { M484Identity } from "./identity.ts";
import { M484_MATRIX_COLUMNS, M484_MATRIX_ROWS, m484MatrixAddress } from "./matrix.ts";
import { canWriteM484Configuration } from "./models.ts";
import { encodeM484Request, M484_COMMAND } from "./packets.ts";

export type M484KeymapLayer = "base" | "fn";
export const M484_KEYMAP_RECORD_SIZE = 4;
export const M484_KEYMAP_PLANE_SIZE = M484_MATRIX_ROWS * M484_MATRIX_COLUMNS * M484_KEYMAP_RECORD_SIZE;
export const M484_KEYMAP_PAGE_SIZE = 56;
export const M484_KEYMAP_PAGE_COUNT = Math.ceil(M484_KEYMAP_PLANE_SIZE / M484_KEYMAP_PAGE_SIZE);

/** The six compiler-provided actions in sparse slots following the knob geometry. */
export const K721WRB_ROTARY_ACTIONS = [
  { index: 16, mode: "media", action: "press", tag: 0x07, code: 0x12 },
  { index: 17, mode: "media", action: "counterclockwise", tag: 0x07, code: 0x11 },
  { index: 18, mode: "media", action: "clockwise", tag: 0x07, code: 0x10 },
  { index: 19, mode: "lighting", action: "press", tag: 0x02, code: 0x02 },
  { index: 20, mode: "lighting", action: "counterclockwise", tag: 0x03, code: 0x01 },
  { index: 21, mode: "lighting", action: "clockwise", tag: 0x03, code: 0x00 },
] as const;

const fnKey = 121;
const populatedBase = [
  ...REDRAGON_K721WRB_LAYOUT.keys.filter(key => key.shape === "key").map(key => key.index),
  ...K721WRB_ROTARY_ACTIONS.map(key => key.index),
];

export function isM484KeymapReferenceBuild(identity: M484Identity): boolean {
  return canWriteM484Configuration(identity);
}

/**
 * Explicit base template derived from the exact layout and the vendor's rotary records.
 * The reference firmware's onboard Fn records have not been established.
 */
export function m484FactoryKeymap(identity: M484Identity) {
  if (!isM484KeymapReferenceBuild(identity)) return undefined;
  const base = new Uint8Array(M484_KEYMAP_PLANE_SIZE);
  for (const key of REDRAGON_K721WRB_LAYOUT.keys) {
    if (key.factoryUsage !== null) base[key.index * M484_KEYMAP_RECORD_SIZE + 1] = key.factoryUsage;
  }
  base.set([0x01, 0, 0, 0], fnKey * M484_KEYMAP_RECORD_SIZE);
  for (const { index, tag, code } of K721WRB_ROTARY_ACTIONS) {
    base.set([tag, code, 0, 0], index * M484_KEYMAP_RECORD_SIZE);
  }
  return { source: "factory" as const, base };
}

export type M484OrdinaryAction =
  | { kind: "disabled" }
  | { kind: "keyboard"; usage: number }
  | { kind: "media"; code: number }
  | { kind: "combination"; modifier: number; usage: number }
  | { kind: "mouse"; button: 1 | 2 | 4 | 8 | 16 }
  | { kind: "wheel"; direction: 1 | -1 };

export function encodeM484OrdinaryBinding(action: M484OrdinaryAction): Uint8Array<ArrayBuffer> {
  switch (action.kind) {
    case "disabled": return new Uint8Array(4);
    case "keyboard": {
      const { usage } = action;
      if (Number.isInteger(usage) && ((usage >= 4 && usage <= 0xa4) || (usage >= 0xe0 && usage <= 0xe7))) {
        return Uint8Array.of(0, usage, 0, 0);
      }
      break;
    }
    case "combination": {
      const { modifier, usage } = action;
      if (Number.isInteger(modifier) && modifier >= 0xe0 && modifier <= 0xe7
        && Number.isInteger(usage) && usage >= 4 && usage <= 0xa4) {
        return Uint8Array.of(0x13, modifier, usage, 0);
      }
      break;
    }
    case "media":
      if (Number.isInteger(action.code) && action.code > 0 && action.code <= 0xff) {
        return Uint8Array.of(0x07, action.code, 0, 0);
      }
      break;
    case "mouse":
      if ([1, 2, 4, 8, 16].includes(action.button)) return Uint8Array.of(0x12, 0, action.button, 0);
      break;
    case "wheel":
      if (action.direction === 1 || action.direction === -1) return Uint8Array.of(0x12, 1, action.direction === 1 ? 1 : 0xff, 0);
      break;
  }
  throw new RangeError("Invalid M484 ordinary assignment.");
}

export function m484KeymapBinding(plane: Uint8Array, index: number): Uint8Array<ArrayBuffer> {
  m484MatrixAddress(index);
  if (plane.length !== M484_KEYMAP_PLANE_SIZE) throw new RangeError("Incomplete M484 keymap plane.");
  const offset = index * M484_KEYMAP_RECORD_SIZE;
  return Uint8Array.from(plane.subarray(offset, offset + M484_KEYMAP_RECORD_SIZE));
}

export function withM484KeymapBinding(plane: Uint8Array, index: number, bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  m484KeymapBinding(plane, index);
  if (bytes.length !== M484_KEYMAP_RECORD_SIZE) throw new RangeError("Incomplete M484 binding.");
  const next = Uint8Array.from(plane);
  next.set(bytes, index * M484_KEYMAP_RECORD_SIZE);
  return next;
}

/** Build a single page. Zero base bindings require explicit disabled physical-key indices. */
export function encodeM484KeymapPage(layer: M484KeymapLayer, page: number, plane: Uint8Array,
  disabledBase: readonly number[] = []): Uint8Array<ArrayBuffer> {
  if ((layer !== "base" && layer !== "fn") || plane.length !== M484_KEYMAP_PLANE_SIZE
    || !Number.isInteger(page) || page < 0 || page >= M484_KEYMAP_PAGE_COUNT) {
    throw new RangeError("Invalid M484 keymap page address or incomplete plane.");
  }
  const start = page * M484_KEYMAP_PAGE_SIZE;
  const body = plane.subarray(start, start + M484_KEYMAP_PAGE_SIZE);
  if (layer === "base") {
    const disabled = new Set(disabledBase);
    for (const index of disabled) {
      if (!REDRAGON_K721WRB_LAYOUT.keys.some(key => key.index === index && key.factoryUsage !== null)
        || m484KeymapBinding(plane, index).some(Boolean)) throw new Error("Invalid explicit M484 disabled base binding.");
    }
    for (const index of populatedBase) {
      const offset = index * M484_KEYMAP_RECORD_SIZE - start;
      if (!disabled.has(index) && offset >= 0 && offset < body.length && body.subarray(offset, offset + M484_KEYMAP_RECORD_SIZE).every(byte => byte === 0)) {
        throw new Error(`Missing explicit M484 base binding at slot ${index}.`);
      }
    }
  }
  return encodeM484Request([M484_COMMAND.keymap, layer === "base" ? 0 : 2, page >> 8, page & 0xff, body.length, ...body]);
}
