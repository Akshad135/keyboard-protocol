/**
 * Holtek HT keyboard protocol (used by Cosmic Byte CB-GK-31 Artemis).
 *
 * Transport: 8-byte HID Feature Reports (reportId = 0x00) on vendor
 * usagePage 0xFF01 / usage 0x0001.
 *
 * Verified against Cosmic Byte ARTEMISSetup_HV412_20260320.exe and live
 * 0x04D9:0xA1CE hardware.
 */

export const HOLTEK_VENDOR_ID = 0x04d9;
export const HOLTEK_ARTEMIS_PRODUCT_ID = 0xa1ce;
export const HOLTEK_CONFIG_USAGE_PAGE = 0xff01;
export const HOLTEK_CONFIG_USAGE = 0x0001;
export const HOLTEK_REPORT_ID = 0x00;
export const HOLTEK_REPORT_LENGTH = 8;

export const HOLTEK_PRODUCTS = [
  {
    name: "Cosmic Byte CB-GK-31 Artemis",
    brand: "Cosmic Byte",
    vendorId: HOLTEK_VENDOR_ID,
    productId: HOLTEK_ARTEMIS_PRODUCT_ID,
    usagePage: HOLTEK_CONFIG_USAGE_PAGE,
    usage: HOLTEK_CONFIG_USAGE,
    profiles: 4,
  },
] as const;

export type HoltekProduct = (typeof HOLTEK_PRODUCTS)[number];

export interface HoltekLedEffectSpec {
  readonly id: number;
  readonly name: string;
  readonly hasSpeed: boolean;
  readonly hasDirection: boolean;
  readonly hasColor: boolean;
}

export const HOLTEK_LED_EFFECTS: readonly HoltekLedEffectSpec[] = [
  { id: 0, name: "Static", hasSpeed: false, hasDirection: false, hasColor: true },
  { id: 1, name: "Breathing", hasSpeed: true, hasDirection: false, hasColor: true },
  { id: 2, name: "Marquee", hasSpeed: true, hasDirection: false, hasColor: true },
  { id: 3, name: "Reactive", hasSpeed: true, hasDirection: false, hasColor: true },
  { id: 4, name: "Starlight", hasSpeed: true, hasDirection: false, hasColor: true },
  { id: 5, name: "Laser", hasSpeed: true, hasDirection: false, hasColor: true },
  { id: 6, name: "Wave", hasSpeed: true, hasDirection: true, hasColor: true },
  { id: 7, name: "Neon", hasSpeed: true, hasDirection: false, hasColor: true },
  { id: 8, name: "Raindrop", hasSpeed: true, hasDirection: false, hasColor: true },
  { id: 9, name: "Ripple", hasSpeed: true, hasDirection: false, hasColor: true },
  { id: 10, name: "Wave 2", hasSpeed: true, hasDirection: true, hasColor: true },
  { id: 11, name: "Vortex", hasSpeed: true, hasDirection: false, hasColor: true },
];

export const HOLTEK_BRIGHTNESS_MIN = 0;
export const HOLTEK_BRIGHTNESS_MAX = 60;
export const HOLTEK_SPEED_MIN = 1;
export const HOLTEK_SPEED_MAX = 5;
export const HOLTEK_COLOR_MIN = 0;
export const HOLTEK_COLOR_MAX = 7;

export interface HoltekLedSettings {
  effect: number;
  brightness: number;
  speed: number;
  direction: number;
  color: number;
  bl0: number;
  bl1: number;
}

export interface HoltekFirmwareInfo {
  major: number;
  minor: number;
  version: string;
  layoutMode: number;
}

export interface HoltekKeyboardState {
  firmware: HoltekFirmwareInfo;
  profile: number;
  led: HoltekLedSettings;
}

export const HOLTEK_CMD = {
  SET_LED: 0x08,
  SET_RECOVERY: 0x13,
  SET_PROFILE: 0x21,
  GET_FW_VERSION: 0x80,
  GET_LED: 0x88,
  GET_PROFILE: 0xa1,
} as const;

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function holtekFeatureCommand(
  cmd: number,
  p1 = 0,
  p2 = 0,
  p3 = 0,
  p4 = 0,
  p5 = 0,
  p6 = 0x55,
  p7 = 0xaa,
): Uint8Array {
  return Uint8Array.from([
    cmd & 0xff,
    p1 & 0xff,
    p2 & 0xff,
    p3 & 0xff,
    p4 & 0xff,
    p5 & 0xff,
    p6 & 0xff,
    p7 & 0xff,
  ]);
}

