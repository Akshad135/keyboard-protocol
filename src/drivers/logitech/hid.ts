import type { KeyboardStatus } from "../keyboard-types.ts";
import { buildG915XTklGameModeBitmap, GAME_MODE_CONTROL_COUNT, GAME_MODE_CONTROLS_PER_PAGE, hasG915XTklGameModeControls } from "../../logitech/game-mode.js";
import {
  LOGITECH_DIRECT_DEVICE_INDEX,
  LOGITECH_FEATURE,
  LOGITECH_HIDPP_BLUETOOTH_USAGE_PAGE,
  LOGITECH_HIDPP_ERRORS,
  LOGITECH_HIDPP_USAGE_PAGE,
  LOGITECH_KEYBOARD_PRODUCTS,
  LOGITECH_LONG_REPORT_ID,
  LOGITECH_RECEIVER_PRODUCTS,
  LOGITECH_SHORT_REPORT_ID,
  LOGITECH_VENDOR_ID,
  LOGITECH_GET_LONG_REGISTER,
  LOGITECH_GET_SHORT_REGISTER,
  LOGITECH_NOTIFY_WIRELESS,
  LOGITECH_RECEIVER_NOTIFICATIONS_REGISTER,
  LOGITECH_RECEIVER_PAIRING_REGISTER,
  LOGITECH_SET_SHORT_REGISTER,
  decodeLogitechConnectionNotification,
  decodeLogitechWirelessStatus,
  decodeLogitechBattery,
  decodeLogitechBatteryStatus,
  decodeLogitechBatteryVoltage,
  decodeLogitechFnInversion,
  decodeLogitechPairingInfo,
  decodeLogitechDisableKeyMask,
  decodeLogitechGestureLayout,
  encodeLogitechDisableKeyMask,
  LOGITECH_GESTURE_PARAM_SCALE,
  LOGITECH_POINTER_SCALE_MAX,
  LOGITECH_POINTER_SCALE_MIN,
  type LogitechDisableKey,
  type LogitechDisabledKeys,
  type LogitechGestureLayout,
  type LogitechTouchpadState,
  decodeLogitechBrightness,
  decodeLogitechBrightnessInfo,
  decodeLogitechDeviceInformation,
  decodeLogitechFeatureInfo,
  decodeLogitechFirmwareInfo,
  decodeLogitechReportRate,
  decodeLogitechReportRates,
  decodeLogitechZonePresence,
  decodeLogitechLegacyLightingInfo,
  decodeLogitechLegacyZoneInfo,
  decodeLogitechLegacyEffectInfo,
  logitechRgbMode,
  logitechSupportsWaveDirection,
  isLogitechG915XTkl,
  buildLogitechControlRemap,
  decodeLogitechControlInfo,
  decodeLogitechControlReporting,
  logitechRemappableTargets,
  LOGITECH_KEY_FLAG,
  LOGITECH_REPROG_CONTROLS,
  type LogitechControl,
  decodeLogitechResponse,
  encodeLogitechReportRate,
  encodeLogitechRequest,
  type LogitechAnalogState,
  type LogitechBattery,
  type LogitechBrightnessInfo,
  type LogitechDeviceInformation,
  type LogitechGameModeState,
  type LogitechOnboardMemory,
  type LogitechOnboardLightingTarget,
  type LogitechOnboardProfile,
  type LogitechOnboardProfileChanges,
  type LogitechAnimation,
  type LogitechAnimationSlot,
  G915_X_TKL_GAME_MODE_KEYS,
  type LogitechKeyboardState,
  type LogitechLightingState,
  type LogitechLegacyLightingInfo,
  type LogitechLegacyActiveEffect,
  type LogitechRgbMode,
  type LogitechRgbColor,
  type LogitechRgbWaveDirection,
  type LogitechStartupLighting,
  type LogitechRgbTarget,
  type LogitechRgbTimers,
  type LogitechRgbZoneInfo,
  type LogitechResponse,
} from "@openmouse/keyboard-protocol/logitech";

const RESPONSE_TIMEOUT_MS = 900;
/** The K400 Plus sends `0x41` and `0x1D4B` together when switched on. */
const RECONNECT_COALESCE_MS = 2_000;
const RGB_TIMER_DISABLED = 0xffff;
const RGB_SOFTWARE_CLUSTERS = 0x01;
const RGB_EFFECT_VOLATILE = 0x01;
const RGB_EFFECT_POWER_SAVE = 0x04;
const RGB_PROFILE_MANAGEMENT = 0x8101;
const RGB_BOOT_EFFECT = 1;
const RGB_HOST_CONTROL = 3;
const RGB_ACTIVITY_EVENTS = 6;
const RGB_EDIT_PREVIEW_MS = 5000;
const UNIFYING_RECEIVERS = new Set([0xc52b, 0xc532]);

function rgbChannels(color: LogitechRgbColor): number[] {
  const values = [color.red, color.green, color.blue];
  if (values.some(value => !Number.isInteger(value) || value < 0 || value > 255)) {
    throw new RangeError("RGB channels must be whole numbers from 0 to 255.");
  }
  return values;
}

function rgbEffectParameters(id: number, color: LogitechRgbColor, period: number, intensity: number, direction = 1): number[] {
  const values = new Array<number>(10).fill(0);
  if (id === 1 || id === 0x0a || id === 0x17) values.splice(0, 3, ...rgbChannels(color));
  if (id === 1) {
    values.splice(0, 3, ...values.slice(0, 3).map(channel => Math.round(channel * intensity / 100)));
    values[3] = 2;
  }
  if (id === 0x0a) {
    values[3] = period >> 8;
    values[4] = period & 255;
    values[6] = intensity;
  }
  if (id === 3) {
    values[5] = period >> 8;
    values[6] = period & 255;
    values[7] = intensity;
  }
  if (id === 4) {
    values[6] = period & 255;
    values[7] = direction;
    values[8] = intensity;
    values[9] = period >> 8;
  }
  if (id === 0x15 || id === 0x16) {
    values[1] = 255;
    values[6] = period >> 8;
    values[7] = period & 255;
    values[8] = intensity;
    if (id === 0x16) values[9] = direction;
  }
  if (id === 0x17) {
    values[3] = 255;
    values[6] = period >> 8;
    values[7] = period & 255;
  }
  return values;
}

interface PendingRequest {
  reportId: number;
  featureIndex: number;
  functionId: number;
  softwareId: number;
  resolve: (response: LogitechResponse) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface RgbHostSession {
  index: number;
  profileIndex: number;
  previousControl: number;
  previousEvents: number;
  previousOnboard: boolean;
  releasePending: boolean;
  timers: LogitechRgbTimers;
  dimmed: boolean;
  replayPending: boolean;
  idleSince: number | null;
  idleBrightness: number | null;
  offTimer: ReturnType<typeof setTimeout> | null;
  previewTimer: ReturnType<typeof setTimeout> | null;
  idleDuringPreview: boolean;
  activeEffects: Map<number, number[]>;
  idleEffects: Map<number, number[]>;
  keyColors: Map<number, LogitechRgbColor>;
  keyBaseline: number[] | null;
  keyIndex: number | null;
}

/** A receiver endpoint resolved by a shared HID++ transport. */
export interface LogitechKeyboardReceiverEndpoint {
  slot: number;
  productId: number;
  longReports: boolean;
  /** Optional idempotent logical-slot lifecycle. The physical receiver is caller-owned. */
  open?(): Promise<void>;
  close?(): Promise<void>;
  request(reportId: number, body: Uint8Array<ArrayBuffer>, timeoutMs: number): Promise<Uint8Array>;
}

export class LogitechKeyboardHidClient {
  readonly device: HIDDevice;
  private queue: Promise<unknown> = Promise.resolve();
  private listening = false;
  private pending: PendingRequest | null = null;
  private deviceIndex = LOGITECH_DIRECT_DEVICE_INDEX;
  private readonly featureIndexes = new Map<number, number>();
  private gameModeKeys: Pick<LogitechGameModeState, "controls" | "layoutCode"> | null = null;
  private gestureLayout: LogitechGestureLayout | null = null;
  private longReports = false;
  private keyboardProductId: number | null = null;
  private receiver = false;
  private indexResolved = false;
  private session = 0;
  /** Set by `watchLink` while the receiver reports the keyboard's link as down. */
  private linkDown = false;
  private rgbHost: RgbHostSession | null = null;

  constructor(device: HIDDevice, private readonly endpoint?: LogitechKeyboardReceiverEndpoint) {
    this.device = device;
  }

  /** Logitech vendor id, a catalogued keyboard or receiver product, and a HID++ collection. */
  static isSupported(device: HIDDevice): boolean {
    if (device.vendorId !== LOGITECH_VENDOR_ID) return false;
    if (!LOGITECH_KEYBOARD_PRODUCTS.has(device.productId) && !LOGITECH_RECEIVER_PRODUCTS.has(device.productId)) return false;
    return LogitechKeyboardHidClient.hasHidppCollection(device.collections);
  }

  private static hasHidppCollection(collections: readonly HIDCollectionInfo[]): boolean {
    for (const collection of collections) {
      if (collection.usagePage === LOGITECH_HIDPP_BLUETOOTH_USAGE_PAGE) return true;
      if (collection.usagePage === LOGITECH_HIDPP_USAGE_PAGE && (collection.usage === 1 || collection.usage === 2)) return true;
      if (LogitechKeyboardHidClient.hasHidppCollection(collection.children)) return true;
    }
    return false;
  }

  private readonly onInputReport = (event: HIDInputReportEvent): void => {
    if (event.reportId !== LOGITECH_SHORT_REPORT_ID && event.reportId !== LOGITECH_LONG_REPORT_ID) return;
    const data = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);
    const response = decodeLogitechResponse(event.reportId, data);
    if (!response) return;
    if (response.deviceIndex !== this.deviceIndex) return;
    if (response.softwareId === 0 && response.functionId === 1 && response.featureIndex === this.rgbHost?.index) {
      const activity = response.params[0];
      if (activity === 0 || activity === 1) this.onRgbActivity(activity === 1);
      return;
    }
    const pending = this.pending;
    if (!pending) return;
    if (this.receiver && response.featureIndex === 0x8f && data[2] === pending.featureIndex
      && data[3] === ((pending.functionId << 4) | pending.softwareId)) {
      this.pending = null;
      clearTimeout(pending.timer);
      pending.reject(new Error(`The Logitech receiver rejected that request (HID++ 1.0 error 0x${data[4]!.toString(16)}).`));
      return;
    }
    const isError = response.featureIndex === 0xff;
    if (isError) {
      if (response.requestFeatureIndex !== pending.featureIndex) return;
      if (response.requestFunctionByte !== ((pending.functionId << 4) | pending.softwareId)) return;
    } else {
      if (response.featureIndex !== pending.featureIndex || response.functionId !== pending.functionId) return;
      if (response.softwareId !== pending.softwareId) return;
    }
    this.pending = null;
    clearTimeout(pending.timer);
    pending.resolve(response);
  };

  async open(): Promise<void> {
    if (this.endpoint) {
      if (this.endpoint.open) await this.endpoint.open();
      else if (!this.device.opened) throw new Error("Logitech keyboard disconnected.");
      this.deviceIndex = this.endpoint.slot;
      this.keyboardProductId = this.endpoint.productId;
      this.receiver = true;
      this.longReports = this.endpoint.longReports;
      this.listen();
      return;
    }
    if (!LogitechKeyboardHidClient.isSupported(this.device)) throw new Error("Not a supported Logitech HID++ keyboard.");
    if (!this.device.opened) await this.device.open();
    this.listen();
    this.longReports = LogitechKeyboardHidClient.hasLongCollection(this.device.collections)
      || LogitechKeyboardHidClient.hasCollectionPage(this.device.collections, LOGITECH_HIDPP_BLUETOOTH_USAGE_PAGE);
    if (!this.indexResolved) {
      this.receiver = LOGITECH_RECEIVER_PRODUCTS.has(this.device.productId);
      if (this.receiver) await this.resolveReceiverKeyboard();
      else {
        this.keyboardProductId = this.device.productId;
        this.indexResolved = true;
      }
    }
  }

