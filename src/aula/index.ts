/**
 * AULA HERO 68 XS (8K wireless receiver, USB 372E:106C) Bytech V3 / Wireless8K
 * pure protocol codec.
 *
 * All encoders and decoders here are transport-independent. Hardware evidence
 * comes from live captures and independent write/read-back/restore checks on
 * an AULA HERO 68 XS (model ID 0x120000000010, firmware 0x0117) through its
 * Beiying Tech 8K wireless receiver.
 */

export * from "./transport.js";

import { AULA_HERO_68_XS_RECEIVER_PID, AULA_VENDOR_ID, AULA_V3_MAX_PAYLOAD } from "./transport.js";

export interface AulaProduct {
  vendorId: number;
  productId: number;
  name: string;
  /** 48-bit big-endian model ID returned by command `0x82 0x01`. */
  modelId: bigint;
  /** True only when exercised on physical hardware. */
  verified: boolean;
}

export const AULA_HERO_68_XS_MODEL_ID = 0x120000000010n;

export const AULA_PRODUCTS: readonly AulaProduct[] = [
  {
    vendorId: AULA_VENDOR_ID,
    productId: AULA_HERO_68_XS_RECEIVER_PID,
    name: "AULA HERO 68 XS",
    modelId: AULA_HERO_68_XS_MODEL_ID,
    verified: true,
  },
];

export function aulaProduct(vendorId: number, productId: number): AulaProduct | undefined {
  return AULA_PRODUCTS.find((entry) => entry.vendorId === vendorId && entry.productId === productId);
}

export const AULA_COMMAND = {
  readInfo: 0x82,
  readKeymap: 0x83,
  writeKeymap: 0x03,
  readParam: 0x84,
  writeParam: 0x04,
  readMacro: 0x85,
  writeMacro: 0x05,
  readKeyRgb: 0x86,
  writeKeyRgb: 0x06,
  readBattery: 0x87,
  readProfile: 0x90,
  writeProfile: 0x10,
  reset: 0x11,
  readAdvancedKey: 0x92,
  writeAdvancedKey: 0x12,
  readTravel: 0x93,
  writeTravel: 0x13,
  readCalibration: 0x94,
  readSwitchType: 0x95,
  writeSwitchType: 0x15,
  readDeadzone: 0x96,
  writeDeadzone: 0x16,
  travelMonitor: 0x98,
  readRapidTrigger: 0x99,
  writeRapidTrigger: 0x19,
  readProfileName: 0x9a,
  writeProfileName: 0x1a,
  readLedMap: 0xa1,
  readKeyMatrixPos: 0xa5,
} as const;

export const AULA_INFO_PARAM = {
  macroCapacity: 0x00,
  modelId: 0x01,
  firmwareVersion: 0x02,
  switchBitmap: 0x03,
  advancedKeyCaps: 0x04,
  minRtUm: 0x06,
  travelStepUm: 0x08,
  lightingCaps: 0x09,
  lowPowerSupport: 0x0d,
  wirelessChannelSupport: 0x0e,
  extendedCaps: 0x0f,
} as const;

export const AULA_PARAM = {
  mainLighting: 0x01,
  mainLightingMode: 0x02,
  sideLighting: 0x06,
  sideLightingMode: 0x07,
  logoLighting: 0x0b,
  logoLightingMode: 0x0c,
  systemMode: 0x11,
  sleepTimeout: 0x13,
  winLock: 0x15,
  pollingRate: 0x17,
  comboOptimization: 0x18,
  autoCalibration: 0x19,
  debounceMode: 0x1d,
  debounceTime: 0x1e,
  lowPower: 0x20,
  wasdSwap: 0x21,
  sideSync: 0x22,
  lightboxLighting: 0x23,
  lightboxLightingMode: 0x24,
} as const;

export const AULA_POLLING_RATE_CODES: Readonly<Record<number, number>> = {
  1000: 0x00,
  500: 0x01,
  250: 0x02,
  125: 0x03,
  8000: 0x04,
  4000: 0x05,
  2000: 0x06,
};

export const AULA_POLLING_RATES = [125, 250, 500, 1000, 2000, 4000, 8000] as const;

export type AulaSystemMode = "Windows" | "macOS";
export type AulaLightingZone = "main" | "side";
export type AulaDebounceMode = "Normal" | "Leading" | "Trailing" | "Auto";

export const AULA_MAIN_LIGHTING_MODES = [
  "Off",
  "Static",
  "Breathing",
  "Rainbow",
  "Trigger",
  "Raindrop",
  "Rainbow Wheel",
  "Ripple",
  "Stars",
  "Snow",
  "Flow",
  "Wave",
  "Shadow",
  "Sine Wave",
  "Left-Right Scan",
  "Windmill",
  "Waterfall",
  "Blossom",
  "Vortex",
  "Custom",
] as const;

export const AULA_SIDE_LIGHTING_MODES = [
  "Off",
  "Flow",
  "Rainbow",
  "Static",
  "Breathing",
  "Marquee",
] as const;

