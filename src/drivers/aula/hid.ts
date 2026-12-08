import type { KeyboardStatus } from "../keyboard-types.ts";
import {
  AULA_COMMAND,
  AULA_MAIN_LIGHTING_MAX_BRIGHTNESS,
  AULA_MAIN_LIGHTING_MODES,
  AULA_POLLING_RATES,
  AULA_CONFIG_USAGE,
  AULA_CONFIG_USAGE_PAGE,
  AULA_HERO_68_XS_KEYS,
  AULA_INFO_PARAM,
  AULA_PARAM,
  AULA_REPORT_ID,
  aulaCodeToPollingRate,
  aulaLayerSystem,
  aulaPollingRateToCode,
  aulaProduct,
  decodeAulaAdvancedKey,
  decodeAulaAdvancedKeyCaps,
  decodeAulaBattery,
  decodeAulaDeadzoneRecords,
  decodeAulaFirmwareVersion,
  decodeAulaKeyRgbRecords,
  decodeAulaKeymapRecords,
  decodeAulaLighting,
  decodeAulaMacroCapacity,
  decodeAulaModelId,
  decodeAulaRapidTriggerRecords,
  decodeAulaReport09,
  decodeAulaTravelRecords,
  decodeAulaV3Event,
  decodeAulaV3Reply,
  encodeAulaAck,
  encodeAulaAdvancedKey,
  encodeAulaDeadzoneRecords,
  encodeAulaKeyIdBatches,
  encodeAulaKeyRgbRecords,
  encodeAulaKeymapRecords,
  encodeAulaLighting,
  encodeAulaRapidTriggerRecords,
  encodeAulaTravelRecords,
  encodeAulaV3Request,
  fragmentAulaPacket,
  type AulaAdvancedKeyConfig,
  type AulaBatteryStatus,
  type AulaKeyDeadzoneEntry,
  type AulaKeyRapidTriggerEntry,
  type AulaKeyRgbEntry,
  type AulaKeyTravelEntry,
  type AulaKeyboardState,
  type AulaKeymapEntry,
  type AulaLightingState,
  type AulaLightingZone,
  type AulaProduct,
  type AulaSystemMode,
  type AulaV3Event,
  type AulaV3Packet,
} from "@openmouse/keyboard-protocol/aula";

const ACK_TIMEOUT_MS = 100;
const ACK_MAX_ATTEMPTS = 10;
const REPLY_TIMEOUT_MS = 1000;
const DEFAULT_PROFILE_COUNT = 3;

function hasConfigCollection(collections: readonly HIDCollectionInfo[]): boolean {
  return collections.some(
    (collection) =>
      (collection.usagePage === AULA_CONFIG_USAGE_PAGE && collection.usage === AULA_CONFIG_USAGE)
      || hasConfigCollection(collection.children),
  );
}

/**
 * WebHID client for AULA Bytech V3 / Wireless8K keyboards (currently the
 * AULA HERO 68 XS via its 8K wireless receiver, USB 372E:106C).
 */

const AULA_CUSTOM_MODE = AULA_MAIN_LIGHTING_MODES.indexOf("Custom");
const AULA_MAIN_LIGHTING_EFFECTS = AULA_MAIN_LIGHTING_MODES
  .map((label, mode) => ({ id: String(mode), label }))
  .filter((effect) => Number(effect.id) !== AULA_CUSTOM_MODE);

export class AulaKeyboardHidClient {
  readonly device: HIDDevice;
  private queue: Promise<unknown> = Promise.resolve();
  private listening = false;
  private txSeq = 1;
  private receiverConnected = true;
  private verifiedModelId: bigint | null = null;
  private linkEpoch = 0;
  private rxChunks: Uint8Array[] = [];
  private rxExpectedTotal = 0;
  private rxExpectedIndex = 0;
  private pendingAck: {
    seq: number;
    total: number;
    index: number;
    resolve: () => void;
  } | null = null;
  private pendingReply: {
    cmd: number;
    param: number;
    pages: number;
    page: number;
    resolve: (packet: AulaV3Packet) => void;
    reject: (error: Error) => void;
  } | null = null;
  private readonly eventListeners = new Set<(event: AulaV3Event) => void>();
  private readonly onInputReport = (event: HIDInputReportEvent) => {
    this.handleInputReport(event);
  };

