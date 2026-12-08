/**
 * Attack Shark K85 (YC3121/YC500 vendor command set).
 *
 * The K85 answers the shared 64-byte feature-report channel (`FFFF:0002`) with
 * the older YC3121 command family rather than the RY5088 gen2 commands used by
 * the R82 HE. The commands and value scales below were recovered from the
 * vendor's Attack Shark Driver v4 web bundle and confirmed by read-only
 * requests on a K85 (device id 1466, USB version 0x0201).
 *
 * Every request is 64 bytes, report id 0. Byte 7 is the one's-complement
 * checksum of bytes 0-6. The reply is also 64 bytes; most commands echo the
 * command byte at index 0, but the magnetism (0xE5) reply carries values from
 * index 0.
 */

/** Wired K85 identity seen on Windows (`3151:4015`, usage page FFFF usage 2). */
export const ATTACK_SHARK_K85_PRODUCT_ID = 0x4015;
/** Internal model id the K85 reports from GET_INFOR (0x05BA). */
export const ATTACK_SHARK_K85_DEVICE_ID = 1466;
export const ATTACK_SHARK_YC_CONFIG_USAGE_PAGE = 0xffff;
export const ATTACK_SHARK_YC_CONFIG_USAGE = 0x0002;

export const YC500_FEATURE_REPORT_ID = 0;
export const YC500_FEATURE_REPORT_SIZE = 64;
export const YC500_MAGNETISM_SLOT_COUNT = 128;
export const YC500_MAGNETISM_PAGE_COUNT = 2;
export const YC500_MAGNETISM_VALUES_PER_PAGE = 64;
export const YC500_MAGNETISM_VALUES_PER_WRITE_PAGE = 56;
export const YC500_MAGNETISM_WRITE_PAGE_COUNT = 3;
export const YC500_MACRO_PAGE_COUNT = 4;
export const YC500_MACRO_CHUNK_SIZE = 56;
export const YC500_MACRO_BUFFER_SIZE = 256;
export const YC500_CALIBRATION_PAGE_COUNT = 4;
export const YC500_CALIBRATION_VALUES_PER_PAGE = 32;
export const YC500_KEYMAP_PAGE_COUNT = 8;
export const YC500_KEYMAP_ENTRIES_PER_PAGE = 16;
export const YC500_KEYMAP_SLOT_COUNT = 128;
export const YC500_TRAVEL_MIN_MM = 0.1;
export const YC500_TRAVEL_MAX_MM = 4;
/** The legacy Royuan lighting profile exposes five brightness levels and six speeds. */
export const YC500_BRIGHTNESS_MAX = 4;
export const YC500_SPEED_MAX = 5;
/** Dead-zone values are stored inverted against a 40-count full travel. */
export const YC500_DEADZONE_BASE_COUNT = 40;

export const YC500_COMMAND = {
  getInfo: 0x8f,
  getVersion: 0x80,
  getProfile: 0x85,
  setProfile: 0x05,
  getKeymap: 0x89,
  setKeymap: 0x09,
  getKeyboardOption: 0x86,
  setKeyboardOption: 0x06,
  getLighting: 0x87,
  setLighting: 0x07,
  getSideLighting: 0x88,
  setSideLighting: 0x08,
  getDebounce: 0x91,
  setDebounce: 0x11,
  getSleep: 0x92,
  setSleep: 0x12,
  getMagnetism: 0xe5,
  setMagnetism: 0x65,
  getMagnetismMode: 0x9d,
  setMagnetismMode: 0x1d,
  getCalibrationMax: 0x9e,
  getCalibration: 0x9c,
  setCalibration: 0x1c,
  setCalibrationMax: 0x1e,
  getMacro: 0x8b,
  setMacro: 0x0b,
  setMacroSimple: 0x16,
} as const;

/** Magnetism columns addressed by sub-op in the 0xE5/0x65 payload. */
export const YC500_MAGNETISM_SUBOP = {
  travel: 0,
  liftTravel: 1,
  rapidTriggerPress: 2,
  rapidTriggerRelease: 3,
  dynamicTravel: 4,
  modTapTime: 5,
  deadzone: 6,
  mode: 7,
  snap: 9,
  triggerModes: 10,
} as const;

export type Yc500MagnetismSubop = (typeof YC500_MAGNETISM_SUBOP)[keyof typeof YC500_MAGNETISM_SUBOP];

function assertMagnetismSubop(subop: number): void {
  if (!(Object.values(YC500_MAGNETISM_SUBOP) as number[]).includes(subop)) {
    throw new RangeError("Attack Shark K85 magnetism column is not a known setting.");
  }
}

