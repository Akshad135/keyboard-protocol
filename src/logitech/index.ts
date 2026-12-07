export * from "./controls.js";
export { G915_X_TKL_FACTORY_BLOCKS, G915_X_TKL_GAME_MODE_KEYS, type LogitechGameModeState } from "./game-mode.js";
export type { LogitechAnimation, LogitechAnimationFrame, LogitechAnimationSlot } from "./onboard-animation.js";
export type { LogitechOnboardBinding, LogitechOnboardEffect, LogitechOnboardLightingChange, LogitechOnboardLightingMode, LogitechOnboardLightingTarget, LogitechOnboardMemory, LogitechOnboardProfile, LogitechOnboardProfileChanges } from "./onboard.js";
/**
 * Logitech HID++ 2.0 keyboard codec.
 *
 * Frame layout, feature ids and the feature functions below come from
 * Logitech's public HID++ 2.0 documentation and the OpenLogi reference pages
 * for `0x0000`, `0x0003`, `0x1004`, `0x8040`, `0x8060` and `0x8061`. The
 * keyboard product ids are the keyboard rows in G HUB's shipped device catalog.
 *
 * The driver lives in `../drivers/logitech/hid.ts`; this module does not touch
 * WebHID.
 */

export const LOGITECH_VENDOR_ID = 0x046d;
export const LOGITECH_HIDPP_USAGE_PAGE = 0xff00;
export const LOGITECH_HIDPP_BLUETOOTH_USAGE_PAGE = 0xff43;
export const LOGITECH_SHORT_REPORT_ID = 0x10;
export const LOGITECH_LONG_REPORT_ID = 0x11;
export const LOGITECH_SHORT_DATA_LENGTH = 6;
export const LOGITECH_LONG_DATA_LENGTH = 19;
export const LOGITECH_SOFTWARE_ID = 0x05;
export const LOGITECH_DIRECT_DEVICE_INDEX = 0xff;

export const LOGITECH_FEATURE = {
  root: 0x0000,
  featureSet: 0x0001,
  deviceInformation: 0x0003,
  deviceName: 0x0005,
  batteryStatus: 0x1000,
  batteryVoltage: 0x1001,
  unifiedBattery: 0x1004,
  wirelessDeviceStatus: 0x1d4b,
  fnInversion: 0x40a0,
  newFnInversion: 0x40a2,
  multiHostFnInversion: 0x40a3,
  reprogControls: 0x1b04,
  analogKeys: 0x1b08,
  controlList: 0x1b10,
  disableKeys: 0x4521,
  disableControls: 0x4523,
  gesture2: 0x6501,
  keyboardLayout: 0x4540,
  brightnessControl: 0x8040,
  colorLedEffects: 0x8070,
  rgbEffects: 0x8071,
  perKeyLightingV2: 0x8081,
  reportRate: 0x8060,
  extendedReportRate: 0x8061,
} as const;

export const LOGITECH_HIDPP_ERRORS: Readonly<Record<number, string>> = {
  0x01: "unknown request",
  0x02: "invalid argument",
  0x03: "value out of range",
  0x04: "hardware error",
  0x05: "Logitech internal error",
  0x06: "invalid feature index",
  0x07: "invalid function",
  0x08: "device busy",
  0x09: "unsupported",
};

export interface LogitechKeyboardProduct {
  name: string;
  wireless: boolean;
  /** False until the model is exercised through this package on hardware. */
  verified: boolean;
  /** Where the model's ids and features come from, when not G HUB's catalog. */
  source?: string;
}

/**
 * Keyboard product ids from G HUB's device catalog, plus the separately
 * identified RAPID PIDs. Bluetooth (`b3xx`) and regional (`40xx`) SKUs share
 * the name with their wired (`c3xx`) sibling.
 */
const SOLAAR_SOURCE = "Solaar's device descriptors";