  constructor(device: HIDDevice) {
    this.device = device;
  }

  static productFor(device: HIDDevice): AulaProduct | undefined {
    const product = aulaProduct(device.vendorId, device.productId);
    if (!product) return undefined;
    // Native adapters report no collections; WebHID must expose 0xFF60:0x61.
    return device.collections.length === 0 || hasConfigCollection(device.collections) ? product : undefined;
  }

  static isSupported(device: HIDDevice): boolean {
    return AulaKeyboardHidClient.productFor(device) !== undefined;
  }

  private requireProduct(): AulaProduct {
    const product = AulaKeyboardHidClient.productFor(this.device);
    if (!product) throw new Error("Not a supported AULA Wireless8K keyboard interface.");
    return product;
  }

  onEvent(listener: (event: AulaV3Event) => void): () => void {
    this.eventListeners.add(listener);
    return () => { this.eventListeners.delete(listener); };
  }

  async open(): Promise<void> {
    this.requireProduct();
    if (!this.device.opened) await this.device.open();
    if (!this.listening) {
      this.device.addEventListener("inputreport", this.onInputReport);
      this.listening = true;
    }
  }

  async close(): Promise<void> {
    await this.run(async () => {
      if (this.listening) {
        this.device.removeEventListener("inputreport", this.onInputReport);
        this.listening = false;
      }
      this.pendingAck = null;
      this.pendingReply?.reject(new Error("AULA device closed."));
      this.pendingReply = null;
      this.verifiedModelId = null;
      this.resetRx();
      if (this.device.opened) await this.device.close();
    });
  }

  private async ensureVerifiedModel(): Promise<{ product: AulaProduct; modelHex: string }> {
    const product = this.requireProduct();
    await this.open();
    if (this.verifiedModelId === product.modelId) {
      return {
        product,
        modelHex: product.modelId.toString(16).toUpperCase().padStart(12, "0"),
      };
    }
    const epoch = this.linkEpoch;
    const modelReply = await this.exchange({
      cmd: AULA_COMMAND.readInfo,
      param: AULA_INFO_PARAM.modelId,
      data: [0, 0, 0, 0, 0, 0],
    });
    const model = decodeAulaModelId(modelReply.data);
    if (model.id !== product.modelId) {
      this.verifiedModelId = null;
      throw new Error(`Unsupported AULA model ID 0x${model.hex} on shared 8K receiver.`);
    }
    if (epoch !== this.linkEpoch) throw new Error("The AULA receiver link changed while the model was read.");
    this.verifiedModelId = model.id;
    return { product, modelHex: model.hex };
  }

