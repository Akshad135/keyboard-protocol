import type { LogitechAnimationSlot } from "./onboard-animation.js";
import type { LogitechRgbColor, LogitechRgbMode } from "./index.js";

export type LogitechOnboardLightingMode = LogitechRgbMode;
export const LOGITECH_ONBOARD_LIGHTING_TARGETS = ["keys", "logo", "idleKeys", "idleLogo"] as const;
export type LogitechOnboardLightingTarget = (typeof LOGITECH_ONBOARD_LIGHTING_TARGETS)[number];
export interface LogitechOnboardEffect {
  effectId: number;
  color: LogitechRgbColor | null;
  periodMs: number | null;
  animationSlot?: number;
}
export interface LogitechOnboardLightingChange {
  mode: LogitechOnboardLightingMode;
  color?: LogitechRgbColor;
  periodMs?: number;
}

export interface LogitechOnboardBinding {
  index: number;
  usage: number;
  modifiers: number;
}

export interface LogitechOnboardProfile {
  slot: number;
  name: string;
  revision: number;
  dimAfterSeconds: number | null;
  offAfterSeconds: number | null;
  effectId: number;
  color: LogitechRgbColor | null;
  periodMs: number | null;
  effects: Readonly<Record<LogitechOnboardLightingTarget, LogitechOnboardEffect>>;
  bindings: readonly LogitechOnboardBinding[] | null;
}

export interface LogitechOnboardMemory {
  enabled: boolean;
  activeSlot: number;
  profiles: readonly LogitechOnboardProfile[];
  animations?: readonly LogitechAnimationSlot[];
}

export interface LogitechOnboardProfileChanges {
  name?: string;
  dimAfterSeconds?: number | null;
  offAfterSeconds?: number | null;
  lighting?: LogitechOnboardLightingChange;
  lightingByTarget?: Partial<Record<LogitechOnboardLightingTarget, LogitechOnboardLightingChange>>;
  gameModeDisabledKeys?: readonly number[];
  binding?: { sourceUsage: number; targetUsage: number | null; modifiers: number };
  animationSlot?: 0 | 1;
}

interface DirectoryEntry {
  offset: number;
  id: number;
  feature: number;
  kind: number;
  size: number;
  checksum: number;
  sector: number;
}

interface Directory {
  bytes: Uint8Array;
  entries: DirectoryEntry[];
}

type Request = (fn: number, params?: readonly number[]) => Promise<Uint8Array>;

const DIRECTORY_SIZE = 0x400;
const SECTOR_SIZE = 0x80;
const LAST_USER_SECTOR = 0x7f;
const PROFILE_SIZE = 0x63;
const FEATURE = 0x8101;
const PROFILE_KIND = 1;
const NAME_START = 6;
const NAME_END = 30;
// In independent mode, flash stores logo first and primary keys second.
const EFFECT_OFFSETS: Record<LogitechOnboardLightingTarget, number> = { logo: 30, keys: 41, idleLogo: 52, idleKeys: 63 };
const EFFECT_SIZE = 11;
const LIGHTING_FLAGS = 74;
const LIGHTING_STATES = [
  { logo: "logo", keys: "keys", combinedMask: 1 },
  { logo: "idleLogo", keys: "idleKeys", combinedMask: 2 },
] as const;
const GAME_MODE_START = 75;
const BASE_BINDING_REFERENCE = 93;
const BINDING_FEATURE = 0x1b05;
const MAX_BINDING_TABLE_SIZE = 0x580;
const ONBOARD_MODE = 0x01;
const FIRMWARE_POWER = 0x02;
const AUTONOMOUS_MODE = ONBOARD_MODE | FIRMWARE_POWER;

const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);
const be16 = (n: number) => [n >>> 8, n & 255];
const be32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

function crc32(data: Uint8Array): number {
  let crc = -1;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (~crc) >>> 0;
}

function parseDirectory(bytes: Uint8Array): Directory {
  const count = bytes[4] ?? 0;
  const end = 5 + count * 10;
  const fields = view(bytes);
  if (end >= bytes.length || bytes[end] !== 0xff || fields.getUint32(0) !== crc32(bytes.subarray(4, end + 1))) {
    throw new Error("The Logitech onboard directory failed its checksum.");
  }
  const entries: DirectoryEntry[] = [];
  for (let offset = 5; offset < end; offset += 10) {
    const kindAndSize = fields.getUint16(offset + 3);
    entries.push({
      offset, id: bytes[offset]!, feature: fields.getUint16(offset + 1), kind: kindAndSize >> 14,
      size: kindAndSize & 0x3fff, checksum: fields.getUint32(offset + 5), sector: bytes[offset + 9]!,
    });
  }
  return { bytes: bytes.slice(0, end + 1), entries };
}

