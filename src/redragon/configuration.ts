import { M484_MATRIX_COLUMNS, M484_MATRIX_ROWS } from "./matrix.ts";
import { m484ReplyBody, matchesM484Reply, M484_COMMAND, M484_MAGNETIC } from "./packets.ts";

export const M484_POLLING_RATES = [1000, 2000, 4000, 8000] as const;
export const M484_TRIGGER_MODE = { off: 0, linked: 0x0c, independent: 0x0d } as const;

export function isM484WritableTriggerMode(mode: number): boolean {
  return mode === M484_TRIGGER_MODE.off || mode === M484_TRIGGER_MODE.linked || mode === M484_TRIGGER_MODE.independent;
}

const WAVE_DIRECTIONS = [0, 1, 2, 3, 4, 5] as const;
const EXTENDED_DIRECTIONS = [6, 7] as const;
const VERTICAL_DIRECTIONS = [2, 3] as const;
const RADIAL_DIRECTIONS = [4, 5] as const;

/** Per-effect affordances used by the Redragon configurator. */
export function m484LightingEffectControls(effect: number) {
  const directions = effect === 2 ? WAVE_DIRECTIONS
    : effect === 4 || effect === 15 ? EXTENDED_DIRECTIONS
    : effect === 7 ? RADIAL_DIRECTIONS
    : effect === 12 ? VERTICAL_DIRECTIONS : [];
  const speed = [1, 2, 3, 4, 6, 7, 8, 9, 11, 14, 15, 16].includes(effect);
  const twoColors = speed || effect === 12;
  return { speed, directions, foreground: effect === 0 || twoColors, background: twoColors, multicolor: twoColors };
}

export interface M484Capabilities {
  /** Raw status flags. The older status has a nominal length of six. */
  flags: number;
  extendedFlags: number;
  perKeyCalibration: boolean;
  customLighting: boolean;
  switchSelection: boolean;
  pollingRate: boolean;
  deadZones: boolean;
  highPrecision: boolean;
  nativeGamepad: boolean;
  advertisedPrcs: boolean;
  advertisedRs: boolean;
  advertisedRkrt: boolean;
}

export function decodeM484Capabilities(frame: Uint8Array): M484Capabilities | undefined {
  const body = m484ReplyBody(frame, M484_COMMAND.status);
  if (!body || body.length < 6) return;
  // The vendor parser reads the fixed extension at offsets 17/18 even on
  // legacy envelopes whose length covers only the heartbeat fields.
  const flags = frame[17]!;
  const extendedFlags = frame[18]!;
  return {
    flags, extendedFlags, perKeyCalibration: Boolean(flags & 1), customLighting: Boolean(flags & 2),
    switchSelection: Boolean(flags & 4), pollingRate: Boolean(flags & 8), deadZones: Boolean(flags & 16),
    highPrecision: Boolean(extendedFlags & 1), nativeGamepad: Boolean(extendedFlags & 4),
    advertisedPrcs: frame[14] === 1, advertisedRs: Boolean(extendedFlags & 0x08),
    advertisedRkrt: Boolean(extendedFlags & 0x10),
  };
}

export function decodeM484LightingModes(frame: Uint8Array, side = false) {
  const body = m484ReplyBody(frame, side ? M484_COMMAND.sideLightingModes : M484_COMMAND.lightingModes);
  if (!body || body.length < 4 || body.at(-4) !== 0xa5 || body.at(-3) !== 0x5a) return;
  return { effects: Array.from(body.subarray(0, body.length - 4)), maxSpeed: body.at(-2)!, maxBrightness: body.at(-1)! };
}

export function decodeM484Lighting(frame: Uint8Array, side = false) {
  const body = m484ReplyBody(frame, side ? M484_COMMAND.sideLighting : M484_COMMAND.lighting);
  if (!body || body.length !== 12 || body[11]! > 1) return;
  const [effect, brightness, speed, r, g, b, backgroundR, backgroundG, backgroundB, direction, colorMode, power] = body;
  return {
    effect: effect!, brightness: brightness!, speed: speed!, direction: direction!, colorMode: colorMode!,
    foreground: { r: r!, g: g!, b: b! }, background: { r: backgroundR!, g: backgroundG!, b: backgroundB! },
    enabled: power === 0,
    raw: Array.from(body),
  };
}

export function decodeM484FnMask(frame: Uint8Array): number[] | undefined {
  const body = m484ReplyBody(frame, M484_COMMAND.fnMask);
  if (!body || body.length !== M484_MATRIX_COLUMNS) return;
  const indices = [];
  for (let row = 0; row < M484_MATRIX_ROWS; row++) {
    for (let col = 0; col < M484_MATRIX_COLUMNS; col++) {
      if (body[col]! & (1 << row)) indices.push(row * M484_MATRIX_COLUMNS + col);
    }
  }
  return indices;
}

function magneticReply(frame: Uint8Array, subcommand: number, length: number): boolean {
  return matchesM484Reply(frame, M484_COMMAND.magnetic) && frame[4] === length && frame[5] === subcommand;
}

export function decodeM484TravelLimits(frame: Uint8Array, highPrecision: boolean) {
  if (!magneticReply(frame, M484_MAGNETIC.travelLimits, 2)) return;
  const maximumSteps = frame[6]! | (frame[9]! << 8);
  const unitCode = frame[7]!;
  // Zero is the wire encoding for the legacy 10-unit scale.
  const stepMm = (unitCode || 10) / (highPrecision ? 1000 : 100);
  if (!maximumSteps || frame[10]! > maximumSteps) return;
  return { maximumSteps, stepMm, minimumReportedSteps: frame[10] || null };
}

export function m484TriggerRanges(limits: NonNullable<ReturnType<typeof decodeM484TravelLimits>>) {
  return { actuationMin: limits.minimumReportedSteps ?? 1, actuationMax: limits.maximumSteps,
    rapidMin: 1, rapidMax: Math.ceil(limits.maximumSteps / 2) };
}

export interface M484KeySettings {
  mode: number;
  actuationSteps: number;
  secondaryActuationSteps: number;
  rapidPressSteps: number;
  rapidReleaseSteps: number;
}

export function decodeM484KeySettings(frame: Uint8Array): M484KeySettings | undefined {
  if (!magneticReply(frame, M484_MAGNETIC.keySettings, 4)) return;
  return {
    mode: frame[6]!, actuationSteps: frame[7]! | (frame[11]! << 8),
    secondaryActuationSteps: frame[8]! | (frame[12]! << 8),
    rapidPressSteps: frame[9]! | (frame[13]! << 8),
    rapidReleaseSteps: frame[10]! | (frame[14]! << 8),
  };
}

export function decodeM484TravelSample(frame: Uint8Array) {
  if (!magneticReply(frame, M484_MAGNETIC.travelSample, 3)) return;
  const row = frame[6]!;
  const column = frame[7]!;
  if (row >= M484_MATRIX_ROWS || column >= M484_MATRIX_COLUMNS) return;
  return { index: row * M484_MATRIX_COLUMNS + column, row, column, steps: frame[8]! | (frame[9]! << 8) };
}

export function decodeM484PollingRate(frame: Uint8Array) {
  if (!magneticReply(frame, M484_MAGNETIC.pollingRate, 2)) return;
  return M484_POLLING_RATES.find(hz => hz === frame[6]! * 1000);
}

/** Global anti-shake setting byte. Units and supported settings are model-specific. */
export function decodeM484AntiShake(frame: Uint8Array): number | undefined {
  if (!magneticReply(frame, M484_MAGNETIC.antiShake, 2)) return;
  return frame[6];
}