  async readStatus(): Promise<KeyboardStatus> {
    return this.run(async () => {
      this.verifiedModelId = null;
      const { product, modelHex } = await this.ensureVerifiedModel();

      const fwReply = await this.exchange({
        cmd: AULA_COMMAND.readInfo,
        param: AULA_INFO_PARAM.firmwareVersion,
        data: [0, 0],
      });
      const fw = decodeAulaFirmwareVersion(fwReply.data);

      const batteryReply = await this.tryExchange({ cmd: AULA_COMMAND.readBattery, param: 0x00 });
      const battery: AulaBatteryStatus | null = batteryReply ? decodeAulaBattery(batteryReply.data) : null;

      const macroCapReply = await this.tryExchange({ cmd: AULA_COMMAND.readInfo, param: AULA_INFO_PARAM.macroCapacity });
      const advCapReply = await this.tryExchange({ cmd: AULA_COMMAND.readInfo, param: AULA_INFO_PARAM.advancedKeyCaps });
      const minRtReply = await this.tryExchange({ cmd: AULA_COMMAND.readInfo, param: AULA_INFO_PARAM.minRtUm });
      const stepReply = await this.tryExchange({ cmd: AULA_COMMAND.readInfo, param: AULA_INFO_PARAM.travelStepUm });
      const extReply = await this.tryExchange({ cmd: AULA_COMMAND.readInfo, param: AULA_INFO_PARAM.extendedCaps });

      const profileReply = await this.tryExchange({ cmd: AULA_COMMAND.readProfile, param: 0x00 });
      const activeProfile = profileReply ? profileReply.data[0]! : null;
      const extProfileCount = extReply ? extReply.data[18]! : 0;
      const profileCount = extProfileCount > 0 ? extProfileCount : DEFAULT_PROFILE_COUNT;

      const systemReply = await this.tryExchange({ cmd: AULA_COMMAND.readParam, param: AULA_PARAM.systemMode });
      const systemMode: AulaSystemMode | null = systemReply
        ? (systemReply.data[0] === 1 ? "macOS" : "Windows")
        : null;

      const pollingReply = await this.tryExchange({ cmd: AULA_COMMAND.readParam, param: AULA_PARAM.pollingRate });
      const pollingRateHz = pollingReply ? aulaCodeToPollingRate(pollingReply.data[0]!) : null;

      const winLockReply = await this.tryExchange({ cmd: AULA_COMMAND.readParam, param: AULA_PARAM.winLock });
      const comboReply = await this.tryExchange({ cmd: AULA_COMMAND.readParam, param: AULA_PARAM.comboOptimization });
      const calibReply = await this.tryExchange({ cmd: AULA_COMMAND.readParam, param: AULA_PARAM.autoCalibration });
      const lowPowerReply = await this.tryExchange({ cmd: AULA_COMMAND.readParam, param: AULA_PARAM.lowPower });
      const sleepReply = await this.tryExchange({ cmd: AULA_COMMAND.readParam, param: AULA_PARAM.sleepTimeout });

      const mainLightReply = await this.tryExchange({ cmd: AULA_COMMAND.readParam, param: AULA_PARAM.mainLighting });
      const sideLightReply = await this.tryExchange({ cmd: AULA_COMMAND.readParam, param: AULA_PARAM.sideLighting });

      const state: AulaKeyboardState = {
        modelId: modelHex,
        firmwareRaw: fw.raw,
        firmwareLabel: fw.label,
        battery,
        connected: this.receiverConnected,
        systemMode,
        pollingRateHz,
        winLock: winLockReply ? winLockReply.data[0] !== 0 : null,
        comboOptimization: comboReply ? comboReply.data[0] !== 0 : null,
        autoCalibration: calibReply ? calibReply.data[0] !== 0 : null,
        lowPower: lowPowerReply ? lowPowerReply.data[0] !== 0 : null,
        sleepTimeout: sleepReply ? ((sleepReply.data[0]! << 8) | sleepReply.data[1]!) : null,
        macroCapacityBytes: macroCapReply ? decodeAulaMacroCapacity(macroCapReply.data) : null,
        minRtUm: minRtReply ? minRtReply.data[0]! : null,
        travelStepUm: stepReply ? stepReply.data[0]! : null,
        advancedKeyCaps: advCapReply ? decodeAulaAdvancedKeyCaps(advCapReply.data) : null,
        mainLighting: mainLightReply && mainLightReply.len >= 7 ? decodeAulaLighting(mainLightReply.payload) : null,
        sideLighting: sideLightReply && sideLightReply.len >= 7 ? decodeAulaLighting(sideLightReply.payload) : null,
        verified: product.verified,
      };

      return {
        brand: "AULA",
        name: product.name,
        connectionType: "Wireless",
        connectionDetail: this.receiverConnected ? "2.4 GHz 8K receiver" : "2.4 GHz 8K receiver (keyboard disconnected)",
        firmware: [fw.label],
        firmwareVersion: fw.label,
        layout: "68-key ANSI",
        serial: null,
        activeProfile,
        profileCount,
        profileNames: Array.from({ length: profileCount }, () => null),
        aula: state,
        pollingRateHz,
        supportedPollingRates: [...AULA_POLLING_RATES],
        brightness: state.mainLighting
          ? { value: state.mainLighting.brightness, min: 0, max: AULA_MAIN_LIGHTING_MAX_BRIGHTNESS }
          : null,
        lightingEffects: state.mainLighting ? AULA_MAIN_LIGHTING_EFFECTS : [],
        lightingEffect: state.mainLighting && state.mainLighting.mode !== AULA_CUSTOM_MODE ? String(state.mainLighting.mode) : null,
        ui: {
          family: "aula-wireless8k",
          settingsReady: false,
          defaultDisplayName: product.name,
        },
      };
    });
  }