export const AULA_MAIN_LIGHTING_MAX_BRIGHTNESS = 20;
export const AULA_SIDE_LIGHTING_MAX_BRIGHTNESS = 4;
export const AULA_LIGHTING_MAX_SPEED = 4;

export interface AulaBatteryStatus {
  percent: number;
  charging: boolean;
  full: boolean;
  statusByte: number;
}

export interface AulaAdvancedKeyCapabilities {
  tgl: boolean;
  mt: boolean;
  dks: boolean;
  socd: boolean;
  mpt: boolean;
  end: boolean;
  rs: boolean;
  rawByte: number;
}

export interface AulaLightingState {
  mode: number;
  colorful: boolean;
  r: number;
  g: number;
  b: number;
  brightness: number;
  speed: number;
  direction?: number;
}

export interface AulaKeymapEntry {
  keyId: number;
  keycode: number;
}

export interface AulaKeyRgbEntry {
  keyId: number;
  r: number;
  g: number;
  b: number;
}

export interface AulaKeyTravelEntry {
  keyId: number;
  /** Actuation travel in micrometres (divide by 1000 for mm). */
  travelUm: number;
}

export interface AulaKeyDeadzoneEntry {
  keyId: number;
  /** Top deadzone in micrometres. */
  topUm: number;
  /** Bottom deadzone in micrometres. */
  bottomUm: number;
  enabled: boolean;
}

export interface AulaKeyRapidTriggerEntry {
  keyId: number;
  enabled: boolean;
  /** Press sensitivity in micrometres. */
  pressUm: number;
  /** Release sensitivity in micrometres. */
  releaseUm: number;
}

export interface AulaKeySwitchEntry {
  keyId: number;
  switchType: number;
}

export const AULA_ADVANCED_KEY_TYPE = {
  none: 0x00,
  tgl: 0x01,
  mt: 0x02,
  dks: 0x03,
  socd: 0x04,
  mpt: 0x05,
  end: 0x06,
  rs: 0x07,
} as const;

export interface AulaDksAction {
  keycode: number;
  startFlags: number;
  bottomFlags: number;
  bottomReleaseFlags: number;
  fullReleaseFlags: number;
}

export type AulaAdvancedKeyConfig =
  | { type: "none"; keyId: number }
  | { type: "tgl"; keyId: number; keycode: number; delayMs: number }
  | { type: "mt"; keyId: number; holdKeycode: number; tapKeycode: number; delayMs: number }
  | {
      type: "dks";
      keyId: number;
      startUm: number;
      bottomUm: number;
      bottomReleaseUm: number;
      fullReleaseUm: number;
      actions: readonly AulaDksAction[];
    }
  | { type: "socd"; keyIds: readonly number[]; responseMode: number }
  | { type: "mpt"; keyId: number; points: readonly { keycode: number; distanceUm: number }[] }
  | { type: "end"; keyId: number; keycode: number }
  | { type: "rs"; keyId1: number; keyId2: number };

export interface AulaMacroAction {
  release: boolean;
  /** 0 key, 1 modifier, 2 mouse button, 3 mouse X, 4 mouse Y, 5 scroll. */
  kind: number;
  /** 20-bit delay in milliseconds (0..1048575). */
  delayMs: number;
  code: number;
}

export interface AulaMacroRecord {
  name: string;
  actions: readonly AulaMacroAction[];
}

export interface AulaKeyboardState {
  modelId: string;
  firmwareRaw: number;
  firmwareLabel: string;
  battery: AulaBatteryStatus | null;
  connected: boolean;
  systemMode: AulaSystemMode | null;
  pollingRateHz: number | null;
  winLock: boolean | null;
  comboOptimization: boolean | null;
  autoCalibration: boolean | null;
  lowPower: boolean | null;
  sleepTimeout: number | null;
  macroCapacityBytes: number | null;
  minRtUm: number | null;
  travelStepUm: number | null;
  advancedKeyCaps: AulaAdvancedKeyCapabilities | null;
  mainLighting: AulaLightingState | null;
  sideLighting: AulaLightingState | null;
  verified: boolean;
}

/** Encodes the layer/system selector byte: `(layer & 3) | ((system & 7) << 2)`. */
export function aulaLayerSystem(layer: number, system: number): number {
  if (!Number.isInteger(layer) || layer < 0 || layer > 3) throw new RangeError(`Invalid AULA layer ${layer}.`);
  if (!Number.isInteger(system) || system < 0 || system > 7) throw new RangeError(`Invalid AULA system ${system}.`);
  return (layer & 3) | ((system & 7) << 2);
}

/** Decodes 48-bit big-endian model ID from `0x82 0x01` payload. */
export function decodeAulaModelId(data: Uint8Array): { id: bigint; hex: string } {
  if (data.length < 6) throw new RangeError("AULA model ID requires 6 bytes.");
  let id = 0n;
  let hex = "";
  for (let i = 0; i < 6; i += 1) {
    id = (id << 8n) | BigInt(data[i]!);
    hex += data[i]!.toString(16).padStart(2, "0");
  }
  return { id, hex: hex.toUpperCase() };
}