export const LOGITECH_KEYBOARD_PRODUCTS: ReadonlyMap<number, LogitechKeyboardProduct> = new Map([
  [0xc351, { name: "PRO X 60", wireless: true, verified: false }],
  [0xb37b, { name: "PRO X 60", wireless: true, verified: false }],
  [0x40af, { name: "PRO X 60", wireless: true, verified: false }],
  [0xc352, { name: "PRO X TKL", wireless: true, verified: false }],
  [0xb382, { name: "PRO X TKL", wireless: true, verified: false }],
  [0x40b0, { name: "PRO X TKL", wireless: true, verified: false }],
  [0xc35b, { name: "PRO X TKL RAPID", wireless: false, verified: false }],
  [0xc366, { name: "G316", wireless: false, verified: false }],
  [0xc361, { name: "G316 X", wireless: false, verified: false }],
  [0xc355, { name: "G515 LIGHTSPEED TKL", wireless: true, verified: false }],
  [0xb389, { name: "G515 LIGHTSPEED TKL", wireless: true, verified: false }],
  [0x40b4, { name: "G515 LIGHTSPEED TKL", wireless: true, verified: false }],
  [0xc358, { name: "G515 TKL", wireless: false, verified: false }],
  [0xc363, { name: "G515 RAPID TKL", wireless: false, verified: false }],
  [0xc35a, { name: "G517 LIGHTSPEED TKL", wireless: true, verified: false }],
  [0xb390, { name: "G517 LIGHTSPEED TKL", wireless: true, verified: false }],
  [0x40b9, { name: "G517 LIGHTSPEED TKL", wireless: true, verified: false }],
  [0xc348, { name: "G713", wireless: false, verified: false }],
  [0xc347, { name: "G715", wireless: true, verified: false }],
  [0xb368, { name: "G715", wireless: true, verified: false }],
  [0x40a2, { name: "G715", wireless: true, verified: false }],
  [0xc33e, { name: "G915", wireless: true, verified: false }],
  [0xb354, { name: "G915", wireless: true, verified: false }],
  [0x407c, { name: "G915", wireless: true, verified: false }],
  [0xc359, { name: "G915 X", wireless: true, verified: false }],
  [0xc356, { name: "G915 X LIGHTSPEED", wireless: true, verified: false }],
  [0xb38a, { name: "G915 X LIGHTSPEED", wireless: true, verified: false }],
  [0x40b5, { name: "G915 X LIGHTSPEED", wireless: true, verified: false }],
  [0xc357, { name: "G915 X LIGHTSPEED TKL", wireless: true, verified: false }],
  [0xb38b, { name: "G915 X LIGHTSPEED TKL", wireless: true, verified: false }],
  [0x40b6, { name: "G915 X LIGHTSPEED TKL", wireless: true, verified: false }],
  // Unifying-only office keyboards. These are wireless product ids (wpid) as
  // listed in Solaar's device descriptors, not G HUB rows: the keyboard has no
  // USB product id of its own and is only reachable behind a Unifying receiver.
  [0x400e, { name: "K400", wireless: true, verified: false, source: SOLAAR_SOURCE }],
  [0x4024, { name: "K400", wireless: true, verified: false, source: SOLAAR_SOURCE }],
  // Fn inversion, disable keys, pointer speed and natural scrolling were
  // exercised on hardware through this package (C52B receiver); `verified`
  // stays false like the rest of the catalog until maintainers flip it.
  [0x404d, { name: "K400 Plus", wireless: true, verified: false, source: SOLAAR_SOURCE }],
  // Original MX Keys: Unifying wireless product id and Bluetooth LE product id.
  [0x408a, { name: "MX Keys", wireless: true, verified: false, source: SOLAAR_SOURCE }],
  [0xb35b, { name: "MX Keys", wireless: true, verified: false, source: SOLAAR_SOURCE }],
]);

export const LOGITECH_KEYBOARD_PRODUCT_IDS: readonly number[] = [...LOGITECH_KEYBOARD_PRODUCTS.keys()];


/**
 * Logitech receivers that forward HID++ to a paired keyboard. A receiver has
 * no keyboard product id of its own; the driver probes its pairing slots and
 * matches the reported model ids against `LOGITECH_KEYBOARD_PRODUCTS`.
 */
export const LOGITECH_RECEIVER_PRODUCTS: ReadonlyMap<number, string> = new Map([
  [0xc52b, "Unifying receiver"],
  [0xc532, "Unifying receiver"],
  [0xc539, "LIGHTSPEED receiver"],
  [0xc53a, "LIGHTSPEED receiver"],
  [0xc53d, "LIGHTSPEED receiver"],
  [0xc53f, "LIGHTSPEED receiver"],
  [0xc541, "LIGHTSPEED receiver"],
  [0xc543, "LIGHTSPEED receiver"],
  [0xc545, "LIGHTSPEED receiver"],
  [0xc547, "LIGHTSPEED receiver"],
  [0xc548, "Logi Bolt receiver"],
  [0xc54d, "LIGHTSPEED receiver"],
]);

export const LOGITECH_RECEIVER_PRODUCT_IDS: readonly number[] = [...LOGITECH_RECEIVER_PRODUCTS.keys()];

/** HID++ 2.0 parameters are at most 16 bytes in a long report. */
export const LOGITECH_MAX_PARAMS = 16;

/** Build the report body (without the WebHID report id) for one request. */
export function encodeLogitechRequest(
  deviceIndex: number,
  featureIndex: number,
  functionId: number,
  params: readonly number[],
  long: boolean,
): { reportId: number; data: Uint8Array<ArrayBuffer> } {
  const length = long ? LOGITECH_LONG_DATA_LENGTH : LOGITECH_SHORT_DATA_LENGTH;
  const maxParams = long ? LOGITECH_MAX_PARAMS : 3;
  if (!Number.isInteger(functionId) || functionId < 0 || functionId > 0x0f) throw new RangeError("HID++ function id is a nibble from 0 to 15.");
  if (params.length > maxParams) throw new RangeError(`HID++ ${long ? "long" : "short"} request carries at most ${maxParams} parameters.`);
  const data = new Uint8Array(length);
  data[0] = deviceIndex;
  data[1] = featureIndex;
  data[2] = (functionId << 4) | LOGITECH_SOFTWARE_ID;
  data.set(params, 3);
  return { reportId: long ? LOGITECH_LONG_REPORT_ID : LOGITECH_SHORT_REPORT_ID, data };
}

export interface LogitechResponse {
  deviceIndex: number;
  featureIndex: number;
  functionId: number;
  /** Low nibble of byte 2 on normal frames; the echoed request byte's nibble on error frames. */
  softwareId: number;
  params: Uint8Array;
  /** Feature index `0xff` marks a HID++ error response. */
  errorCode: number | null;
  /** Echo of the failing request's feature-index byte (error frames only). */
  requestFeatureIndex?: number;
  /** Echo of the failing request's function/software-id byte (error frames only). */
  requestFunctionByte?: number;
}