  /** Sets USB/wireless polling rate (`125..8000` Hz) and verifies via independent read-back (`0x84 0x17`). */
  async setPollingRate(hz: number): Promise<number> {
    const code = aulaPollingRateToCode(hz);
    return this.run(async () => {
      await this.ensureVerifiedModel();
      await this.exchange({ cmd: AULA_COMMAND.writeParam, param: AULA_PARAM.pollingRate, data: [code] });
      const check = await this.exchange({ cmd: AULA_COMMAND.readParam, param: AULA_PARAM.pollingRate });
      const actual = aulaCodeToPollingRate(check.data[0]!);
      if (actual !== hz) throw new Error(`AULA polling rate write did not persist (expected ${hz}, read ${actual}).`);
      return actual;
    });
  }

  /** Switches active onboard profile (`0..2`) and verifies via independent read-back (`0x90 0x00`). */
  async setActiveProfile(index: number): Promise<number> {
    if (!Number.isInteger(index) || index < 0 || index >= DEFAULT_PROFILE_COUNT) {
      throw new RangeError(`AULA profile index ${index} out of range (0..${DEFAULT_PROFILE_COUNT - 1}).`);
    }
    return this.run(async () => {
      await this.ensureVerifiedModel();
      await this.exchange({ cmd: AULA_COMMAND.writeProfile, param: 0x00, data: [index] });
      const check = await this.exchange({ cmd: AULA_COMMAND.readProfile, param: 0x00 });
      const actual = check.data[0]!;
      if (actual !== index) throw new Error(`AULA profile switch did not persist (expected ${index}, read ${actual}).`);
      return actual;
    });
  }

  /** Switches OS mode (`Windows` or `macOS`) and verifies via independent read-back (`0x84 0x11`). */
  async setSystemMode(mode: AulaSystemMode): Promise<AulaSystemMode> {
    const wire = mode === "macOS" ? 1 : 0;
    return this.run(async () => {
      await this.ensureVerifiedModel();
      await this.exchange({ cmd: AULA_COMMAND.writeParam, param: AULA_PARAM.systemMode, data: [wire] });
      const check = await this.exchange({ cmd: AULA_COMMAND.readParam, param: AULA_PARAM.systemMode });
      if (check.data[0] !== wire) throw new Error("AULA system mode write did not persist.");
      return mode;
    });
  }

  /**
   * Writes main or side zone lighting (`0x04 0x01` / `0x04 0x06`) and returns
   * the independently read-back state (capturing firmware speed normalization).
   */
  async setLighting(zone: AulaLightingZone, state: AulaLightingState): Promise<AulaLightingState> {
    const data = encodeAulaLighting(zone, state);
    return this.run(async () => {
      await this.ensureVerifiedModel();
      return this.writeLightingNow(zone, state, data);
    });
  }

  private async writeLightingNow(zone: AulaLightingZone, state: AulaLightingState, data = encodeAulaLighting(zone, state)): Promise<AulaLightingState> {
    const param = zone === "main" ? AULA_PARAM.mainLighting : AULA_PARAM.sideLighting;
    await this.exchange({ cmd: AULA_COMMAND.writeParam, param, data });
    const check = await this.exchange({ cmd: AULA_COMMAND.readParam, param });
    const actual = decodeAulaLighting(check.payload.length >= 7 ? check.payload : check.data.subarray(0, 7));
    if (actual.mode !== state.mode) {
      throw new Error(`AULA ${zone} lighting mode write did not persist (expected ${state.mode}, read ${actual.mode}).`);
    }
    return actual;
  }

  async setBrightness(value: number): Promise<number> {
    if (!Number.isInteger(value) || value < 0 || value > AULA_MAIN_LIGHTING_MAX_BRIGHTNESS) {
      throw new RangeError(`AULA brightness must be a whole number from 0 to ${AULA_MAIN_LIGHTING_MAX_BRIGHTNESS}.`);
    }
    const actual = await this.updateMainLighting((main) => ({ ...main, brightness: value }));
    if (actual.brightness !== value) {
      throw new Error(`AULA brightness write did not persist (expected ${value}, read ${actual.brightness}).`);
    }
    return actual.brightness;
  }