/** Decodes little-endian firmware version from `0x82 0x02` (`0x0117` -> `"V1.170"`). */
export function decodeAulaFirmwareVersion(data: Uint8Array): { raw: number; label: string } {
  if (data.length < 2) throw new RangeError("AULA firmware version requires 2 bytes.");
  const raw = data[0]! | (data[1]! << 8);
  const major = (raw >> 8) & 0xff;
  const minor = raw & 0xff;
  const label = `V${major}.${minor.toString(16).padStart(2, "0")}0`;
  return { raw, label };
}

/** Decodes battery status from `0x87 0x00` payload. */
export function decodeAulaBattery(data: Uint8Array): AulaBatteryStatus {
  if (data.length < 2) throw new RangeError("AULA battery reply requires 2 bytes.");
  const statusByte = data[1]!;
  return {
    percent: Math.min(100, data[0]!),
    charging: (statusByte & 0xf0) !== 0,
    full: (statusByte & 0x0f) !== 0,
    statusByte,
  };
}

/** Decodes 32-bit big-endian macro capacity from `0x82 0x00` data (`len` may be 0). */
export function decodeAulaMacroCapacity(data: Uint8Array): number {
  if (data.length < 4) throw new RangeError("AULA macro capacity requires 4 bytes.");
  return ((data[0]! << 24) | (data[1]! << 16) | (data[2]! << 8) | data[3]!) >>> 0;
}

/** Decodes advanced-key capabilities bitmap from `0x82 0x04` data (`P[1]`). */
export function decodeAulaAdvancedKeyCaps(data: Uint8Array): AulaAdvancedKeyCapabilities {
  if (data.length < 2) throw new RangeError("AULA advanced key capabilities require at least 2 bytes.");
  const rawByte = data[1]!;
  return {
    tgl: (rawByte & 0x01) !== 0,
    mt: (rawByte & 0x02) !== 0,
    dks: (rawByte & 0x04) !== 0,
    socd: (rawByte & 0x08) !== 0,
    mpt: (rawByte & 0x10) !== 0,
    end: (rawByte & 0x20) !== 0,
    rs: (rawByte & 0x40) !== 0,
    rawByte,
  };
}

export function aulaPollingRateToCode(hz: number): number {
  const code = AULA_POLLING_RATE_CODES[hz];
  if (code === undefined) throw new RangeError(`Unsupported AULA polling rate ${hz} Hz.`);
  return code;
}

export function aulaCodeToPollingRate(code: number): number | null {
  const entry = Object.entries(AULA_POLLING_RATE_CODES).find(([, wire]) => wire === code);
  return entry ? Number(entry[0]) : null;
}

/** Decodes 7-byte (or 8-byte with direction) lighting state from `0x84 0x01` or `0x84 0x06`. */
export function decodeAulaLighting(payload: Uint8Array): AulaLightingState {
  if (payload.length < 7) throw new RangeError("AULA lighting reply requires at least 7 bytes.");
  const state: AulaLightingState = {
    mode: payload[0]!,
    colorful: payload[1] === 0x07,
    r: payload[2]!,
    g: payload[3]!,
    b: payload[4]!,
    brightness: payload[5]!,
    speed: payload[6]!,
  };
  if (payload.length >= 8) state.direction = payload[7]!;
  return state;
}

/** Encodes a 7-byte (or 8-byte when `direction` is provided) lighting write payload. */
export function encodeAulaLighting(zone: AulaLightingZone, state: AulaLightingState): number[] {
  const maxMode = zone === "main" ? AULA_MAIN_LIGHTING_MODES.length - 1 : AULA_SIDE_LIGHTING_MODES.length - 1;
  const maxBrightness = zone === "main" ? AULA_MAIN_LIGHTING_MAX_BRIGHTNESS : AULA_SIDE_LIGHTING_MAX_BRIGHTNESS;
  if (!Number.isInteger(state.mode) || state.mode < 0 || state.mode > maxMode) {
    throw new RangeError(`Unsupported AULA ${zone} lighting mode ${state.mode}.`);
  }
  if (!Number.isInteger(state.brightness) || state.brightness < 0 || state.brightness > maxBrightness) {
    throw new RangeError(`Unsupported AULA ${zone} brightness ${state.brightness} (0..${maxBrightness}).`);
  }
  if (!Number.isInteger(state.speed) || state.speed < 0 || state.speed > AULA_LIGHTING_MAX_SPEED) {
    throw new RangeError(`Unsupported AULA lighting speed ${state.speed} (0..${AULA_LIGHTING_MAX_SPEED}).`);
  }
  for (const channel of [state.r, state.g, state.b]) {
    if (!Number.isInteger(channel) || channel < 0 || channel > 255) {
      throw new RangeError(`Invalid RGB channel ${channel}.`);
    }
  }
  const bytes = [
    state.mode,
    state.colorful ? 0x07 : 0x00,
    state.r,
    state.g,
    state.b,
    state.brightness,
    state.speed,
  ];
  if (state.direction !== undefined) bytes.push(state.direction & 0xff);
  return bytes;
}