function assertByte(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError(`Attack Shark K85 ${label} must be 0-255.`);
}

/** One four-byte keymap slot, the same shape the RY5088 keymap pages use. */
export interface Yc500KeymapEntry {
  kind: number;
  modifier: number;
  usage: number;
  extra: number;
}

export interface Yc500MagnetismMode {
  raw: number;
  /** Bit 7 enables Rapid Trigger for the key. */
  fire: boolean;
  mode: "normal" | "dks" | "mt" | "tgl-hold" | "tgl-dots" | "snap" | "unknown";
}

export interface Yc500Lighting {
  effect: number;
  speed: number;
  brightness: number;
  option: number;
  dazzle: boolean;
  rgb: { r: number; g: number; b: number };
}

export interface Yc500SleepTime {
  bluetooth: number;
  wireless24: number;
  deepBluetooth: number;
  deepWireless24: number;
}

function yc500ChecksumAt(frame: Uint8Array, position: number): void {
  let sum = 0;
  for (let index = 0; index < position; index += 1) sum += frame[index] ?? 0;
  frame[position] = (0xff - sum) & 0xff;
}

function yc500Checksum(frame: Uint8Array): void {
  yc500ChecksumAt(frame, 7);
}

/** Build one 64-byte request. `payload` starts at byte 1. */
export function yc500BuildFrame(command: number, payload: readonly number[] = []): Uint8Array<ArrayBuffer> {
  const frame = new Uint8Array(YC500_FEATURE_REPORT_SIZE);
  frame[0] = command;
  frame.set(payload.slice(0, YC500_FEATURE_REPORT_SIZE - 1), 1);
  yc500Checksum(frame);
  return frame;
}

function assertReply(frame: Uint8Array, command: number, label: string): void {
  if (frame.length < YC500_FEATURE_REPORT_SIZE || frame[0] !== command) {
    throw new Error(`The Attack Shark K85 returned an invalid ${label} reply.`);
  }
}

export function yc500BuildGetInfo(): Uint8Array<ArrayBuffer> {
  return yc500BuildFrame(YC500_COMMAND.getInfo);
}

export function yc500DecodeDeviceInfo(frame: Uint8Array): { deviceId: number } {
  assertReply(frame, YC500_COMMAND.getInfo, "identity");
  return { deviceId: (frame[1] ?? 0) | ((frame[2] ?? 0) << 8) };
}

export function yc500BuildGetVersion(): Uint8Array<ArrayBuffer> {
  return yc500BuildFrame(YC500_COMMAND.getVersion);
}

/** USB version, little-endian (`0x0201` = 2.01 on the reference unit). */
export function yc500DecodeVersion(frame: Uint8Array): number | null {
  if (frame[0] !== YC500_COMMAND.getVersion) return null;
  return ((frame[2] ?? 0) << 8) | (frame[1] ?? 0);
}

export function yc500BuildGetProfile(): Uint8Array<ArrayBuffer> {
  return yc500BuildFrame(YC500_COMMAND.getProfile);
}

/** Raw profile byte. Magnetic boards store `profile * 4 + layer`. */
export function yc500DecodeProfile(frame: Uint8Array): number {
  assertReply(frame, YC500_COMMAND.getProfile, "profile");
  return frame[1] ?? 0;
}

/** Profile slot from the packed magnetic profile byte. */
export function yc500ProfileSlot(raw: number): number {
  return Math.floor(raw / 4);
}

export function yc500BuildKeymapReadPage(profile: number, layer: number, page: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(profile) || profile < 0 || profile > 63) throw new RangeError("Attack Shark K85 profile must be 0-63.");
  if (!Number.isInteger(layer) || layer < 0 || layer > 3) throw new RangeError("Attack Shark K85 layer must be 0-3.");
  if (!Number.isInteger(page) || page < 0 || page >= YC500_KEYMAP_PAGE_COUNT) throw new RangeError("Attack Shark K85 keymap page must be 0-7.");
  return yc500BuildFrame(YC500_COMMAND.getKeymap, [profile * 4 + layer, page]);
}

export function yc500DecodeKeymapPage(frame: Uint8Array): Yc500KeymapEntry[] {
  if (frame.length < YC500_FEATURE_REPORT_SIZE) throw new Error("The Attack Shark K85 returned a short keymap page.");
  return Array.from({ length: YC500_KEYMAP_ENTRIES_PER_PAGE }, (_, index) => {
    const offset = index * 4;
    return {
      kind: frame[offset] ?? 0,
      modifier: frame[offset + 1] ?? 0,
      usage: frame[offset + 2] ?? 0,
      extra: frame[offset + 3] ?? 0,
    };
  });
}