  private listen(): void {
    if (!this.listening) {
      this.device.addEventListener("inputreport", this.onInputReport);
      this.listening = true;
    }
  }

  private static hasLongCollection(collections: readonly HIDCollectionInfo[]): boolean {
    for (const collection of collections) {
      if (collection.usagePage === LOGITECH_HIDPP_USAGE_PAGE && collection.usage === 2) return true;
      if (LogitechKeyboardHidClient.hasLongCollection(collection.children)) return true;
    }
    return false;
  }

  private static hasCollectionPage(collections: readonly HIDCollectionInfo[], page: number): boolean {
    for (const collection of collections) {
      if (collection.usagePage === page) return true;
      if (LogitechKeyboardHidClient.hasCollectionPage(collection.children, page)) return true;
    }
    return false;
  }

  /**
   * Fail early only when the collection explicitly declares output reports and
   * the needed id is absent. Empty or missing declarations stay permissive:
   * Chrome validates report ids itself and most fixtures carry no descriptors.
   */
  private assertReportIdSupported(reportId: number): void {
    const declared: number[] = [];
    const visit = (collections: readonly HIDCollectionInfo[]): void => {
      for (const collection of collections) {
        declared.push(...collection.outputReports.map((report) => report.reportId));
        visit(collection.children);
      }
    };
    visit(this.device.collections);
    if (declared.length > 0 && !declared.includes(reportId)) {
      throw new Error(`The Logitech keyboard does not advertise output report 0x${reportId.toString(16)}.`);
    }
  }