  async setLightingEffect(id: string): Promise<void> {
    if (!AULA_MAIN_LIGHTING_EFFECTS.some((effect) => effect.id === id)) {
      throw new RangeError(`Unknown AULA lighting effect "${id}".`);
    }
    await this.updateMainLighting((main) => ({ ...main, mode: Number(id) }));
  }

  private updateMainLighting(change: (main: AulaLightingState) => AulaLightingState): Promise<AulaLightingState> {
    return this.run(async () => {
      await this.ensureVerifiedModel();
      const reply = await this.exchange({ cmd: AULA_COMMAND.readParam, param: AULA_PARAM.mainLighting });
      if (reply.len < 7) throw new Error("The AULA keyboard did not report its main lighting.");
      return this.writeLightingNow("main", change(decodeAulaLighting(reply.payload)));
    });
  }

  async readKeymap(
    layer = 0,
    system = 0,
    keyIds: readonly number[] = AULA_HERO_68_XS_KEYS.map((key) => key.keyId),
  ): Promise<AulaKeymapEntry[]> {
    const ls = aulaLayerSystem(layer, system);
    const batches = encodeAulaKeyIdBatches(keyIds, 6);
    return this.run(async () => {
      await this.open();
      const entries: AulaKeymapEntry[] = [];
      for (let i = 0; i < batches.length; i += 1) {
        const reply = await this.exchange({
          cmd: AULA_COMMAND.readKeymap,
          param: ls,
          pages: batches.length,
          page: i,
          data: batches[i]!,
        });
        entries.push(...decodeAulaKeymapRecords(reply.payload));
      }
      return entries;
    });
  }

  async setKeymap(layer: number, system: number, entries: readonly AulaKeymapEntry[]): Promise<AulaKeymapEntry[]> {
    const ls = aulaLayerSystem(layer, system);
    const batches = encodeAulaKeymapRecords(entries);
    return this.run(async () => {
      await this.ensureVerifiedModel();
      for (let i = 0; i < batches.length; i += 1) {
        await this.exchange({
          cmd: AULA_COMMAND.writeKeymap,
          param: ls,
          pages: batches.length,
          page: i,
          data: batches[i]!,
        });
      }
      const readBatches = encodeAulaKeyIdBatches(entries.map((entry) => entry.keyId), 6);
      const confirmed: AulaKeymapEntry[] = [];
      for (let i = 0; i < readBatches.length; i += 1) {
        const reply = await this.exchange({
          cmd: AULA_COMMAND.readKeymap,
          param: ls,
          pages: readBatches.length,
          page: i,
          data: readBatches[i]!,
        });
        confirmed.push(...decodeAulaKeymapRecords(reply.payload));
      }
      return confirmed;
    });
  }

  async readKeyTravel(layer: number, system: number, keyIds: readonly number[]): Promise<AulaKeyTravelEntry[]> {
    const ls = aulaLayerSystem(layer, system);
    const batches = encodeAulaKeyIdBatches(keyIds, 5);
    return this.run(async () => {
      await this.open();
      const entries: AulaKeyTravelEntry[] = [];
      for (let i = 0; i < batches.length; i += 1) {
        const reply = await this.exchange({
          cmd: AULA_COMMAND.readTravel,
          param: ls,
          pages: batches.length,
          page: i,
          data: batches[i]!,
        });
        entries.push(...decodeAulaTravelRecords(reply.payload));
      }
      return entries;
    });
  }

  async setKeyTravel(layer: number, system: number, entries: readonly AulaKeyTravelEntry[]): Promise<AulaKeyTravelEntry[]> {
    const ls = aulaLayerSystem(layer, system);
    const batches = encodeAulaTravelRecords(entries);
    return this.run(async () => {
      await this.ensureVerifiedModel();
      for (let i = 0; i < batches.length; i += 1) {
        await this.exchange({
          cmd: AULA_COMMAND.writeTravel,
          param: ls,
          pages: batches.length,
          page: i,
          data: batches[i]!,
        });
      }
      const readBatches = encodeAulaKeyIdBatches(entries.map((entry) => entry.keyId), 5);
      const confirmed: AulaKeyTravelEntry[] = [];
      for (let i = 0; i < readBatches.length; i += 1) {
        const reply = await this.exchange({
          cmd: AULA_COMMAND.readTravel,
          param: ls,
          pages: readBatches.length,
          page: i,
          data: readBatches[i]!,
        });
        confirmed.push(...decodeAulaTravelRecords(reply.payload));
      }
      return confirmed;
    });
  }

