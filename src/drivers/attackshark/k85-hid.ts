import type { KeyboardStatus } from "../keyboard-types.ts";
import {
  ATTACK_SHARK_K85_DEVICE_ID,
  ATTACK_SHARK_K85_PRODUCT_ID,
  ATTACK_SHARK_VENDOR_ID,
  ATTACK_SHARK_YC_CONFIG_USAGE,
  ATTACK_SHARK_YC_CONFIG_USAGE_PAGE,
  YC500_CALIBRATION_PAGE_COUNT,
  YC500_FEATURE_REPORT_ID,
  YC500_KEYMAP_PAGE_COUNT,
  YC500_KEYMAP_SLOT_COUNT,
  YC500_MACRO_CHUNK_SIZE,
  YC500_MACRO_PAGE_COUNT,
  YC500_MAGNETISM_PAGE_COUNT,
  YC500_MAGNETISM_SLOT_COUNT,
  YC500_MAGNETISM_SUBOP,
  YC500_MAGNETISM_VALUES_PER_WRITE_PAGE,
  YC500_MAGNETISM_WRITE_PAGE_COUNT,
  type Yc500KeymapEntry,
  type Yc500Lighting,
  type Yc500MagnetismMode,
  type Yc500SleepTime,
  yc500BuildCalibrationReadPage,
  yc500BuildCalibrationToggle,
  yc500BuildGetDebounce,
  yc500BuildGetInfo,
  yc500BuildGetLighting,
  yc500BuildGetMagnetismMode,
  yc500BuildGetProfile,
  yc500BuildGetSleep,
  yc500BuildGetVersion,
  yc500BuildKeymapReadPage,
  yc500BuildLightingWrite,
  yc500BuildMacroReadPage,
  yc500BuildMacroWriteChunk,
  yc500BuildMagnetismReadPage,
  yc500BuildMagnetismWritePage,
  yc500BuildMagnetismWriteSlot,
  yc500DecodeCalibrationPage,
  yc500DecodeDebounce,
  yc500DecodeDeviceInfo,
  yc500DecodeKeymapPage,
  yc500DecodeLighting,
  yc500DecodeMagnetismMode,
  yc500DecodeMagnetismModeSetting,
  yc500DecodeMagnetismPage,
  yc500DecodeProfile,
  yc500DecodeSleep,
  yc500DecodeVersion,
  yc500EncodeDeadzoneMm,
  yc500EncodeTravelMm,
  yc500JoinMacroPages,
  yc500MacroChunkCount,
  yc500ProfileSlot,
  yc500DecodeDeadzoneMm,
  yc500DecodeTravelMm,
} from "../../attackshark/index.ts";

