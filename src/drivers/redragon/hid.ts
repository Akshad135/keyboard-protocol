import { M484_PAYLOAD_SIZE, M484_REPORT_ID, M484_USB_PRODUCT_ID, M484_USAGE, M484_USAGE_PAGE, M484_VENDOR_ID } from "../../redragon/packets.ts";
import type {
  M484Session, M484Configuration, M484Identification, M484KeyPatch,
  M484LightingPatch, M484SettingsBackup, M484TravelSample, M484ManagedKeymap, M484RawHallRow, M484CalibrationReport,
} from "../../redragon/index.ts";
import type { KeyboardStatus } from "../keyboard-types.ts";
import "../webhid.js";

// Replies are unaddressed: only one live session may own a HID handle.
const owners = new WeakMap<HIDDevice, RedragonM484HidClient>();

function hasM484Report(reports: readonly HIDReportInfo[]): boolean {
  return reports.some(report => report.reportId === M484_REPORT_ID
    && report.items?.reduce((bits, item) => bits + item.reportSize * item.reportCount, 0) === M484_PAYLOAD_SIZE * 8);
}

function hasConfigCollection(collections: readonly HIDCollectionInfo[]): boolean {
  return collections.some(collection => (
    collection.usagePage === M484_USAGE_PAGE && collection.usage === M484_USAGE
    && hasM484Report(collection.inputReports) && hasM484Report(collection.outputReports)
  ) || hasConfigCollection(collection.children ?? []));
}

export class RedragonM484HidClient {
  private loadedSession?: M484Session;
  private opening?: Promise<void>;
  private closing?: Promise<void>;
  private stream?: { abort: AbortController; finished: Promise<void> };

  constructor(readonly device: HIDDevice) {}

  private get session(): M484Session {
    if (!this.loadedSession) throw new Error("M484 session is not open.");
    return this.loadedSession;
  }

  private async openHandle(): Promise<void> {
    const device = this.device;
    if (!RedragonM484HidClient.isCandidate(device)) throw new Error("M484 configuration collection is unavailable.");
    if (owners.has(device)) throw new Error("An M484 session already owns this HID device.");
    owners.set(device, this);
    // The registry can inspect and construct candidates synchronously without
    // including the session, codecs and managed upload logic in the entry chunk.
    const { M484Session } = await import("../../redragon/session.ts");
    if (this.closing) throw new Error("M484 session closed.");
    this.loadedSession = new M484Session({
      sendReport: (reportId, payload) => device.sendReport(reportId, payload),
      onInputReport: listener => {
        const handle = (event: HIDInputReportEvent) => {
          if (event.device !== device) return;
          const { buffer, byteOffset, byteLength } = event.data;
          listener(event.reportId, new Uint8Array(buffer, byteOffset, byteLength));
        };
        device.addEventListener("inputreport", handle);
        return () => device.removeEventListener("inputreport", handle);
      },
    });
    if (!device.opened) await device.open();
  }

  /** Descriptor-level candidate. Only the identity exchange selects a model. */
  static isCandidate(device: HIDDevice): boolean {
    return device.vendorId === M484_VENDOR_ID && device.productId === M484_USB_PRODUCT_ID
      && hasConfigCollection(device.collections);
  }

  get faulted(): boolean { return this.loadedSession?.faulted ?? (this.closing !== undefined); }

  private async identify(): Promise<M484Identification> {
    if (this.faulted || this.closing) throw new Error("Reconnect the keyboard before opening an M484 session.");
    const opening = this.opening ??= this.openHandle();
    try {
      await opening;
      if (this.closing) throw new Error("M484 session closed.");
      return await this.session.identify();
    } catch (error) {
      await this.close().catch(() => undefined);
      throw error;
    }
  }

  async open(): Promise<void> { await this.identify(); }

  close(): Promise<void> {
    if (this.closing) return this.closing;
    const travel = this.stream;
    if (travel) travel.abort.abort();
    else this.loadedSession?.close();
    return this.closing = (async () => {
      await travel?.finished.catch(() => undefined);
      this.loadedSession?.close();
      await this.opening?.catch(() => undefined);
      if (owners.get(this.device) !== this) return;
      if (this.device.opened) await this.device.close();
      owners.delete(this.device);
    })();
  }