function profileEntries(directory: Directory): DirectoryEntry[] {
  const profiles = directory.entries.filter(entry => entry.feature === FEATURE && entry.kind === PROFILE_KIND);
  if (profiles.length !== 3 || new Set(profiles.map(entry => entry.id)).size !== 3 || profiles.some(entry =>
    entry.offset !== 5 + (entry.id - 1) * 10 || entry.id < 1 || entry.id > 3 || entry.size !== PROFILE_SIZE || entry.sector < DIRECTORY_SIZE / SECTOR_SIZE || entry.sector > LAST_USER_SECTOR)) {
    throw new Error("This G915 X TKL has an unsupported onboard profile directory.");
  }
  return profiles.sort((a, b) => a.id - b.id);
}

function readEffect(bytes: Uint8Array, offset: number): LogitechOnboardEffect {
  const effectId = bytes[offset]!;
  const at = offset + 1;
  const fields = view(bytes);
  const periodMs = effectId === 0x0a ? fields.getUint16(at + 3)
    : effectId === 0x15 || effectId === 0x16 || effectId === 0x17 ? fields.getUint16(at + 6)
    : effectId === 3 ? fields.getUint16(at + 5)
    : effectId === 4 ? (bytes[at + 9]! << 8) | bytes[at + 6]! : null;
  const color = [1, 0x0a, 0x17].includes(effectId)
    ? { red: bytes[at]!, green: bytes[at + 1]!, blue: bytes[at + 2]! } : null;
  return { effectId, color, periodMs, ...(effectId === 0x0c ? { animationSlot: bytes[at] } : {}) };
}

function profileView(entry: DirectoryEntry, bytes: Uint8Array, bindings: readonly LogitechOnboardBinding[] | null): LogitechOnboardProfile {
  const fields = view(bytes);
  let name = "";
  for (let offset = NAME_START; offset < NAME_END; offset += 2) {
    const char = fields.getUint16(offset);
    if (char === 0 || char === 0xffff) break;
    name += String.fromCharCode(char);
  }
  const dim = fields.getUint16(2), off = fields.getUint16(4);
  const effects = {} as Record<LogitechOnboardLightingTarget, LogitechOnboardEffect>;
  for (const { logo, keys, combinedMask } of LIGHTING_STATES) {
    effects[logo] = readEffect(bytes, EFFECT_OFFSETS[logo]);
    effects[keys] = bytes[LIGHTING_FLAGS]! & combinedMask ? effects[logo] : readEffect(bytes, EFFECT_OFFSETS[keys]);
  }
  return {
    slot: entry.id, name, revision: entry.checksum, ...effects.keys, effects, bindings,
    dimAfterSeconds: dim === 0xffff ? null : dim, offAfterSeconds: off === 0xffff ? null : off,
  };
}

interface ProfileBytesChanges extends Pick<LogitechOnboardProfileChanges, "name" | "dimAfterSeconds" | "offAfterSeconds"> {
  effects?: Partial<Record<LogitechOnboardLightingTarget, readonly number[]>>;
  gameModeBitmap?: Uint8Array;
  binding?: { index: number; usage: number | null; modifiers: number };
}

function splitCombinedEffect(effect: Uint8Array, logo: boolean): Uint8Array {
  const id = effect[0]!;
  if (id === 0x18 || id === 0x19) {
    // The factory two-colour preset is shared. Seed the untouched zone with
    // its first colour when changing to independent effects.
    const color = new Uint8Array(EFFECT_SIZE);
    color.set([1, ...effect.subarray(1, 4), 2]);
    return color;
  }
  return !logo || [0, 1, 0x0a, 0x15].includes(id) ? effect : new Uint8Array(EFFECT_SIZE);
}