function formatUsbVersion(version: number): string {
  return `${version >> 8}.${(version & 0xff).toString().padStart(2, "0")}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * WebHID client for the Attack Shark K85 on its vendor collection.
 *
 * The K85 shares VID 0x3151 and the FFFF:0002 collection with other Attack
 * Shark boards, so a descriptor match is only a candidate: the client verifies
 * the internal model id (1466) from GET_INFOR before presenting itself.
 */
export class AttackSharkK85KeyboardHidClient {
  readonly device: HIDDevice;
  private identityVerified = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(device: HIDDevice) {
    this.device = device;
  }

  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation);
    this.queue = next.catch(() => undefined);
    return next;
  }

  static isSupported(device: HIDDevice): boolean {
    return device.vendorId === ATTACK_SHARK_VENDOR_ID
      && device.productId === ATTACK_SHARK_K85_PRODUCT_ID
      && this.hasConfigCollection(device.collections);
  }

  private static hasConfigCollection(collections: readonly HIDCollectionInfo[]): boolean {
    return collections.some((collection) =>
      (collection.usagePage === ATTACK_SHARK_YC_CONFIG_USAGE_PAGE && collection.usage === ATTACK_SHARK_YC_CONFIG_USAGE)
      || this.hasConfigCollection(collection.children));
  }

  async open(): Promise<void> {
    if (!AttackSharkK85KeyboardHidClient.isSupported(this.device)) throw new Error("Not an Attack Shark K85 configuration interface.");
    if (!this.device.opened) await this.device.open();
  }

  async close(): Promise<void> {
    if (this.device.opened) await this.device.close();
  }

  private async transfer(frame: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
    await this.device.sendFeatureReport(YC500_FEATURE_REPORT_ID, frame);
    const view = await this.device.receiveFeatureReport(YC500_FEATURE_REPORT_ID);
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
  }

  readStatus(): Promise<KeyboardStatus> {
    return this.serialized(() => this.readStatusInternal());
  }

  private async readStatusInternal(): Promise<KeyboardStatus> {
    await this.open();
    const identity = yc500DecodeDeviceInfo(await this.transfer(yc500BuildGetInfo()));
    if (identity.deviceId !== ATTACK_SHARK_K85_DEVICE_ID) {
      throw new Error(`The K85 USB ID answered as an unexpected keyboard model (${identity.deviceId}).`);
    }
    const version = yc500DecodeVersion(await this.transfer(yc500BuildGetVersion()));
    const profile = yc500ProfileSlot(yc500DecodeProfile(await this.transfer(yc500BuildGetProfile())));
    this.identityVerified = true;
    return {
      brand: "Attack Shark",
      name: "Attack Shark K85",
      ui: { family: "attackshark", defaultDisplayName: "Attack Shark K85", settingsReady: true },
      connectionType: "Wired",
      connectionDetail: "USB",
      firmware: version === null ? [] : [`USB ${formatUsbVersion(version)}`],
      firmwareVersion: version === null ? null : formatUsbVersion(version),
      layout: null,
      serial: null,
      activeProfile: profile,
      profileCount: null,
      profileNames: [],
    };
  }

  private async ensureIdentity(): Promise<void> {
    if (!this.identityVerified) await this.readStatusInternal();
  }

  /** Read one 128-value magnetism column as raw one-byte firmware values. */
  private async readMagnetismInternal(subop: number): Promise<number[]> {
    await this.ensureIdentity();
    await this.open();
    const values: number[] = [];
    for (let page = 0; page < YC500_MAGNETISM_PAGE_COUNT; page += 1) {
      values.push(...yc500DecodeMagnetismPage(await this.transfer(yc500BuildMagnetismReadPage(subop, page))));
    }
    return values.slice(0, YC500_MAGNETISM_SLOT_COUNT);
  }

  readMagnetism(subop: number): Promise<number[]> {
    return this.serialized(() => this.readMagnetismInternal(subop));
  }

  async readTravelMm(): Promise<number[]> {
    return (await this.readMagnetism(YC500_MAGNETISM_SUBOP.travel)).map(yc500DecodeTravelMm);
  }

  async readLiftTravelMm(): Promise<number[]> {
    return (await this.readMagnetism(YC500_MAGNETISM_SUBOP.liftTravel)).map(yc500DecodeTravelMm);
  }

  async readRapidTriggerPressMm(): Promise<number[]> {
    return (await this.readMagnetism(YC500_MAGNETISM_SUBOP.rapidTriggerPress)).map(yc500DecodeTravelMm);
  }

  async readRapidTriggerReleaseMm(): Promise<number[]> {
    return (await this.readMagnetism(YC500_MAGNETISM_SUBOP.rapidTriggerRelease)).map(yc500DecodeTravelMm);
  }

  async readDeadzoneMm(): Promise<number[]> {
    return (await this.readMagnetism(YC500_MAGNETISM_SUBOP.deadzone)).map(yc500DecodeDeadzoneMm);
  }

  async readMagnetismModes(): Promise<Yc500MagnetismMode[]> {
    return (await this.readMagnetism(YC500_MAGNETISM_SUBOP.mode)).map(yc500DecodeMagnetismMode);
  }

  /**
   * Write one raw magnetism value and verify the slot changed while every
   * other slot in the column stayed the same.
   */
  writeMagnetismSlot(subop: number, slot: number, value: number): Promise<number[]> {
    return this.serialized(async () => {
      if (!Number.isInteger(slot) || slot < 0 || slot >= YC500_MAGNETISM_SLOT_COUNT) throw new RangeError("Attack Shark K85 magnetism slot must be 0-127.");
      if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError("Attack Shark K85 magnetism values must be unsigned bytes.");
      await this.ensureIdentity();
      await this.open();
      const before = await this.readMagnetismInternal(subop);
      await this.device.sendFeatureReport(YC500_FEATURE_REPORT_ID, yc500BuildMagnetismWriteSlot(subop, slot, value));
      const after = await this.readMagnetismInternal(subop);
      if (after[slot] !== value) throw new Error("The Attack Shark K85 did not confirm the selected magnetism value.");
      if (after.some((current, index) => index !== slot && current !== before[index])) {
        throw new Error("The Attack Shark K85 changed another magnetism slot unexpectedly.");
      }
      return after;
    });
  }

  writeTravelMm(slot: number, mm: number): Promise<number[]> {
    return this.writeMagnetismSlot(YC500_MAGNETISM_SUBOP.travel, slot, yc500EncodeTravelMm(mm));
  }

  writeLiftTravelMm(slot: number, mm: number): Promise<number[]> {
    return this.writeMagnetismSlot(YC500_MAGNETISM_SUBOP.liftTravel, slot, yc500EncodeTravelMm(mm));
  }

  writeRapidTriggerPressMm(slot: number, mm: number): Promise<number[]> {
    return this.writeMagnetismSlot(YC500_MAGNETISM_SUBOP.rapidTriggerPress, slot, yc500EncodeTravelMm(mm));
  }

  writeRapidTriggerReleaseMm(slot: number, mm: number): Promise<number[]> {
    return this.writeMagnetismSlot(YC500_MAGNETISM_SUBOP.rapidTriggerRelease, slot, yc500EncodeTravelMm(mm));
  }

  writeDeadzoneMm(slot: number, mm: number): Promise<number[]> {
    return this.writeMagnetismSlot(YC500_MAGNETISM_SUBOP.deadzone, slot, yc500EncodeDeadzoneMm(mm));
  }

  /** Read the active profile's keymap for one OS layer. Read-only. */
  readKeymap(layer = 0): Promise<Yc500KeymapEntry[]> {
    return this.serialized(async () => {
      await this.ensureIdentity();
      await this.open();
      const profile = yc500ProfileSlot(yc500DecodeProfile(await this.transfer(yc500BuildGetProfile())));
      const entries: Yc500KeymapEntry[] = [];
      for (let page = 0; page < YC500_KEYMAP_PAGE_COUNT; page += 1) {
        entries.push(...yc500DecodeKeymapPage(await this.transfer(yc500BuildKeymapReadPage(profile, layer, page))));
      }
      return entries.slice(0, YC500_KEYMAP_SLOT_COUNT);
    });
  }

  readLighting(): Promise<Yc500Lighting | null> {
    return this.serialized(async () => {
      await this.ensureIdentity();
      await this.open();
      return yc500DecodeLighting(await this.transfer(yc500BuildGetLighting()));
    });
  }

  readDebounce(): Promise<number | null> {
    return this.serialized(async () => {
      await this.ensureIdentity();
      await this.open();
      return yc500DecodeDebounce(await this.transfer(yc500BuildGetDebounce()));
    });
  }

  readSleepTime(): Promise<Yc500SleepTime | null> {
    return this.serialized(async () => {
      await this.ensureIdentity();
      await this.open();
      return yc500DecodeSleep(await this.transfer(yc500BuildGetSleep()));
    });
  }

  readMagnetismModeSetting(): Promise<"comfort" | "sensitive" | "gaming" | "custom" | null> {
    return this.serialized(async () => {
      await this.ensureIdentity();
      await this.open();
      return yc500DecodeMagnetismModeSetting(await this.transfer(yc500BuildGetMagnetismMode()));
    });
  }

  /** Write main key lighting (the K85 has no side lighting) and verify the read-back. */
  writeLighting(lighting: Yc500Lighting): Promise<Yc500Lighting> {
    return this.serialized(async () => {
      await this.ensureIdentity();
      await this.open();
      const before = yc500DecodeLighting(await this.transfer(yc500BuildGetLighting()));
      if (!before) throw new Error("The Attack Shark K85 did not report its lighting before the write.");
      await this.device.sendFeatureReport(YC500_FEATURE_REPORT_ID, yc500BuildLightingWrite(lighting));
      // The firmware keeps reporting the previous lighting for up to about a
      // second after a write, so retry before calling the write unconfirmed.
      for (let attempt = 0; attempt < 16; attempt += 1) {
        if (attempt > 0) await delay(200);
        const after = yc500DecodeLighting(await this.transfer(yc500BuildGetLighting()));
        if (!after) continue;
        if (after.effect === lighting.effect && after.brightness === lighting.brightness && after.speed === lighting.speed
          && after.option === lighting.option && after.dazzle === lighting.dazzle
          && after.rgb.r === lighting.rgb.r && after.rgb.g === lighting.rgb.g && after.rgb.b === lighting.rgb.b) {
          return after;
        }
      }
      throw new Error("The Attack Shark K85 did not confirm the lighting write.");
    });
  }

  /** Write all 128 values of one magnetism column, committing only the last page. */
  writeMagnetismColumn(subop: number, values: readonly number[]): Promise<number[]> {
    return this.serialized(async () => {
      const snapshot = Array.from(values);
      if (snapshot.length !== YC500_MAGNETISM_SLOT_COUNT) throw new RangeError("Attack Shark K85 magnetism columns must contain exactly 128 values.");
      for (const value of snapshot) {
        if (!Number.isInteger(value) || value < 0 || value > 0xff) throw new RangeError("Attack Shark K85 magnetism values must be unsigned bytes.");
      }
      await this.ensureIdentity();
      await this.open();
      for (let page = 0; page < YC500_MAGNETISM_WRITE_PAGE_COUNT; page += 1) {
        const first = page * YC500_MAGNETISM_VALUES_PER_WRITE_PAGE;
        const pageValues = snapshot.slice(first, first + YC500_MAGNETISM_VALUES_PER_WRITE_PAGE);
        while (pageValues.length < YC500_MAGNETISM_VALUES_PER_WRITE_PAGE) pageValues.push(0);
        await this.device.sendFeatureReport(
          YC500_FEATURE_REPORT_ID,
          yc500BuildMagnetismWritePage(subop, page, pageValues, page === YC500_MAGNETISM_WRITE_PAGE_COUNT - 1),
        );
      }
      const after = await this.readMagnetismInternal(subop);
      if (after.some((value, index) => value !== snapshot[index])) throw new Error("The Attack Shark K85 did not confirm the magnetism column after writing.");
      return after;
    });
  }

  private async readMacroRawInternal(slot: number): Promise<Uint8Array> {
    await this.ensureIdentity();
    await this.open();
    const pages: Uint8Array[] = [];
    for (let page = 0; page < YC500_MACRO_PAGE_COUNT; page += 1) {
      pages.push(await this.transfer(yc500BuildMacroReadPage(slot, page)));
    }
    return yc500JoinMacroPages(pages);
  }

  /** Read one macro slot as the board's 256-byte buffer (four 64-byte pages). */
  readMacroRaw(slot: number): Promise<Uint8Array> {
    return this.serialized(() => this.readMacroRawInternal(slot));
  }

  /** Write a macro buffer in 56-byte chunks and verify it by reading the slot back. */
  writeMacroRaw(slot: number, buffer: Uint8Array): Promise<Uint8Array> {
    return this.serialized(async () => {
      if (buffer.length > 256) throw new RangeError("Attack Shark K85 macros are at most 256 bytes.");
      await this.ensureIdentity();
      await this.open();
      const chunks = Math.max(1, yc500MacroChunkCount(buffer));
      for (let chunk = 0; chunk < chunks; chunk += 1) {
        const data = Array.from(buffer.slice(chunk * YC500_MACRO_CHUNK_SIZE, (chunk + 1) * YC500_MACRO_CHUNK_SIZE));
        while (data.length < YC500_MACRO_CHUNK_SIZE) data.push(0);
        await this.device.sendFeatureReport(
          YC500_FEATURE_REPORT_ID,
          yc500BuildMacroWriteChunk(slot, chunk, data, chunk === chunks - 1),
        );
      }
      const after = await this.readMacroRawInternal(slot);
      if (buffer.some((value, index) => after[index] !== value)) throw new Error("The Attack Shark K85 did not confirm the macro write.");
      return after;
    });
  }

  /** Read the per-key calibration values and their maximums (32 u16 per page). */
  readCalibration(): Promise<{ values: number[]; maximums: number[] }> {
    return this.serialized(async () => {
      await this.ensureIdentity();
      await this.open();
      const values: number[] = [];
      const maximums: number[] = [];
      for (let page = 0; page < YC500_CALIBRATION_PAGE_COUNT; page += 1) {
        values.push(...yc500DecodeCalibrationPage(await this.transfer(yc500BuildCalibrationReadPage("value", page))));
        maximums.push(...yc500DecodeCalibrationPage(await this.transfer(yc500BuildCalibrationReadPage("max", page))));
      }
      return { values, maximums };
    });
  }

  /**
   * Start or stop the two-point travel calibration. Starting leaves the board
   * waiting for the user to press every key to its minimum and maximum, so
   * callers must only run it after an explicit confirmation.
   */
  setCalibration(active: boolean): Promise<void> {
    return this.serialized(async () => {
      await this.ensureIdentity();
      await this.open();
      if (active) {
        await this.device.sendFeatureReport(YC500_FEATURE_REPORT_ID, yc500BuildCalibrationToggle("min", true));
        await this.device.sendFeatureReport(YC500_FEATURE_REPORT_ID, yc500BuildCalibrationToggle("min", false));
        await this.device.sendFeatureReport(YC500_FEATURE_REPORT_ID, yc500BuildCalibrationToggle("max", true));
      } else {
        await this.device.sendFeatureReport(YC500_FEATURE_REPORT_ID, yc500BuildCalibrationToggle("max", false));
      }
    });
  }
}