  async readRapidTrigger(layer: number, system: number, keyIds: readonly number[]): Promise<AulaKeyRapidTriggerEntry[]> {
    const ls = aulaLayerSystem(layer, system);
    const batches = encodeAulaKeyIdBatches(keyIds, 8);
    return this.run(async () => {
      await this.open();
      const entries: AulaKeyRapidTriggerEntry[] = [];
      for (let i = 0; i < batches.length; i += 1) {
        const reply = await this.exchange({
          cmd: AULA_COMMAND.readRapidTrigger,
          param: ls,
          pages: batches.length,
          page: i,
          data: batches[i]!,
        });
        entries.push(...decodeAulaRapidTriggerRecords(reply.payload));
      }
      return entries;
    });
  }

  async setRapidTrigger(
    layer: number,
    system: number,
    entries: readonly AulaKeyRapidTriggerEntry[],
  ): Promise<AulaKeyRapidTriggerEntry[]> {
    const ls = aulaLayerSystem(layer, system);
    const batches = encodeAulaRapidTriggerRecords(entries);
    return this.run(async () => {
      await this.ensureVerifiedModel();
      for (let i = 0; i < batches.length; i += 1) {
        await this.exchange({
          cmd: AULA_COMMAND.writeRapidTrigger,
          param: ls,
          pages: batches.length,
          page: i,
          data: batches[i]!,
        });
      }
      const readBatches = encodeAulaKeyIdBatches(entries.map((entry) => entry.keyId), 8);
      const confirmed: AulaKeyRapidTriggerEntry[] = [];
      for (let i = 0; i < readBatches.length; i += 1) {
        const reply = await this.exchange({
          cmd: AULA_COMMAND.readRapidTrigger,
          param: ls,
          pages: readBatches.length,
          page: i,
          data: readBatches[i]!,
        });
        confirmed.push(...decodeAulaRapidTriggerRecords(reply.payload));
      }
      return confirmed;
    });
  }

  async readDeadzone(keyIds: readonly number[]): Promise<AulaKeyDeadzoneEntry[]> {
    const batches = encodeAulaKeyIdBatches(keyIds, 8);
    return this.run(async () => {
      await this.open();
      const entries: AulaKeyDeadzoneEntry[] = [];
      for (let i = 0; i < batches.length; i += 1) {
        const reply = await this.exchange({
          cmd: AULA_COMMAND.readDeadzone,
          param: 0x00,
          pages: batches.length,
          page: i,
          data: batches[i]!,
        });
        entries.push(...decodeAulaDeadzoneRecords(reply.payload));
      }
      return entries;
    });
  }

  async setDeadzone(entries: readonly AulaKeyDeadzoneEntry[]): Promise<AulaKeyDeadzoneEntry[]> {
    const batches = encodeAulaDeadzoneRecords(entries);
    return this.run(async () => {
      await this.ensureVerifiedModel();
      for (let i = 0; i < batches.length; i += 1) {
        await this.exchange({
          cmd: AULA_COMMAND.writeDeadzone,
          param: 0x00,
          pages: batches.length,
          page: i,
          data: batches[i]!,
        });
      }
      const readBatches = encodeAulaKeyIdBatches(entries.map((entry) => entry.keyId), 8);
      const confirmed: AulaKeyDeadzoneEntry[] = [];
      for (let i = 0; i < readBatches.length; i += 1) {
        const reply = await this.exchange({
          cmd: AULA_COMMAND.readDeadzone,
          param: 0x00,
          pages: readBatches.length,
          page: i,
          data: readBatches[i]!,
        });
        confirmed.push(...decodeAulaDeadzoneRecords(reply.payload));
      }
      return confirmed;
    });
  }

