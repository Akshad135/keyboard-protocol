import type { KeyboardStatus } from "../keyboard-types.ts";
import {
  MCHOSE_BRIGHTNESS_MAX,
  MCHOSE_LIGHT_OFF,
  MCHOSE_BASE_SIZE,
  MCHOSE_COMMAND,
  MCHOSE_CONFIG_USAGE,
  MCHOSE_CONFIG_USAGE_PAGE,
  MCHOSE_FUNC_CONFIG_SIZE,
  MCHOSE_INFO_SIZE,
  MCHOSE_KEY_TRAVEL_SIZE,
  MCHOSE_CUSTOM_AREA_SIZE,
  MCHOSE_PROFILE_COUNT,
  MCHOSE_REPORT_ID,
  applyMchoseKeyTravelUpdate,
  decodeMchoseBase,
  decodeMchoseInfo,
  decodeMchoseKeyTravelTable,
  decodeMchosePerformance,
  decodeMchoseReply,
  encodeMchoseKeyTravel,
  mchoseBaseWithActiveProfile,
  mchoseBaseWithNewProfile,
  mchoseBaseWithoutProfile,
  mchoseChangedWriteFrames,
  mchoseConfigWithPollingRate,
  mchoseConfigWithWinLock,
  mchoseProduct,
  mchoseReadFrames,
  mchoseReplyMatches,
  mchoseWriteFrames,
  type MchoseBase,
  type MchoseCommand,
  type MchoseInfo,
  type MchoseKeyTravel,
  type MchoseKeyTravelUpdate,
  type MchoseKeyboardState,
  type MchosePerformance,
  type MchoseProduct,
  type MchoseReply,
  MCHOSE_ADVANCED_TABLE,
  MCHOSE_ADVANCED_SLOTS,
  MCHOSE_ACTION_SIZE,
  MCHOSE_KEY_SLOTS,
  MCHOSE_LIGHT_PROFILE_SIZE,
  MCHOSE_LIGHT_SLOTS,
  MCHOSE_MACRO_HEADER_SIZE,
  MCHOSE_MACRO_REGION_SIZE,
  MCHOSE_MAX_CHUNK,
  MCHOSE_PROFILE_NAMES_OFFSET,
  MCHOSE_PROFILE_NAMES_SIZE,
  decodeMchoseDks,
  decodeMchoseKeyColors,
  decodeMchoseKeymap,
  decodeMchoseLighting,
  decodeMchoseMacros,
  decodeMchoseModTap,
  decodeMchoseProfileNames,
  decodeMchoseSettings,
  decodeMchoseTable,
  decodeMchoseToggle,
  encodeMchoseActions,
  encodeMchoseDks,
  encodeMchoseJson,
  encodeMchoseKeyColors,
  encodeMchoseMacros,
  encodeMchoseModTap,
  encodeMchoseToggle,
  mchoseConfigWithDebugMode,
  mchoseConfigWithLighting,
  decodeMchoseKeyReport,
  type MchoseKeyReport,
  mchoseConfigWithSettings,
  mchoseKeymapOffset,
  mchoseLayoutFromDefaults,
  mchoseModel,
  mchoseMacroRegionLength,
  MCHOSE_KEYMAP_LAYER_SIZE,
  MCHOSE_LAYER_COUNT,
  type MchoseAction,
  type MchoseAdvancedKeys,
  type MchoseAdvancedTable,
  type MchoseDks,
  type MchoseLighting,
  type MchoseMacro,
  type MchoseModTap,
  type MchoseRgb,
  type MchoseSettings,
} from "@openmouse/keyboard-protocol/mchose";

const REPLY_TIMEOUT_MS = 1000;
/** How long a factory reset waits for the keyboard to announce it, as the vendor app does. */
const RESET_WAIT_MS = 5000;
const REPLY_RETRIES = 2;
/** Quiet time after a timeout, so a late reply arrives while nothing waits for it and is dropped. */
const SETTLE_MS = 200;
/** Pause before a profile block that read back wrong is written again. */
const PROFILE_COPY_RETRY_MS = 2500;
/** Longest profile name the vendor page accepts. */
const MCHOSE_PROFILE_NAME_LENGTH = 15;

/** MCHOSE magnetic keyboards (Ace 68 Air) on their vendor collection (usage page 0x0001, usage 0). */
/** Marks a file made by `exportProfile`. */
export const MCHOSE_PROFILE_FORMAT = "openmouse-mchose-profile-1";

export interface MchoseProfileSnapshot {
  format: string;
  config: string;
  colours: string;
  travel: string;
  keymap: string[];
  dks: string;
  modTap: string;
  toggle: string;
}

export class MchoseKeyboardHidClient {
  readonly device: HIDDevice;
  private queue: Promise<unknown> = Promise.resolve();
  private listening = false;
  private faulted = false;
  private pending: { request: Uint8Array; resolve: (reply: MchoseReply) => void } | null = null;
  private readonly keyListeners = new Set<(report: MchoseKeyReport) => void>();
  private readonly resetListeners = new Set<() => void>();
  /** Bumped by close(), so an exchange it interrupts does not fault the next session. */
  private session = 0;

  constructor(device: HIDDevice) { this.device = device; }

  static productFor(device: HIDDevice): MchoseProduct | undefined {
    const product = mchoseProduct(device.vendorId, device.productId);
    return product && MchoseKeyboardHidClient.hasCollection(device.collections) ? product : undefined;
  }

  static isSupported(device: HIDDevice): boolean {
    return MchoseKeyboardHidClient.productFor(device) !== undefined;
  }