  async readIdentity(): Promise<M484Identification> { return this.identify(); }

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    await this.identify();
    try {
      return await operation();
    } catch (error) {
      if (this.faulted) await this.close().catch(() => undefined);
      throw error;
    }
  }

  readConfiguration(): Promise<M484Configuration> {
    return this.run(() => this.session.readConfiguration());
  }

  async applyManagedKeymap(image: M484ManagedKeymap, authorization: "replace-both-maps-and-banks" | "replace-with-experimental-rapid-switch") {
    const snapshot = structuredClone(image);
    return this.run(() => this.session.applyManagedKeymap(snapshot, authorization));
  }

  async restoreSettings(backup: M484SettingsBackup): Promise<M484Configuration> {
    const snapshot = structuredClone(backup);
    return this.run(() => this.session.restoreSettings(snapshot));
  }

  updateKeysSettings(indices: readonly number[], patch: M484KeyPatch) {
    const selection = [...indices];
    const update = { ...patch };
    return this.run(() => this.session.updateKeysSettings(selection, update));
  }

  setPollingRate(hz: number) {
    return this.run(() => this.session.setPollingRate(hz));
  }

  updateKeySettings(index: number, patch: M484KeyPatch) {
    const update = { ...patch };
    return this.run(() => this.session.updateKeySettings(index, update));
  }

  async updateLighting(patch: M484LightingPatch) {
    const update = structuredClone(patch);
    return this.run(() => this.session.updateLighting(update));
  }

  setLightingBrightness(brightness: number) {
    return this.run(() => this.session.setLightingBrightness(brightness));
  }

  async setBrightness(value: number): Promise<number> {
    const confirmed = await this.setLightingBrightness(value);
    if (confirmed.brightness !== value) throw new Error("The keyboard did not confirm the brightness.");
    return confirmed.brightness;
  }

  readAntiShake(): Promise<number> {
    return this.run(() => this.session.readAntiShake());
  }

  setAntiShake(value: number): Promise<number> {
    return this.run(() => this.session.setAntiShake(value));
  }

  monitorTravel(indices: number | readonly number[], signal: AbortSignal, listener: (sample: M484TravelSample) => void): Promise<void> {
    const selection = typeof indices === "number" ? indices : [...indices];
    return this.monitor(signal, combined => this.session.monitorTravel(selection, combined, listener));
  }

  monitorRawHall(signal: AbortSignal, listener: (row: M484RawHallRow) => void): Promise<void> {
    return this.monitor(signal, combined => this.session.monitorRawHall(combined, listener));
  }

  async calibrateAll(authorization: "experimental-all-key-calibration", signal: AbortSignal,
    listener: (report: M484CalibrationReport) => void): Promise<"finished" | "stopped" | "failed"> {
    if (authorization !== "experimental-all-key-calibration") throw new Error("Explicit M484 calibration authorization required.");
    return (await this.monitor(signal, combined => this.session.calibrateAll(authorization, combined, listener))) ?? "stopped";
  }

  private async monitor<T>(signal: AbortSignal, start: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
    if (signal.aborted) return;
    if (this.stream) throw new Error("An M484 monitor is already running.");
    await this.identify();
    if (this.closing || signal.aborted) return;
    if (this.stream) throw new Error("An M484 monitor is already running.");
    const abort = new AbortController();
    const result = start(AbortSignal.any([signal, abort.signal]));
    const finished = result.then(() => undefined);
    this.stream = { abort, finished };
    void finished.catch(() => undefined);
    try {
      return await result;
    } catch (error) {
      this.stream = undefined;
      if (this.faulted) await this.close().catch(() => undefined);
      throw error;
    } finally {
      this.stream = undefined;
    }
  }

  async readStatus(): Promise<KeyboardStatus> {
    const { identity, model } = await this.readIdentity();
    const configuration = await this.readConfiguration();
    const { canWriteM484Configuration, m484WritableLighting, m484WritablePollingRates } = await import("../../redragon/models.ts");
    const brightnessWritable = m484WritableLighting(identity, configuration.lighting.effect).fields.includes("brightness");
    return {
      brand: "Redragon", name: model.name, connectionType: "Wired", connectionDetail: "USB",
      firmware: [identity.firmware, identity.build], firmwareVersion: identity.firmware, serial: null, layout: "ANSI",
      activeProfile: null, profileCount: null, profileNames: [], ui: { family: "redragon" },
      m484: { identity, model, configuration, writable: canWriteM484Configuration(identity) },
      pollingRateHz: configuration.pollingRateHz,
      supportedPollingRates: [...m484WritablePollingRates(identity)].sort((a, b) => a - b),
      brightness: brightnessWritable
        ? { value: configuration.lighting.brightness, min: 0, max: configuration.lightingModes.maxBrightness }
        : null,
    };
  }
}