  async readPerKeyRgb(keyIds: readonly number[]): Promise<AulaKeyRgbEntry[]> {
    const batches = encodeAulaKeyIdBatches(keyIds, 5);
    return this.run(async () => {
      await this.open();
      const entries: AulaKeyRgbEntry[] = [];
      for (let i = 0; i < batches.length; i += 1) {
        const reply = await this.exchange({
          cmd: AULA_COMMAND.readKeyRgb,
          param: 0x00,
          pages: batches.length,
          page: i,
          data: batches[i]!,
        });
        entries.push(...decodeAulaKeyRgbRecords(reply.payload));
      }
      return entries;
    });
  }

  async setPerKeyRgb(entries: readonly AulaKeyRgbEntry[]): Promise<AulaKeyRgbEntry[]> {
    const batches = encodeAulaKeyRgbRecords(entries);
    return this.run(async () => {
      await this.ensureVerifiedModel();
      for (let i = 0; i < batches.length; i += 1) {
        await this.exchange({
          cmd: AULA_COMMAND.writeKeyRgb,
          param: 0x00,
          pages: batches.length,
          page: i,
          data: batches[i]!,
        });
      }
      const readBatches = encodeAulaKeyIdBatches(entries.map((entry) => entry.keyId), 5);
      const confirmed: AulaKeyRgbEntry[] = [];
      for (let i = 0; i < readBatches.length; i += 1) {
        const reply = await this.exchange({
          cmd: AULA_COMMAND.readKeyRgb,
          param: 0x00,
          pages: readBatches.length,
          page: i,
          data: readBatches[i]!,
        });
        confirmed.push(...decodeAulaKeyRgbRecords(reply.payload));
      }
      return confirmed;
    });
  }

  async readAdvancedKey(layer: number, system: number, keyId: number): Promise<AulaAdvancedKeyConfig | null> {
    const ls = aulaLayerSystem(layer, system);
    return this.run(async () => {
      await this.open();
      const reply = await this.exchange({
        cmd: AULA_COMMAND.readAdvancedKey,
        param: ls,
        data: [(keyId >> 8) & 0xff, keyId & 0xff],
      });
      return decodeAulaAdvancedKey(reply.aux, reply.payload);
    });
  }

  async setAdvancedKey(layer: number, system: number, config: AulaAdvancedKeyConfig): Promise<void> {
    const ls = aulaLayerSystem(layer, system);
    const { aux, data } = encodeAulaAdvancedKey(config);
    return this.run(async () => {
      await this.ensureVerifiedModel();
      await this.exchange({ cmd: AULA_COMMAND.writeAdvancedKey, param: ls, aux, data });
    });
  }

  private async tryExchange(options: Parameters<typeof encodeAulaV3Request>[0]): Promise<AulaV3Packet | null> {
    try {
      return await this.exchange(options);
    } catch {
      return null;
    }
  }

  private async exchange(options: Parameters<typeof encodeAulaV3Request>[0]): Promise<AulaV3Packet> {
    const cmd = options.cmd & 0xff;
    const param = (options.param ?? 0) & 0xff;
    const pages = (options.pages ?? 1) & 0xff;
    const page = (options.page ?? 0) & 0xff;
    const txPacket = encodeAulaV3Request(options);

    let replyTimer: ReturnType<typeof setTimeout> | null = null;
    const replyPromise = new Promise<AulaV3Packet>((resolve, reject) => {
      this.pendingReply = {
        cmd,
        param,
        pages,
        page,
        resolve: (packet) => {
          if (replyTimer) clearTimeout(replyTimer);
          resolve(packet);
        },
        reject: (error) => {
          if (replyTimer) clearTimeout(replyTimer);
          reject(error);
        },
      };
    });
    replyPromise.catch(() => undefined);

    try {
      await this.sendFragmented(txPacket);
    } catch (error) {
      this.pendingReply?.reject(error instanceof Error ? error : new Error(String(error)));
      this.pendingReply = null;
      throw error;
    }

    if (this.pendingReply) {
      const pending = this.pendingReply;
      replyTimer = setTimeout(() => {
        if (this.pendingReply === pending) {
          this.pendingReply = null;
          pending.reject(new Error(`AULA command 0x${cmd.toString(16)} param 0x${param.toString(16)} timed out.`));
        }
      }, REPLY_TIMEOUT_MS);
    }
    return replyPromise;
  }