/** Splits physical key IDs into `u16be` read-request payloads respecting the reply record width. */
export function encodeAulaKeyIdBatches(keyIds: readonly number[], recordBytes: number): number[][] {
  const perPacket = Math.max(1, Math.floor(AULA_V3_MAX_PAYLOAD / Math.max(2, recordBytes)));
  const batches: number[][] = [];
  for (let i = 0; i < keyIds.length; i += perPacket) {
    const slice = keyIds.slice(i, i + perPacket);
    const bytes: number[] = [];
    for (const id of slice) {
      if (!Number.isInteger(id) || id < 0 || id > 0xffff) throw new RangeError(`Invalid AULA key ID ${id}.`);
      bytes.push((id >> 8) & 0xff, id & 0xff);
    }
    batches.push(bytes);
  }
  return batches;
}

/** Encodes keymap entries `[id:u16be, kc:u32be]` (max 9 per packet). */
export function encodeAulaKeymapRecords(entries: readonly AulaKeymapEntry[]): number[][] {
  const batches: number[][] = [];
  for (let i = 0; i < entries.length; i += 9) {
    const bytes: number[] = [];
    for (const { keyId, keycode } of entries.slice(i, i + 9)) {
      bytes.push(
        (keyId >> 8) & 0xff, keyId & 0xff,
        (keycode >>> 24) & 0xff, (keycode >>> 16) & 0xff, (keycode >>> 8) & 0xff, keycode & 0xff,
      );
    }
    batches.push(bytes);
  }
  return batches;
}

export function decodeAulaKeymapRecords(payload: Uint8Array): AulaKeymapEntry[] {
  const result: AulaKeymapEntry[] = [];
  for (let i = 0; i + 6 <= payload.length; i += 6) {
    const keyId = (payload[i]! << 8) | payload[i + 1]!;
    const keycode = ((payload[i + 2]! << 24) | (payload[i + 3]! << 16) | (payload[i + 4]! << 8) | payload[i + 5]!) >>> 0;
    result.push({ keyId, keycode });
  }
  return result;
}

/** Encodes per-key RGB entries `[id:u16be, r, g, b]` (max 11 per packet). */
export function encodeAulaKeyRgbRecords(entries: readonly AulaKeyRgbEntry[]): number[][] {
  const batches: number[][] = [];
  for (let i = 0; i < entries.length; i += 11) {
    const bytes: number[] = [];
    for (const { keyId, r, g, b } of entries.slice(i, i + 11)) {
      bytes.push((keyId >> 8) & 0xff, keyId & 0xff, r & 0xff, g & 0xff, b & 0xff);
    }
    batches.push(bytes);
  }
  return batches;
}

export function decodeAulaKeyRgbRecords(payload: Uint8Array): AulaKeyRgbEntry[] {
  const result: AulaKeyRgbEntry[] = [];
  for (let i = 0; i + 5 <= payload.length; i += 5) {
    result.push({
      keyId: (payload[i]! << 8) | payload[i + 1]!,
      r: payload[i + 2]!,
      g: payload[i + 3]!,
      b: payload[i + 4]!,
    });
  }
  return result;
}

/** Encodes actuation travel entries `[id:u16be, travelUm:u16be, 0x00]` (max 11 per packet). */
export function encodeAulaTravelRecords(entries: readonly AulaKeyTravelEntry[]): number[][] {
  const batches: number[][] = [];
  for (let i = 0; i < entries.length; i += 11) {
    const bytes: number[] = [];
    for (const { keyId, travelUm } of entries.slice(i, i + 11)) {
      if (!Number.isInteger(travelUm) || travelUm < 0 || travelUm > 0xffff) {
        throw new RangeError(`Invalid AULA travel ${travelUm} um.`);
      }
      bytes.push((keyId >> 8) & 0xff, keyId & 0xff, (travelUm >> 8) & 0xff, travelUm & 0xff, 0x00);
    }
    batches.push(bytes);
  }
  return batches;
}

export function decodeAulaTravelRecords(payload: Uint8Array): AulaKeyTravelEntry[] {
  const result: AulaKeyTravelEntry[] = [];
  for (let i = 0; i + 5 <= payload.length; i += 5) {
    result.push({
      keyId: (payload[i]! << 8) | payload[i + 1]!,
      travelUm: (payload[i + 2]! << 8) | payload[i + 3]!,
    });
  }
  return result;
}

/** Encodes deadzone entries `[id:u16be, topUm:u16be, bottomUm:u16be, 0x00, enable:u8]` (max 7 per packet). */
export function encodeAulaDeadzoneRecords(entries: readonly AulaKeyDeadzoneEntry[]): number[][] {
  const batches: number[][] = [];
  for (let i = 0; i < entries.length; i += 7) {
    const bytes: number[] = [];
    for (const { keyId, topUm, bottomUm, enabled } of entries.slice(i, i + 7)) {
      bytes.push(
        (keyId >> 8) & 0xff, keyId & 0xff,
        (topUm >> 8) & 0xff, topUm & 0xff,
        (bottomUm >> 8) & 0xff, bottomUm & 0xff,
        0x00,
        enabled ? 1 : 0,
      );
    }
    batches.push(bytes);
  }
  return batches;
}