export function yc500BuildMagnetismReadPage(subop: number, page: number): Uint8Array<ArrayBuffer> {
  assertMagnetismSubop(subop);
  if (!Number.isInteger(page) || page < 0 || page >= YC500_MAGNETISM_PAGE_COUNT) throw new RangeError("Attack Shark K85 magnetism page must be 0-1.");
  return yc500BuildFrame(YC500_COMMAND.getMagnetism, [subop, 1, page]);
}

/** The 0xE5 reply carries 64 one-byte values and does not echo the command. */
export function yc500DecodeMagnetismPage(frame: Uint8Array): number[] {
  if (frame.length < YC500_MAGNETISM_VALUES_PER_PAGE) throw new Error("The Attack Shark K85 returned a short magnetism page.");
  return Array.from(frame.slice(0, YC500_MAGNETISM_VALUES_PER_PAGE));
}

/** One-slot 0x65 write: header, then the one-byte value at index 8. */
export function yc500BuildMagnetismWriteSlot(subop: number, slot: number, value: number, commit = true): Uint8Array<ArrayBuffer> {
  assertMagnetismSubop(subop);
  if (!Number.isInteger(slot) || slot < 0 || slot >= YC500_MAGNETISM_SLOT_COUNT) throw new RangeError("Attack Shark K85 magnetism slot must be 0-127.");
  if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError("Attack Shark K85 magnetism values must be unsigned bytes.");
  const frame = new Uint8Array(YC500_FEATURE_REPORT_SIZE);
  frame[0] = YC500_COMMAND.setMagnetism;
  frame[1] = subop;
  frame[2] = 0;
  frame[3] = slot;
  frame[4] = commit ? 1 : 0;
  frame[8] = value;
  yc500Checksum(frame);
  return frame;
}

export function yc500DecodeTravelMm(raw: number): number {
  return (raw + 1) / 10;
}

export function yc500EncodeTravelMm(mm: number): number {
  if (!Number.isFinite(mm) || mm < YC500_TRAVEL_MIN_MM || mm > YC500_TRAVEL_MAX_MM) {
    throw new RangeError(`Attack Shark K85 travel must be ${YC500_TRAVEL_MIN_MM}-${YC500_TRAVEL_MAX_MM} mm.`);
  }
  return Math.min(0xff, Math.max(0, Math.round(mm * 10) - 1));
}

export function yc500DecodeDeadzoneMm(raw: number): number {
  return (YC500_DEADZONE_BASE_COUNT - (raw + 1)) / 10;
}

export function yc500EncodeDeadzoneMm(mm: number): number {
  if (!Number.isFinite(mm) || mm < 0 || mm > 3.9) throw new RangeError("Attack Shark K85 dead zone must be 0-3.9 mm.");
  return Math.max(0, Math.min(0xff, YC500_DEADZONE_BASE_COUNT - Math.round(mm * 10) - 1));
}

export function yc500DecodeMagnetismMode(raw: number): Yc500MagnetismMode {
  const mode = raw & 0x7f;
  const name = mode === 0 ? "normal" : mode === 2 ? "dks" : mode === 3 ? "mt" : mode === 4 ? "tgl-hold" : mode === 5 ? "tgl-dots" : mode === 7 ? "snap" : "unknown";
  return { raw, fire: (raw & 0x80) !== 0, mode: name };
}

export function yc500BuildGetLighting(): Uint8Array<ArrayBuffer> {
  return yc500BuildFrame(YC500_COMMAND.getLighting);
}

export function yc500DecodeLighting(frame: Uint8Array): Yc500Lighting | null {
  if (frame[0] !== YC500_COMMAND.getLighting) return null;
  return {
    effect: frame[1] ?? 0,
    speed: YC500_SPEED_MAX - (frame[2] ?? 0),
    brightness: frame[3] ?? 0,
    option: (frame[4] ?? 0) >> 4,
    dazzle: ((frame[4] ?? 0) & 0x0f) === 8,
    rgb: { r: frame[5] ?? 0, g: frame[6] ?? 0, b: frame[7] ?? 0 },
  };
}

export function yc500BuildGetDebounce(): Uint8Array<ArrayBuffer> {
  return yc500BuildFrame(YC500_COMMAND.getDebounce);
}