function editProfile(bytes: Uint8Array, changes: ProfileBytesChanges): Uint8Array {
  const result = bytes.slice();
  const fields = view(result);
  if (changes.name !== undefined) {
    const name = changes.name.trim();
    if (name.length > (NAME_END - NAME_START) / 2 || /[\u0000-\u001f\ud800-\udfff\uffff]/u.test(name)) {
      throw new RangeError("The onboard profile name must fit in 12 UTF-16 code units.");
    }
    result.fill(255, NAME_START, NAME_END);
    for (let i = 0; i < name.length; i++) fields.setUint16(NAME_START + i * 2, name.charCodeAt(i));
  }
  if (changes.dimAfterSeconds !== undefined || changes.offAfterSeconds !== undefined) {
    const dim = changes.dimAfterSeconds === undefined ? fields.getUint16(2) : changes.dimAfterSeconds ?? 0xffff;
    const off = changes.offAfterSeconds === undefined ? fields.getUint16(4) : changes.offAfterSeconds ?? 0xffff;
    const valid = [changes.dimAfterSeconds, changes.offAfterSeconds].every(value =>
      value == null || (Number.isInteger(value) && value >= 1 && value < 0xffff));
    if (!valid || (dim !== 0xffff && off < dim)) {
      throw new RangeError("The onboard inactivity times are invalid.");
    }
    fields.setUint16(2, dim);
    fields.setUint16(4, off);
  }
  for (const { logo, keys, combinedMask } of LIGHTING_STATES) {
    if (!changes.effects?.[logo] && !changes.effects?.[keys]) continue;
    const combined = bytes[LIGHTING_FLAGS]! & combinedMask
      ? bytes.subarray(EFFECT_OFFSETS[logo], EFFECT_OFFSETS[logo] + EFFECT_SIZE)
      : null;
    for (const target of [logo, keys]) {
      const effect = changes.effects?.[target] ?? (combined && splitCombinedEffect(combined, target === logo));
      if (effect) {
        if (effect.length !== EFFECT_SIZE) throw new RangeError("Invalid onboard effect size.");
        result.set(effect, EFFECT_OFFSETS[target]);
      }
    }
    result[LIGHTING_FLAGS] = result[LIGHTING_FLAGS]! & ~combinedMask;
  }
  if (changes.gameModeBitmap) result.set(changes.gameModeBitmap, GAME_MODE_START);
  return result;
}

function bindingGroups(bytes: Uint8Array): Map<number, Uint8Array> {
  const groups = new Map<number, Uint8Array>();
  if (bytes.length < 2) throw new Error("Invalid Logitech assignment table.");
  const count = view(bytes).getUint16(0);
  let offset = 2;
  for (let group = 0; group < count; group++) {
    const index = bytes[offset];
    const rows = bytes[offset + 1];
    if (index === undefined || index >= 128 || !rows || groups.has(index)) throw new Error("Invalid Logitech assignment group.");
    const end = offset + 2 + rows * 9;
    if (end > bytes.length) throw new Error("Incomplete Logitech assignment group.");
    groups.set(index, bytes.slice(offset, end));
    offset = end;
  }
  if (offset !== bytes.length) throw new Error("Unsupported Logitech assignment table.");
  return groups;
}

function simpleBindings(groups: ReadonlyMap<number, Uint8Array>): LogitechOnboardBinding[] {
  return Array.from(groups.values()).flatMap(row => row.length === 11 &&
    row[2] === 0 && row[3] === 0x80 && row[4] === 0 && row[5] === 0 && row[6] === 0 && row[7] === 0x80 && row[8] === 2
    ? [{ index: row[0]!, usage: row[10]!, modifiers: row[9]! }] : []);
}

function encodeGroups(groups: ReadonlyMap<number, Uint8Array>): Uint8Array {
  const ordered = [...groups.entries()].sort(([a], [b]) => a - b);
  return Uint8Array.from([...be16(ordered.length), ...ordered.flatMap(([, group]) => [...group])]);
}

function findFreeSectors(inUse: Set<number>, size: number): number {
  const count = Math.ceil(size / SECTOR_SIZE);
  for (let first = DIRECTORY_SIZE / SECTOR_SIZE; first + count <= LAST_USER_SECTOR + 1; first++) {
    const block = Array.from({ length: count }, (_, index) => first + index);
    if (block.every(sector => !inUse.has(sector))) {
      block.forEach(sector => inUse.add(sector));
      return first;
    }
  }
  throw new Error("The keyboard has no free onboard sectors for a verified copy.");
}

