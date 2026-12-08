import type { KeyboardStatus } from "../keyboard-types.ts";
import {
  ATTACK_SHARK_R82_HE_CONFIG_USAGE,
  ATTACK_SHARK_R82_HE_CONFIG_USAGE_PAGE,
  RY5088_FEATURE_REPORT_ID,
  RY5088_MAGNETIC_ACTUATION_SUBOP,
  RY5088_MAGNETIC_RELEASE_SUBOP,
  RY5088_MAGNETIC_READ_PAGE_COUNT,
  RY5088_MAGNETIC_SLOT_COUNT,
  RY5088_MAGNETIC_MIN_COUNT,
  RY5088_MAGNETIC_MAX_COUNT,
  RY5088_MAGNETIC_WRITE_PAGE_COUNT,
  RY5088_KEYMAP_PAGE_COUNT,
  RY5088_KEYMAP_SLOT_COUNT,
  ry5088BuildMagneticReadPage,
  ry5088BuildMagneticWritePage,
  ry5088BuildMagneticWriteSlot,
  ry5088BuildGetProfile,
  ry5088BuildKeymapReadPage,
  ry5088DecodeProfile,
  ry5088DecodeKeymapReadPage,
  ry5088DecodeMagneticReadPage,
  ATTACK_SHARK_R82_HE_DEVICE_ID,
  ATTACK_SHARK_R82_HE_PRODUCT_ID,
  ATTACK_SHARK_VENDOR_ID,
  type AttackSharkKeymapEntry,
  ry5088BuildGetInfo,
  ry5088DecodeDeviceInfo,
} from "../../attackshark/index.ts";