export function yc500DecodeDebounce(frame: Uint8Array): number | null {
  if (frame[0] !== YC500_COMMAND.getDebounce) return null;
  return frame[2] ?? null;
}

export function yc500BuildGetSleep(): Uint8Array<ArrayBuffer> {
  return yc500BuildFrame(YC500_COMMAND.getSleep);
}

export function yc500DecodeSleep(frame: Uint8Array): Yc500SleepTime | null {
  if (frame[0] !== YC500_COMMAND.getSleep) return null;
  const u16 = (offset: number) => (frame[offset] ?? 0) | ((frame[offset + 1] ?? 0) << 8);
  return { bluetooth: u16(1), wireless24: u16(3), deepBluetooth: u16(5), deepWireless24: u16(7) };
}

export function yc500BuildGetMagnetismMode(): Uint8Array<ArrayBuffer> {
  return yc500BuildFrame(YC500_COMMAND.getMagnetismMode);
}

export function yc500DecodeMagnetismModeSetting(frame: Uint8Array): "comfort" | "sensitive" | "gaming" | "custom" | null {
  if (frame[0] !== YC500_COMMAND.getMagnetismMode) return null;
  switch (frame[1]) {
    case 0: return "comfort";
    case 1: return "sensitive";
    case 2: return "gaming";
    case 3: return "custom";
    default: return null;
  }
}

/**
 * Main-lighting effect names by protocol id. The K85 has key lighting only.
 * Id 66 is the custom-colour slot the official app exposes as "custom colour".
 */
export const YC500_LIGHT_EFFECTS: Readonly<Record<number, string>> = {
  0: "LightOff", 1: "LightAlwaysOn", 2: "LightBreath", 3: "LightNeon", 4: "LightWave", 5: "LightRipple",
  6: "LightRaindrop", 7: "LightSnake", 8: "LightPressAction", 9: "LightConverage", 10: "LightSineWave",
  11: "LightKaleidoscope", 12: "LightLineWave", 13: "LightUserPicture", 14: "LightLaser", 15: "LightCircleWave",
  16: "LightDazzing", 17: "LightRainDown", 18: "LightMeteor", 19: "LightPressActionOff", 20: "LightMusicFollow3",
  21: "LightScreenColor", 22: "LightMusicFollow2", 23: "LightTrain", 24: "LightFireWorks", 66: "LightUserColor",
};

/**
 * Build a main-lighting write. Unlike the configuration commands, this frame
 * puts its checksum at byte 8 because bytes 0-7 all carry effect data.
 */
export function yc500BuildLightingWrite(lighting: Omit<Yc500Lighting, "dazzle"> & { dazzle?: boolean }): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(lighting.effect) || !(lighting.effect in YC500_LIGHT_EFFECTS)) {
    throw new RangeError("Attack Shark K85 lighting effect is out of range.");
  }
  if (!Number.isInteger(lighting.brightness) || lighting.brightness < 0 || lighting.brightness > YC500_BRIGHTNESS_MAX) {
    throw new RangeError(`Attack Shark K85 brightness must be 0-${YC500_BRIGHTNESS_MAX}.`);
  }
  if (!Number.isInteger(lighting.speed) || lighting.speed < 0 || lighting.speed > YC500_SPEED_MAX) {
    throw new RangeError(`Attack Shark K85 lighting speed must be 0-${YC500_SPEED_MAX}.`);
  }
  if (!Number.isInteger(lighting.option) || lighting.option < 0 || lighting.option > 0x0f) {
    throw new RangeError("Attack Shark K85 lighting option must be 0-15.");
  }
  assertByte(lighting.rgb.r, "red");
  assertByte(lighting.rgb.g, "green");
  assertByte(lighting.rgb.b, "blue");
  const frame = new Uint8Array(YC500_FEATURE_REPORT_SIZE);
  frame[0] = YC500_COMMAND.setLighting;
  frame[1] = lighting.effect;
  frame[2] = YC500_SPEED_MAX - lighting.speed;
  frame[3] = lighting.brightness;
  frame[4] = (lighting.option << 4) | (lighting.dazzle ? 8 : 7);
  frame[5] = lighting.rgb.r;
  frame[6] = lighting.rgb.g;
  frame[7] = lighting.rgb.b;
  yc500ChecksumAt(frame, 8);
  return frame;
}