export function decodeAulaDeadzoneRecords(payload: Uint8Array): AulaKeyDeadzoneEntry[] {
  const result: AulaKeyDeadzoneEntry[] = [];
  for (let i = 0; i + 8 <= payload.length; i += 8) {
    result.push({
      keyId: (payload[i]! << 8) | payload[i + 1]!,
      topUm: (payload[i + 2]! << 8) | payload[i + 3]!,
      bottomUm: (payload[i + 4]! << 8) | payload[i + 5]!,
      enabled: payload[i + 7] !== 0,
    });
  }
  return result;
}

/** Encodes Rapid Trigger entries `[id:u16be, enable:u8, pressUm:u16be, releaseUm:u16be, 0x00]` (max 7 per packet). */
export function encodeAulaRapidTriggerRecords(entries: readonly AulaKeyRapidTriggerEntry[]): number[][] {
  const batches: number[][] = [];
  for (let i = 0; i < entries.length; i += 7) {
    const bytes: number[] = [];
    for (const { keyId, enabled, pressUm, releaseUm } of entries.slice(i, i + 7)) {
      bytes.push(
        (keyId >> 8) & 0xff, keyId & 0xff,
        enabled ? 1 : 0,
        (pressUm >> 8) & 0xff, pressUm & 0xff,
        (releaseUm >> 8) & 0xff, releaseUm & 0xff,
        0x00,
      );
    }
    batches.push(bytes);
  }
  return batches;
}

export function decodeAulaRapidTriggerRecords(payload: Uint8Array): AulaKeyRapidTriggerEntry[] {
  const result: AulaKeyRapidTriggerEntry[] = [];
  for (let i = 0; i + 8 <= payload.length; i += 8) {
    result.push({
      keyId: (payload[i]! << 8) | payload[i + 1]!,
      enabled: payload[i + 2] !== 0,
      pressUm: (payload[i + 3]! << 8) | payload[i + 4]!,
      releaseUm: (payload[i + 5]! << 8) | payload[i + 6]!,
    });
  }
  return result;
}

/** Encodes switch-type records `[id:u16be, switchType:u8]` (max 18 per packet). */
export function encodeAulaSwitchRecords(entries: readonly AulaKeySwitchEntry[]): number[][] {
  const batches: number[][] = [];
  for (let i = 0; i < entries.length; i += 18) {
    const bytes: number[] = [];
    for (const { keyId, switchType } of entries.slice(i, i + 18)) {
      bytes.push((keyId >> 8) & 0xff, keyId & 0xff, switchType & 0xff);
    }
    batches.push(bytes);
  }
  return batches;
}

export function decodeAulaSwitchRecords(payload: Uint8Array): AulaKeySwitchEntry[] {
  const result: AulaKeySwitchEntry[] = [];
  for (let i = 0; i + 3 <= payload.length; i += 3) {
    result.push({
      keyId: (payload[i]! << 8) | payload[i + 1]!,
      switchType: payload[i + 2]!,
    });
  }
  return result;
}

/** Encodes an advanced-key write (`0x12 ls`) into `{ aux, data }`. */
export function encodeAulaAdvancedKey(config: AulaAdvancedKeyConfig): { aux: number; data: number[] } {
  const pushU16 = (out: number[], value: number) => out.push((value >> 8) & 0xff, value & 0xff);
  const pushU32 = (out: number[], value: number) =>
    out.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
  const data: number[] = [];

  switch (config.type) {
    case "none":
      pushU16(data, config.keyId);
      return { aux: AULA_ADVANCED_KEY_TYPE.none, data };
    case "tgl":
      pushU16(data, config.keyId);
      pushU32(data, config.keycode);
      pushU16(data, config.delayMs);
      return { aux: AULA_ADVANCED_KEY_TYPE.tgl, data };
    case "mt":
      pushU16(data, config.keyId);
      pushU32(data, config.holdKeycode);
      pushU32(data, config.tapKeycode);
      pushU16(data, config.delayMs);
      return { aux: AULA_ADVANCED_KEY_TYPE.mt, data };
    case "dks":
      pushU16(data, config.keyId);
      pushU16(data, config.startUm);
      pushU16(data, config.bottomUm);
      pushU16(data, config.bottomReleaseUm);
      pushU16(data, config.fullReleaseUm);
      for (const action of config.actions) {
        pushU32(data, action.keycode);
        data.push(
          action.startFlags & 0xff,
          action.bottomFlags & 0xff,
          action.bottomReleaseFlags & 0xff,
          action.fullReleaseFlags & 0xff,
        );
      }
      return { aux: AULA_ADVANCED_KEY_TYPE.dks, data };
    case "socd":
      data.push(config.keyIds.length & 0xff);
      for (const id of config.keyIds) pushU16(data, id);
      data.push(config.responseMode & 0xff);
      return { aux: AULA_ADVANCED_KEY_TYPE.socd, data };
    case "mpt":
      pushU16(data, config.keyId);
      data.push(config.points.length & 0xff);
      for (const point of config.points) {
        pushU32(data, point.keycode);
        pushU16(data, point.distanceUm);
      }
      return { aux: AULA_ADVANCED_KEY_TYPE.mpt, data };
    case "end":
      pushU16(data, config.keyId);
      pushU32(data, config.keycode);
      return { aux: AULA_ADVANCED_KEY_TYPE.end, data };
    case "rs":
      pushU16(data, config.keyId1);
      pushU16(data, config.keyId2);
      return { aux: AULA_ADVANCED_KEY_TYPE.rs, data };
  }
}