export class AttackSharkR82HEKeyboardHidClient {
  readonly device: HIDDevice;
  private identityVerified = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(device: HIDDevice) { this.device = device; }

  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation);
    this.queue = next.catch(() => undefined);
    return next;
  }

  static isSupported(device: HIDDevice): boolean {
    return device.vendorId === ATTACK_SHARK_VENDOR_ID
      && device.productId === ATTACK_SHARK_R82_HE_PRODUCT_ID
      && this.hasConfigCollection(device.collections);
  }

  private static hasConfigCollection(collections: readonly HIDCollectionInfo[]): boolean {
    return collections.some((collection) =>
      (collection.usagePage === ATTACK_SHARK_R82_HE_CONFIG_USAGE_PAGE && collection.usage === ATTACK_SHARK_R82_HE_CONFIG_USAGE)
      || this.hasConfigCollection(collection.children));
  }

  async open(): Promise<void> {
    if (!AttackSharkR82HEKeyboardHidClient.isSupported(this.device)) throw new Error("Not an Attack Shark R82 HE configuration interface.");
    if (!this.device.opened) await this.device.open();
  }

  async close(): Promise<void> {
    if (this.device.opened) await this.device.close();
  }

  readStatus(): Promise<KeyboardStatus> {
    return this.serialized(() => this.readStatusInternal());
  }

  private async readStatusInternal(): Promise<KeyboardStatus> {
    await this.open();
    await this.device.sendFeatureReport(RY5088_FEATURE_REPORT_ID, ry5088BuildGetInfo());
    const view = await this.device.receiveFeatureReport(RY5088_FEATURE_REPORT_ID);
    const response = new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
    const identity = ry5088DecodeDeviceInfo(response);
    if (identity.deviceId !== ATTACK_SHARK_R82_HE_DEVICE_ID) {
      throw new Error(`The R82 HE USB ID answered as an unexpected keyboard model (${identity.deviceId}).`);
    }
    this.identityVerified = true;
    return {
      brand: "Attack Shark",
      name: "Attack Shark R82 HE",
      ui: { family: "ry5088", defaultDisplayName: "Attack Shark R82 HE", settingsReady: true },
      connectionType: "Wired",
      connectionDetail: "USB",
      firmware: [],
      firmwareVersion: null,
      layout: null,
      serial: null,
      activeProfile: null,
      profileCount: null,
      profileNames: [],
    };
  }

  /** Reads the R82 HE's 128 per-key actuation values as raw firmware counts. */
  async readActuationTravel(): Promise<number[]> {
    return this.serialized(() => this.readMagneticTravel(RY5088_MAGNETIC_ACTUATION_SUBOP));
  }

  /** Reads the R82 HE's 128 per-key release-point values as raw firmware counts. */
  async readReleaseTravel(): Promise<number[]> {
    return this.serialized(() => this.readMagneticTravel(RY5088_MAGNETIC_RELEASE_SUBOP));
  }

  private async readMagneticTravel(subop: number): Promise<number[]> {
    if (!this.identityVerified) await this.readStatusInternal();
    await this.open();
    const values: number[] = [];
    for (let page = 0; page < RY5088_MAGNETIC_READ_PAGE_COUNT; page += 1) {
      await this.device.sendFeatureReport(RY5088_FEATURE_REPORT_ID, ry5088BuildMagneticReadPage(subop, page));
      const view = await this.device.receiveFeatureReport(RY5088_FEATURE_REPORT_ID);
      values.push(...ry5088DecodeMagneticReadPage(new Uint8Array(view.buffer, view.byteOffset, view.byteLength)));
    }
    return values.slice(0, RY5088_MAGNETIC_SLOT_COUNT);
  }

  /** Reads the active profile's base keymap. No keyboard settings are written. */
  async readKeymap(osLayer = 0): Promise<AttackSharkKeymapEntry[]> {
    return this.serialized(async () => {
      if (!this.identityVerified) await this.readStatusInternal();
      await this.open();
      await this.device.sendFeatureReport(RY5088_FEATURE_REPORT_ID, ry5088BuildGetProfile());
      const profileView = await this.device.receiveFeatureReport(RY5088_FEATURE_REPORT_ID);
      const profile = ry5088DecodeProfile(new Uint8Array(profileView.buffer, profileView.byteOffset, profileView.byteLength));
      const entries: AttackSharkKeymapEntry[] = [];
      for (let page = 0; page < RY5088_KEYMAP_PAGE_COUNT; page += 1) {
        await this.device.sendFeatureReport(RY5088_FEATURE_REPORT_ID, ry5088BuildKeymapReadPage(profile, page, osLayer));
        const view = await this.device.receiveFeatureReport(RY5088_FEATURE_REPORT_ID);
        entries.push(...ry5088DecodeKeymapReadPage(new Uint8Array(view.buffer, view.byteOffset, view.byteLength)));
      }
      return entries.slice(0, RY5088_KEYMAP_SLOT_COUNT);
    });
  }

  /** Writes one actuation slot and verifies that every other slot stayed unchanged. */
  async writeActuationSlot(slot: number, count: number): Promise<number[]> {
    return this.serialized(() => this.writeMagneticSlot(RY5088_MAGNETIC_ACTUATION_SUBOP, slot, count));
  }

  /** Writes one release-point slot and verifies all other release slots stayed unchanged. */
  async writeReleaseSlot(slot: number, count: number): Promise<number[]> {
    return this.serialized(() => this.writeMagneticSlot(RY5088_MAGNETIC_RELEASE_SUBOP, slot, count));
  }

  private async writeMagneticSlot(subop: number, slot: number, count: number): Promise<number[]> {
    if (!Number.isInteger(slot) || slot < 0 || slot >= RY5088_MAGNETIC_SLOT_COUNT) throw new RangeError("R82 HE actuation slot must be 0–127.");
    if (!Number.isInteger(count) || count < RY5088_MAGNETIC_MIN_COUNT || count > RY5088_MAGNETIC_MAX_COUNT) throw new RangeError("R82 HE actuation must be between 0.100 and 3.300 mm in 0.005 mm steps.");
    if (!this.identityVerified) await this.readStatusInternal();
    await this.open();
    const before = await this.readMagneticTravel(subop);
    await this.device.sendFeatureReport(RY5088_FEATURE_REPORT_ID, ry5088BuildMagneticWriteSlot(subop, slot, count));
    const after = await this.readMagneticTravel(subop);
    if (after[slot] !== count) throw new Error("The R82 HE did not confirm the selected magnetic value.");
    if (after.some((value, index) => index !== slot && value !== before[index])) {
      throw new Error("The R82 HE changed another magnetic slot unexpectedly.");
    }
    return after;
  }

  /** Writes all 128 actuation values and commits them only on the final page. */
  async writeActuationTravel(values: readonly number[]): Promise<number[]> {
    const snapshot = Array.from(values);
    if (snapshot.length !== RY5088_MAGNETIC_SLOT_COUNT) throw new RangeError("Attack Shark R82 HE magnetic columns must contain exactly 128 values.");
    for (let index = 0; index < RY5088_MAGNETIC_SLOT_COUNT; index += 1) {
      const value = snapshot[index];
      if (!Number.isInteger(value) || (value !== 0 && (value! < RY5088_MAGNETIC_MIN_COUNT || value! > RY5088_MAGNETIC_MAX_COUNT))) {
        throw new RangeError("R82 HE actuation must be zero for unused slots or 0.100–3.300 mm in 0.005 mm steps.");
      }
    }
    return this.serialized(async () => {
      await this.readStatusInternal();
      await this.open();
      for (let page = 0; page < RY5088_MAGNETIC_WRITE_PAGE_COUNT; page += 1) {
        const frame = ry5088BuildMagneticWritePage(RY5088_MAGNETIC_ACTUATION_SUBOP, page, snapshot, page === RY5088_MAGNETIC_WRITE_PAGE_COUNT - 1);
        await this.device.sendFeatureReport(RY5088_FEATURE_REPORT_ID, frame);
      }
      const confirmed = await this.readMagneticTravel(RY5088_MAGNETIC_ACTUATION_SUBOP);
      if (confirmed.some((value, index) => value !== snapshot[index])) {
        throw new Error("The R82 HE did not confirm the actuation values after writing.");
      }
      return confirmed;
    });
  }
}

/** @deprecated Use AttackSharkR82HEKeyboardHidClient. */
export { AttackSharkR82HEKeyboardHidClient as Ry5088KeyboardHidClient };