function writeDirectoryEntry(directory: Uint8Array, entry: DirectoryEntry): void {
  const fields = view(directory);
  directory[entry.offset] = entry.id;
  fields.setUint16(entry.offset + 1, entry.feature);
  fields.setUint16(entry.offset + 3, (entry.kind << 14) | entry.size);
  fields.setUint32(entry.offset + 5, entry.checksum);
  directory[entry.offset + 9] = entry.sector;
}

/** HID++ 0x8101, limited to the filesystem geometry verified on the LIGHTSPEED TKL. */
export class LogitechOnboardFilesystem {
  constructor(private readonly request: Request) {}

  private async readBuffer(length: number): Promise<Uint8Array> {
    const bytes = new Uint8Array(length);
    for (let offset = 0; offset < length; offset += 16) {
      const page = await this.request(12, be16(offset));
      if (page.length !== 16) throw new Error("The Logitech onboard buffer returned an incomplete page.");
      bytes.set(page.subarray(0, length - offset), offset);
    }
    return bytes;
  }

  private async readSector(sector: number, size: number): Promise<Uint8Array> {
    await this.request(8, [0, sector, ...be16(size)]);
    return this.readBuffer(size);
  }

  private async directory(): Promise<Directory> {
    await this.request(8, [0, 0, ...be16(DIRECTORY_SIZE)]);
    const first = await this.request(12, [0, 0]);
    const size = 6 + (first[4] ?? 0xff) * 10;
    if (first.length !== 16 || size > DIRECTORY_SIZE) throw new Error("The Logitech onboard directory is invalid.");
    const bytes = new Uint8Array(size);
    bytes.set(first.subarray(0, size));
    for (let offset = 16; offset < size; offset += 16) {
      const page = await this.request(12, be16(offset));
      if (page.length !== 16) throw new Error("The Logitech onboard directory returned an incomplete page.");
      bytes.set(page.subarray(0, size - offset), offset);
    }
    return parseDirectory(bytes);
  }

  private async readProfile(entry: DirectoryEntry): Promise<Uint8Array> {
    const bytes = await this.readSector(entry.sector, entry.size);
    if (bytes[0] !== entry.id || bytes[1] !== 1 || crc32(bytes) !== entry.checksum) {
      throw new Error("A Logitech onboard profile failed verification.");
    }
    return bytes;
  }

  private async baseBindings(directory: Directory, profile: Uint8Array): Promise<{ entry?: DirectoryEntry; groups: Map<number, Uint8Array> }> {
    const file = profile[BASE_BINDING_REFERENCE + 1];
    if (file === 0xff) return { groups: new Map() };
    const entry = directory.entries.find(item => item.id === file && item.feature === BINDING_FEATURE && item.kind === 1);
    if (profile[BASE_BINDING_REFERENCE] !== 0 || !entry || entry.size < 2 || entry.size > MAX_BINDING_TABLE_SIZE) {
      throw new Error("The onboard key assignments use an unsupported file reference.");
    }
    const bytes = await this.readSector(entry.sector, entry.size);
    if (crc32(bytes) !== entry.checksum) throw new Error("The onboard assignment table failed its checksum.");
    return { entry, groups: bindingGroups(bytes) };
  }

  private async mode(): Promise<{ flags: number; activeSlot: number }> {
    const state = await this.request(6);
    if (state[0] === undefined || ![1, 2, 3].includes(state[2] ?? 0)) throw new Error("The keyboard did not report its onboard profile mode.");
    return { flags: state[0] & AUTONOMOUS_MODE, activeSlot: state[2]! };
  }

  private async setMode(flags: number): Promise<void> {
    // Bits 0 and 2 enable writes of the mode and power management bits.
    await this.request(6, [0x05 | ((flags & ONBOARD_MODE) << 1) | ((flags & FIRMWARE_POWER) << 2), 0, 0]);
  }

  async read(): Promise<LogitechOnboardMemory> {
    const directory = await this.directory();
    const profiles: LogitechOnboardProfile[] = [];
    for (const entry of profileEntries(directory)) {
      const bytes = await this.readProfile(entry);
      const bindings = await this.baseBindings(directory, bytes).then(({ groups }) => simpleBindings(groups), () => null);
      profiles.push(profileView(entry, bytes, bindings));
    }
    const { flags, activeSlot } = await this.mode();
    return { enabled: Boolean(flags & ONBOARD_MODE), activeSlot, profiles };
  }