/** Decode an input report body. Returns `null` for an unrelated report id. */
export function decodeLogitechResponse(reportId: number, data: Uint8Array): LogitechResponse | null {
  if (reportId !== LOGITECH_SHORT_REPORT_ID && reportId !== LOGITECH_LONG_REPORT_ID) return null;
  if (data.length < LOGITECH_SHORT_DATA_LENGTH) return null;
  const featureIndex = data[1] ?? 0;
  const functionId = ((data[2] ?? 0) >> 4) & 0x0f;
  const softwareId = (data[2] ?? 0) & 0x0f;
  if (featureIndex === 0xff) {
    // HID++ 2.0 error frame: [devIx, 0xff, reqFeatIx, reqFn|swId, errCode, ...].
    return {
      deviceIndex: data[0] ?? 0,
      featureIndex,
      functionId,
      softwareId,
      params: data.slice(3),
      errorCode: data[4] ?? 0,
      requestFeatureIndex: data[2] ?? 0,
      requestFunctionByte: data[3] ?? 0,
    };
  }
  return { deviceIndex: data[0] ?? 0, featureIndex, functionId, softwareId, params: data.slice(3), errorCode: null };
}

export interface LogitechFeatureInfo {
  index: number;
  type: number;
  version: number;
}

/** Root `getFeature` reply: `[index, type, version]`. */
export function decodeLogitechFeatureInfo(params: Uint8Array): LogitechFeatureInfo | null {
  const index = params[0] ?? 0;
  if (index === 0) return null;
  return { index, type: params[1] ?? 0, version: params[2] ?? 0 };
}

export interface LogitechDeviceInformation {
  entityCount: number;
  unitId: string;
  transport: readonly string[];
  modelIds: readonly number[];
  extendedModelId: number;
  serialNumber: boolean;
}