  async close(): Promise<void> {
    this.session += 1;
    this.linkDown = false;
    this.gameModeKeys = null;
    this.gestureLayout = null;
    const pending = this.pending;
    this.pending = null;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error("Logitech keyboard disconnected."));
    }
    if (this.rgbHost) await this.serialized(() => this.releaseRgbHost()).catch(() => undefined);
    // After the lighting release, which still needs the resolved indexes.
    if (this.endpoint) this.featureIndexes.clear();
    if (this.listening) this.device.removeEventListener("inputreport", this.onInputReport);
    this.listening = false;
    if (this.endpoint) await this.endpoint.close?.();
    else if (this.device.opened) await this.device.close();
  }

  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    const session = this.session;
    const next = this.queue.then(() => {
      if (session !== this.session) throw new Error("Logitech keyboard disconnected.");
      return operation();
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async rawRequest(
    featureIndex: number,
    functionId: number,
    params: readonly number[],
    timeoutMs = RESPONSE_TIMEOUT_MS,
    long = this.longReports,
  ): Promise<Uint8Array> {
    const { reportId, data } = encodeLogitechRequest(this.deviceIndex, featureIndex, functionId, params, long);
    if (this.linkDown) throw new Error("The Logitech keyboard is switched off or out of range.");
    if (this.endpoint) {
      const session = this.session;
      const reply = await this.endpoint.request(reportId, data, timeoutMs);
      if (session !== this.session) throw new Error("Logitech keyboard disconnected.");
      return this.responseParams(decodeLogitechResponse(reportId, reply));
    }
    this.assertReportIdSupported(reportId);
    const response = await new Promise<LogitechResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending?.timer === timer) this.pending = null;
        const error = new Error(`The Logitech keyboard did not answer feature 0x${featureIndex.toString(16)} function 0x${functionId.toString(16)}.`);
        error.name = "TimeoutError";
        reject(error);
      }, timeoutMs);
      this.pending = { reportId, featureIndex, functionId, softwareId: (data[2] ?? 0) & 0x0f, resolve, reject, timer };
      void this.device.sendReport(reportId, data).catch((error: unknown) => {
        if (this.pending?.timer === timer) this.pending = null;
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      });
    });
    return this.responseParams(response);
  }

  private responseParams(response: LogitechResponse | null): Uint8Array {
    if (!response) throw new Error("The Logitech keyboard returned an unreadable response.");
    if (response.errorCode !== null) {
      const reason = LOGITECH_HIDPP_ERRORS[response.errorCode] ?? `HID++ error 0x${response.errorCode.toString(16)}`;
      throw new Error(`The Logitech keyboard rejected that request (${reason}).`);
    }
    return response.params;
  }

  private request(featureIndex: number, functionId: number, params: readonly number[]): Promise<Uint8Array> {
    return this.requestMode(featureIndex, functionId, params);
  }

  private async requestMode(featureIndex: number, functionId: number, params: readonly number[], long?: boolean): Promise<Uint8Array> {
    const session = this.session;
    await this.open();
    if (session !== this.session) throw new Error("Logitech keyboard disconnected.");
    return this.rawRequest(featureIndex, functionId, params, RESPONSE_TIMEOUT_MS, long);
  }

  /**
   * Find the keyboard's HID++ device index on a receiver. Each pairing slot is
   * asked for its device-information block; the first slot whose model ids name
   * a catalogued keyboard wins. A receiver that reports nothing supported is an
   * error rather than a client that silently invents a keyboard.
   */
  private async resolveReceiverKeyboard(): Promise<void> {
    // A LIGHTSPEED slot can answer after waking its paired keyboard.
    const lightspeed = this.device.productId === 0xc547;
    const timeout = lightspeed ? RESPONSE_TIMEOUT_MS : 350;
    const identity = async (feature: number, params: readonly number[]) => {
      const read = () => this.rawRequest(feature, 0, params, timeout);
      return read().catch(error => {
        if (lightspeed && error instanceof Error && error.name === "TimeoutError") return read();
        throw error;
      });
    };
    for (const candidate of [0x01, 0x02, 0x03, 0x04, 0x05, 0x06, LOGITECH_DIRECT_DEVICE_INDEX]) {
      this.deviceIndex = candidate;
      try {
        const rootParams = await identity(0, [LOGITECH_FEATURE.deviceInformation >> 8, LOGITECH_FEATURE.deviceInformation & 0xff, 0x00]);
        const root = decodeLogitechFeatureInfo(rootParams);
        if (!root) continue;
        const deviceParams = await identity(root.index, [0x00, 0x00, 0x00]);
        const info = decodeLogitechDeviceInformation(deviceParams);
        // This G915 advertises its Bluetooth ID first even on LIGHTSPEED.
        const productId = lightspeed && info?.modelIds.includes(0x40b6)
          ? 0x40b6 : info?.modelIds.find((id) => LOGITECH_KEYBOARD_PRODUCTS.has(id));
        if (productId === undefined) continue;
        this.keyboardProductId = productId;
        this.featureIndexes.set(LOGITECH_FEATURE.deviceInformation, root.index);
        this.indexResolved = true;
        return;
      } catch {
        // Empty slot or a device that does not answer HID++.
      }
    }
    if (UNIFYING_RECEIVERS.has(this.device.productId) && await this.resolveUnifyingPairing()) return;
    this.deviceIndex = LOGITECH_DIRECT_DEVICE_INDEX;
    throw new Error("The Logitech receiver has no supported keyboard paired.");
  }

  /**
   * Older Unifying keyboards (K400 family) may not implement `0x0003`
   * deviceInformation, so their slot cannot be named from HID++ 2.0 alone.
   * The receiver's own HID++ 1.0 pairing register still reports each slot's
   * wireless product id and device kind, as Solaar reads it.
   */
  private async resolveUnifyingPairing(): Promise<boolean> {
    for (let slot = 1; slot <= 6; slot += 1) {
      this.deviceIndex = LOGITECH_DIRECT_DEVICE_INDEX;
      try {
        // `(0x0B << 4) | software id 5` is the register address byte 0xB5.
        const params = await this.rawRequest(
          LOGITECH_GET_LONG_REGISTER, LOGITECH_RECEIVER_PAIRING_REGISTER >> 4, [0x20 + slot - 1, 0x00, 0x00], 350, false,
        );
        const pairing = decodeLogitechPairingInfo(params, slot);
        // The wpid alone names the model; the kind nibble is not needed to match.
        if (!pairing || !LOGITECH_KEYBOARD_PRODUCTS.has(pairing.wirelessProductId)) continue;
        this.deviceIndex = slot;
        this.keyboardProductId = pairing.wirelessProductId;
        this.indexResolved = true;
        return true;
      } catch {
        // Empty pairing slot: the receiver answers with a HID++ 1.0 error.
      }
    }
    return false;
  }

  private async getFeature(featureId: number): Promise<number> {
    const cached = this.featureIndexes.get(featureId);
    if (cached !== undefined) return cached;
    if (featureId === LOGITECH_FEATURE.root) return 0;
    const params = await this.request(0, 0x00, [featureId >> 8, featureId & 0xff, 0x00]);
    const info = decodeLogitechFeatureInfo(params);
    const index = info?.index ?? 0;
    this.featureIndexes.set(featureId, index);
    return index;
  }

  private async readDeviceInformation(): Promise<{ device: LogitechDeviceInformation; firmware: string | null; serial: string | null }> {
    const readInfo = async () => {
      const index = await this.getFeature(LOGITECH_FEATURE.deviceInformation);
      const params = index ? await this.request(index, 0x00, [0x00, 0x00, 0x00]) : null;
      return { index, params };
    };
    const { index, params } = await readInfo().catch(error => {
      // The radio link can still be coming up during either mandatory read.
      // Retry only while reading this identity through a receiver, shared or
      // direct: a dozing Unifying keyboard (K400 Plus) misses the first read.
      if (!(this.endpoint || this.receiver) || !(error instanceof Error) || error.name !== "TimeoutError") throw error;
      return readInfo();
    });
    if (!params) return { device: { entityCount: 0, unitId: "", transport: [], modelIds: [], extendedModelId: 0, serialNumber: false }, firmware: null, serial: null };
    const info = decodeLogitechDeviceInformation(params);
    if (!info) throw new Error("The Logitech keyboard returned an unreadable device-information block.");
    const firmware = await this.request(index, 0x01, [0x00, 0x00, 0x00])
      .then((params) => decodeLogitechFirmwareInfo(params)?.version ?? null)
      .catch(() => null);
    const serial = info.serialNumber
      ? await this.request(index, 0x02, [0x00, 0x00, 0x00])
        .then((params) => {
          const end = params.indexOf(0);
          const text = new TextDecoder().decode(end < 0 ? params : params.slice(0, end)).trim();
          return text.length ? text : null;
        })
        .catch(() => null)
      : null;
    return { device: info, firmware, serial };
  }

  private async readBattery(): Promise<LogitechBattery | null> {
    const index = await this.getFeature(LOGITECH_FEATURE.unifiedBattery);
    if (index) {
      const capabilities = await this.request(index, 0x00, [0x00, 0x00, 0x00]);
      const info = await this.request(index, 0x01, [0x00, 0x00, 0x00]);
      return decodeLogitechBattery(info, ((capabilities[1] ?? 0) & 0x02) !== 0);
    }
    // Older boards (G915 and siblings) expose only the voltage feature.
    const voltageIndex = await this.getFeature(LOGITECH_FEATURE.batteryVoltage);
    if (voltageIndex) return decodeLogitechBatteryVoltage(await this.request(voltageIndex, 0x00, [0x00, 0x00, 0x00]));
    // Office keyboards such as the K400 and MX Keys report the original batteryStatus.
    const statusIndex = await this.getFeature(LOGITECH_FEATURE.batteryStatus);
    if (!statusIndex) return null;
    return decodeLogitechBatteryStatus(await this.request(statusIndex, 0x00, [0x00, 0x00, 0x00]));
  }

  private async fnInversionFeature(): Promise<{ index: number; multiHost: boolean }> {
    const index = (await this.getFeature(LOGITECH_FEATURE.fnInversion))
      || (await this.getFeature(LOGITECH_FEATURE.newFnInversion));
    if (index) return { index, multiHost: false };
    return { index: await this.getFeature(LOGITECH_FEATURE.multiHostFnInversion), multiHost: true };
  }

  private async readFnInversion(): Promise<boolean | null> {
    const { index, multiHost } = await this.fnInversionFeature();
    if (!index) return null;
    // 0x40A3 addresses the current Easy-Switch host with 0xFF and returns
    // the host index before the inversion state.
    const params = await this.request(index, 0x00, [multiHost ? 0xff : 0x00, 0x00, 0x00]);
    return decodeLogitechFnInversion(multiHost ? params.subarray(1) : params);
  }

  private async readDisabledKeys(): Promise<LogitechDisabledKeys | null> {
    const index = await this.getFeature(LOGITECH_FEATURE.disableKeys);
    if (!index) return null;
    const [capabilities = 0] = await this.request(index, 0x00, [0x00, 0x00, 0x00]);
    const [disabled = 0] = await this.request(index, 0x01, [0x00, 0x00, 0x00]);
    return { supported: decodeLogitechDisableKeyMask(capabilities), disabled: decodeLogitechDisableKeyMask(disabled & capabilities) };
  }

  /** Replace the set of disabled keys (`0x4521` fn 2) and confirm it with a read-back. */
  setDisabledKeys(keys: readonly LogitechDisableKey[]): Promise<LogitechDisabledKeys> {
    return this.serialized(async () => {
      await this.open();
      const current = await this.readDisabledKeys();
      if (!current) throw new Error("This Logitech keyboard does not expose a disable-keys feature.");
      const unsupported = keys.filter(key => !current.supported.includes(key));
      if (unsupported.length) throw new RangeError(`This keyboard cannot disable: ${unsupported.join(", ")}.`);
      const mask = encodeLogitechDisableKeyMask(keys);
      await this.request(await this.getFeature(LOGITECH_FEATURE.disableKeys), 0x02, [mask, 0x00, 0x00]);
      const confirmed = await this.readDisabledKeys();
      if (!confirmed || encodeLogitechDisableKeyMask(confirmed.disabled) !== mask) {
        throw new Error("The Logitech keyboard did not confirm the disabled keys.");
      }
      return confirmed;
    });
  }

  /** Enumerate `0x6501` fields eight at a time until the end marker. */
  private async readGestureLayout(index: number): Promise<LogitechGestureLayout> {
    if (this.gestureLayout) return this.gestureLayout;
    const fields: (readonly [number, number])[] = [];
    // A generous bound: real devices list a few dozen fields.
    for (let start = 0; start < 256; start += 8) {
      const page = await this.requestMode(index, 0x00, [start >> 8, start & 0xff], true);
      let ended = false;
      for (let offset = 0; offset < 8; offset += 1) {
        const high = page[offset * 2] ?? 0x01;
        const low = page[offset * 2 + 1] ?? 0x00;
        fields.push([high, low]);
        if (high === 0x01) {
          ended = true;
          break;
        }
      }
      if (ended) break;
    }
    this.gestureLayout = decodeLogitechGestureLayout(fields);
    return this.gestureLayout;
  }

  /** Read one enable-bitmap byte (`0x6501` fn 1 `[offset, count, mask]`). */
  private async readGestureEnableByte(index: number, offset: number): Promise<number> {
    const [value = 0] = await this.request(index, 0x01, [offset, 0x01, 0xff]);
    return value;
  }

  private async readGestureParam(index: number, paramIndex: number, size: number, functionId: 0x06 | 0x07): Promise<number> {
    const params = await this.requestMode(index, functionId, [paramIndex, 0xff], true);
    let value = 0;
    for (let byte = 0; byte < size; byte += 1) value = (value << 8) | (params[byte] ?? 0);
    return value;
  }

  private async readTouchpad(): Promise<LogitechTouchpadState | null> {
    const index = await this.getFeature(LOGITECH_FEATURE.gesture2);
    if (!index) return null;
    const layout = await this.readGestureLayout(index);
    const bytes = new Map<number, number>();
    const gestures = [];
    for (const gesture of layout.gestures) {
      // Only gestures the host may switch; fixed ones are not settings.
      if (gesture.enableIndex === null || !gesture.canEnable) continue;
      const offset = gesture.enableIndex >> 3;
      if (!bytes.has(offset)) bytes.set(offset, await this.readGestureEnableByte(index, offset));
      gestures.push({
        id: gesture.id,
        enabled: ((bytes.get(offset) ?? 0) & (1 << (gesture.enableIndex & 7))) !== 0,
        canEnable: gesture.canEnable,
        showInUi: gesture.showInUi,
        defaultEnabled: gesture.defaultEnabled,
        persistent: gesture.persistent,
      });
    }
    const scale = layout.params.find(param => param.id === LOGITECH_GESTURE_PARAM_SCALE);
    const pointerSpeed = scale
      ? {
        value: await this.readGestureParam(index, scale.index, scale.size, 0x07),
        defaultValue: await this.readGestureParam(index, scale.index, scale.size, 0x06).catch(() => null),
        min: LOGITECH_POINTER_SCALE_MIN,
        max: LOGITECH_POINTER_SCALE_MAX,
      }
      : null;
    return { gestures, pointerSpeed };
  }

  /** Enable or disable one touchpad gesture (`0x6501` fn 2), verified by a read-back. */
  setGesture(id: number, enabled: boolean): Promise<boolean> {
    return this.serialized(async () => {
      await this.open();
      const index = await this.getFeature(LOGITECH_FEATURE.gesture2);
      if (!index) throw new Error("This Logitech keyboard does not expose touchpad gestures.");
      const gesture = (await this.readGestureLayout(index)).gestures.find(entry => entry.id === id);
      if (!gesture || !gesture.canEnable || gesture.enableIndex === null) {
        throw new RangeError(`This keyboard does not let gesture ${id} be switched.`);
      }
      const offset = gesture.enableIndex >> 3;
      const mask = 1 << (gesture.enableIndex & 7);
      // `[offset, count, mask, value]` is four bytes, so it needs a long report.
      await this.requestMode(index, 0x02, [offset, 0x01, mask, enabled ? mask : 0x00], true);
      const confirmed = ((await this.readGestureEnableByte(index, offset)) & mask) !== 0;
      if (confirmed !== enabled) throw new Error("The Logitech keyboard did not confirm the gesture change.");
      return confirmed;
    });
  }

  /** Set the touchpad pointer scale factor (`0x6501` fn 8), verified by a read-back. */
  setPointerSpeed(value: number): Promise<number> {
    return this.serialized(async () => {
      await this.open();
      if (!Number.isInteger(value) || value < LOGITECH_POINTER_SCALE_MIN || value > LOGITECH_POINTER_SCALE_MAX) {
        throw new RangeError(`Pointer speed must be a whole number from ${LOGITECH_POINTER_SCALE_MIN} to ${LOGITECH_POINTER_SCALE_MAX}.`);
      }
      const index = await this.getFeature(LOGITECH_FEATURE.gesture2);
      const scale = index ? (await this.readGestureLayout(index)).params.find(param => param.id === LOGITECH_GESTURE_PARAM_SCALE) : undefined;
      if (!index || !scale) throw new Error("This Logitech keyboard does not expose a pointer-speed setting.");
      const bytes: number[] = [];
      for (let byte = scale.size - 1; byte >= 0; byte -= 1) bytes.push((value >> (byte * 8)) & 0xff);
      await this.requestMode(index, 0x08, [scale.index, ...bytes, 0xff], true);
      const confirmed = await this.readGestureParam(index, scale.index, scale.size, 0x07);
      if (confirmed !== value) throw new Error("The Logitech keyboard did not confirm the pointer-speed change.");
      return confirmed;
    });
  }

  /**
   * Make the media keys the default (`true`) or F1–F12 (`false`). Writes
   * `setFnInversion` and confirms the change with a read-back.
   */
  setFnInversion(inverted: boolean): Promise<boolean> {
    return this.serialized(async () => {
      await this.open();
      const { index, multiHost } = await this.fnInversionFeature();
      if (!index) throw new Error("This Logitech keyboard does not expose an Fn-inversion feature.");
      const state = inverted ? 0x01 : 0x00;
      await this.request(index, 0x01, multiHost ? [0xff, state, 0x00] : [state, 0x00, 0x00]);
      const confirmed = await this.readFnInversion();
      if (confirmed !== inverted) throw new Error("The Logitech keyboard did not confirm the Fn-inversion change.");
      return confirmed;
    });
  }

  private async readPollingRate(): Promise<{ hz: number | null; supported: number[] }> {
    const index = await this.getFeature(LOGITECH_FEATURE.extendedReportRate);
    if (!index) return { hz: null, supported: [] };
    const supported = decodeLogitechReportRates(await this.request(index, 0x01, [0x00, 0x00, 0x00]));
    const hz = decodeLogitechReportRate(await this.request(index, 0x02, [0x00, 0x00, 0x00]));
    return { hz, supported };
  }

  async setPollingRate(hz: number): Promise<number> {
    return this.serialized(async () => {
      const index = await this.getFeature(LOGITECH_FEATURE.extendedReportRate);
      if (!index) throw new Error("This Logitech keyboard does not expose a report-rate feature.");
      const { supported } = await this.readPollingRate();
      if (!supported.includes(hz)) throw new RangeError(`This keyboard does not advertise ${hz} Hz.`);
      const code = encodeLogitechReportRate(hz);
      if (code === null) throw new RangeError(`HID++ cannot express ${hz} Hz.`);
      await this.request(index, 0x03, [code, 0x00, 0x00]);
      const confirmed = await this.readPollingRate();
      if (confirmed.hz !== hz) throw new Error("The Logitech keyboard did not confirm the report-rate change.");
      return confirmed.hz;
    });
  }

  /**
   * Follow the keyboard's wireless link, as the shared-receiver driver does for
   * LIGHTSPEED mice: `listener(false)` when the keyboard is switched off or
   * leaves range, `listener(true)` when it comes back. A host can then show the
   * keyboard as not connected and, on its return, apply settings it forgot
   * (the K400 Plus keeps only gesture 34 across a power cycle) and read its
   * status again. While the link is down, requests fail at once instead of
   * waiting for a timeout.
   *
   * Two signals are watched, as either may arrive alone: through a Unifying
   * receiver, the connection notification `0x41` (link up and down), and the
   * keyboard's own `0x1D4B` reconnection event. Watching turns on the
   * receiver's wireless notifications when they are off, as Solaar does; the
   * flag lives in the receiver's RAM until it is unplugged. Link-up signals
   * closer than two seconds apart are one reconnection.
   */
  watchLink(listener: (online: boolean) => void): () => void {
    let lastUp = -Infinity;
    let online: boolean | null = null;
    let statusIndex = 0;
    const report = (up: boolean): void => {
      const now = Date.now();
      if (up) {
        const wasDown = online === false;
        online = true;
        this.linkDown = false;
        if (!wasDown && now - lastUp < RECONNECT_COALESCE_MS) return;
        lastUp = now;
        listener(true);
      } else {
        if (online === false) return;
        online = false;
        this.linkDown = true;
        listener(false);
      }
    };
    const onReport = (event: HIDInputReportEvent): void => {
      if (event.reportId !== LOGITECH_SHORT_REPORT_ID && event.reportId !== LOGITECH_LONG_REPORT_ID) return;
      if (!this.indexResolved && !this.endpoint) return;
      const data = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);
      if (this.receiver) {
        const link = decodeLogitechConnectionNotification(data);
        if (link) {
          if (link.deviceIndex === this.deviceIndex) report(link.linkEstablished);
          return;
        }
      }
      const response = decodeLogitechResponse(event.reportId, data);
      if (!statusIndex || !response || response.errorCode !== null || response.deviceIndex !== this.deviceIndex
        || response.featureIndex !== statusIndex || response.functionId !== 0 || response.softwareId !== 0) return;
      if (decodeLogitechWirelessStatus(response.params)?.status === 1) report(true);
    };
    this.device.addEventListener("inputreport", onReport);
    void this.serialized(async () => {
      await this.open();
      statusIndex = await this.getFeature(LOGITECH_FEATURE.wirelessDeviceStatus).catch(() => 0);
      if (this.receiver && !this.endpoint && UNIFYING_RECEIVERS.has(this.device.productId)) {
        await this.enableWirelessNotifications().catch(() => undefined);
      }
    }).catch(() => undefined);
    return () => {
      this.device.removeEventListener("inputreport", onReport);
      this.linkDown = false;
    };
  }

  /** Set the wireless bit in the receiver's notification register, keeping the other flags. */
  private async enableWirelessNotifications(): Promise<void> {
    const current = await this.receiverShortRegister(LOGITECH_GET_SHORT_REGISTER, [0x00, 0x00, 0x00]);
    const flags = ((current[0] ?? 0) << 16) | ((current[1] ?? 0) << 8) | (current[2] ?? 0);
    if (flags & LOGITECH_NOTIFY_WIRELESS) return;
    const next = flags | LOGITECH_NOTIFY_WIRELESS;
    await this.receiverShortRegister(LOGITECH_SET_SHORT_REGISTER, [next >> 16 & 0xff, next >> 8 & 0xff, next & 0xff]);
  }

  /**
   * HID++ 1.0 short register access on the receiver itself. Register `0x00`
   * cannot go through `rawRequest`, whose function byte always carries the
   * software id, so the reply is matched on `[0xFF, subId, 0x00]` directly.
   */
  private receiverShortRegister(subId: number, params: readonly number[]): Promise<Uint8Array> {
    const address = LOGITECH_RECEIVER_NOTIFICATIONS_REGISTER;
    return new Promise((resolve, reject) => {
      const done = (): void => {
        clearTimeout(timer);
        this.device.removeEventListener("inputreport", onReport);
      };
      const onReport = (event: HIDInputReportEvent): void => {
        const data = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);
        if (data[0] !== LOGITECH_DIRECT_DEVICE_INDEX) return;
        if (data[1] === subId && data[2] === address) {
          done();
          resolve(data.slice(3, 6));
        } else if (data[1] === 0x8f && data[2] === subId && data[3] === address) {
          done();
          reject(new Error(`The Logitech receiver rejected register 0x${address.toString(16)} (HID++ 1.0 error 0x${(data[4] ?? 0).toString(16)}).`));
        }
      };
      const timer = setTimeout(() => {
        done();
        const error = new Error("The Logitech receiver did not answer its notification register.");
        error.name = "TimeoutError";
        reject(error);
      }, 350);
      this.device.addEventListener("inputreport", onReport);
      const body = new Uint8Array([LOGITECH_DIRECT_DEVICE_INDEX, subId, address, ...params]);
      this.device.sendReport(LOGITECH_SHORT_REPORT_ID, body).catch((error: unknown) => {
        done();
        reject(error instanceof Error ? error : new Error(String(error)));
      });
    });
  }

  /** Report physical brightness changes using the feature index resolved for this keyboard. */
  watchBrightness(listener: (value: number) => void): () => void {
    const onReport = (event: HIDInputReportEvent): void => {
      const data = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);
      const response = decodeLogitechResponse(event.reportId, data);
      const index = this.featureIndexes.get(LOGITECH_FEATURE.brightnessControl);
      if (!index || !response || response.errorCode !== null || response.deviceIndex !== this.deviceIndex
        || response.featureIndex !== index || response.functionId !== 0 || response.softwareId !== 0) return;
      const brightness = decodeLogitechBrightness(response.params);
      if (brightness !== null) listener(brightness);
    };
    this.device.addEventListener("inputreport", onReport);
    return () => this.device.removeEventListener("inputreport", onReport);
  }

  private async readBrightness(): Promise<LogitechBrightnessInfo | null> {
    const index = await this.getFeature(LOGITECH_FEATURE.brightnessControl);
    if (!index) return null;
    const info = decodeLogitechBrightnessInfo(await this.request(index, 0x00, [0x00, 0x00, 0x00]));
    const value = decodeLogitechBrightness(await this.request(index, 0x01, [0x00, 0x00, 0x00]));
    if (!info || value === null) return null;
    const illuminationEnabled = info.illumination
      ? await this.request(index, 0x03, [0x00, 0x00, 0x00])
        .then((params) => ((params[0] ?? 0) & 1) !== 0)
        .catch(() => null)
      : null;
    return { value, ...info, illuminationEnabled };
  }

  /** Toggle the backlight without changing its stored brightness. */
  async setIllumination(enabled: boolean): Promise<boolean> {
    return this.serialized(async () => {
      const index = await this.getFeature(LOGITECH_FEATURE.brightnessControl);
      if (!index) throw new Error("This Logitech keyboard does not expose brightness control.");
      const current = await this.readBrightness();
      if (!current?.illumination) throw new Error("This Logitech keyboard does not advertise illumination control.");
      await this.request(index, 0x04, [enabled ? 1 : 0, 0x00, 0x00]);
      const confirmed = await this.request(index, 0x03, [0x00, 0x00, 0x00]);
      if ((((confirmed[0] ?? 0) & 1) !== 0) !== enabled) {
        throw new Error("The Logitech keyboard did not confirm the illumination change.");
      }
      return enabled;
    });
  }

  async setBrightness(value: number): Promise<number> {
    return this.serialized(async () => {
      const index = await this.getFeature(LOGITECH_FEATURE.brightnessControl);
      if (!index) throw new Error("This Logitech keyboard does not expose brightness control.");
      const current = await this.readBrightness();
      if (!current) throw new Error("The Logitech keyboard did not report a brightness range.");
      if (!Number.isInteger(value) || value < current.min || value > current.max) {
        throw new RangeError(`Brightness must be a whole number from ${current.min} to ${current.max}.`);
      }
      await this.request(index, 0x02, [(value >> 8) & 0xff, value & 0xff, 0x00]);
      const confirmed = await this.readBrightness();
      if (confirmed?.value !== value) throw new Error("The Logitech keyboard did not confirm the brightness change.");
      return confirmed.value;
    });
  }

  private async readControlsRaw(): Promise<LogitechControl[] | null> {
    const index = await this.getFeature(LOGITECH_FEATURE.reprogControls);
    if (!index) return null;
    const count = await this.requestMode(index, LOGITECH_REPROG_CONTROLS.count, [0x00, 0x00, 0x00], false)
      .then((params) => params[0] ?? 0)
      .catch(() => 0);
    const infos = [];
    for (let position = 0; position < count; position += 1) {
      try {
        const info = decodeLogitechControlInfo(await this.requestMode(index, LOGITECH_REPROG_CONTROLS.info, [position, 0x00, 0x00], true));
        if (info) infos.push(info);
      } catch {
        // A control the keyboard will not describe is left out.
      }
    }
    const controls: LogitechControl[] = [];
    for (const info of infos) {
      const reporting = await this.requestMode(
        index, LOGITECH_REPROG_CONTROLS.reporting, [info.controlId >> 8, info.controlId & 0xff, 0x00], true,
      ).then((params) => decodeLogitechControlReporting(params)).catch(() => null);
      controls.push({
        ...info,
        mappingFlags: reporting?.mappingFlags ?? 0,
        mappedTo: reporting?.mappedTo ?? info.controlId,
        diverted: reporting?.diverted ?? false,
        reprogrammable: ((info.flags & LOGITECH_KEY_FLAG.reprogrammable) !== 0),
        virtual: ((info.flags & LOGITECH_KEY_FLAG.virtual) !== 0),
        remappableTo: logitechRemappableTargets(info, infos),
      });
    }
    return controls;
  }

  /** Read every 0x1B04 control and its legal targets. Serialized and potentially slow on large keyboards. */
  async readControls(): Promise<LogitechControl[] | null> {
    return this.serialized(() => this.readControlsRaw());
  }

  /** Point one 0x1B04 control at another control the device says is legal. */
  async remapControl(controlId: number, targetControlId: number): Promise<readonly LogitechControl[]> {
    return this.serialized(async () => {
      const index = await this.getFeature(LOGITECH_FEATURE.reprogControls);
      if (!index) throw new Error("This Logitech keyboard does not expose 0x1B04 controls.");
      const controls = await this.readControlsRaw();
      const control = controls?.find((candidate) => candidate.controlId === controlId);
      if (!control) throw new Error(`Control 0x${controlId.toString(16)} is not present on this keyboard.`);
      if (!control.reprogrammable || !control.remappableTo.includes(targetControlId)) {
        throw new Error(`Control 0x${controlId.toString(16)} cannot be remapped to 0x${targetControlId.toString(16)}.`);
      }
      await this.requestMode(index, LOGITECH_REPROG_CONTROLS.setReporting, buildLogitechControlRemap(controlId, targetControlId), true);
      const after = await this.readControlsRaw();
      if (after?.find((candidate) => candidate.controlId === controlId)?.mappedTo !== targetControlId) {
        throw new Error("The Logitech keyboard did not confirm the control remap.");
      }
      return after;
    });
  }

  private async readLegacyZonesRaw(): Promise<LogitechLegacyLightingInfo | null> {
    const index = await this.getFeature(LOGITECH_FEATURE.colorLedEffects);
    if (!index) return null;
    const info = decodeLogitechLegacyLightingInfo(await this.requestMode(index, 0x00, [0, 0, 0], false));
    if (!info) throw new Error("The Logitech keyboard returned an unreadable 0x8070 lighting header.");
    const zones: LogitechLegacyLightingInfo["zones"][number][] = [];
    for (let zone = 0; zone < info.zoneCount; zone += 1) {
      const zoneInfo = decodeLogitechLegacyZoneInfo(
        await this.requestMode(index, 0x01, [zone, 0, 0], false), zone,
      );
      if (!zoneInfo) throw new Error(`The Logitech keyboard returned an unreadable 0x8070 zone ${zone}.`);
      const effects = [];
      for (let ordinal = 0; ordinal < zoneInfo.effectCount; ordinal += 1) {
        const effect = decodeLogitechLegacyEffectInfo(
          await this.requestMode(index, 0x02, [zone, ordinal, 0], false), zone, ordinal,
        );
        if (!effect) throw new Error(`The Logitech keyboard returned an unreadable 0x8070 effect ${ordinal} in zone ${zone}.`);
        effects.push(effect);
      }
      zones.push({ index: zone, location: zoneInfo.location, effects });
    }
    return { zones, canReadEffect: info.canReadEffect };
  }

  /** Discover the 0x8070 LED zones and per-zone effect ordinals. */
  readLegacyZones(): Promise<LogitechLegacyLightingInfo | null> {
    return this.serialized(() => this.readLegacyZonesRaw());
  }

  private async readLegacyZoneEffectRaw(zoneIndex: number, lighting: LogitechLegacyLightingInfo): Promise<LogitechLegacyActiveEffect> {
    if (!lighting.canReadEffect) throw new Error("This Logitech keyboard does not advertise 0x8070 effect read-back.");
    const zone = lighting.zones.find((candidate) => candidate.index === zoneIndex);
    if (!zone) throw new RangeError(`The Logitech keyboard does not advertise LED zone ${zoneIndex}.`);
    const index = await this.getFeature(LOGITECH_FEATURE.colorLedEffects);
    const actual = await this.requestMode(index, 0x0e, [zoneIndex, 0x00, 0x00], false);
    if (actual.length < 12 || actual[0] !== zoneIndex) throw new Error("The Logitech keyboard returned an unreadable 0x8070 RAM effect.");
    const effect = zone.effects.find((candidate) => candidate.index === actual[1]);
    if (!effect) throw new Error("The Logitech keyboard returned an unadvertised 0x8070 RAM effect.");
    return { zoneIndex, effectOrdinal: effect.index, effectId: effect.id, params: actual.slice(2, 12) };
  }

  /** Read the active 0x8070 RAM effect when the keyboard advertises fn 14. */
  readLegacyZoneEffect(zoneIndex: number): Promise<LogitechLegacyActiveEffect> {
    return this.serialized(async () => {
      const lighting = await this.readLegacyZonesRaw();
      if (!lighting) throw new Error("This Logitech keyboard does not expose 0x8070 LED zones.");
      return this.readLegacyZoneEffectRaw(zoneIndex, lighting);
    });
  }

  /**
   * Apply a discovered 0x8070 effect with ten caller-supplied raw parameter bytes.
   * Effect-specific meanings beyond fixed colour are not specified here.
   * Persistence is always RAM-only; success requires a matching fn 14 read-back.
   */
  setLegacyZoneEffect(zoneIndex: number, effectId: number, params: readonly number[]): Promise<void> {
    return this.serialized(async () => {
      if (params.length !== 10 || params.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) {
        throw new RangeError("A legacy zone effect requires exactly ten 8-bit parameter values.");
      }
      const lighting = await this.readLegacyZonesRaw();
      if (!lighting) throw new Error("This Logitech keyboard does not expose 0x8070 LED zones.");
      if (!lighting.canReadEffect) throw new Error("This Logitech keyboard does not advertise 0x8070 effect read-back.");
      const zone = lighting.zones.find((candidate) => candidate.index === zoneIndex);
      if (!zone) throw new RangeError(`The Logitech keyboard does not advertise LED zone ${zoneIndex}.`);
      const effect = zone.effects.find((candidate) => candidate.id === effectId);
      if (!effect) throw new Error(`LED zone ${zoneIndex} does not advertise ${effectId === 1 ? "a fixed-colour effect" : `effect 0x${effectId.toString(16)}`}.`);
      const index = await this.getFeature(LOGITECH_FEATURE.colorLedEffects);
      await this.requestMode(index, 0x03, [zoneIndex, effect.index, ...params, 0, 0, 0, 0], true);
      const actual = await this.readLegacyZoneEffectRaw(zoneIndex, lighting);
      if (actual.effectOrdinal !== effect.index || params.some((value, offset) => actual.params[offset] !== value)) {
        throw new Error("The Logitech keyboard did not confirm the 0x8070 RAM effect.");
      }
    });
  }

  /** Apply a volatile fixed colour to one discovered 0x8070 zone and verify the RAM effect. */
  setLegacyZoneColor(zoneIndex: number, red: number, green: number, blue: number): Promise<void> {
    return this.setLegacyZoneEffect(zoneIndex, 1, [red, green, blue, 0, 0, 0, 0, 0, 0, 0]);
  }

  // The G915 X can answer a short request with a long response. Try both
  // report types so capability reads survive a missing or slow HID interface.
  private async readRgbRegister(index: number, fn: number, params: readonly number[], bytes: number, matches = (_reply: Uint8Array) => true): Promise<Uint8Array> {
    const session = this.session;
    const read = async (long: boolean): Promise<Uint8Array> => {
      const reply = await this.requestMode(index, fn, params, long);
      if (reply.length < bytes || !matches(reply)) throw new Error("The keyboard returned an unexpected LIGHTSYNC response.");
      return reply;
    };
    return read(false).catch(error => {
      // A retry after close() would reopen the device.
      if (session !== this.session) throw error;
      return read(true);
    });
  }

  private async readRgbEffects(index: number, info: Uint8Array | null): Promise<LogitechRgbZoneInfo[]> {
    if (!index) return [];
    const clusterCount = info?.[2] ?? 0;
    const zones: LogitechRgbZoneInfo[] = [];
    for (let cluster = 0; cluster < clusterCount; cluster += 1) {
      const clusterInfo = await this.readRgbRegister(index, 0, [cluster, 0xff, 0], 5, reply => reply[0] === cluster).catch(() => null);
      if (!clusterInfo) continue;
      const location = ((clusterInfo[2] ?? 0) << 8) | (clusterInfo[3] ?? 0);
      const effects = [];
      for (let effect = 0; effect < (clusterInfo[4] ?? 0); effect += 1) {
        const effectInfo = await this.readRgbRegister(index, 0, [cluster, effect, 0], 8, reply => reply[0] === cluster && reply[1] === effect).catch(() => null);
        if (!effectInfo) continue;
        effects.push({
          index: effect,
          id: ((effectInfo[2] ?? 0) << 8) | (effectInfo[3] ?? 0),
          period: ((effectInfo[6] ?? 0) << 8) | (effectInfo[7] ?? 0),
          capabilities: (effectInfo[4] << 8) | effectInfo[5],
        });
      }
      if (effects.length) zones.push({ index: cluster, location, effects });
    }
    return zones;
  }

  private async setRgbControl(index: number, control: number, events: number): Promise<void> {
    const confirmed = await this.requestMode(index, 5, [1, control, events], true);
    if (confirmed[0] !== 1 || confirmed[1] !== control || confirmed[2] !== events) {
      throw new Error("The keyboard did not confirm software control of its RGB zones.");
    }
  }

  private async claimRgbClusters(index: number): Promise<boolean> {
    const session = this.session;
    const productId = this.keyboardProductId ?? this.device.productId;
    if (!isLogitechG915XTkl(productId)) {
      const flags = await this.readRgbRegister(index, 5, [0, 0, 0], 3).catch(() => null);
      if (flags && !(flags[1] & RGB_SOFTWARE_CLUSTERS)) {
        await this.setRgbControl(index, flags[1] | RGB_SOFTWARE_CLUSTERS, flags[2]).catch(() => undefined);
      }
      return false;
    }
    if (this.rgbHost?.releasePending) await this.releaseRgbHost();
    const current = await this.readRgbRegister(index, 5, [0, 0, 0], 3);
    if (this.rgbHost && (current[1] & RGB_HOST_CONTROL) === RGB_HOST_CONTROL) return false;
    if ((current[1] & 2) && !this.rgbHost) throw new Error("Another application controls the keyboard lighting.");

    const profileIndex = await this.getFeature(RGB_PROFILE_MANAGEMENT);
    if (!profileIndex) throw new Error("The keyboard did not report the LIGHTSYNC profile mode.");
    const profileMode = await this.readRgbRegister(profileIndex, 6, [0, 0, 0], 3);
    const config = await this.readRgbPowerConfig(index);
    if (session !== this.session) throw new Error("Logitech keyboard disconnected.");
    const previous = this.rgbHost;
    this.clearRgbOffTimer(previous);
    if (previous?.previewTimer) clearTimeout(previous.previewTimer);
    this.rgbHost = {
      index, profileIndex, previousControl: previous?.previousControl ?? current[1],
      previousEvents: previous?.previousEvents ?? current[2], previousOnboard: previous?.previousOnboard ?? profileMode[0] !== 0,
      releasePending: false, timers: config.timers,
      dimmed: false, replayPending: false, idleSince: null, idleBrightness: previous?.idleBrightness ?? null, offTimer: null,
      previewTimer: null, idleDuringPreview: false, activeEffects: previous?.activeEffects ?? new Map(), keyColors: previous?.keyColors ?? new Map(),
      idleEffects: previous?.idleEffects ?? new Map(), keyIndex: previous?.keyIndex ?? null, keyBaseline: previous?.keyBaseline ?? null,
    };
    try {
      await this.requestMode(profileIndex, 6, [5, 0, 0], true);
      const mode = await this.readRgbRegister(profileIndex, 6, [0, 0, 0], 3);
      if (mode[0] !== 0) throw new Error("The keyboard did not switch out of its onboard lighting profile.");
      await this.setRgbControl(index, current[1] | RGB_HOST_CONTROL, current[2] | RGB_ACTIVITY_EVENTS);
      await this.setRgbPower(index, 1);
      const power = await this.readRgbRegister(index, 8, [0, 0, 0], 2);
      if (power[1] !== 1) throw new Error("The keyboard did not enter active LIGHTSYNC mode.");
      if (previous) await this.restoreActiveRgb(this.rgbHost);
    } catch (error) {
      await this.releaseRgbHost().catch(() => undefined);
      throw error;
    }
    return true;
  }

  private async setRgbPower(index: number, power: number): Promise<void> {
    const session = this.session;
    for (let attempt = 0; ; attempt++) {
      try {
        await this.requestMode(index, 8, [1, power, 0], true);
        return;
      } catch (error) {
        if (attempt === 2 || session !== this.session) throw error;
        await new Promise(resolve => setTimeout(resolve, 100));
        if (session !== this.session) throw error;
      }
    }
  }

  private async restoreActiveRgb(host: RgbHostSession): Promise<void> {
    for (const payload of host.activeEffects.values()) await this.requestMode(host.index, 1, payload, true);
    if (host.keyIndex !== null && host.keyColors.size) {
      if (host.keyBaseline) await this.requestMode(host.index, 1, host.keyBaseline, true);
      await this.writeZoneFrame(host.keyIndex, Array.from(host.keyColors, ([zone, color]) => ({ zone, ...color })), false);
    }
  }

  private async wakeRgbForEdit(host: RgbHostSession | null): Promise<void> {
    if (!host) return;
    if (host.previewTimer) clearTimeout(host.previewTimer);
    // Taking control can report that the keyboard was already idle. Keep a
    // freshly applied look visible for a moment before honoring that event.
    if (host.dimmed) host.idleDuringPreview = true;
    host.previewTimer = setTimeout(() => {
      host.previewTimer = null;
      if (this.rgbHost === host && host.idleDuringPreview) {
        host.idleDuringPreview = false;
        this.onRgbActivity(false);
      }
    }, RGB_EDIT_PREVIEW_MS);
    if (!host.dimmed) return;
    await this.setRgbPower(host.index, 1);
    host.dimmed = false;
    host.idleSince = null;
    this.clearRgbOffTimer(host);
  }

  private clearRgbOffTimer(host: RgbHostSession | null): void {
    if (host?.offTimer) {
      clearTimeout(host.offTimer);
      host.offTimer = null;
    }
  }

  private async releaseRgbHost(): Promise<void> {
    const host = this.rgbHost;
    if (!host) return;
    // Keep the original flags until both writes succeed. A sleeping receiver
    // slot can interrupt release and become reachable again on the next read.
    host.releasePending = true;
    this.clearRgbOffTimer(host);
    if (host.previewTimer) {
      clearTimeout(host.previewTimer);
      host.previewTimer = null;
    }
    try {
      await this.setRgbControl(host.index, host.previousControl, host.previousEvents);
    } finally {
      if (host.previousOnboard) await this.requestMode(host.profileIndex, 6, [3, 0, 0], true);
    }
    this.rgbHost = null;
  }

  private onRgbActivity(active: boolean): void {
    const host = this.rgbHost;
    if (!host || host.releasePending) return;
    void this.serialized(async () => {
      if (this.rgbHost !== host || host.releasePending) return;
      if (active) host.idleDuringPreview = false;
      if (!active && host.previewTimer) {
        host.idleDuringPreview = true;
        return;
      }
      if (active && !host.dimmed) {
        if (host.replayPending) {
          await this.restoreActiveRgb(host);
          host.replayPending = false;
        }
        return;
      }
      if (!active && (host.dimmed || host.timers.dimAfterSeconds === null)) return;
      this.clearRgbOffTimer(host);
      if (!active && !host.keyColors.size) {
        for (const [zone, effect] of host.activeEffects) {
          if (host.idleEffects.has(zone)) continue;
          const fallback = effect.slice();
          fallback[12] = RGB_EFFECT_VOLATILE | RGB_EFFECT_POWER_SAVE;
          await this.requestMode(host.index, 1, fallback, true);
        }
      }
      await this.setRgbPower(host.index, active ? 1 : 2);
      host.dimmed = !active;
      host.idleSince = active ? null : Date.now();
      if (active) {
        host.replayPending = true;
        await this.restoreActiveRgb(host);
        host.replayPending = false;
      }
      else this.scheduleRgbOff(host);
    }).catch(() => undefined);
  }

  private scheduleRgbOff(host: RgbHostSession): void {
    this.clearRgbOffTimer(host);
    const seconds = host.timers.offAfterDimSeconds;
    if (host.idleSince === null || seconds === null) return;
    const remaining = Math.max(0, host.idleSince + seconds * 1000 - Date.now());
    const timer = setTimeout(() => {
      void this.serialized(async () => {
        if (host.offTimer !== timer) return;
        host.offTimer = null;
        if (this.rgbHost === host && !host.releasePending && host.dimmed) await this.setRgbPower(host.index, 3);
      }).catch(() => undefined);
    }, remaining);
    host.offTimer = timer;
  }

  private async readStartupLighting(index: number, info?: Uint8Array | null): Promise<LogitechStartupLighting | null> {
    if (!isLogitechG915XTkl(this.keyboardProductId ?? this.device.productId)) return null;
    if (info && !(info[4] & RGB_BOOT_EFFECT)) return null;
    const data = await this.readRgbRegister(index, 3, [0, 0, RGB_BOOT_EFFECT], 10);
    if (data.length < 10 || data[0] !== 0 || data[1] !== 0 || data[2] !== RGB_BOOT_EFFECT || (data[3] !== 1 && data[3] !== 2)) return null;
    return {
      enabled: data[3] === 1,
      primary: { red: data[4], green: data[5], blue: data[6] },
      secondary: { red: data[7], green: data[8], blue: data[9] },
    };
  }

  setStartupLighting(settings: LogitechStartupLighting): Promise<LogitechStartupLighting> {
    return this.serialized(async () => {
      const colors = [...rgbChannels(settings.primary), ...rgbChannels(settings.secondary)];
      const index = await this.getFeature(LOGITECH_FEATURE.rgbEffects);
      const previous = index && await this.readStartupLighting(index);
      if (!previous) throw new Error("The keyboard did not report two-color startup lighting.");
      if (previous.enabled === settings.enabled && [...rgbChannels(previous.primary), ...rgbChannels(previous.secondary)].every((value, i) => value === colors[i])) return previous;
      await this.requestMode(index, 3, [1, 0, RGB_BOOT_EFFECT, settings.enabled ? 1 : 2, ...colors], true);
      const confirmed = await this.readStartupLighting(index);
      if (!confirmed || confirmed.enabled !== settings.enabled || [...rgbChannels(confirmed.primary), ...rgbChannels(confirmed.secondary)].some((value, i) => value !== colors[i])) {
        throw new Error("The keyboard did not confirm both startup colors.");
      }
      return confirmed;
    });
  }

  private async readRgbPowerConfig(index: number): Promise<{ flags: number; timers: LogitechRgbTimers }> {
    const reply = await this.readRgbRegister(index, 7, [0, 0, 0], 7);
    if (reply.length < 7 || reply[0] !== 0) throw new Error("The keyboard did not report RGB inactivity timers.");
    const fields = new DataView(reply.buffer, reply.byteOffset, reply.byteLength);
    const dim = fields.getUint16(3);
    const off = fields.getUint16(5);
    return {
      flags: fields.getUint16(1),
      timers: {
        dimAfterSeconds: dim === RGB_TIMER_DISABLED ? null : dim,
        offAfterDimSeconds: off === RGB_TIMER_DISABLED ? null : off,
      },
    };
  }

  /** Set the firmware's RGB timers and verify their read-back. */
  setRgbTimers(timers: LogitechRgbTimers): Promise<LogitechRgbTimers> {
    return this.serialized(async () => {
      const values = [timers.dimAfterSeconds, timers.offAfterDimSeconds];
      if (values.some(value => value !== null && (!Number.isInteger(value) || value < 0 || value >= RGB_TIMER_DISABLED))) {
        throw new RangeError("RGB timers must be whole seconds from 0 to 65534 or disabled.");
      }
      const index = await this.getFeature(LOGITECH_FEATURE.rgbEffects);
      if (!index) throw new Error("This keyboard does not advertise an RGB effect engine.");
      let confirmed = await this.readRgbPowerConfig(index);
      if (confirmed.timers.dimAfterSeconds !== timers.dimAfterSeconds || confirmed.timers.offAfterDimSeconds !== timers.offAfterDimSeconds) {
        const dim = timers.dimAfterSeconds ?? RGB_TIMER_DISABLED;
        const off = timers.offAfterDimSeconds ?? RGB_TIMER_DISABLED;
        const { flags } = confirmed;
        await this.requestMode(index, 0x07, [1, flags >> 8, flags & 0xff, dim >> 8, dim & 0xff, off >> 8, off & 0xff], true);
        confirmed = await this.readRgbPowerConfig(index);
      }
      if (confirmed.timers.dimAfterSeconds !== timers.dimAfterSeconds || confirmed.timers.offAfterDimSeconds !== timers.offAfterDimSeconds) {
        throw new Error("The keyboard did not confirm the RGB inactivity timers.");
      }
      if (this.rgbHost) {
        this.rgbHost.timers = confirmed.timers;
        this.scheduleRgbOff(this.rgbHost);
      }
      return confirmed.timers;
    });
  }

  /** Apply one 0x8071 effect to every cluster that advertises it. */
  async setRgbEffect(
    mode: LogitechRgbMode,
    color?: { red: number; green: number; blue: number },
    periodMs?: number,
    options: { cluster?: number; target?: LogitechRgbTarget; intensity?: number; direction?: LogitechRgbWaveDirection } = {},
  ): Promise<void> {
    return this.serialized(async () => {
      const session = this.session;
      const index = await this.getFeature(LOGITECH_FEATURE.rgbEffects);
      if (!index) throw new Error("This Logitech keyboard does not expose 0x8071 RGB effects.");
      const info = await this.readRgbRegister(index, 0, [0xff, 0xff, 0], 5);
      const zones = (await this.readRgbEffects(index, info)).filter(zone => options.cluster === undefined || zone.index === options.cluster);
      if (!zones.length) throw new Error("The Logitech keyboard did not report the requested RGB cluster.");
      const intensity = options.intensity ?? 100;
      if (!Number.isInteger(intensity) || intensity < 0 || intensity > 100) throw new RangeError("RGB brightness must be a whole percent.");
      if (mode === "Ripple" && intensity !== 0 && intensity !== 100) throw new RangeError("Ripple does not support a separate intensity.");
      const minPeriod = mode === "Ripple" ? 2 : 1;
      const maxPeriod = mode === "Ripple" ? 200 : 65535;
      if (periodMs !== undefined && (!Number.isInteger(periodMs) || periodMs < minPeriod || periodMs > maxPeriod)) {
        throw new RangeError(`RGB period must be ${minPeriod} to ${maxPeriod} ms.`);
      }
      const rgb = color ?? { red: 0, green: 0, blue: 0 };
      rgbChannels(rgb);
      const idle = options.target === "idle";
      const effectMode = intensity === 0 ? "Off" : mode;
      const effects = zones.flatMap(zone => {
        const effect = zone.effects.find(candidate => logitechRgbMode(candidate.id) === effectMode);
        return effect ? [{ zone, effect }] : [];
      });
      if (!effects.length) throw new Error(`No Logitech RGB cluster advertises the ${effectMode} effect.`);
      if (effectMode === "Wave" && options.direction !== undefined
        && !effects.every(({ effect }) => logitechSupportsWaveDirection(effect, options.direction!))) {
        throw new RangeError("The selected RGB clusters do not advertise that wave direction.");
      }
      if (idle) await this.readRgbPowerConfig(index);
      const keyMode = idle ? null : this.rgbHost;
      const previousEffects = keyMode?.keyColors.size ? keyMode.activeEffects : null;
      if (previousEffects) {
        // A per-key frame replaces the effect for the logo too. Exit that
        // mode before applying a new zone effect, preserving the other effects.
        await this.releaseRgbHost();
        await new Promise(resolve => setTimeout(resolve, 150));
      }
      if (session !== this.session) throw new Error("Logitech keyboard disconnected.");
      await this.claimRgbClusters(index);
      const host = this.rgbHost;
      if (host && previousEffects) {
        host.activeEffects = previousEffects;
        if (keyMode) {
          host.idleEffects = keyMode.idleEffects;
          host.idleBrightness = keyMode.idleBrightness;
          for (const payload of host.idleEffects.values()) await this.requestMode(index, 1, payload, true);
        }
        await this.restoreActiveRgb(host);
      }
      if (!idle) await this.wakeRgbForEdit(host);
      const flags = RGB_EFFECT_VOLATILE | (idle ? RGB_EFFECT_POWER_SAVE : 0);
      for (const { zone, effect } of effects) {
        const unit = effect.period || 1;
        const defaultPeriod = effectMode === "Ripple" ? 50
          : Math.min(Math.floor(65535 / unit), Math.max(1, Math.round(5000 / unit))) * unit;
        const period = periodMs ?? defaultPeriod;
        const payload = [zone.index, effect.index, ...rgbEffectParameters(effect.id, rgb, period, intensity, options.direction), flags, 0, 0, 0];
        await this.requestMode(index, 1, payload, true);
        if (idle) host?.idleEffects.set(zone.index, payload);
        else if (host) {
          host.activeEffects.set(zone.index, payload);
          host.keyColors.clear();
          host.keyBaseline = null;
        }
      }
      if (idle && host) host.idleBrightness = intensity;
    });
  }

  private async readLightingZones(): Promise<LogitechLightingState | null> {
    const index = await this.getFeature(LOGITECH_FEATURE.perKeyLightingV2).catch(() => 0);
    const legacy = await this.readLegacyZonesRaw().catch(() => null);
    const rgb = await this.getFeature(LOGITECH_FEATURE.rgbEffects).catch(() => 0);
    if (!index && !legacy && !rgb) return null;
    const zones: number[] = [];
    if (index) {
      for (const page of [0, 1, 2]) {
        try {
          const params = await this.requestMode(index, 0x00, [0x00, page, 0x00], true);
          zones.push(...decodeLogitechZonePresence(params, page));
        } catch {
          // A page the keyboard does not implement.
        }
      }
    }
    const info = rgb ? await this.readRgbRegister(rgb, 0, [0xff, 0xff, 0], 5).catch(() => null) : null;
    const timers = rgb ? await this.readRgbPowerConfig(rgb).then(result => result.timers).catch(() => null) : null;
    return {
      zones,
      timers,
      startup: rgb ? await this.readStartupLighting(rgb, info).catch(() => null) : null,
      idleBrightness: this.rgbHost?.idleBrightness ?? null,
      rgbZones: rgb && info ? await this.readRgbEffects(rgb, info) : [],
      legacyZones: legacy?.zones ?? [],
      legacyEffectReadback: legacy?.canReadEffect ?? false,
    };
  }

  /** Paint every present 0x8081 zone with one colour and commit the frame. */
  async setSolidColor(red: number, green: number, blue: number, persist = false): Promise<LogitechLightingState> {
    return this.serialized(async () => {
      const color = { red, green, blue };
      const rgb = rgbChannels(color);
      const index = await this.getFeature(LOGITECH_FEATURE.perKeyLightingV2);
      if (!index) throw new Error("This Logitech keyboard does not expose 0x8081 per-key lighting.");
      const lighting = await this.readLightingZones();
      const zones = lighting?.zones.filter(zone => zone > 0 && zone < 255);
      if (!lighting || !zones?.length) throw new Error("The Logitech keyboard reported no addressable lighting zones.");
      const repeat = await this.preparePerKeyLighting(index, lighting);
      for (let frame = 0; frame < (repeat && !persist ? 2 : 1); frame++) {
        for (let offset = 0; offset < zones.length; offset += 13) {
          const chunk = zones.slice(offset, offset + 13);
          const response = await this.requestMode(index, 6, [...rgb, ...chunk], true);
          if ((response[3] ?? -1) !== chunk[0]) throw new Error("The Logitech keyboard did not acknowledge the per-key colour frame.");
        }
        await this.requestMode(index, 7, [persist ? 1 : 0, 0, 0, 0, 0, 0], true);
      }
      if (this.rgbHost) this.rgbHost.keyColors = new Map(zones.map(zone => [zone, color]));
      return lighting;
    });
  }

  private async preparePerKeyLighting(index: number, lighting: LogitechLightingState): Promise<boolean> {
    const effects = await this.getFeature(LOGITECH_FEATURE.rgbEffects);
    if (!effects) return false;
    const repeat = await this.claimRgbClusters(effects);
    const host = this.rgbHost;
    if (!host) return repeat;
    await this.wakeRgbForEdit(host);
    const primary = lighting.rgbZones.find(zone => zone.location === 1);
    const fixed = primary?.effects.find(effect => effect.id === 1);
    if (primary && fixed && !host.keyColors.size) {
      const previous = host.activeEffects.get(primary.index);
      const payload = previous?.[1] === fixed.index ? previous : [primary.index, fixed.index, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0];
      await this.requestMode(effects, 1, payload, true);
      host.keyBaseline = payload;
    }
    host.keyIndex = index;
    return repeat;
  }

  private async writeZoneFrame(index: number, colors: readonly (LogitechRgbColor & { zone: number })[], persist: boolean): Promise<void> {
    for (let offset = 0; offset < colors.length; offset += 4) {
      const frame = new Array<number>(16).fill(0);
      colors.slice(offset, offset + 4).forEach((color, slot) => frame.splice(slot * 4, 4, color.zone, color.red, color.green, color.blue));
      await this.requestMode(index, 1, frame, true);
    }
    await this.requestMode(index, 7, [persist ? 1 : 0, 0, 0, 0, 0, 0], true);
  }

  /** Stage distinct colours for advertised 0x8081 zones and commit one frame. */
  async setZoneColors(colors: readonly { zone: number; red: number; green: number; blue: number }[], persist = false): Promise<void> {
    const frame = colors.map(({ zone, red, green, blue }) => ({ zone, red, green, blue }));
    return this.serialized(async () => {
      if (!frame.length) throw new RangeError("At least one zone colour is required.");
      const index = await this.getFeature(LOGITECH_FEATURE.perKeyLightingV2);
      if (!index) throw new Error("This Logitech keyboard does not expose 0x8081 per-key lighting.");
      const lighting = await this.readLightingZones();
      if (!lighting) throw new Error("The Logitech keyboard reported no addressable lighting zones.");
      const available = new Set(lighting.zones);
      const seen = new Set<number>();
      for (const color of frame) {
        if (!Number.isInteger(color.zone) || color.zone <= 0 || color.zone >= 255 || !available.has(color.zone)) {
          throw new RangeError(`The Logitech keyboard does not advertise lighting zone ${color.zone}.`);
        }
        if (seen.has(color.zone)) throw new RangeError(`Duplicate lighting zone ${color.zone}.`);
        seen.add(color.zone);
        rgbChannels(color);
      }
      const repeat = await this.preparePerKeyLighting(index, lighting);
      await this.writeZoneFrame(index, frame, persist);
      if (repeat && !persist) await this.writeZoneFrame(index, frame, false);
      if (this.rgbHost) for (const { zone, ...color } of frame) this.rgbHost.keyColors.set(zone, color);
    });
  }

  /** Update a prepared volatile per-key frame without rereading capabilities. */
  updateZoneColors(colors: readonly (LogitechRgbColor & { zone: number })[], wake = true): Promise<void> {
    const frame = colors.map(({ zone, red, green, blue }) => ({ zone, red, green, blue }));
    return this.serialized(async () => {
      if (!frame.length) return;
      const host = this.rgbHost;
      if (!host || host.releasePending || host.keyIndex === null || frame.some(({ zone }) => !host.keyColors.has(zone))) {
        throw new Error("Prepare those per-key lighting zones before sending live frames.");
      }
      const groups = new Map<number, { rgb: number[]; zones: number[] }>();
      const seen = new Set<number>();
      for (const color of frame) {
        if (seen.has(color.zone)) throw new RangeError(`Duplicate lighting zone ${color.zone}.`);
        seen.add(color.zone);
        const rgb = rgbChannels(color);
        const packed = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
        const group = groups.get(packed) ?? { rgb, zones: [] };
        group.zones.push(color.zone);
        groups.set(packed, group);
      }
      if (host.dimmed) {
        if (!wake) return;
        await this.wakeRgbForEdit(host);
      }
      const groupWrites = [...groups.values()].reduce((total, { zones }) => total + Math.ceil(zones.length / 13), 0);
      if (groupWrites < Math.ceil(frame.length / 4)) {
        for (const { rgb, zones } of groups.values()) {
          for (let offset = 0; offset < zones.length; offset += 13) {
            const chunk = zones.slice(offset, offset + 13);
            const reply = await this.requestMode(host.keyIndex, 6, [...rgb, ...chunk], true);
            if (reply[3] !== chunk[0]) throw new Error("The Logitech keyboard did not acknowledge the per-key colour frame.");
          }
        }
        await this.requestMode(host.keyIndex, 7, [0, 0, 0, 0, 0, 0], true);
      } else {
        await this.writeZoneFrame(host.keyIndex, frame, false);
      }
      for (const { zone, ...color } of frame) host.keyColors.set(zone, color);
    });
  }

  private async readAnalog(): Promise<LogitechAnalogState | null> {
    const index = await this.getFeature(LOGITECH_FEATURE.analogKeys);
    if (!index) return null;
    const capabilities = await this.requestMode(index, 0x00, [0x00, 0x00, 0x00], true).catch(() => null);
    const rapidTrigger = await this.requestMode(index, 0x01, [0x00, 0x00, 0x00], false)
      .then((params) => (params[0] ?? 0) !== 0)
      .catch(() => null);
    const keyPriority = await this.requestMode(index, 0x04, [0x00, 0x00, 0x00], false)
      .then((params) => (params[0] ?? 0) !== 0)
      .catch(() => null);
    return { rapidTrigger, keyPriority, capabilities };
  }

  /** Enable or disable the global rapid-trigger switch (0x1B08 function 2). */
  async setAnalogRapidTrigger(enabled: boolean): Promise<boolean> {
    return this.serialized(async () => {
      const index = await this.getFeature(LOGITECH_FEATURE.analogKeys);
      if (!index) throw new Error("This Logitech keyboard does not expose 0x1B08 analog keys.");
      await this.requestMode(index, 0x02, [enabled ? 1 : 0, 0x00, 0x00], false);
      const confirmed = await this.requestMode(index, 0x01, [0x00, 0x00, 0x00], false);
      if (((confirmed[0] ?? 0) !== 0) !== enabled) throw new Error("The Logitech keyboard did not confirm the rapid-trigger state.");
      return enabled;
    });
  }

  /** Enable or disable the global key-priority / Snap Tap switch (0x1B08 function 5). */
  async setAnalogKeyPriority(enabled: boolean): Promise<boolean> {
    return this.serialized(async () => {
      const index = await this.getFeature(LOGITECH_FEATURE.analogKeys);
      if (!index) throw new Error("This Logitech keyboard does not expose 0x1B08 analog keys.");
      await this.requestMode(index, 0x05, [enabled ? 1 : 0, 0x00, 0x00], false);
      const confirmed = await this.requestMode(index, 0x04, [0x00, 0x00, 0x00], false);
      if (((confirmed[0] ?? 0) !== 0) !== enabled) throw new Error("The Logitech keyboard did not confirm the key-priority state.");
      return enabled;
    });
  }

  /** Start or stop key-travel events (0x1B08 function 3). There is no read-back function. */
  async setKeyTravelEvents(enabled: boolean): Promise<boolean> {
    return this.serialized(async () => {
      const index = await this.getFeature(LOGITECH_FEATURE.analogKeys);
      if (!index) throw new Error("This Logitech keyboard does not expose 0x1B08 analog keys.");
      await this.requestMode(index, 0x03, [enabled ? 1 : 0, 0x00, 0x00], false);
      return enabled;
    });
  }

  private isG915XTklLightspeed(): boolean {
    return (this.keyboardProductId ?? this.device.productId) === 0x40b6 && this.receiver && this.longReports;
  }

  private async onboardFilesystem() {
    await this.open();
    const index = this.isG915XTklLightspeed() ? await this.getFeature(RGB_PROFILE_MANAGEMENT) : 0;
    if (!index) throw new Error("Onboard profiles are unavailable on this Logitech connection.");
    const { LogitechOnboardFilesystem } = await import("../../logitech/onboard.js");
    return new LogitechOnboardFilesystem((fn, params = []) => this.requestMode(index, fn, params, true));
  }

  readOnboardMemory(): Promise<LogitechOnboardMemory> {
    return this.serialized(async () => {
      const state = await (await this.onboardFilesystem()).read();
      const animations = await this.readOnboardAnimations().catch(() => undefined);
      return { ...state, animations };
    });
  }

  private async readOnboardAnimations(): Promise<LogitechAnimationSlot[] | undefined> {
    const dfu = await this.getFeature(0x00d0);
    const rgb = await this.getFeature(LOGITECH_FEATURE.rgbEffects);
    if (!dfu || !rgb) return undefined;
    const { readLogitechAnimationSlot } = await import("../../logitech/onboard-animation.js");
    const request = (fn: number, params: readonly number[]) => this.requestMode(rgb, fn, params, true);
    return [await readLogitechAnimationSlot(request, 0), await readLogitechAnimationSlot(request, 1)];
  }

  saveOnboardAnimation(slot: 0 | 1, expectedName: string | null, animation: LogitechAnimation): Promise<LogitechAnimationSlot[]> {
    return this.serialized(async () => {
      await this.open();
      if (!this.isG915XTklLightspeed() || (slot !== 0 && slot !== 1)) throw new Error("Onboard animations are unavailable on this connection.");
      const animations = await this.readOnboardAnimations();
      if (!animations || animations.find(item => item.slot === slot)?.name !== expectedName) {
        throw new Error("The stored animation changed. Read the keyboard again before saving.");
      }
      const { encodeLogitechAnimation, uploadLogitechAnimation } = await import("../../logitech/onboard-animation.js");
      const uuid = globalThis.crypto.getRandomValues(new Uint8Array(16));
      uuid[6] = uuid[6]! & 0x0f | 0x40;
      uuid[8] = uuid[8]! & 0x3f | 0x80;
      const data = encodeLogitechAnimation(animation, uuid);
      const index = await this.getFeature(0x00d0);
      const request = (fn: number, params: readonly number[]) => this.rawRequest(index, fn, params, 5000, true);
      await uploadLogitechAnimation(request, slot, data, () => new Promise(resolve => setTimeout(resolve, 2500)));
      const confirmed = await this.readOnboardAnimations();
      if (!confirmed || confirmed.find(item => item.slot === slot)?.name !== animation.name.trim()) {
        throw new Error("The keyboard acknowledged the upload but did not report the expected animation name.");
      }
      return confirmed;
    });
  }

  activateOnboardProfile(slot: number): Promise<Pick<LogitechOnboardMemory, "enabled" | "activeSlot">> {
    return this.serialized(async () => {
      const fs = await this.onboardFilesystem();
      const rgb = await this.getFeature(LOGITECH_FEATURE.rgbEffects);
      if (!rgb) throw new Error("The keyboard did not report its LIGHTSYNC controls.");
      const readControl = () => this.readRgbRegister(rgb, 5, [0, 0, 0], 3);
      const active = await fs.activate(slot, async () => {
        if (this.rgbHost) await this.releaseRgbHost();
        // Profile mode and LIGHTSYNC ownership are independent. Ownership can
        // survive a previous client and hide the effect in the selected slot.
        const flags = await readControl();
        if (flags[1] & RGB_HOST_CONTROL) await this.setRgbControl(rgb, flags[1] & ~RGB_HOST_CONTROL, 0);
      });
      if ((await readControl())[1] & RGB_HOST_CONTROL) {
        throw new Error("Software still controls the keyboard lighting. Close G HUB and try activating the onboard profile again.");
      }
      return active;
    });
  }

  leaveOnboardMemory(): Promise<Pick<LogitechOnboardMemory, "enabled" | "activeSlot">> {
    return this.serialized(async () => (await this.onboardFilesystem()).leave());
  }

  saveOnboardProfile(slot: number, revision: number, changes: LogitechOnboardProfileChanges): Promise<LogitechOnboardProfile> {
    return this.serialized(async () => {
      const fs = await this.onboardFilesystem();
      const requested = { keys: changes.lighting, ...changes.lightingByTarget };
      const effects: Partial<Record<LogitechOnboardLightingTarget, number[]>> = {};
      if (Object.values(requested).some(Boolean)) {
        const zones = (await this.readLightingZones())?.rgbZones;
        for (const target of ["keys", "logo", "idleKeys", "idleLogo"] as const) {
          const change = requested[target];
          if (!change) continue;
          const { mode, color = { red: 255, green: 255, blue: 255 }, periodMs = mode === "Ripple" ? 50 : 3000 } = change;
          const min = mode === "Ripple" ? 2 : 1;
          const max = mode === "Ripple" ? 200 : 65535;
          if (!Number.isInteger(periodMs) || periodMs < min || periodMs > max) throw new RangeError("Invalid onboard effect period.");
          const location = target === "logo" || target === "idleLogo" ? 2 : 1;
          const effect = zones?.find(zone => zone.location === location)?.effects.find(entry => logitechRgbMode(entry.id) === mode);
          if (!effect || (mode === "Ripple" && target !== "keys")) throw new Error("The keyboard does not advertise the requested onboard lighting effect for that target.");
          effects[target] = [effect.id, ...rgbEffectParameters(effect.id, color, periodMs, 100)];
        }
      }
      if (changes.animationSlot !== undefined) {
        const animations = await this.readOnboardAnimations();
        if (!animations?.find(item => item.slot === changes.animationSlot)?.name) throw new Error("The selected onboard animation is empty.");
        effects.keys = [0x0c, changes.animationSlot, 0, 0, 0, 0, 0, 0, 100, 0, 0];
      }
      let binding: { index: number; usage: number | null; modifiers: number } | undefined;
      if (changes.binding) {
        const { sourceUsage, targetUsage, modifiers } = changes.binding;
        const gameMode = await this.readGameModeRaw();
        const id = G915_X_TKL_GAME_MODE_KEYS.get(sourceUsage);
        const index = id === undefined ? -1 : gameMode?.controls.indexOf(id) ?? -1;
        if (index < 0 || !await this.getFeature(0x1b05)) throw new Error("The key cannot be assigned on this keyboard.");
        binding = { index, usage: targetUsage, modifiers };
      }
      let gameModeBitmap: Uint8Array | undefined;
      if (changes.gameModeDisabledKeys) {
        const gameMode = await this.readGameModeRaw();
        if (!gameMode) throw new Error("The keyboard did not report its Game Mode controls.");
        gameModeBitmap = buildG915XTklGameModeBitmap(gameMode.controls, changes.gameModeDisabledKeys);
      }
      return fs.save(slot, revision, { ...changes, effects, gameModeBitmap, binding });
    });
  }

  private async readGameModeRaw(): Promise<LogitechGameModeState | null> {
    if (!this.isG915XTklLightspeed()) return null;
    const index = await this.getFeature(LOGITECH_FEATURE.disableControls);
    const list = await this.getFeature(LOGITECH_FEATURE.controlList);
    if (!index || !list) return null;
    const [flags] = await this.requestMode(index, 1, [], false);
    if (flags === undefined) throw new Error("The Logitech keyboard did not report its Game Mode state.");
    if (!this.gameModeKeys) {
      const [count] = await this.requestMode(list, 0, [], false);
      if (count !== GAME_MODE_CONTROL_COUNT) return null;
      const controls: number[] = [];
      for (let start = 0; start < count; start += GAME_MODE_CONTROLS_PER_PAGE) {
        const page = await this.requestMode(list, 1, [start], true);
        if (page.length !== GAME_MODE_CONTROLS_PER_PAGE * 2) throw new Error("Incomplete Logitech Game Mode control list.");
        for (let offset = 0; offset < page.length; offset += 2) {
          controls.push((page[offset]! << 8) | page[offset + 1]!);
        }
      }
      if (!hasG915XTklGameModeControls(controls)) return null;
      const layoutCode = await (async () => {
        const layout = await this.getFeature(LOGITECH_FEATURE.keyboardLayout);
        return layout ? (await this.requestMode(layout, 0, [], false))[0] ?? null : null;
      })().catch(() => null);
      this.gameModeKeys = { controls, layoutCode };
    }
    return { active: Boolean(flags & 1), ...this.gameModeKeys };
  }

  setGameModeDisabledKeys(disabled: readonly number[]): Promise<LogitechGameModeState> {
    return this.serialized(async () => {
      await this.open();
      const state = await this.readGameModeRaw();
      if (!state) throw new Error("Game Mode configuration is unavailable on this Logitech connection.");
      const bitmap = buildG915XTklGameModeBitmap(state.controls, disabled);
      const index = await this.getFeature(LOGITECH_FEATURE.disableControls);
      await this.requestMode(index, 0, [...bitmap], true);
      return state;
    });
  }

  /** Name the keyboard this handle reaches without reading any of its settings. */
  identify(): Promise<{ productId: number; name: string } | null> {
    return this.serialized(async () => {
      await this.open();
      const productId = this.keyboardProductId ?? this.device.productId;
      const product = LOGITECH_KEYBOARD_PRODUCTS.get(productId);
      return product ? { productId, name: product.name } : null;
    });
  }

  readStatus({ refreshFeatures = false }: { refreshFeatures?: boolean } = {}): Promise<KeyboardStatus> {
    return this.serialized(async () => {
      await this.open();
      if (refreshFeatures) {
        this.featureIndexes.clear();
        this.gameModeKeys = null;
        this.gestureLayout = null;
      }
      const { device, firmware, serial } = await this.readDeviceInformation();
      if (this.rgbHost?.releasePending) await this.releaseRgbHost().catch(() => undefined);
      const battery = await this.readBattery().catch(() => null);
      const polling = await this.readPollingRate().catch(() => ({ hz: null, supported: [] }));
      const brightness = await this.readBrightness().catch(() => null);
      const analog = await this.readAnalog().catch(() => null);
      const lighting = await this.readLightingZones().catch(() => null);
      const gameMode = await this.readGameModeRaw().catch(() => null);
      const fnInversion = await this.readFnInversion().catch(() => null);
      const disabledKeys = await this.readDisabledKeys().catch(() => null);
      const touchpad = await this.readTouchpad().catch(() => null);
      const onboardMemory = this.isG915XTklLightspeed() && Boolean(await this.getFeature(RGB_PROFILE_MANAGEMENT).catch(() => 0));
      const productId = this.keyboardProductId ?? this.device.productId;
      const product = LOGITECH_KEYBOARD_PRODUCTS.get(productId);
      if (!product) throw new Error("The Logitech device did not identify a catalogued keyboard.");
      const wireless = this.receiver || (device.transport.length ? !device.transport.includes("USB") : product.wireless);
      const lines: string[] = [];
      if (firmware) lines.push(`Firmware: ${firmware}`);
      if (serial) lines.push(`Serial: ${serial}`);
      if (device.transport.length) lines.push(`Transport: ${device.transport.join(", ")}`);
      if (this.receiver) lines.push(`Receiver: ${this.device.productName}`);
      const state: LogitechKeyboardState = {
        productId,
        receiverProductId: this.receiver ? this.device.productId : null,
        unitId: device.unitId || null,
        serial,
        transport: device.transport,
        modelIds: device.modelIds,
        firmware,
        battery,
        pollingRateHz: polling.hz,
        supportedPollingRates: polling.supported,
        brightness,
        analog,
        lighting,
        controls: null,
        gameMode,
        onboardMemory,
        fnInversion,
        disabledKeys,
        touchpad,
        wireless,
        verified: product.verified,
      };
      const receiverName = this.receiver ? LOGITECH_RECEIVER_PRODUCTS.get(this.device.productId) : undefined;
      return {
        brand: "Logitech",
        name: product.name,
        ui: {
          family: "logitech",
          settingsReady: false,
          defaultDisplayName: product.name,
          statusNote: product.verified ? undefined : `HID++ support is transcribed from Logitech's public documentation and ${product.source ?? "G HUB's catalog"}; this model has not been tested through OpenMouse.`,
        },
        connectionType: wireless ? "Wireless" : "Wired",
        connectionDetail: wireless ? (receiverName === "Unifying receiver" ? receiverName : "LIGHTSPEED / Bluetooth") : "USB",
        firmware: lines,
        firmwareVersion: firmware,
        layout: null,
        serial,
        activeProfile: null,
        profileCount: null,
        profileNames: [],
        logitech: state,
        pollingRateHz: polling.hz,
        supportedPollingRates: polling.supported,
        brightness: brightness ? { value: brightness.value, min: brightness.min, max: brightness.max } : null,
      };
    });
  }
}