  async activate(slot: number, releaseLighting?: () => Promise<void>): Promise<Pick<LogitechOnboardMemory, "enabled" | "activeSlot">> {
    const entry = profileEntries(await this.directory()).find(item => item.id === slot);
    if (!entry) throw new RangeError("The requested Logitech onboard slot does not exist.");
    await this.readProfile(entry);
    await releaseLighting?.();
    const previous = await this.mode();
    let activationError: unknown;
    try {
      if (previous.flags !== AUTONOMOUS_MODE) await this.setMode(AUTONOMOUS_MODE);
      await this.request(9, [0x81, 1, PROFILE_KIND, ...be16(slot), ...be16(entry.size), ...be32(entry.checksum)]);
    } catch (error) {
      activationError = error;
    }
    const confirmed = await this.mode().catch(() => null);
    if (confirmed?.flags === AUTONOMOUS_MODE && confirmed.activeSlot === slot && (activationError === undefined || previous.activeSlot !== slot)) {
      return { enabled: true, activeSlot: slot };
    }
    if (confirmed && confirmed.flags !== previous.flags) await this.setMode(previous.flags);
    throw new Error("The keyboard did not activate the selected onboard profile.", { cause: activationError });
  }

  async leave(): Promise<Pick<LogitechOnboardMemory, "enabled" | "activeSlot">> {
    if ((await this.mode()).flags) await this.setMode(0);
    const confirmed = await this.mode();
    if (confirmed.flags) throw new Error("The keyboard did not leave onboard memory mode.");
    return { enabled: false, activeSlot: confirmed.activeSlot };
  }

  private async writeSector(sector: number, bytes: Uint8Array, checksum: number): Promise<void> {
    await this.request(2, be16(bytes.length));
    for (let offset = 0; offset < bytes.length; offset += 16) {
      const reply = await this.request(3, [...bytes.subarray(offset, offset + 16)]);
      if (reply.length < 2 || view(reply).getUint16(0) !== offset / 16 + 1) throw new Error("The Logitech onboard write returned an unexpected page number.");
    }
    await this.request(7, [0, sector, ...be16(bytes.length), ...be32(checksum)]);
  }