/** DeviceInformation `getDeviceInfo` reply. */
export function decodeLogitechDeviceInformation(params: Uint8Array): LogitechDeviceInformation | null {
  if (params.length < 15) return null;
  const unitId = [...params.slice(1, 5)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const transportBits = params[6] ?? 0;
  const transport = [
    transportBits & 0x08 ? "USB" : null,
    transportBits & 0x04 ? "eQuad" : null,
    transportBits & 0x02 ? "BTLE" : null,
    transportBits & 0x01 ? "Bluetooth" : null,
  ].filter((entry): entry is string => entry !== null);
  const modelIds: number[] = [];
  for (let offset = 7; offset <= 11; offset += 2) {
    const id = ((params[offset] ?? 0) << 8) | (params[offset + 1] ?? 0);
    if (id !== 0) modelIds.push(id);
  }
  return {
    entityCount: params[0] ?? 0,
    unitId,
    transport,
    modelIds,
    extendedModelId: params[13] ?? 0,
    serialNumber: ((params[14] ?? 0) & 0x01) !== 0,
  };
}

/** Decode the packed four-digit version/build fields from `getFwInfo`. */
function decodeBcd(value: number): number {
  const hex = value.toString(16).padStart(4, "0");
  if (!/^\d{4}$/.test(hex)) return Math.min(value, 9999);
  return Number(hex);
}

export interface LogitechFirmwareInfo {
  entityType: number;
  prefix: string;
  version: string;
  build: number;
  active: boolean;
}

/** DeviceInformation `getFwInfo` reply. */
export function decodeLogitechFirmwareInfo(params: Uint8Array): LogitechFirmwareInfo | null {
  if (params.length < 9) return null;
  const version = decodeBcd(((params[4] ?? 0) << 8) | (params[5] ?? 0));
  const build = decodeBcd(((params[6] ?? 0) << 8) | (params[7] ?? 0));
  const prefixBytes = params.slice(1, 4);
  const end = prefixBytes.indexOf(0);
  return {
    entityType: params[0] ?? 0,
    prefix: new TextDecoder().decode(end < 0 ? prefixBytes : prefixBytes.slice(0, end)),
    version: `${Math.floor(version / 100)}.${(version % 100).toString().padStart(2, "0")}`,
    build,
    active: ((params[8] ?? 0) & 0x01) !== 0,
  };
}

export interface LogitechBattery {
  percent: number | null;
  level: "critical" | "low" | "good" | "full" | null;
  status: "discharging" | "charging" | "charging-nearly-full" | "full" | "charging-slow" | "invalid" | "thermal-error" | "charging-error" | null;
  /** Measured pack voltage, when the device reports `0x1001` instead of `0x1004`. */
  voltageMv?: number;
}

const BATTERY_LEVELS: Readonly<Record<number, NonNullable<LogitechBattery["level"]>>> = {
  1: "critical",
  2: "low",
  4: "good",
  8: "full",
};
const BATTERY_STATUSES: Readonly<Record<number, NonNullable<LogitechBattery["status"]>>> = {
  0: "discharging",
  1: "charging",
  2: "charging-nearly-full",
  3: "full",
  4: "charging-slow",
  5: "invalid",
  6: "thermal-error",
  7: "charging-error",
};

/** UnifiedBattery `getBatteryInfo` reply, plus whether a percentage gauge exists. */
export function decodeLogitechBattery(params: Uint8Array, hasGauge: boolean): LogitechBattery {
  return {
    percent: hasGauge ? params[0] ?? null : null,
    level: BATTERY_LEVELS[params[1] ?? 0] ?? null,
    status: BATTERY_STATUSES[params[2] ?? 0] ?? null,
  };
}

/**
 * Logitech's voltage-to-percentage curve for `0x1001` battery-voltage devices,
 * matching the table Solaar uses for the same feature.
 */
const BATTERY_VOLTAGE_CURVE: readonly (readonly [number, number])[] = [
  [4186, 100],
  [4067, 90],
  [3989, 80],
  [3922, 70],
  [3859, 60],
  [3811, 50],
  [3778, 40],
  [3751, 30],
  [3717, 20],
  [3671, 10],
  [3646, 5],
  [3579, 2],
  [3500, 0],
];

/** Estimate a charge percentage from a measured pack voltage in millivolts. */
export function estimateLogitechBatteryPercent(voltageMv: number): number {
  if (!Number.isFinite(voltageMv)) return 0;
  const highest = BATTERY_VOLTAGE_CURVE[0];
  const lowest = BATTERY_VOLTAGE_CURVE[BATTERY_VOLTAGE_CURVE.length - 1];
  if (!highest || !lowest) return 0;
  if (voltageMv >= highest[0]) return highest[1];
  if (voltageMv <= lowest[0]) return lowest[1];
  for (let index = 0; index < BATTERY_VOLTAGE_CURVE.length - 1; index += 1) {
    const high = BATTERY_VOLTAGE_CURVE[index];
    const low = BATTERY_VOLTAGE_CURVE[index + 1];
    if (!high || !low) continue;
    if (voltageMv <= high[0] && voltageMv >= low[0]) {
      const percent = low[1] + ((high[1] - low[1]) * (voltageMv - low[0])) / (high[0] - low[0]);
      return Math.round(percent);
    }
  }
  return 0;
}

/** `0x1001` battery-voltage `getBatteryVoltage` reply: BE16 millivolts plus flag bits. */
export function decodeLogitechBatteryVoltage(params: Uint8Array): LogitechBattery | null {
  if (params.length < 3) return null;
  const voltageMv = ((params[0] ?? 0) << 8) | (params[1] ?? 0);
  if (voltageMv === 0) return null;
  const flags = params[2] ?? 0;
  const percent = estimateLogitechBatteryPercent(voltageMv);
  // Bit 7 is external power; bits 0-2 are the charge status (0 charging,
  // 1 full, 2 not charging, 3-7 undefined). Bit 5 is the firmware's critical
  // marker, which overrides the level estimated from voltage.
  const status: LogitechBattery["status"] = (flags & 0x80) === 0
    ? "discharging"
    : (flags & 0x07) === 0x01
      ? "full"
      : (flags & 0x07) === 0x00
        ? ((flags & 0x10) !== 0 ? "charging-slow" : "charging")
        : null;
  const level: LogitechBattery["level"] =
    (flags & 0x20) !== 0 ? "critical" : percent >= 90 ? "full" : percent >= 50 ? "good" : percent >= 20 ? "low" : "critical";
  return { percent, level, status, voltageMv };
}

/**
 * `0x1000` batteryStatus `getBatteryLevelStatus` reply:
 * `[dischargeLevel%, nextLevel%, status]`. A zero level means the firmware
 * does not report a percentage; the status codes match unifiedBattery's.
 */
export function decodeLogitechBatteryStatus(params: Uint8Array): LogitechBattery | null {
  if (params.length < 3) return null;
  const raw = params[0] ?? 0;
  const percent = raw > 0 && raw <= 100 ? raw : null;
  const level: LogitechBattery["level"] = percent === null
    ? null
    : percent >= 90 ? "full" : percent >= 50 ? "good" : percent >= 20 ? "low" : "critical";
  return { percent, level, status: BATTERY_STATUSES[params[2] ?? 0xff] ?? null };
}

/**
 * Fn-inversion state at the start of the supplied bytes. Bit 0 is set when
 * the F-row sends its special functions without Fn held.
 */
export function decodeLogitechFnInversion(params: Uint8Array): boolean | null {
  if (params.length < 1) return null;
  return ((params[0] ?? 0) & 0x01) !== 0;
}

/**
 * `0x4521` keyboardDisableKeys bits. Fn 0 returns the capability mask, fn 1
 * the disabled mask and fn 2 replaces it, one byte each (as in Solaar).
 */
export const LOGITECH_DISABLE_KEY = {
  capsLock: 0x01,
  numLock: 0x02,
  scrollLock: 0x04,
  insert: 0x08,
  windows: 0x10,
} as const;

export type LogitechDisableKey = keyof typeof LOGITECH_DISABLE_KEY;

export interface LogitechDisabledKeys {
  /** Keys the firmware can disable. */
  supported: readonly LogitechDisableKey[];
  /** Keys currently disabled. */
  disabled: readonly LogitechDisableKey[];
}

/** Name the set bits of a `0x4521` mask; unknown bits are dropped. */
export function decodeLogitechDisableKeyMask(mask: number): LogitechDisableKey[] {
  return (Object.keys(LOGITECH_DISABLE_KEY) as LogitechDisableKey[]).filter(key => (mask & LOGITECH_DISABLE_KEY[key]) !== 0);
}

export function encodeLogitechDisableKeyMask(keys: readonly LogitechDisableKey[]): number {
  return keys.reduce((mask, key) => {
    const bit = LOGITECH_DISABLE_KEY[key];
    if (bit === undefined) throw new RangeError(`Unknown disable-key name: ${String(key)}.`);
    return mask | bit;
  }, 0);
}

/**
 * `0x6501` gesture2 gesture ids with a user-facing meaning. Names follow
 * Solaar's GestureId table; other ids still decode, without a name.
 */
export const LOGITECH_GESTURE = {
  tap: 1,
  twoFingerTap: 2,
  threeFingerTap: 3,
  doubleTap: 10,
  twoFingerDoubleTap: 11,
  tapAndDrag: 30,
  twoFingerTapAndDrag: 31,
  fnClickSuppression: 34,
  oneFingerScroll: 40,
  twoFingerScroll: 41,
  twoFingerHorizontalScroll: 42,
  twoFingerVerticalScroll: 43,
  naturalScrolling: 45,
  leftEdgeSwipe: 64,
  rightEdgeSwipe: 65,
  bottomEdgeSwipe: 66,
  topEdgeSwipe: 67,
  twoFingerZoom: 80,
  twoFingerZoomStateless: 84,
} as const;

/** `0x6501` parameter id 4: pointer scale factor, 256 = normal speed. */
export const LOGITECH_GESTURE_PARAM_SCALE = 4;
/** The scale factor for normal (100%) pointer speed. */
export const LOGITECH_POINTER_SCALE_NORMAL = 256;
/**
 * Pointer scale-factor bounds: 10% to 200%. A K400 Plus stores any 16-bit
 * value, but on hardware the pointer stops getting faster above `0x1FF`
 * (Solaar's cap) and is still visibly slower below Solaar's `0x2E` (18%).
 */
export const LOGITECH_POINTER_SCALE_MIN = 0x1a;
export const LOGITECH_POINTER_SCALE_MAX = 0x1ff;

export interface LogitechGestureField {
  id: number;
  canEnable: boolean;
  canDivert: boolean;
  showInUi: boolean;
  persistent: boolean;
  defaultEnabled: boolean;
  /** Bit position in the enable bitmap, when the gesture has one. */
  enableIndex: number | null;
}

export interface LogitechGestureParamField {
  id: number;
  /** Value size in bytes. */
  size: number;
  /** Parameter index for fn 6–8. */
  index: number;
}

export interface LogitechGestureLayout {
  gestures: readonly LogitechGestureField[];
  params: readonly LogitechGestureParamField[];
}

/**
 * Decode `0x6501` fn 0 field pairs `[high, low]` in order. `high == 0x01`
 * ends the list; bit 7 marks a gesture, `0x2x`/`0x3x` a parameter, `0x4x` a
 * spec and `0x04` a grouping. Enable and parameter indexes are assigned in
 * field order exactly as Solaar does.
 */
export function decodeLogitechGestureLayout(fields: readonly (readonly [number, number])[]): LogitechGestureLayout {
  const gestures: LogitechGestureField[] = [];
  const params: LogitechGestureParamField[] = [];
  let enableIndex = 0;
  for (const [high, low] of fields) {
    if (high === 0x01) break;
    if (high & 0x80) {
      const canEnable = (high & 0x01) !== 0;
      const defaultEnabled = (high & 0x20) !== 0;
      const indexed = canEnable || defaultEnabled;
      gestures.push({
        id: low,
        canEnable,
        canDivert: (high & 0x02) !== 0,
        showInUi: (high & 0x04) !== 0,
        persistent: (high & 0x10) !== 0,
        defaultEnabled,
        enableIndex: indexed ? enableIndex : null,
      });
      if (indexed) enableIndex += 1;
    } else if ((high & 0xf0) === 0x20 || (high & 0xf0) === 0x30) {
      params.push({ id: low, size: high & 0x0f, index: params.length });
    }
  }
  return { gestures, params };
}

export interface LogitechGestureState {
  id: number;
  enabled: boolean;
  /** Whether the firmware lets the host change it. */
  canEnable: boolean;
  /**
   * The firmware's own "show in settings UI" flag. On a K400 Plus the
   * individual tap gestures are switchable but not flagged, and toggling them
   * has no effect; tap-to-click follows gesture 34 (Fn + left click) instead.
   */
  showInUi: boolean;
  defaultEnabled: boolean;
  /** Whether the firmware keeps the setting across power cycles. */
  persistent: boolean;
}

export interface LogitechTouchpadState {
  gestures: readonly LogitechGestureState[];
  /** Pointer scale factor (256 = normal), when parameter 4 is advertised. */
  pointerSpeed: { value: number; defaultValue: number | null; min: number; max: number } | null;
}

/** HID++ 1.0 receiver register `0xB5` pairing information, sub-address `0x20 + slot - 1`. */
export const LOGITECH_RECEIVER_PAIRING_REGISTER = 0xb5;
/** HID++ 1.0 sub-id for a long register read. */
export const LOGITECH_GET_LONG_REGISTER = 0x83;

export interface LogitechPairingInfo {
  /** Wireless product id (wpid) of the paired device. */
  wirelessProductId: number;
  /** Device kind nibble: 1 keyboard, 2 mouse, 3 numpad, … */
  kind: number;
}

/**
 * Unifying pairing-information reply, starting at the echoed sub-address:
 * `[0x2n, destinationId, reportInterval, wpidHi, wpidLo, ?, ?, kind, …]`.
 * The layout matches what Solaar reads from the same register.
 */
export function decodeLogitechPairingInfo(params: Uint8Array, slot: number): LogitechPairingInfo | null {
  if (params.length < 8 || params[0] !== 0x20 + slot - 1) return null;
  const wirelessProductId = ((params[3] ?? 0) << 8) | (params[4] ?? 0);
  if (wirelessProductId === 0) return null;
  return { wirelessProductId, kind: (params[7] ?? 0) & 0x0f };
}

/** HID++ 1.0 sub-ids for short register access and the receiver's connection notification. */
export const LOGITECH_SET_SHORT_REGISTER = 0x80;
export const LOGITECH_GET_SHORT_REGISTER = 0x81;
export const LOGITECH_CONNECTION_NOTIFICATION = 0x41;
/** Receiver register `0x00`: three bytes of notification flags. */
export const LOGITECH_RECEIVER_NOTIFICATIONS_REGISTER = 0x00;
/** Flag that makes a receiver report link up/down (`0x41`) for its paired devices. */
export const LOGITECH_NOTIFY_WIRELESS = 0x000100;

export interface LogitechConnectionNotification {
  deviceIndex: number;
  /** False while the device is switched off or out of range. */
  linkEstablished: boolean;
  wirelessProductId: number;
}

/**
 * Receiver notification `[slot, 0x41, protocol, flags, wpidLo, wpidHi]`, as a
 * Unifying receiver sends it when a paired device links or drops (flags bit 6
 * set means the link is down). Captured from a K400 Plus being switched off
 * and on: `01 41 04 61 4d 40`, then `01 41 04 a1 4d 40`.
 */
export function decodeLogitechConnectionNotification(data: Uint8Array): LogitechConnectionNotification | null {
  if (data.length < 6 || data[1] !== LOGITECH_CONNECTION_NOTIFICATION) return null;
  const deviceIndex = data[0] ?? 0;
  if (deviceIndex < 1 || deviceIndex > 6) return null;
  return {
    deviceIndex,
    linkEstablished: ((data[3] ?? 0) & 0x40) === 0,
    wirelessProductId: (data[4] ?? 0) | ((data[5] ?? 0) << 8),
  };
}

export interface LogitechWirelessStatus {
  /** 1 = reconnection. */
  status: number;
  /** 1 = the host should apply its settings again. */
  request: number;
  /** 1 = power switch activated. */
  reason: number;
}

/** `0x1D4B` wireless device status event params `[status, request, reason]`. */
export function decodeLogitechWirelessStatus(params: Uint8Array): LogitechWirelessStatus | null {
  if (params.length < 3) return null;
  return { status: params[0] ?? 0, request: params[1] ?? 0, reason: params[2] ?? 0 };
}

/** Extended report-rate bit mask in reply byte 1, bits 0..6. */
export function decodeLogitechReportRates(params: Uint8Array): number[] {
  const mask = params[1] ?? 0;
  const rates = [125, 250, 500, 1000, 2000, 4000, 8000];
  return rates.filter((_, index) => (mask & (1 << index)) !== 0);
}

/** Extended report-rate discriminant (0 = 125 Hz .. 6 = 8000 Hz). */
export function decodeLogitechReportRate(params: Uint8Array): number | null {
  const code = params[0] ?? 0xff;
  return code < 7 ? 125 * 2 ** code : null;
}

/** Inverse of `decodeLogitechReportRate`; `null` for an unrepresentable rate. */
export function encodeLogitechReportRate(hz: number): number | null {
  const code = Math.log2(hz / 125);
  return Number.isInteger(code) && code >= 0 && code <= 6 ? code : null;
}

export interface LogitechBrightnessInfo {
  value: number;
  min: number;
  max: number;
  /** Number of advertised brightness steps, not the size of one step. */
  steps: number;
  illumination: boolean;
  /** Current backlight on/off state when the illumination capability is advertised. */
  illuminationEnabled?: boolean | null;
}

/** G HUB exposes two actuation tag families with this row layout. */
export const LOGITECH_ANALOG_ACTUATION_TAG_ID = 0x0123;
export const LOGITECH_ANALOG_RAPID_TRIGGER_TAG_ID = 0x0124;
export const LOGITECH_ANALOG_KEYS_TAG_ID = 0x1b08;

/** G HUB's 0x8102 function-6 request prefix. */
export function encodeLogitechTagStartRead(profile: number, tagId: number, args: readonly number[] = []): Uint8Array {
  if (!Number.isInteger(profile) || profile < 0 || profile > 255 ||
      !Number.isInteger(tagId) || tagId < 0 || tagId > 65535 ||
      args.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)) {
    throw new RangeError("Invalid Logitech tag read fields.");
  }
  return Uint8Array.from([profile, tagId >> 8, tagId & 0xff, ...args]);
}