/** Decodes an advanced-key reply (`0x92 ls`) given its header `aux` type byte and payload. */
export function decodeAulaAdvancedKey(aux: number, payload: Uint8Array): AulaAdvancedKeyConfig | null {
  const u16 = (offset: number) => (payload[offset]! << 8) | payload[offset + 1]!;
  const u32 = (offset: number) =>
    ((payload[offset]! << 24) | (payload[offset + 1]! << 16) | (payload[offset + 2]! << 8) | payload[offset + 3]!) >>> 0;

  switch (aux) {
    case AULA_ADVANCED_KEY_TYPE.none:
      return payload.length >= 2 ? { type: "none", keyId: u16(0) } : null;
    case AULA_ADVANCED_KEY_TYPE.tgl:
      return payload.length >= 8 ? { type: "tgl", keyId: u16(0), keycode: u32(2), delayMs: u16(6) } : null;
    case AULA_ADVANCED_KEY_TYPE.mt:
      return payload.length >= 12
        ? { type: "mt", keyId: u16(0), holdKeycode: u32(2), tapKeycode: u32(6), delayMs: u16(10) }
        : null;
    case AULA_ADVANCED_KEY_TYPE.dks: {
      if (payload.length < 10) return null;
      const actions: AulaDksAction[] = [];
      for (let offset = 10; offset + 8 <= payload.length; offset += 8) {
        actions.push({
          keycode: u32(offset),
          startFlags: payload[offset + 4]!,
          bottomFlags: payload[offset + 5]!,
          bottomReleaseFlags: payload[offset + 6]!,
          fullReleaseFlags: payload[offset + 7]!,
        });
      }
      return {
        type: "dks",
        keyId: u16(0),
        startUm: u16(2),
        bottomUm: u16(4),
        bottomReleaseUm: u16(6),
        fullReleaseUm: u16(8),
        actions,
      };
    }
    case AULA_ADVANCED_KEY_TYPE.socd: {
      if (payload.length < 2) return null;
      const count = payload[0]!;
      if (payload.length < 1 + count * 2 + 1) return null;
      const keyIds: number[] = [];
      for (let i = 0; i < count; i += 1) keyIds.push(u16(1 + i * 2));
      return { type: "socd", keyIds, responseMode: payload[1 + count * 2]! };
    }
    case AULA_ADVANCED_KEY_TYPE.mpt: {
      if (payload.length < 3) return null;
      const count = payload[2]!;
      const points: { keycode: number; distanceUm: number }[] = [];
      for (let i = 0; i < count && 3 + (i + 1) * 6 <= payload.length; i += 1) {
        const base = 3 + i * 6;
        points.push({ keycode: u32(base), distanceUm: u16(base + 4) });
      }
      return { type: "mpt", keyId: u16(0), points };
    }
    case AULA_ADVANCED_KEY_TYPE.end:
      return payload.length >= 6 ? { type: "end", keyId: u16(0), keycode: u32(2) } : null;
    case AULA_ADVANCED_KEY_TYPE.rs:
      return payload.length >= 4 ? { type: "rs", keyId1: u16(0), keyId2: u16(2) } : null;
    default:
      return null;
  }
}

/** Encodes an action macro table (`0x05 0x00`) with u16le index entries followed by UTF-8 name + 4-byte actions. */
export function encodeAulaMacroTable(macros: readonly AulaMacroRecord[]): Uint8Array {
  const encoder = new TextEncoder();
  const encodedRecords = macros.map((macro) => {
    const nameBytes = encoder.encode(macro.name);
    if (nameBytes.length > 255) throw new RangeError("AULA macro name exceeds 255 UTF-8 bytes.");
    const out = new Uint8Array(1 + nameBytes.length + macro.actions.length * 4);
    out[0] = nameBytes.length;
    out.set(nameBytes, 1);
    let offset = 1 + nameBytes.length;
    for (const action of macro.actions) {
      if (!Number.isInteger(action.delayMs) || action.delayMs < 0 || action.delayMs > 0xfffff) {
        throw new RangeError(`AULA macro delay ${action.delayMs} ms exceeds 20-bit range.`);
      }
      out[offset] = (action.release ? 0x80 : 0x00) | ((action.kind & 0x07) << 4) | ((action.delayMs >>> 16) & 0x0f);
      out[offset + 1] = (action.delayMs >>> 8) & 0xff;
      out[offset + 2] = action.delayMs & 0xff;
      out[offset + 3] = action.code & 0xff;
      offset += 4;
    }
    return out;
  });

  const indexBytes = encodedRecords.length * 4;
  const totalBytes = indexBytes + encodedRecords.reduce((sum, rec) => sum + rec.length, 0);
  const table = new Uint8Array(totalBytes);
  let cursor = indexBytes;
  encodedRecords.forEach((rec, i) => {
    table[i * 4] = cursor & 0xff;
    table[i * 4 + 1] = (cursor >> 8) & 0xff;
    table[i * 4 + 2] = rec.length & 0xff;
    table[i * 4 + 3] = (rec.length >> 8) & 0xff;
    table.set(rec, cursor);
    cursor += rec.length;
  });
  return table;
}