  async save(slot: number, revision: number, changes: ProfileBytesChanges): Promise<LogitechOnboardProfile> {
    const caps = await this.request(0);
    if (caps.length < 9 || view(caps).getUint16(0) !== 0x0101 || view(caps).getUint16(2) !== SECTOR_SIZE ||
      view(caps).getUint16(4) < DIRECTORY_SIZE || caps[7] !== LAST_USER_SECTOR || caps[8] !== 7) {
      throw new Error("This keyboard has an unsupported onboard memory geometry.");
    }
    const original = await this.directory();
    const entry = profileEntries(original).find(item => item.id === slot);
    if (!entry || entry.checksum !== revision) throw new Error("The onboard profile changed. Read the keyboard again before saving.");
    const before = await this.readProfile(entry);
    const updated = editProfile(before, changes);
    const table = await this.baseBindings(original, before).catch(() => null);
    if (changes.binding && !table) throw new Error("The current onboard assignments could not be read.");
    if (equal(before, updated) && !changes.binding) return profileView(entry, before, table ? simpleBindings(table.groups) : null);

    const inUse = new Set<number>();
    for (const file of original.entries) {
      const end = file.sector + Math.max(1, Math.ceil(file.size / SECTOR_SIZE));
      if (file.sector < DIRECTORY_SIZE / SECTOR_SIZE || end > LAST_USER_SECTOR + 1) {
        throw new Error("The Logitech onboard directory uses an unsupported sector range.");
      }
      for (let sector = file.sector; sector < end; sector++) {
        if (inUse.has(sector)) throw new Error("The Logitech onboard directory has overlapping files.");
        inUse.add(sector);
      }
    }
    let directory = original.bytes.slice();
    if (changes.binding && table) {
      const { index, usage, modifiers } = changes.binding;
      if (!Number.isInteger(index) || index < 0 || index >= 128 || !Number.isInteger(modifiers) || modifiers < 0 || modifiers > 255 ||
        (usage !== null && (!Number.isInteger(usage) || usage < 4 || usage > 0xe7))) throw new RangeError("Invalid onboard key assignment.");
      const existing = table.groups.get(index);
      if (existing && simpleBindings(new Map([[index, existing]])).length !== 1) {
        throw new Error("This key has a complex stored assignment. Edit it in G HUB before replacing it here.");
      }
      if (usage === null) table.groups.delete(index);
      else table.groups.set(index, Uint8Array.of(index, 1, 0, 0x80, 0, 0, 0, 0x80, 2, modifiers, usage));
      if (usage !== null || existing) {
        let shared = false;
        if (table.entry) for (const other of profileEntries(original)) {
          if (other.id === slot) continue;
          const bytes = await this.readProfile(other);
          shared ||= bytes[BASE_BINDING_REFERENCE] === 0 && bytes[BASE_BINDING_REFERENCE + 1] === table.entry.id;
        }
        if (table.groups.size === 0) {
          updated.fill(0xff, BASE_BINDING_REFERENCE, BASE_BINDING_REFERENCE + 2);
          if (table.entry && !shared) {
            directory = Uint8Array.from([...directory.slice(0, table.entry.offset), ...directory.slice(table.entry.offset + 10)]);
            directory[4]!--;
          }
        } else {
          const bytes = encodeGroups(table.groups);
          if (bytes.length > MAX_BINDING_TABLE_SIZE) throw new RangeError("The onboard assignment table is too large.");
          const checksum = crc32(bytes);
          const sector = findFreeSectors(inUse, bytes.length);
          const reused = !shared ? table.entry : undefined;
          let id = 4;
          while (original.entries.some(item => item.id === id)) id++;
          if (id > 127) throw new Error("The keyboard has no free assignment file ID.");
          const offset = reused?.offset ?? directory.length - 1;
          if (!reused) {
            if (directory.length + 10 > DIRECTORY_SIZE) throw new Error("The Logitech onboard directory is full.");
            directory = Uint8Array.from([...directory.slice(0, -1), ...new Uint8Array(10), 0xff]);
            directory[4]!++;
          }
          await this.writeSector(sector, bytes, checksum);
          if (!equal(bytes, await this.readSector(sector, bytes.length))) throw new Error("The staged Logitech assignment table failed verification.");
          writeDirectoryEntry(directory, { offset, id, feature: BINDING_FEATURE, kind: 1, size: bytes.length, checksum, sector });
          updated.set([0, id], BASE_BINDING_REFERENCE);
        }
      }
    }
    if (equal(before, updated) && equal(directory, original.bytes)) return profileView(entry, before, table ? simpleBindings(table.groups) : null);
    const spare = findFreeSectors(inUse, updated.length);
    const checksum = crc32(updated);
    await this.writeSector(spare, updated, checksum);
    if (!equal(updated, await this.readSector(spare, entry.size))) throw new Error("The staged Logitech onboard profile failed verification.");
    if (!equal(original.bytes, (await this.directory()).bytes)) throw new Error("The onboard directory changed during the save. Read the keyboard again.");

    const replacement = { ...entry, sector: spare, checksum };
    view(directory).setUint32(entry.offset + 5, checksum);
    directory[entry.offset + 9] = spare;
    const directoryChecksum = crc32(directory.subarray(4));
    view(directory).setUint32(0, directoryChecksum);
    let writeError: unknown;
    try {
      await this.writeSector(0, directory, directoryChecksum);
    } catch (error) {
      writeError = error;
    }
    const committed = await this.directory().catch(() => null);
    if (!committed) {
      const error = new Error("The written Logitech onboard directory could not be verified.", { cause: writeError });
      await this.restoreDirectory(original, directory, error);
      throw error;
    }
    if (!equal(committed.bytes, directory)) throw new Error("The keyboard did not retain the expected onboard directory.", { cause: writeError });
    return profileView(replacement, updated, table ? simpleBindings(table.groups) : null);
  }

  private async restoreDirectory(original: Directory, attempted: Uint8Array, error: unknown): Promise<void> {
    try {
      const current = await this.directory().catch(() => null);
      if (current && equal(current.bytes, original.bytes)) return;
      if (current && !equal(current.bytes, attempted)) throw new Error("Another process changed the onboard directory.");
      await this.writeSector(0, original.bytes, view(original.bytes).getUint32(0));
      if (!equal((await this.directory()).bytes, original.bytes)) throw new Error("Original directory mismatch.");
    } catch (restoreError) {
      throw new Error("The Logitech onboard directory could not be restored. Reconnect and read the profiles before saving again.", { cause: new AggregateError([error, restoreError]) });
    }
  }
}