/** G HUB's 0x8102 function-9 request prefix. */
export function encodeLogitechTagStartWrite(tagId: number, length: number, args: readonly number[] = []): Uint8Array {
  if (!Number.isInteger(tagId) || tagId < 0 || tagId > 65535 ||
      !Number.isInteger(length) || length < 0 || length > 65535 ||
      args.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)) {
    throw new RangeError("Invalid Logitech tag write fields.");
  }
  return Uint8Array.from([tagId >> 8, tagId & 0xff, length >> 8, length & 0xff, ...args]);
}

/** G HUB's 0x8102 function-10 frame: fragment number plus up to 15 bytes. */
export function encodeLogitechTagWriteFragment(index: number, data: Uint8Array): Uint8Array {
  if (!Number.isInteger(index) || index < 0 || index > 255 || data.length > 15) {
    throw new RangeError("Invalid Logitech tag fragment.");
  }
  const frame = new Uint8Array(16);
  frame[0] = index;
  frame.set(data, 1);
  return frame;
}

export interface LogitechAnalogKeyTagRow {
  controlIndex: number;
  value: number;
}

/** Encode a 0x0123/0x0124/0x1B08 tag body; the session envelope is separate. */
export function encodeLogitechAnalogKeyTagRows(rows: readonly LogitechAnalogKeyTagRow[]): Uint8Array {
  const result = new Uint8Array(rows.length * 3);
  rows.forEach(({ controlIndex, value }, index) => {
    if (!Number.isInteger(controlIndex) || controlIndex < 0 || controlIndex > 255 ||
        !Number.isInteger(value) || value < 0 || value > 65535) {
      throw new RangeError("Analog tag rows require an 8-bit control index and a 16-bit value.");
    }
    result[index * 3] = controlIndex;
    result[index * 3 + 1] = value >> 8;
    result[index * 3 + 2] = value & 0xff;
  });
  return result;
}