/** Decodes an action macro table (`0x85`) returned from the keyboard. Returns `[]` for an erased `0xFFFF` table. */
export function decodeAulaMacroTable(bytes: Uint8Array): AulaMacroRecord[] {
  if (bytes.length < 2) return [];
  const firstOffset = bytes[0]! | (bytes[1]! << 8);
  if (firstOffset === 0 || firstOffset === 0xffff || firstOffset % 4 !== 0 || firstOffset > bytes.length) {
    return [];
  }
  const decoder = new TextDecoder();
  const count = firstOffset / 4;
  const records: AulaMacroRecord[] = [];
  for (let i = 0; i < count; i += 1) {
    const offset = bytes[i * 4]! | (bytes[i * 4 + 1]! << 8);
    const length = bytes[i * 4 + 2]! | (bytes[i * 4 + 3]! << 8);
    if (offset + length > bytes.length || length < 1) break;
    const nameLen = bytes[offset]!;
    if (1 + nameLen > length) break;
    const name = decoder.decode(bytes.subarray(offset + 1, offset + 1 + nameLen));
    const actions: AulaMacroAction[] = [];
    for (let pos = offset + 1 + nameLen; pos + 4 <= offset + length; pos += 4) {
      const b0 = bytes[pos]!;
      actions.push({
        release: (b0 & 0x80) !== 0,
        kind: (b0 >> 4) & 0x07,
        delayMs: ((b0 & 0x0f) << 16) | (bytes[pos + 1]! << 8) | bytes[pos + 2]!,
        code: bytes[pos + 3]!,
      });
    }
    records.push({ name, actions });
  }
  return records;
}

/** Encodes a macro binding keycode for `0x03 ls`: `(3 << 24) | (playMode << 16) | (repeat << 8) | index`. */
export function encodeAulaMacroKeycode(index: number, playMode: 1 | 2 | 4, repeat = 1): number {
  return ((0x03 << 24) | ((playMode & 0xff) << 16) | ((repeat & 0xff) << 8) | (index & 0xff)) >>> 0;
}