/** One 56-value page for a whole magnetism column write (0x65 with page flag). */
export function yc500BuildMagnetismWritePage(subop: number, page: number, values: readonly number[], commit: boolean): Uint8Array<ArrayBuffer> {
  assertMagnetismSubop(subop);
  if (!Number.isInteger(page) || page < 0 || page >= YC500_MAGNETISM_WRITE_PAGE_COUNT) throw new RangeError("Attack Shark K85 magnetism write page must be 0-2.");
  if (values.length !== YC500_MAGNETISM_VALUES_PER_WRITE_PAGE) throw new RangeError("Attack Shark K85 magnetism write pages carry exactly 56 values.");
  const frame = new Uint8Array(YC500_FEATURE_REPORT_SIZE);
  frame[0] = YC500_COMMAND.setMagnetism;
  frame[1] = subop;
  frame[2] = 1;
  frame[3] = page;
  frame[4] = commit ? 1 : 0;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]!;
    if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError("Attack Shark K85 magnetism values must be unsigned bytes.");
    frame[8 + index] = value;
  }
  yc500Checksum(frame);
  return frame;
}

export function yc500BuildMacroReadPage(slot: number, page: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(slot) || slot < 0 || slot > 255) throw new RangeError("Attack Shark K85 macro slot must be 0-255.");
  if (!Number.isInteger(page) || page < 0 || page >= YC500_MACRO_PAGE_COUNT) throw new RangeError("Attack Shark K85 macro page must be 0-3.");
  return yc500BuildFrame(YC500_COMMAND.getMacro, [slot, page]);
}

/** One 56-byte macro chunk; the last chunk of the macro sets the final flag. */
export function yc500BuildMacroWriteChunk(slot: number, chunk: number, data: readonly number[], last: boolean): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(slot) || slot < 0 || slot > 255) throw new RangeError("Attack Shark K85 macro slot must be 0-255.");
  if (!Number.isInteger(chunk) || chunk < 0 || chunk > 4) throw new RangeError("Attack Shark K85 macro chunk must be 0-4.");
  if (data.length !== YC500_MACRO_CHUNK_SIZE) throw new RangeError("Attack Shark K85 macro chunks carry exactly 56 bytes.");
  const frame = new Uint8Array(YC500_FEATURE_REPORT_SIZE);
  frame[0] = YC500_COMMAND.setMacroSimple;
  frame[1] = slot;
  frame[2] = chunk;
  frame[3] = YC500_MACRO_CHUNK_SIZE;
  frame[4] = last ? 1 : 0;
  frame.set(data, 8);
  yc500Checksum(frame);
  return frame;
}

/**
 * Count the 56-byte chunks a macro buffer needs through the last occupied
 * chunk. Zero-filled gaps before that chunk are still sent, otherwise data in
 * a later chunk would be dropped and the final-chunk marker would be wrong.
 */
export function yc500MacroChunkCount(buffer: Uint8Array): number {
  let count = 0;
  for (let chunk = 0; chunk < 5; chunk += 1) {
    if (buffer.slice(chunk * YC500_MACRO_CHUNK_SIZE, (chunk + 1) * YC500_MACRO_CHUNK_SIZE).some((value) => value !== 0)) count = chunk + 1;
  }
  return count;
}

export function yc500JoinMacroPages(pages: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(pages.length * YC500_FEATURE_REPORT_SIZE);
  pages.forEach((page, index) => out.set(page.slice(0, YC500_FEATURE_REPORT_SIZE), index * YC500_FEATURE_REPORT_SIZE));
  return out;
}

export function yc500BuildCalibrationReadPage(kind: "value" | "max", page: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(page) || page < 0 || page >= YC500_CALIBRATION_PAGE_COUNT) throw new RangeError("Attack Shark K85 calibration page must be 0-3.");
  return yc500BuildFrame(kind === "max" ? YC500_COMMAND.getCalibrationMax : YC500_COMMAND.getCalibration, [page]);
}

/** One calibration page holds 32 little-endian u16 values. */
export function yc500DecodeCalibrationPage(frame: Uint8Array): number[] {
  if (frame.length < YC500_FEATURE_REPORT_SIZE) throw new Error("The Attack Shark K85 returned a short calibration page.");
  return Array.from({ length: YC500_CALIBRATION_VALUES_PER_PAGE }, (_, index) => {
    const offset = index * 2;
    return (frame[offset] ?? 0) | ((frame[offset + 1] ?? 0) << 8);
  });
}

/** Start or stop the minimum/maximum travel calibration endpoints. */
export function yc500BuildCalibrationToggle(kind: "min" | "max", enable: boolean): Uint8Array<ArrayBuffer> {
  return yc500BuildFrame(kind === "min" ? YC500_COMMAND.setCalibration : YC500_COMMAND.setCalibrationMax, [enable ? 1 : 0]);
}