export function decodeLogitechAnalogKeyTagRows(bytes: Uint8Array): LogitechAnalogKeyTagRow[] | null {
  if (bytes.length % 3 !== 0) return null;
  const rows: LogitechAnalogKeyTagRow[] = [];
  for (let offset = 0; offset < bytes.length; offset += 3) {
    rows.push({ controlIndex: bytes[offset] ?? 0, value: ((bytes[offset + 1] ?? 0) << 8) | (bytes[offset + 2] ?? 0) });
  }
  return rows;
}

/** Change one raw actuation row while retaining every other decoded row. */
export function patchLogitechAnalogKeyTagRow(bytes: Uint8Array, controlIndex: number, value: number): Uint8Array {
  const rows = decodeLogitechAnalogKeyTagRows(bytes);
  if (!rows) throw new Error("Invalid Logitech analog key tag body.");
  if (!Number.isInteger(controlIndex) || controlIndex < 0 || controlIndex > 255 ||
      !Number.isInteger(value) || value < 0 || value > 65535) {
    throw new RangeError("Analog tag rows require an 8-bit control index and a 16-bit value.");
  }
  if (new Set(rows.map((row) => row.controlIndex)).size !== rows.length) {
    throw new Error("Duplicate Logitech analog key tag rows cannot be edited safely.");
  }
  const row = rows.find((entry) => entry.controlIndex === controlIndex);
  if (row) row.value = value;
  else rows.push({ controlIndex, value });
  return encodeLogitechAnalogKeyTagRows(rows);
}