  private async sendFragmented(txPacket: Uint8Array): Promise<void> {
    const { fragments, nextSeq } = fragmentAulaPacket(txPacket, this.txSeq);
    this.txSeq = nextSeq;

    for (const fragment of fragments) {
      let acked = false;
      for (let attempt = 0; attempt < ACK_MAX_ATTEMPTS; attempt += 1) {
        const ackPromise = new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => {
            if (this.pendingAck?.seq === fragment.seq && this.pendingAck.index === fragment.index) {
              this.pendingAck = null;
            }
            resolve(false);
          }, ACK_TIMEOUT_MS);
          this.pendingAck = {
            seq: fragment.seq,
            total: fragment.total,
            index: fragment.index,
            resolve: () => {
              clearTimeout(timer);
              resolve(true);
            },
          };
        });
        await this.device.sendReport(AULA_REPORT_ID, fragment.frame);
        if (await ackPromise) {
          acked = true;
          break;
        }
      }
      if (!acked) {
        throw new Error(`AULA fragment ${fragment.index}/${fragment.total} was not acknowledged.`);
      }
    }
  }

  private handleInputReport(event: HIDInputReportEvent): void {
    if (event.reportId !== AULA_REPORT_ID) return;
    const frame = decodeAulaReport09(event.data);
    if (!frame) return;

    if (frame.kind === "receiver-link") {
      this.receiverConnected = frame.connected;
      this.verifiedModelId = null;
      this.linkEpoch += 1;
      this.emitEvent({ kind: "link", connected: frame.connected });
      return;
    }

    if (frame.kind === "ack") {
      if (
        this.pendingAck
        && this.pendingAck.seq === frame.seq
        && this.pendingAck.total === frame.total
        && this.pendingAck.index === frame.index
      ) {
        const ack = this.pendingAck;
        this.pendingAck = null;
        ack.resolve();
      }
      return;
    }

    // Inbound data fragment: acknowledge immediately and reassemble in order.
    const ack = encodeAulaAck(frame.seq, frame.total, frame.index);
    void this.device.sendReport(AULA_REPORT_ID, ack).catch(() => {});

    if (frame.index === 1) {
      this.rxChunks = [frame.data];
      this.rxExpectedTotal = frame.total;
      this.rxExpectedIndex = 2;
    } else if (frame.total === this.rxExpectedTotal && frame.index === this.rxExpectedIndex) {
      this.rxChunks.push(frame.data);
      this.rxExpectedIndex += 1;
    } else {
      this.resetRx();
      return;
    }

    if (frame.index === this.rxExpectedTotal) {
      const totalLen = this.rxChunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const assembled = new Uint8Array(totalLen);
      let offset = 0;
      for (const chunk of this.rxChunks) {
        assembled.set(chunk, offset);
        offset += chunk.length;
      }
      this.resetRx();
      this.handleV3Body(assembled);
    }
  }

  private handleV3Body(body: Uint8Array): void {
    const packet = decodeAulaV3Reply(body);
    if (!packet) return;

    if (packet.cmd === 0xfe) {
      const event = decodeAulaV3Event(packet);
      if (event) {
        if (event.kind === "link") {
          this.receiverConnected = event.connected;
          this.verifiedModelId = null;
          this.linkEpoch += 1;
        }
        this.emitEvent(event);
      }
      return;
    }

    if (
      this.pendingReply
      && this.pendingReply.cmd === packet.cmd
      && this.pendingReply.param === packet.param
      && this.pendingReply.pages === packet.pages
      && this.pendingReply.page === packet.page
    ) {
      const pending = this.pendingReply;
      this.pendingReply = null;
      pending.resolve(packet);
    }
  }

  private emitEvent(event: AulaV3Event): void {
    for (const listener of this.eventListeners) listener(event);
  }

  private resetRx(): void {
    this.rxChunks = [];
    this.rxExpectedTotal = 0;
    this.rxExpectedIndex = 0;
  }

  private async run<T>(action: () => Promise<T>): Promise<T> {
    const result = this.queue.then(action, action);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }
}