  /** The vendor collection is top-level; the keyboard's other interfaces use usages 2, 6, 0x80 and 0x0C. */
  private static hasCollection(collections: readonly HIDCollectionInfo[]): boolean {
    return collections.some((collection) => collection.usagePage === MCHOSE_CONFIG_USAGE_PAGE && collection.usage === MCHOSE_CONFIG_USAGE);
  }

  private requireProduct(): MchoseProduct {
    const product = MchoseKeyboardHidClient.productFor(this.device);
    if (!product) throw new Error("Not a supported MCHOSE keyboard configuration interface.");
    return product;
  }

  async open(): Promise<void> {
    this.requireProduct();
    if (this.faulted) throw new Error("Reconnect the MCHOSE keyboard after a failed transaction.");
    const session = this.session;
    if (!this.device.opened) await this.device.open();
    // close() ran while the device was opening: leave it closed rather than carry on.
    if (session !== this.session) {
      if (this.device.opened) await this.device.close();
      throw new Error("The MCHOSE keyboard was closed while it was opening.");
    }
    if (this.faulted) {
      if (this.device.opened) await this.device.close();
      throw new Error("Reconnect the MCHOSE keyboard after a failed transaction.");
    }
    if (!this.listening) {
      this.device.addEventListener("inputreport", this.onReport);
      this.listening = true;
    }
  }

  async close(): Promise<void> {
    // A clean close ends the session without faulting it; open() may start a new one.
    this.session += 1;
    this.pending = null;
    if (this.listening) this.device.removeEventListener("inputreport", this.onReport);
    this.listening = false;
    if (this.device.opened) await this.device.close();
  }