/** BrightnessControl `getInfo` + `getBrightness` replies. */
export function decodeLogitechBrightnessInfo(params: Uint8Array): Omit<LogitechBrightnessInfo, "value"> | null {
  if (params.length < 7) return null;
  const max = ((params[0] ?? 0) << 8) | (params[1] ?? 0);
  const steps = ((params[6] ?? 0) << 8) | (params[2] ?? 0);
  const capabilities = params[3] ?? 0;
  const min = ((params[4] ?? 0) << 8) | (params[5] ?? 0);
  return { min, max, steps, illumination: (capabilities & 0x04) !== 0 };
}

/** BrightnessControl `getBrightness` reply. */
export function decodeLogitechBrightness(params: Uint8Array): number | null {
  if (params.length < 2) return null;
  return ((params[0] ?? 0) << 8) | (params[1] ?? 0);
}


/** Decode one 0x8081 presence page (14 bytes after the two prefix bytes). */
export function decodeLogitechZonePresence(params: Uint8Array, page: number): number[] {
  const zones: number[] = [];
  for (let byte = 0; byte < 14; byte += 1) {
    const value = params[2 + byte] ?? 0;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((value & (1 << bit)) === 0) continue;
      const zone = page * 112 + byte * 8 + bit;
      if (zone <= 0xff) zones.push(zone);
    }
  }
  return zones;
}

export interface LogitechAnalogState {
  /** Global rapid-trigger switch (0x1B08 function 1/2). */
  rapidTrigger: boolean | null;
  /** Global key-priority / Snap Tap switch (0x1B08 function 4/5). */
  keyPriority: boolean | null;
  /** Raw capabilities reply; its bit layout is not decoded. */
  capabilities: Uint8Array | null;
}


/** HID++ 0x8070 info: one zone count, BE capability masks. */
export function decodeLogitechLegacyLightingInfo(params: Uint8Array): { zoneCount: number; canReadEffect: boolean } | null {
  if (params.length < 5) return null;
  return { zoneCount: params[0]!, canReadEffect: (((params[3]! << 8) | params[4]!) & 1) !== 0 };
}

export interface LogitechLegacyZoneInfo {
  index: number;
  location: number;
  /** Effect ordinals belong to this zone, not the global effect ID. */
  effects: readonly LogitechRgbEffectInfo[];
}