/** Hardware-verified 68-key physical ID table and default Windows normal-layer keycodes for HERO 68 XS. */
export const AULA_HERO_68_XS_KEYS: ReadonlyArray<{ row: number; label: string; keyId: number; defaultKeycode: number }> = [
  // Row 1
  { row: 1, label: "Esc", keyId: 0x0001, defaultKeycode: 0x00000029 },
  { row: 1, label: "1", keyId: 0x000f, defaultKeycode: 0x0000001e },
  { row: 1, label: "2", keyId: 0x0010, defaultKeycode: 0x0000001f },
  { row: 1, label: "3", keyId: 0x0011, defaultKeycode: 0x00000020 },
  { row: 1, label: "4", keyId: 0x0012, defaultKeycode: 0x00000021 },
  { row: 1, label: "5", keyId: 0x0013, defaultKeycode: 0x00000022 },
  { row: 1, label: "6", keyId: 0x0014, defaultKeycode: 0x00000023 },
  { row: 1, label: "7", keyId: 0x0015, defaultKeycode: 0x00000024 },
  { row: 1, label: "8", keyId: 0x0016, defaultKeycode: 0x00000025 },
  { row: 1, label: "9", keyId: 0x0017, defaultKeycode: 0x00000026 },
  { row: 1, label: "0", keyId: 0x0018, defaultKeycode: 0x00000027 },
  { row: 1, label: "-", keyId: 0x0019, defaultKeycode: 0x0000002d },
  { row: 1, label: "=", keyId: 0x001a, defaultKeycode: 0x0000002e },
  { row: 1, label: "Backspace", keyId: 0x001b, defaultKeycode: 0x0000002a },
  { row: 1, label: "Insert", keyId: 0x0062, defaultKeycode: 0x00000049 },
  // Row 2
  { row: 2, label: "Tab", keyId: 0x001c, defaultKeycode: 0x0000002b },
  { row: 2, label: "Q", keyId: 0x001d, defaultKeycode: 0x00000014 },
  { row: 2, label: "W", keyId: 0x001e, defaultKeycode: 0x0000001a },
  { row: 2, label: "E", keyId: 0x001f, defaultKeycode: 0x00000008 },
  { row: 2, label: "R", keyId: 0x0020, defaultKeycode: 0x00000015 },
  { row: 2, label: "T", keyId: 0x0021, defaultKeycode: 0x00000017 },
  { row: 2, label: "Y", keyId: 0x0022, defaultKeycode: 0x0000001c },
  { row: 2, label: "U", keyId: 0x0023, defaultKeycode: 0x00000018 },
  { row: 2, label: "I", keyId: 0x0024, defaultKeycode: 0x0000000c },
  { row: 2, label: "O", keyId: 0x0025, defaultKeycode: 0x00000012 },
  { row: 2, label: "P", keyId: 0x0026, defaultKeycode: 0x00000013 },
  { row: 2, label: "[", keyId: 0x0027, defaultKeycode: 0x0000002f },
  { row: 2, label: "]", keyId: 0x0028, defaultKeycode: 0x00000030 },
  { row: 2, label: "\\", keyId: 0x0029, defaultKeycode: 0x00000031 },
  { row: 2, label: "Del", keyId: 0x0063, defaultKeycode: 0x0000004c },
  // Row 3
  { row: 3, label: "CapsLock", keyId: 0x002a, defaultKeycode: 0x00000039 },
  { row: 3, label: "A", keyId: 0x002b, defaultKeycode: 0x00000004 },
  { row: 3, label: "S", keyId: 0x002c, defaultKeycode: 0x00000016 },
  { row: 3, label: "D", keyId: 0x002d, defaultKeycode: 0x00000007 },
  { row: 3, label: "F", keyId: 0x002e, defaultKeycode: 0x00000009 },
  { row: 3, label: "G", keyId: 0x002f, defaultKeycode: 0x0000000a },
  { row: 3, label: "H", keyId: 0x0030, defaultKeycode: 0x0000000b },
  { row: 3, label: "J", keyId: 0x0031, defaultKeycode: 0x0000000d },
  { row: 3, label: "K", keyId: 0x0032, defaultKeycode: 0x0000000e },
  { row: 3, label: "L", keyId: 0x0033, defaultKeycode: 0x0000000f },
  { row: 3, label: ";", keyId: 0x0034, defaultKeycode: 0x00000033 },
  { row: 3, label: "'", keyId: 0x0035, defaultKeycode: 0x00000034 },
  { row: 3, label: "Enter", keyId: 0x0036, defaultKeycode: 0x00000028 },
  { row: 3, label: "PgUp", keyId: 0x0066, defaultKeycode: 0x0000004b },
  // Row 4
  { row: 4, label: "L-Shift", keyId: 0x0037, defaultKeycode: 0x00020000 },
  { row: 4, label: "Z", keyId: 0x0038, defaultKeycode: 0x0000001d },
  { row: 4, label: "X", keyId: 0x0039, defaultKeycode: 0x0000001b },
  { row: 4, label: "C", keyId: 0x003a, defaultKeycode: 0x00000006 },
  { row: 4, label: "V", keyId: 0x003b, defaultKeycode: 0x00000019 },
  { row: 4, label: "B", keyId: 0x003c, defaultKeycode: 0x00000005 },
  { row: 4, label: "N", keyId: 0x003d, defaultKeycode: 0x00000011 },
  { row: 4, label: "M", keyId: 0x003e, defaultKeycode: 0x00000010 },
  { row: 4, label: ",", keyId: 0x003f, defaultKeycode: 0x00000036 },
  { row: 4, label: ".", keyId: 0x0040, defaultKeycode: 0x00000037 },
  { row: 4, label: "/", keyId: 0x0041, defaultKeycode: 0x00000038 },
  { row: 4, label: "R-Shift", keyId: 0x0042, defaultKeycode: 0x00200000 },
  { row: 4, label: "Up", keyId: 0x004a, defaultKeycode: 0x00000052 },
  { row: 4, label: "PgDn", keyId: 0x0067, defaultKeycode: 0x0000004e },
  // Row 5
  { row: 5, label: "L-Ctrl", keyId: 0x0043, defaultKeycode: 0x00010000 },
  { row: 5, label: "L-Win", keyId: 0x0044, defaultKeycode: 0x00080000 },
  { row: 5, label: "L-Alt", keyId: 0x0045, defaultKeycode: 0x00040000 },
  { row: 5, label: "Space", keyId: 0x0046, defaultKeycode: 0x0000002c },
  { row: 5, label: "R-Alt", keyId: 0x0047, defaultKeycode: 0x00400000 },
  { row: 5, label: "Fn", keyId: 0x0048, defaultKeycode: 0x0d000000 },
  { row: 5, label: "R-Ctrl", keyId: 0x0049, defaultKeycode: 0x00100000 },
  { row: 5, label: "Left", keyId: 0x004c, defaultKeycode: 0x00000050 },
  { row: 5, label: "Down", keyId: 0x004b, defaultKeycode: 0x00000051 },
  { row: 5, label: "Right", keyId: 0x004d, defaultKeycode: 0x0000004f },
];