export function holtekReadFwCommand(): Uint8Array {
  return holtekFeatureCommand(HOLTEK_CMD.GET_FW_VERSION);
}

export function holtekReadProfileCommand(): Uint8Array {
  return holtekFeatureCommand(HOLTEK_CMD.GET_PROFILE);
}

export function holtekSetProfileCommand(profileId: number): Uint8Array {
  return holtekFeatureCommand(HOLTEK_CMD.SET_PROFILE, clampInt(profileId, 0, 3));
}

export function holtekReadLedCommand(): Uint8Array {
  return holtekFeatureCommand(HOLTEK_CMD.GET_LED);
}

export function holtekFactoryResetCommand(): Uint8Array {
  return holtekFeatureCommand(HOLTEK_CMD.SET_RECOVERY, 0xff, 0x1f, 0x00, 0x00, 0x55, 0xaa, 0x00);
}

export function holtekSetLedCommand(led: HoltekLedSettings): Uint8Array {
  return holtekFeatureCommand(
    HOLTEK_CMD.SET_LED,
    clampInt(led.effect, 0, 255),
    clampInt(led.brightness, HOLTEK_BRIGHTNESS_MIN, HOLTEK_BRIGHTNESS_MAX),
    clampInt(led.speed, HOLTEK_SPEED_MIN, HOLTEK_SPEED_MAX),
    clampInt(led.direction, 0, 1),
    clampInt(led.color, HOLTEK_COLOR_MIN, HOLTEK_COLOR_MAX),
    led.bl0 & 0xff,
    led.bl1 & 0xff,
  );
}

function stripReportId(bytes: Uint8Array): Uint8Array {
  // WebHID receiveFeatureReport(0) may include leading reportId 0x00 (9 bytes) or omit it (8 bytes).
  if (bytes.length === HOLTEK_REPORT_LENGTH + 1 && bytes[0] === HOLTEK_REPORT_ID) {
    return bytes.subarray(1);
  }
  return bytes;
}

export function parseHoltekFwResponse(raw: Uint8Array): HoltekFirmwareInfo {
  const bytes = stripReportId(raw);
  if (bytes.length < HOLTEK_REPORT_LENGTH || bytes[0] !== HOLTEK_CMD.GET_FW_VERSION) {
    throw new Error("Invalid Holtek firmware version response.");
  }
  const major = bytes[1]!;
  const minor = bytes[2]!;
  return {
    major,
    minor,
    version: `${major}.${String(minor).padStart(2, "0")}`,
    layoutMode: bytes[3]!,
  };
}

export function parseHoltekProfileResponse(raw: Uint8Array): number {
  const bytes = stripReportId(raw);
  if (bytes.length < HOLTEK_REPORT_LENGTH || bytes[0] !== HOLTEK_CMD.GET_PROFILE) {
    throw new Error("Invalid Holtek profile response.");
  }
  return clampInt(bytes[1]!, 0, 3);
}

export function parseHoltekLedResponse(raw: Uint8Array): HoltekLedSettings {
  const bytes = stripReportId(raw);
  if (bytes.length < HOLTEK_REPORT_LENGTH || bytes[0] !== HOLTEK_CMD.GET_LED) {
    throw new Error("Invalid Holtek LED response.");
  }
  return {
    effect: bytes[1]!,
    brightness: clampInt(bytes[2]!, HOLTEK_BRIGHTNESS_MIN, HOLTEK_BRIGHTNESS_MAX),
    speed: clampInt(bytes[3]!, HOLTEK_SPEED_MIN, HOLTEK_SPEED_MAX),
    direction: bytes[4]! ? 1 : 0,
    color: clampInt(bytes[5]!, HOLTEK_COLOR_MIN, HOLTEK_COLOR_MAX),
    bl0: bytes[6]!,
    bl1: bytes[7]!,
  };
}
