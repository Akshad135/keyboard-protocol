import type { KeyboardStatus } from "../keyboard-types.ts";
import {
  HOLTEK_CONFIG_USAGE,
  HOLTEK_CONFIG_USAGE_PAGE,
  HOLTEK_PRODUCTS,
  HOLTEK_REPORT_ID,
  HOLTEK_REPORT_LENGTH,
  holtekFactoryResetCommand,
  holtekReadFwCommand,
  holtekReadLedCommand,
  holtekReadProfileCommand,
  holtekSetLedCommand,
  holtekSetProfileCommand,
  parseHoltekFwResponse,
  parseHoltekLedResponse,
  parseHoltekProfileResponse,
  type HoltekKeyboardState,
  type HoltekLedSettings,
  type HoltekProduct,
} from "../../holtek/index.js";

function findCollection(
  collections: readonly HIDCollectionInfo[] | undefined,
  usagePage: number,
  usage: number,
): HIDCollectionInfo | null {
  for (const collection of collections ?? []) {
    if (collection.usagePage === usagePage && collection.usage === usage) return collection;
    const nested = findCollection(collection.children, usagePage, usage);
    if (nested) return nested;
  }
  return null;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class HoltekKeyboardHidClient {
  readonly device: HIDDevice;
  readonly product: HoltekProduct;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly wait: (ms: number) => Promise<void>;

  constructor(device: HIDDevice, wait: (ms: number) => Promise<void> = sleep) {
    const product = HoltekKeyboardHidClient.productFor(device);
    if (!product) throw new Error("Not a supported Holtek keyboard settings interface.");
    this.device = device;
    this.product = product;
    this.wait = wait;
  }

  static productFor(device: HIDDevice): HoltekProduct | undefined {
    const product = HOLTEK_PRODUCTS.find(
      (entry) => entry.vendorId === device.vendorId && entry.productId === device.productId,
    );
    if (!product) return undefined;
    return findCollection(device.collections, HOLTEK_CONFIG_USAGE_PAGE, HOLTEK_CONFIG_USAGE)
      ? product
      : undefined;
  }

  static isSupported(device: HIDDevice): boolean {
    return HoltekKeyboardHidClient.productFor(device) !== undefined;
  }

  get name(): string {
    return this.product.name;
  }

  async open(): Promise<void> {
    if (!this.device.opened) await this.device.open();
  }

  async close(): Promise<void> {
    await this.queue;
    if (this.device.opened) await this.device.close();
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async queryFeature(payload: Uint8Array): Promise<Uint8Array> {
    await this.open();
    const expectedCmd = payload[0]!;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await this.device.sendFeatureReport(HOLTEK_REPORT_ID, payload as BufferSource);
      await this.wait(8);
      const view = await this.device.receiveFeatureReport(HOLTEK_REPORT_ID);
      const raw = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      const cmdByte = raw.length === HOLTEK_REPORT_LENGTH + 1 && raw[0] === HOLTEK_REPORT_ID
        ? raw[1]
        : raw[0];
      if (cmdByte === expectedCmd || attempt === 2) return raw;
      await this.wait(8);
    }
    throw new Error("Holtek feature query failed.");
  }

  private async writeFeature(payload: Uint8Array): Promise<void> {
    await this.open();
    await this.device.sendFeatureReport(HOLTEK_REPORT_ID, payload as BufferSource);
    await this.wait(15);
  }

  async readState(): Promise<HoltekKeyboardState> {
    return this.enqueue(async () => {
      const firmware = parseHoltekFwResponse(await this.queryFeature(holtekReadFwCommand()));
      const profile = parseHoltekProfileResponse(await this.queryFeature(holtekReadProfileCommand()));
      const led = parseHoltekLedResponse(await this.queryFeature(holtekReadLedCommand()));
      return { firmware, profile, led };
    });
  }

  async readStatus(): Promise<KeyboardStatus> {
    const state = await this.readState();
    return {
      brand: this.product.brand,
      name: this.product.name,
      ui: {
        family: "holtek",
        settingsReady: true,
        defaultDisplayName: this.product.name,
      },
      connectionType: "Wired",
      connectionDetail: "Wired",
      firmware: [`Firmware ${state.firmware.version}`],
      firmwareVersion: state.firmware.version,
      layout: state.firmware.layoutMode === 1 ? "ISO" : "ANSI",
      serial: null,
      activeProfile: state.profile,
      profileCount: this.product.profiles,
      profileNames: Array.from({ length: this.product.profiles }, (_, i) => `Profile ${i + 1}`),
      holtek: state,
    };
  }

  async setProfile(profileIndex: number): Promise<void> {
    await this.enqueue(() => this.writeFeature(holtekSetProfileCommand(profileIndex)));
  }

  async setLed(led: HoltekLedSettings): Promise<void> {
    await this.enqueue(() => this.writeFeature(holtekSetLedCommand(led)));
  }

  async factoryReset(): Promise<void> {
    await this.enqueue(async () => {
      await this.writeFeature(holtekFactoryResetCommand());
      await this.wait(200);
    });
  }
}