export interface LogitechLegacyLightingInfo {
  zones: readonly LogitechLegacyZoneInfo[];
  /** The feature advertises getZoneEffect (fn 14), allowing RAM read-back. */
  canReadEffect: boolean;
}

/** 0x8070 getZoneInfo (fn 1) response; reject a mismatched zone echo. */
export function decodeLogitechLegacyZoneInfo(params: Uint8Array, zoneIndex: number): { location: number; effectCount: number } | null {
  if (params.length < 5 || params[0] !== zoneIndex) return null;
  return { location: (params[1]! << 8) | params[2]!, effectCount: params[3]! };
}

/** 0x8070 getZoneEffectInfo (fn 2) response. */
export function decodeLogitechLegacyEffectInfo(params: Uint8Array, zoneIndex: number, ordinal: number): LogitechRgbEffectInfo | null {
  if (params.length < 8 || params[0] !== zoneIndex || params[1] !== ordinal) return null;
  return { index: ordinal, id: (params[2]! << 8) | params[3]!, period: (params[6]! << 8) | params[7]! };
}

/** Raw active 0x8070 RAM effect; individual parameter meanings depend on effect ID. */
export interface LogitechLegacyActiveEffect {
  zoneIndex: number;
  effectOrdinal: number;
  effectId: number;
  params: Uint8Array;
}


export interface LogitechRgbEffectInfo {
  index: number;
  id: number;
  period: number;
  capabilities?: number;
}

export interface LogitechRgbZoneInfo {
  index: number;
  location: number;
  effects: readonly LogitechRgbEffectInfo[];
}

export type LogitechRgbMode = "Off" | "Static" | "Cycling" | "Wave" | "Breathing single" | "Ripple";
export type LogitechRgbWaveDirection = 1 | 2 | 3 | 6 | 7 | 8;

export function logitechSupportsWaveDirection(effect: LogitechRgbEffectInfo, direction: LogitechRgbWaveDirection): boolean {
  if (effect.id !== 0x04 && effect.id !== 0x16) return false;
  if (direction === 1) return true;
  const mask = effect.capabilities ?? 0;
  return (mask & 1) !== 0 && (mask & (1 << (direction + 4))) !== 0;
}

const LOGITECH_RGB_EFFECT_IDS: Readonly<Record<number, LogitechRgbMode>> = {
  0x00: "Off",
  0x01: "Static",
  0x03: "Cycling",
  0x04: "Wave",
  0x0a: "Breathing single",
  0x15: "Cycling",
  0x16: "Wave",
  0x17: "Ripple",
};

export function logitechRgbMode(effectId: number): LogitechRgbMode | null {
  return LOGITECH_RGB_EFFECT_IDS[effectId] ?? null;
}

export interface LogitechRgbTimers {
  dimAfterSeconds: number | null;
  offAfterDimSeconds: number | null;
}

export interface LogitechRgbColor { red: number; green: number; blue: number }
export interface LogitechStartupLighting {
  enabled: boolean;
  primary: LogitechRgbColor;
  secondary: LogitechRgbColor;
}

/** G915 X TKL identifiers for wired, LIGHTSPEED and Bluetooth discovery. */
export function isLogitechG915XTkl(productId: number): boolean {
  return productId === 0x40b6 || productId === 0xc357 || productId === 0xb38b;
}

export type LogitechRgbTarget = "active" | "idle";

export interface LogitechLightingState {
  /** Addressable zone ids reported by 0x8081 presence pages. */
  zones: readonly number[];
  /** 0x8071 clusters and their effect ordinals, when the keyboard exposes them. */
  rgbZones: readonly LogitechRgbZoneInfo[];
  /** 0x8070 legacy LED zones, when advertised by the keyboard. */
  legacyZones: readonly LogitechLegacyZoneInfo[];
  /** Whether 0x8070 fn 14 permits verifying the active RAM effect. */
  legacyEffectReadback: boolean;
  /** Device-side inactivity timers. A null value disables that transition. */
  timers?: LogitechRgbTimers | null;
  startup?: LogitechStartupLighting | null;
  idleBrightness?: number | null;
}

export interface LogitechKeyboardState {
  productId: number;
  /** Receiver product id when the keyboard is paired behind one. */
  receiverProductId: number | null;
  unitId: string | null;
  serial: string | null;
  transport: readonly string[];
  modelIds: readonly number[];
  firmware: string | null;
  battery: LogitechBattery | null;
  pollingRateHz: number | null;
  supportedPollingRates: readonly number[];
  brightness: LogitechBrightnessInfo | null;
  analog: LogitechAnalogState | null;
  lighting: LogitechLightingState | null;
  controls: readonly import("./controls.js").LogitechControl[] | null;
  /** Game Mode button state. The firmware does not return the disabled-key bitmap. */
  gameMode?: import("./game-mode.js").LogitechGameModeState | null;
  onboardMemory?: boolean;
  /**
   * Fn inversion (`0x40A0`, `0x40A2`, or `0x40A3`): true when the top row
   * sends its media or special functions without Fn; false when F1–F12
   * work without Fn. Absent or null when the keyboard does not advertise it.
   */
  fnInversion?: boolean | null;
  /** `0x4521` keys the firmware can disable, and which are disabled. */
  disabledKeys?: LogitechDisabledKeys | null;
  /** `0x6501` touchpad gestures and pointer speed. */
  touchpad?: LogitechTouchpadState | null;
  wireless: boolean;
  verified: boolean;
}