  private readonly onReport = (event: HIDInputReportEvent): void => {
    if (event.device !== this.device || event.reportId !== MCHOSE_REPORT_ID) return;
    const bytes = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);
    const key = decodeMchoseKeyReport(bytes);
    if (key) {
      this.keyListeners.forEach((listener) => listener(key));
      return;
    }
    // After a factory reset the keyboard announces it: 0xA2, or FA FB FF.
    if (bytes[0] === 0xa2 || (bytes[0] === 0xfa && bytes[1] === 0xfb && bytes[2] === 0xff)) {
      this.resetListeners.forEach((listener) => listener());
      this.resetListeners.clear();
      return;
    }
    const reply = decodeMchoseReply(bytes);
    if (reply && this.pending && mchoseReplyMatches(this.pending.request, reply)) this.pending.resolve(reply);
  };

  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Send one frame and wait for its echo; `null` on timeout. */
  private async attempt(frame: Uint8Array<ArrayBuffer>): Promise<MchoseReply | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reply = new Promise<MchoseReply | null>((resolve) => {
      this.pending = { request: frame, resolve };
      timer = setTimeout(() => resolve(null), REPLY_TIMEOUT_MS);
    });
    try {
      const [answer] = await Promise.all([reply, this.device.sendReport(MCHOSE_REPORT_ID, frame)]);
      return answer;
    } finally {
      clearTimeout(timer);
      this.pending = null;
    }
  }

  /**
   * One frame and its echo. Like the vendor app, a frame that gets no answer
   * is sent again (twice at most): flash writes can take longer than the
   * reply timeout, and resending the same bytes to the same offset is
   * harmless. A frame that never answers marks the session unusable.
   */
  private async exchange(frame: Uint8Array<ArrayBuffer>): Promise<MchoseReply> {
    await this.open();
    const session = this.session;
    try {
      for (let attempt = 0; attempt <= REPLY_RETRIES; attempt += 1) {
        const answer = await this.attempt(frame);
        if (answer) return answer;
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
      }
      throw new Error(`The MCHOSE keyboard did not answer command 0x${frame[1]!.toString(16)}.`);
    } catch (error) {
      // An exchange cut short by close() is not a protocol failure.
      if (session === this.session) this.faulted = true;
      throw error;
    }
  }

  private async read(command: MchoseCommand, offset: number, size: number): Promise<Uint8Array> {
    const out = new Uint8Array(size);
    for (const frame of mchoseReadFrames(command, offset, size)) {
      const reply = await this.exchange(frame);
      // Only the info read answers short (31 of 56 bytes), and it still needs the firmware
      // version; anything else short would be written back as zeros by a read-modify-write,
      // so it ends the session instead.
      const info = command === MCHOSE_COMMAND.getInfo;
      if (info ? reply.size < 2 : reply.size !== frame[4]) {
        this.faulted = true;
        throw new Error(`The MCHOSE keyboard answered command 0x${command.toString(16)} with ${reply.size} of ${frame[4]} bytes.`);
      }
      out.set(reply.data, reply.offset - offset);
    }
    return out;
  }

  /** Send every frame and check each echo carries the data that was sent. */
  private async write(frames: readonly Uint8Array<ArrayBuffer>[]): Promise<void> {
    for (const frame of frames) {
      const ack = await this.exchange(frame);
      const sent = frame.subarray(8, 8 + frame[4]!);
      if (ack.size !== frame[4] || ack.data.some((byte, index) => byte !== sent[index])) {
        this.faulted = true;
        throw new Error("The MCHOSE keyboard did not echo the write.");
      }
    }
  }

  private static assertProfile(profile: number): void {
    if (!Number.isInteger(profile) || profile < 0 || profile >= MCHOSE_PROFILE_COUNT) {
      throw new RangeError(`MCHOSE profile must be 0-${MCHOSE_PROFILE_COUNT - 1}.`);
    }
  }

  private async readInfoValue(): Promise<MchoseInfo> {
    const info = decodeMchoseInfo(await this.read(MCHOSE_COMMAND.getInfo, 0, MCHOSE_INFO_SIZE));
    if (!info) throw new Error("The MCHOSE keyboard returned unreadable device info.");
    return info;
  }

  private async readBaseBytes(): Promise<Uint8Array> {
    return this.read(MCHOSE_COMMAND.getBase, 0, MCHOSE_BASE_SIZE);
  }

  private async readBaseValue(): Promise<MchoseBase> {
    const base = decodeMchoseBase(await this.readBaseBytes());
    if (!base) throw new Error("The MCHOSE keyboard reported an unreadable profile table.");
    return base;
  }

  private readFuncConfig(profile: number): Promise<Uint8Array> {
    return this.read(MCHOSE_COMMAND.getFuncConfig, MCHOSE_FUNC_CONFIG_SIZE * profile, MCHOSE_FUNC_CONFIG_SIZE);
  }

  private readTravelTable(profile: number): Promise<Uint8Array> {
    return this.read(MCHOSE_COMMAND.getKeyTravel, MCHOSE_KEY_TRAVEL_SIZE * profile, MCHOSE_KEY_TRAVEL_SIZE);
  }

  readInfo(): Promise<MchoseInfo> {
    return this.serialized(() => this.readInfoValue());
  }

  readBase(): Promise<MchoseBase> {
    return this.serialized(() => this.readBaseValue());
  }

  /** Make `profile` active and confirm it by reading the profile table back. */
  setActiveProfile(profile: number): Promise<MchoseBase> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      const next = mchoseBaseWithActiveProfile(await this.readBaseBytes(), profile);
      await this.write(mchoseWriteFrames(MCHOSE_COMMAND.setBase, 0, next));
      const confirmed = await this.readBaseValue();
      if (confirmed.activeProfile !== profile) throw new Error("The MCHOSE keyboard did not switch profile.");
      return confirmed;
    });
  }

  readPerformance(profile: number): Promise<MchosePerformance> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      const performance = decodeMchosePerformance(await this.readFuncConfig(profile));
      if (!performance) throw new Error("The MCHOSE keyboard returned an unreadable function config.");
      return performance;
    });
  }

  /** Read-modify-write one profile's function config, confirmed by read-back of all 64 bytes. */
  private updateFuncConfig(profile: number, change: (config: Uint8Array) => number[], onConfirmed?: (bytes: Uint8Array) => void): Promise<MchosePerformance> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      const next = change(await this.readFuncConfig(profile));
      await this.write(mchoseWriteFrames(MCHOSE_COMMAND.setFuncConfig, MCHOSE_FUNC_CONFIG_SIZE * profile, next));
      const confirmed = await this.readFuncConfig(profile);
      if (confirmed.some((byte, index) => byte !== next[index])) throw new Error("The MCHOSE keyboard did not retain the setting.");
      onConfirmed?.(confirmed);
      return decodeMchosePerformance(confirmed)!;
    });
  }

  setPollingRate(hz: number): Promise<number>;
  setPollingRate(profile: number, hz: number): Promise<MchosePerformance>;
  async setPollingRate(first: number, second?: number): Promise<number | MchosePerformance> {
    if (second === undefined) {
      const performance = await this.setPollingRate(await this.activeProfileValue(), first);
      if (performance.pollingHz !== first) throw new Error("The MCHOSE keyboard did not confirm the polling rate.");
      return first;
    }
    const product = this.requireProduct();
    if (!product.pollingRatesHz.includes(second)) throw new RangeError(`${product.name} does not offer ${second} Hz.`);
    return this.updateFuncConfig(first, (config) => mchoseConfigWithPollingRate(config, second));
  }

  async setBrightness(value: number): Promise<number> {
    const confirmed = await this.updateMainLighting((main) => ({ ...main, brightness: value }));
    return confirmed.main.brightness;
  }

  async setLightingEffect(id: string): Promise<void> {
    if (!this.lightingEffects().some((effect) => effect.id === id)) throw new RangeError(`Unknown MCHOSE lighting effect "${id}".`);
    await this.updateMainLighting((main) => ({ ...main, effect: Number(id) }));
  }

  private async updateMainLighting(change: (main: MchoseLighting["main"]) => MchoseLighting["main"]): Promise<MchoseLighting> {
    let confirmed: Uint8Array | null = null;
    await this.updateFuncConfig(await this.activeProfileValue(), (config) => {
      const lighting = decodeMchoseLighting(config);
      return mchoseConfigWithLighting(config, { ...lighting, main: change(lighting.main) });
    }, (bytes) => { confirmed = bytes; });
    return decodeMchoseLighting(confirmed!);
  }

  private lightingEffects(): { id: string; label: string }[] {
    const model = mchoseModel(this.requireProduct().productId);
    if (!model) return [];
    return [
      ...model.effects.main.filter((effect) => effect.name !== "Custom").map((effect) => ({ id: String(effect.value), label: effect.name })),
      { id: String(MCHOSE_LIGHT_OFF), label: "Off" },
    ];
  }

  private async activeProfileValue(): Promise<number> {
    return (await this.serialized(() => this.readBaseValue())).activeProfile;
  }

  setWinLock(profile: number, locked: boolean): Promise<MchosePerformance> {
    return this.updateFuncConfig(profile, (config) => mchoseConfigWithWinLock(config, locked));
  }

  readSettings(profile: number): Promise<MchoseSettings> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      return decodeMchoseSettings(await this.readFuncConfig(profile));
    });
  }

  /** Write every setting of one profile at once; confirmed by read-back of the whole config. */
  async setSettings(profile: number, settings: MchoseSettings): Promise<MchoseSettings> {
    let confirmed: Uint8Array | null = null;
    await this.updateFuncConfig(profile, (config) => mchoseConfigWithSettings(config, profile, settings), (bytes) => { confirmed = bytes; });
    return decodeMchoseSettings(confirmed!);
  }

  readLighting(profile: number): Promise<MchoseLighting> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      return decodeMchoseLighting(await this.readFuncConfig(profile));
    });
  }

  async setLighting(profile: number, lighting: MchoseLighting): Promise<MchoseLighting> {
    let confirmed: Uint8Array | null = null;
    await this.updateFuncConfig(profile, (config) => mchoseConfigWithLighting(config, lighting), (bytes) => { confirmed = bytes; });
    return decodeMchoseLighting(confirmed!);
  }

  private static assertLayer(layer: number): void {
    if (!Number.isInteger(layer) || layer < 0 || layer >= MCHOSE_LAYER_COUNT) throw new RangeError(`MCHOSE layer must be 0-${MCHOSE_LAYER_COUNT - 1}.`);
  }

  private readKeymapBytes(profile: number, layer: number): Promise<Uint8Array> {
    return this.read(MCHOSE_COMMAND.getKeymap, mchoseKeymapOffset(profile, layer), MCHOSE_KEY_SLOTS * MCHOSE_ACTION_SIZE);
  }

  /** The 128 keymap slots of one layer of one profile. */
  readKeymap(profile: number, layer: number): Promise<MchoseAction[]> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      MchoseKeyboardHidClient.assertLayer(layer);
      return decodeMchoseKeymap(await this.readKeymapBytes(profile, layer), MCHOSE_KEY_SLOTS);
    });
  }

  /** The factory keymap of one layer. */
  readDefaultKeymap(layer: number): Promise<MchoseAction[]> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertLayer(layer);
      const bytes = await this.read(MCHOSE_COMMAND.getDefaultKeymap, layer * 512, MCHOSE_KEY_SLOTS * MCHOSE_ACTION_SIZE);
      return decodeMchoseKeymap(bytes, MCHOSE_KEY_SLOTS);
    });
  }

  /** Reassign some keys of one layer; only changed entries' windows are written, and the layer is read back. */
  setKeymap(profile: number, layer: number, updates: readonly { index: number; action: MchoseAction }[]): Promise<MchoseAction[]> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      MchoseKeyboardHidClient.assertLayer(layer);
      const offset = mchoseKeymapOffset(profile, layer);
      const current = Array.from(await this.readKeymapBytes(profile, layer));
      const actions = decodeMchoseKeymap(current, MCHOSE_KEY_SLOTS);
      for (const { index, action } of updates) {
        if (!Number.isInteger(index) || index < 0 || index >= MCHOSE_KEY_SLOTS) throw new RangeError(`Key ${index} is outside the ${MCHOSE_KEY_SLOTS}-slot keymap.`);
        actions[index] = { ...action };
      }
      const next = encodeMchoseActions(actions);
      await this.write(mchoseChangedWriteFrames(MCHOSE_COMMAND.setKeymap, offset, current, next, MCHOSE_ACTION_SIZE));
      const confirmed = await this.readKeymapBytes(profile, layer);
      if (confirmed.some((byte, index) => byte !== next[index])) throw new Error("The MCHOSE keyboard did not retain the keymap.");
      return decodeMchoseKeymap(confirmed, MCHOSE_KEY_SLOTS);
    });
  }

  private readTableBytes(profile: number, table: MchoseAdvancedTable): Promise<Uint8Array> {
    const spec = MCHOSE_ADVANCED_TABLE[table];
    return this.read(spec.read as MchoseCommand, spec.stride * profile, spec.stride);
  }

  /** DKS, mod-tap and toggle slots of one profile. */
  readAdvancedKeys(profile: number): Promise<MchoseAdvancedKeys> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      return {
        dks: decodeMchoseTable(await this.readTableBytes(profile, "dks"), MCHOSE_ADVANCED_TABLE.dks.record, decodeMchoseDks),
        modTap: decodeMchoseTable(await this.readTableBytes(profile, "modTap"), MCHOSE_ADVANCED_TABLE.modTap.record, decodeMchoseModTap),
        toggle: decodeMchoseTable(await this.readTableBytes(profile, "toggle"), MCHOSE_ADVANCED_TABLE.toggle.record, decodeMchoseToggle),
      };
    });
  }

  private writeSlot(profile: number, table: MchoseAdvancedTable, slot: number, record: number[]): Promise<void> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      const spec = MCHOSE_ADVANCED_TABLE[table];
      if (!Number.isInteger(slot) || slot < 0 || slot >= MCHOSE_ADVANCED_SLOTS) throw new RangeError(`Slot ${slot} is outside the ${table} table.`);
      const current = Array.from(await this.readTableBytes(profile, table));
      const next = current.slice();
      next.splice(slot * spec.record, spec.record, ...record);
      await this.write(mchoseChangedWriteFrames(spec.write as MchoseCommand, spec.stride * profile, current, next, spec.record));
      const confirmed = await this.readTableBytes(profile, table);
      if (confirmed.some((byte, index) => byte !== next[index])) throw new Error(`The MCHOSE keyboard did not retain the ${table} slot.`);
    });
  }

  setDks(profile: number, slot: number, dks: MchoseDks): Promise<void> {
    return this.writeSlot(profile, "dks", slot, encodeMchoseDks(dks));
  }

  setModTap(profile: number, slot: number, entry: MchoseModTap): Promise<void> {
    return this.writeSlot(profile, "modTap", slot, encodeMchoseModTap(entry));
  }

  setToggle(profile: number, slot: number, action: MchoseAction): Promise<void> {
    return this.writeSlot(profile, "toggle", slot, encodeMchoseToggle(action));
  }

  /** Clear a slot (all zero), as the vendor app does when a key stops using it. */
  clearSlot(profile: number, table: MchoseAdvancedTable, slot: number): Promise<void> {
    return this.writeSlot(profile, table, slot, new Array<number>(MCHOSE_ADVANCED_TABLE[table].record).fill(0));
  }

  private async readMacroRegion(): Promise<number[]> {
    const region = Array.from(await this.read(MCHOSE_COMMAND.getMacros, 0, MCHOSE_MACRO_HEADER_SIZE));
    while (region.length < MCHOSE_MACRO_REGION_SIZE && mchoseMacroRegionLength(region, region) === null) {
      const size = Math.min(MCHOSE_MAX_CHUNK, MCHOSE_MACRO_REGION_SIZE - region.length);
      region.push(...await this.read(MCHOSE_COMMAND.getMacros, region.length, size));
    }
    return region;
  }

  /** The 16 macros, shared by every profile. */
  readMacros(): Promise<MchoseMacro[]> {
    return this.serialized(async () => decodeMchoseMacros(await this.readMacroRegion()));
  }

  /** Rewrite all 16 macros and confirm the used bytes on read-back. */
  setMacros(macros: readonly MchoseMacro[]): Promise<MchoseMacro[]> {
    return this.serialized(async () => {
      const next = encodeMchoseMacros(macros);
      await this.write(mchoseWriteFrames(MCHOSE_COMMAND.setMacros, 0, next));
      const confirmed = await this.readMacroRegion();
      if (next.some((byte, index) => byte !== confirmed[index])) throw new Error("The MCHOSE keyboard did not retain the macros.");
      return decodeMchoseMacros(confirmed);
    });
  }

  private readColorBytes(profile: number): Promise<Uint8Array> {
    return this.read(MCHOSE_COMMAND.getKeyColors, MCHOSE_LIGHT_PROFILE_SIZE * profile, MCHOSE_LIGHT_SLOTS * 3);
  }

  /** Per-key colours of the Custom effect, by matrix slot. */
  readKeyColors(profile: number): Promise<MchoseRgb[]> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      return decodeMchoseKeyColors(await this.readColorBytes(profile));
    });
  }

  setKeyColors(profile: number, updates: readonly { index: number; color: MchoseRgb }[]): Promise<MchoseRgb[]> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      const current = Array.from(await this.readColorBytes(profile));
      const colors = decodeMchoseKeyColors(current);
      for (const { index, color } of updates) {
        if (!Number.isInteger(index) || index < 0 || index >= MCHOSE_LIGHT_SLOTS) throw new RangeError(`Key ${index} is outside the colour table.`);
        colors[index] = { ...color };
      }
      const next = encodeMchoseKeyColors(colors);
      await this.write(mchoseChangedWriteFrames(MCHOSE_COMMAND.setKeyColors, MCHOSE_LIGHT_PROFILE_SIZE * profile, current, next, 3));
      const confirmed = await this.readColorBytes(profile);
      if (confirmed.some((byte, index) => byte !== next[index])) throw new Error("The MCHOSE keyboard did not retain the colours.");
      return decodeMchoseKeyColors(confirmed);
    });
  }

  private readNameBytes(): Promise<Uint8Array> {
    return this.read(MCHOSE_COMMAND.getCustomData, MCHOSE_PROFILE_NAMES_OFFSET, MCHOSE_PROFILE_NAMES_SIZE);
  }

  /** Profile names as the vendor app stores them (profile 0's custom area). */
  readProfileNames(): Promise<(string | null)[]> {
    return this.serialized(async () => decodeMchoseProfileNames(await this.readNameBytes()));
  }

  /** Rename one profile; the other names are written back as read, in every profile's copy of the list. */
  setProfileName(profile: number, name: string): Promise<(string | null)[]> {
    return this.serialized(() => this.writeProfileName(profile, name));
  }

  private async writeProfileName(profile: number, name: string, current?: (string | null)[]): Promise<(string | null)[]> {
    MchoseKeyboardHidClient.assertProfile(profile);
    const names = (current ?? decodeMchoseProfileNames(await this.readNameBytes())).map((entry) => entry ?? "");
    names[profile] = name;
    // Like the vendor app, send only the 56-byte frames the JSON and its first 0xFF pad need.
    const padded = encodeMchoseJson(names, MCHOSE_PROFILE_NAMES_SIZE);
    const length = Math.min(MCHOSE_PROFILE_NAMES_SIZE, MCHOSE_MAX_CHUNK * Math.ceil((padded.indexOf(0xff) + 1) / MCHOSE_MAX_CHUNK));
    const next = padded.slice(0, length);
    // The vendor app keeps the same list in every profile's custom area, so the copies stay alike.
    for (let slot = 0; slot < MCHOSE_PROFILE_COUNT; slot += 1) {
      const offset = MCHOSE_CUSTOM_AREA_SIZE * slot + MCHOSE_PROFILE_NAMES_OFFSET;
      await this.write(mchoseWriteFrames(MCHOSE_COMMAND.setCustomData, offset, next));
      const copy = await this.read(MCHOSE_COMMAND.getCustomData, offset, next.length);
      if (next.some((byte, index) => byte !== copy[index])) throw new Error("The MCHOSE keyboard did not retain the profile name.");
    }
    return decodeMchoseProfileNames(await this.readNameBytes());
  }

  /**
   * Writes a block and reads it back. A key-table write made soon after a
   * settings write can come out garbled, so a block that differs is written
   * again after a pause, up to three times.
   */
  private async writeChecked(write: MchoseCommand, read: MchoseCommand, offset: number, data: readonly number[]): Promise<void> {
    for (let attempt = 0; ; attempt += 1) {
      await this.write(mchoseWriteFrames(write, offset, data));
      const back = await this.read(read, offset, data.length);
      if (data.every((byte, index) => byte === back[index])) return;
      if (attempt >= 2) throw new Error("The MCHOSE keyboard did not retain a profile block.");
      await new Promise((resolve) => setTimeout(resolve, PROFILE_COPY_RETRY_MS));
    }
  }

  /**
   * Add a profile that starts as a copy of `from` (settings, lighting, per-key
   * colours, travel, all four keymap layers, advanced keys and the custom
   * area), under `name`. The new profile's data is written before the profile
   * table lists it, so the keyboard never shows a half-written one.
   */
  createProfile(from: number, name: string, activate = true): Promise<MchoseBase> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(from);
      if (typeof name !== "string" || name.trim() === "" || [...name].length > MCHOSE_PROFILE_NAME_LENGTH) {
        throw new RangeError(`A profile name must be 1-${MCHOSE_PROFILE_NAME_LENGTH} characters.`);
      }
      const baseBytes = await this.readBaseBytes();
      const source = decodeMchoseBase(baseBytes);
      if (!source || source.order.indexOf(from) < 0 || source.order.indexOf(from) >= source.profileCount) {
        throw new RangeError(`Profile ${from + 1} is not one of this keyboard's enabled profiles.`);
      }
      const { bytes: table, slot } = mchoseBaseWithNewProfile(baseBytes, activate);
      const names = decodeMchoseProfileNames(await this.readNameBytes());
      const config = Array.from(await this.readFuncConfig(from));
      // The low nibble of byte 1 holds the profile's layer: four per profile, two more for Mac.
      config[1] = (config[1]! & 0xf0) | ((4 * slot + (((config[1]! & 0x0f) % 4) >= 2 ? 2 : 0)) & 0x0f);
      await this.writeChecked(MCHOSE_COMMAND.setFuncConfig, MCHOSE_COMMAND.getFuncConfig, MCHOSE_FUNC_CONFIG_SIZE * slot, config);
      const copies: [MchoseCommand, MchoseCommand, number, number][] = [
        [MCHOSE_COMMAND.setKeyColors, MCHOSE_COMMAND.getKeyColors, MCHOSE_LIGHT_PROFILE_SIZE, MCHOSE_LIGHT_PROFILE_SIZE],
        [MCHOSE_COMMAND.setKeyTravel, MCHOSE_COMMAND.getKeyTravel, MCHOSE_KEY_TRAVEL_SIZE, MCHOSE_KEY_TRAVEL_SIZE],
        ...Array.from({ length: MCHOSE_LAYER_COUNT }, (_, layer): [MchoseCommand, MchoseCommand, number, number] =>
          [MCHOSE_COMMAND.setKeymap, MCHOSE_COMMAND.getKeymap, mchoseKeymapOffset(from, layer), mchoseKeymapOffset(slot, layer)]),
        ...(Object.values(MCHOSE_ADVANCED_TABLE) as { read: number; write: number; stride: number }[])
          .map((spec): [MchoseCommand, MchoseCommand, number, number] => [spec.write as MchoseCommand, spec.read as MchoseCommand, spec.stride, spec.stride]),
        [MCHOSE_COMMAND.setCustomData, MCHOSE_COMMAND.getCustomData, MCHOSE_CUSTOM_AREA_SIZE, MCHOSE_CUSTOM_AREA_SIZE],
      ];
      for (const [write, read, fromOffset, toOffset] of copies) {
        // Per-profile blocks sit at `size * profile`; keymap layers carry their own offsets.
        const isKeymap = write === MCHOSE_COMMAND.setKeymap;
        const source = isKeymap ? fromOffset : fromOffset * from;
        const target = isKeymap ? toOffset : toOffset * slot;
        const size = isKeymap ? MCHOSE_KEYMAP_LAYER_SIZE : fromOffset;
        await this.writeChecked(write, read, target, Array.from(await this.read(read, source, size)));
      }
      await this.writeProfileName(slot, name.trim(), names);
      await this.write(mchoseWriteFrames(MCHOSE_COMMAND.setBase, 0, table));
      const confirmed = await this.readBaseValue();
      if (confirmed.profileCount !== source.profileCount + 1) throw new Error("The MCHOSE keyboard did not add the profile.");
      return confirmed;
    });
  }

  /**
   * Everything a profile holds apart from its name, as hex strings: settings,
   * lighting, per-key colours, travel, the four keymap layers and the advanced
   * keys. Macros are shared by all profiles and are not part of it.
   */
  exportProfile(profile: number): Promise<MchoseProfileSnapshot> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      const hex = (bytes: ArrayLike<number>) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
      const block = async (command: MchoseCommand, offset: number, size: number) => hex(await this.read(command, offset, size));
      return {
        format: MCHOSE_PROFILE_FORMAT,
        config: hex(await this.readFuncConfig(profile)),
        colours: await block(MCHOSE_COMMAND.getKeyColors, MCHOSE_LIGHT_PROFILE_SIZE * profile, MCHOSE_LIGHT_PROFILE_SIZE),
        travel: await block(MCHOSE_COMMAND.getKeyTravel, MCHOSE_KEY_TRAVEL_SIZE * profile, MCHOSE_KEY_TRAVEL_SIZE),
        keymap: await (async () => {
          // One request at a time: the keyboard answers a single command at once.
          const layers: string[] = [];
          for (let layer = 0; layer < MCHOSE_LAYER_COUNT; layer += 1) {
            layers.push(await block(MCHOSE_COMMAND.getKeymap, mchoseKeymapOffset(profile, layer), MCHOSE_KEYMAP_LAYER_SIZE));
          }
          return layers;
        })(),
        dks: await block(MCHOSE_COMMAND.getDks, MCHOSE_ADVANCED_TABLE.dks.stride * profile, MCHOSE_ADVANCED_TABLE.dks.stride),
        modTap: await block(MCHOSE_COMMAND.getModTap, MCHOSE_ADVANCED_TABLE.modTap.stride * profile, MCHOSE_ADVANCED_TABLE.modTap.stride),
        toggle: await block(MCHOSE_COMMAND.getToggle, MCHOSE_ADVANCED_TABLE.toggle.stride * profile, MCHOSE_ADVANCED_TABLE.toggle.stride),
      };
    });
  }

  /**
   * Replace the contents of an existing profile with an exported snapshot.
   * The profile keeps its name, and its own layer number in the settings.
   */
  importProfile(profile: number, snapshot: MchoseProfileSnapshot): Promise<void> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      const bytes = (text: string, size: number): number[] => {
        if (typeof text !== "string" || !/^([0-9a-f]{2})*$/i.test(text) || text.length !== size * 2) throw new RangeError("That profile file is damaged.");
        return Array.from({ length: size }, (_, i) => Number.parseInt(text.slice(2 * i, 2 * i + 2), 16));
      };
      if (!snapshot || snapshot.format !== MCHOSE_PROFILE_FORMAT || !Array.isArray(snapshot.keymap) || snapshot.keymap.length !== MCHOSE_LAYER_COUNT) {
        throw new RangeError("That is not a profile saved by this app.");
      }
      const config = bytes(snapshot.config, MCHOSE_FUNC_CONFIG_SIZE);
      const layers = Array.from(snapshot.keymap, (layer) => bytes(layer, MCHOSE_KEYMAP_LAYER_SIZE));
      const own = Array.from(await this.readFuncConfig(profile));
      config[1] = (config[1]! & 0xf0) | (own[1]! & 0x0f);
      const blocks: [MchoseCommand, MchoseCommand, number, number[]][] = [
        [MCHOSE_COMMAND.setKeyColors, MCHOSE_COMMAND.getKeyColors, MCHOSE_LIGHT_PROFILE_SIZE * profile, bytes(snapshot.colours, MCHOSE_LIGHT_PROFILE_SIZE)],
        [MCHOSE_COMMAND.setKeyTravel, MCHOSE_COMMAND.getKeyTravel, MCHOSE_KEY_TRAVEL_SIZE * profile, bytes(snapshot.travel, MCHOSE_KEY_TRAVEL_SIZE)],
        ...layers.map((layer, index): [MchoseCommand, MchoseCommand, number, number[]] =>
          [MCHOSE_COMMAND.setKeymap, MCHOSE_COMMAND.getKeymap, mchoseKeymapOffset(profile, index), layer]),
        ...(["dks", "modTap", "toggle"] as const).map((table): [MchoseCommand, MchoseCommand, number, number[]] => {
          const spec = MCHOSE_ADVANCED_TABLE[table];
          return [spec.write as MchoseCommand, spec.read as MchoseCommand, spec.stride * profile, bytes(snapshot[table], spec.stride)];
        }),
      ];
      await this.writeChecked(MCHOSE_COMMAND.setFuncConfig, MCHOSE_COMMAND.getFuncConfig, MCHOSE_FUNC_CONFIG_SIZE * profile, config);
      for (const [write, read, offset, data] of blocks) await this.writeChecked(write, read, offset, data);
    });
  }

  /**
   * Take a profile off the keyboard's list and clear its name. Its stored data
   * stays in the slot until a new profile is written over it. The active
   * profile and the last one cannot be removed.
   */
  deleteProfile(profile: number): Promise<MchoseBase> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      const next = mchoseBaseWithoutProfile(await this.readBaseBytes(), profile);
      await this.write(mchoseWriteFrames(MCHOSE_COMMAND.setBase, 0, next));
      const confirmed = await this.readBaseValue();
      if (confirmed.order.slice(0, confirmed.profileCount).includes(profile)) throw new Error("The MCHOSE keyboard did not remove the profile.");
      await this.writeProfileName(profile, "");
      return confirmed;
    });
  }

  /**
   * Key reports sent while debug mode is on: travel and calibration state of
   * each key as it moves. Returns a function that stops listening.
   */
  onKeyReport(listener: (report: MchoseKeyReport) => void): () => void {
    this.keyListeners.add(listener);
    return () => { this.keyListeners.delete(listener); };
  }

  /** Debug mode makes the keyboard send key reports; the vendor app keeps it on only while calibrating. */
  setDebugMode(profile: number, on: boolean): Promise<MchosePerformance> {
    return this.updateFuncConfig(profile, (config) => mchoseConfigWithDebugMode(config, on));
  }

  /**
   * Calibration: start it, have the user press every key fully, then end it.
   * Progress comes as key reports, with debug mode on.
   */
  calibrate(step: "start" | "end" | "restart"): Promise<void> {
    const command = step === "start" ? MCHOSE_COMMAND.startCalibration : step === "end" ? MCHOSE_COMMAND.endCalibration : MCHOSE_COMMAND.restartCalibration;
    return this.serialized(() => this.write(mchoseWriteFrames(command, 0, [0])));
  }

  /**
   * Factory reset, as the vendor app's "Restore factory settings": one
   * profile back to how the keyboard shipped, or the whole keyboard with
   * "all". Resolves once the keyboard announces the reset, or after 5 s.
   * The keyboard then reboots and attaches again as a new device, so this
   * session cannot be used afterwards.
   */
  factoryReset(target: number | "all"): Promise<void> {
    return this.serialized(async () => {
      if (target !== "all") MchoseKeyboardHidClient.assertProfile(target);
      let done: () => void = () => undefined;
      const announced = new Promise<void>((resolve) => { done = resolve; });
      this.resetListeners.add(done);
      // A closed or faulted session must fail here, not be mistaken for a reboot below.
      await this.open();
      const timer = setTimeout(done, RESET_WAIT_MS);
      try {
        // An Ace 68 Air III reboots straight away, often before it echoes the frame.
        await this.write(mchoseWriteFrames(MCHOSE_COMMAND.factoryReset, 0, [target === "all" ? 255 : target])).catch(() => undefined);
        await announced;
      } finally {
        clearTimeout(timer);
        this.resetListeners.delete(done);
      }
    });
  }

  /** All 128 key-travel records of one profile, by matrix slot. */
  readKeyTravel(profile: number): Promise<MchoseKeyTravel[]> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      return decodeMchoseKeyTravelTable(await this.readTravelTable(profile));
    });
  }

  /**
   * Edit some keys of one profile. The table is read first, every update is
   * range-checked before anything is sent, only changed 56-byte windows are
   * written, and the whole table is read back to confirm.
   */
  setKeyTravel(profile: number, updates: readonly MchoseKeyTravelUpdate[]): Promise<MchoseKeyTravel[]> {
    return this.serialized(async () => {
      MchoseKeyboardHidClient.assertProfile(profile);
      const offset = MCHOSE_KEY_TRAVEL_SIZE * profile;
      const current = Array.from(await this.readTravelTable(profile));
      const keys = decodeMchoseKeyTravelTable(current);
      for (const update of updates) {
        const key = keys[update.index];
        if (!key) throw new RangeError(`Key ${update.index} is outside the ${keys.length}-slot table.`);
        keys[update.index] = applyMchoseKeyTravelUpdate(key, update);
      }
      const next = keys.flatMap((key) => encodeMchoseKeyTravel(key));
      await this.write(mchoseChangedWriteFrames(MCHOSE_COMMAND.setKeyTravel, offset, current, next));
      const confirmed = await this.readTravelTable(profile);
      if (confirmed.some((byte, index) => byte !== next[index])) throw new Error("The MCHOSE keyboard did not retain the key travel.");
      return decodeMchoseKeyTravelTable(confirmed);
    });
  }

  private async optionalRead<T>(read: () => Promise<T>): Promise<T | null> {
    try {
      return await read();
    } catch (error) {
      if (this.faulted) throw error;
      return null;
    }
  }

  readStatus(): Promise<KeyboardStatus> {
    return this.serialized(async () => {
      const product = this.requireProduct();
      const model = mchoseModel(product.productId);
      const info = await this.readInfoValue();
      const base = await this.optionalRead(() => this.readBaseValue());
      const profile = base?.activeProfile ?? 0;
      const config = await this.optionalRead(() => this.readFuncConfig(profile));
      const travel = await this.optionalRead(async () => decodeMchoseKeyTravelTable(await this.readTravelTable(profile)));
      const profileNames = await this.optionalRead(async () => decodeMchoseProfileNames(await this.readNameBytes()));
      const defaults = await this.optionalRead(() => this.read(MCHOSE_COMMAND.getDefaultKeymap, 0, MCHOSE_KEY_SLOTS * MCHOSE_ACTION_SIZE));
      const mchose: MchoseKeyboardState = {
        productId: product.productId,
        verified: product.verified,
        info,
        base,
        performance: config ? decodeMchosePerformance(config) : null,
        settings: config ? decodeMchoseSettings(config) : null,
        lighting: config ? decodeMchoseLighting(config) : null,
        profileNames,
        layout: defaults ? mchoseLayoutFromDefaults(decodeMchoseKeymap(defaults, MCHOSE_KEY_SLOTS), model?.layout) : null,
        travel,
      };
      const firmware = [`Firmware: ${info.firmwareVersion}`];
      if (info.chip) firmware.push(`Controller: ${info.chip}`);
      if (info.buildDate) firmware.push(`Built: ${info.buildDate}`);
      return {
        brand: "MCHOSE",
        name: product.name,
        ui: {
          family: "mchose",
          settingsReady: false,
          defaultDisplayName: product.name,
          statusNote: product.verified ? undefined : "MCHOSE support for this model comes from the vendor's web configurator; it has not been tested through OpenMouse.",
        },
        connectionType: "Wired",
        connectionDetail: "USB",
        firmware,
        firmwareVersion: info.firmwareVersion,
        layout: null,
        serial: null,
        activeProfile: base?.activeProfile ?? null,
        profileCount: base?.profileCount ?? null,
        profileNames: profileNames ?? [],
        mchose,
        pollingRateHz: mchose.performance?.pollingHz ?? null,
        supportedPollingRates: mchose.performance ? [...product.pollingRatesHz].sort((a, b) => a - b) : [],
        brightness: mchose.lighting ? { value: mchose.lighting.main.brightness, min: 0, max: MCHOSE_BRIGHTNESS_MAX } : null,
        lightingEffects: mchose.lighting ? this.lightingEffects() : [],
        lightingEffect: mchose.lighting && this.lightingEffects().some((effect) => effect.id === String(mchose.lighting!.main.effect))
          ? String(mchose.lighting.main.effect) : null,
      };
    });
  }
}
