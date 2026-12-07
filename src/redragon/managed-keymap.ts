import type { M484Identity } from "./identity.ts";
import {
  encodeM484KeymapPage, encodeM484OrdinaryBinding, m484FactoryKeymap, m484KeymapBinding,
  K721WRB_ROTARY_ACTIONS, M484_KEYMAP_PAGE_COUNT, M484_KEYMAP_PLANE_SIZE, M484_KEYMAP_RECORD_SIZE, withM484KeymapBinding,
  type M484OrdinaryAction, type M484KeymapLayer,
} from "./keymap-pages.ts";
import { REDRAGON_K721WRB_LAYOUT } from "./layout.ts";
import { encodeM484MacroSlot } from "./macro.ts";
import { decodeM484AdvancedRecord, encodeM484AdvancedRecord, M484_ADVANCED_RECORD_SIZE, M484_ADVANCED_SLOT_COUNT, type M484SingleKeyAdvancedAssignment, type M484DepthPriorityAssignment } from "./advanced-record.ts";
import { decodeM484ManagedMacro, encodeM484ManagedMacro, type M484MacroEvent } from "./managed-macro.ts";
import { encodeM484Request, M484_COMMAND } from "./packets.ts";

const FORMAT = "openmouse-m484-managed-keymap-v1";
const fields = ["board", "hardwareCode", "deviceClass", "makerCode", "product", "firmware", "build"] as const;
const editable = new Set([
  ...REDRAGON_K721WRB_LAYOUT.keys.filter(key => key.factoryUsage !== null).map(key => key.index),
  ...K721WRB_ROTARY_ACTIONS.filter(key => key.mode === "media").map(key => key.index),
]);
const equal = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a).every((byte, i) => byte === b[i]);

/** Complete host-authored image, never an onboard read-back. JSON-safe for recovery files. */
export interface M484ManagedKeymap {
  format: typeof FORMAT;
  source: "host-managed";
  identity: M484Identity;
  base: readonly number[];
  /** Explicit zero base records; absent in legacy drafts with no disabled keys. */
  disabledBase?: readonly number[];
  fn: readonly number[];
  macros: readonly (readonly number[])[];
  advanced: readonly (readonly number[])[];
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bytes(value: unknown, length: number): number[] {
  if (!Array.isArray(value) || value.length !== length
    || !Array.from(value).every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
    throw new TypeError("Invalid M484 managed image length or byte.");
  }
  return Array.from(value);
}

function bank(value: unknown, count: number, size: number): number[][] {
  if (!Array.isArray(value) || value.length !== count) throw new TypeError("Incomplete M484 bank.");
  return Array.from(value, item => bytes(item, size));
}

/** Decode an ordinary binding without conflating a reserved or empty slot with an action. */
function ordinaryAction(binding: Uint8Array): M484OrdinaryAction | undefined {
  const [tag, code, extra, flags] = binding;
  let action: M484OrdinaryAction;
  if (!binding.some(Boolean)) return { kind: "disabled" };
  if (tag === 0 && code !== 0) action = { kind: "keyboard", usage: code! };
  else if (tag === 7 && code! >= 0x10 && code! <= 0x16) action = { kind: "media", code: code! };
  else if (tag === 0x12 && code === 0 && (extra === 1 || extra === 2 || extra === 4 || extra === 8 || extra === 16)) {
    action = { kind: "mouse", button: extra };
  } else if (tag === 0x12 && code === 1 && (extra === 1 || extra === 0xff)) {
    action = { kind: "wheel", direction: extra === 1 ? 1 : -1 };
  } else if (tag === 0x13 && flags === 0) action = { kind: "combination", modifier: code!, usage: extra! };
  else return;
  try {
    if (equal(binding, encodeM484OrdinaryBinding(action))) return action;
  } catch { /* Invalid wire value. */ }
}

/** Reference-build managed outputs. Generic wire codecs may represent other values. */
export function isM484ManagedOrdinaryAction(action: M484OrdinaryAction, _layer: M484KeymapLayer = "base"): boolean {
  if (action.kind === "mouse") return [1, 2, 4, 8, 16].includes(action.button);
  if (action.kind === "wheel") return action.direction === 1 || action.direction === -1;
  if (action.kind === "media") return Number.isInteger(action.code) && action.code >= 0x10 && action.code <= 0x16;
  try { encodeM484OrdinaryBinding(action); return true; } catch { return false; }
}

function checkOrdinary(binding: Uint8Array, layer: M484KeymapLayer): void {
  const action = ordinaryAction(binding);
  if (!action || !isM484ManagedOrdinaryAction(action, layer)) throw new Error("Unsupported managed M484 binding.");
}

type PhysicalAdvanced = Extract<M484SingleKeyAdvancedAssignment, { kind: "mt" | "tgl" | "dks" }>;
export type M484ManagedAssignment = M484OrdinaryAction | PhysicalAdvanced | { kind: "macro"; events: readonly M484MacroEvent[] };

const physical = new Map(REDRAGON_K721WRB_LAYOUT.keys.flatMap(key =>
  key.factoryUsage === null ? [] : [[key.index, key.factoryUsage] as const]));

function advancedRecord(bytes: Uint8Array): PhysicalAdvanced | M484DepthPriorityAssignment {
  const value = decodeM484AdvancedRecord(bytes);
  if (!value || value.kind === "rkrt"
    || !equal(bytes, encodeM484AdvancedRecord(value))) throw new Error("Unsupported managed M484 advanced record.");
  if (value.kind === "dks" && (value.thresholdsMm.some(mm => mm < 0.1 || mm > 4)
    || value.actions.some(action => action?.steps.some(step => step > 1)))) {
    throw new Error("M484 DKS currently supports tap actions within reference travel limits.");
  }
  return value;
}

/** Require a complete canonical managed image. Both planes share assignment banks. */
export function parseM484ManagedKeymap(input: unknown, identity: M484Identity): M484ManagedKeymap {
  const factory = m484FactoryKeymap(identity);
  if (!factory || !record(input) || input.format !== FORMAT || input.source !== "host-managed") {
    throw new Error("Managed M484 keymaps require the exact reference firmware and format.");
  }
  const supplied = input.identity;
  if (!record(supplied) || !fields.every(field => supplied[field] === identity[field])) {
    throw new Error("The managed keymap is for a different M484 identity.");
  }
  const base = bytes(input.base, M484_KEYMAP_PLANE_SIZE);
  const fn = bytes(input.fn, M484_KEYMAP_PLANE_SIZE);
  const disabledBase = new Set<number>();
  if (input.disabledBase !== undefined) {
    if (!Array.isArray(input.disabledBase)) throw new Error("Invalid M484 disabled base list.");
    for (const index of input.disabledBase) {
      if (!Number.isInteger(index) || !physical.has(index) || disabledBase.has(index)
        || base.slice(index * 4, index * 4 + 4).some(Boolean)) throw new Error("Invalid explicit M484 disabled base binding.");
      disabledBase.add(index);
    }
  }
  const macros = bank(input.macros, 10, 256);
  const advanced = bank(input.advanced, M484_ADVANCED_SLOT_COUNT, M484_ADVANCED_RECORD_SIZE);
  const macroRefs = new Set<number>();
  const advancedRefs = new Map<number, number[]>();
  for (const layer of ["base", "fn"] as const) {
    const plane = Uint8Array.from(layer === "base" ? base : fn);
    for (let index = 0; index < base.length / 4; index++) {
      const binding = m484KeymapBinding(plane, index);
      if (layer === "fn" && !binding.some(Boolean)) continue;
      if (!(layer === "base" ? editable.has(index) : physical.has(index))) {
        if (layer === "fn" || !equal(binding, m484KeymapBinding(factory.base, index))) throw new Error("A reserved M484 position was changed.");
        continue;
      }
      if (layer === "base" && !binding.some(Boolean) && !disabledBase.has(index)) {
        throw new Error("Missing explicit M484 base binding.");
      }
      const [tag, code, slot, flags] = binding;
      if (tag === 0x10) {
        if (physical.get(index) !== code || flags !== 0 || !macros[slot!] || macroRefs.has(slot!)) {
          throw new Error("Invalid or shared M484 macro binding.");
        }
        decodeM484ManagedMacro(slot!, Uint8Array.from(macros[slot!]!));
        macroRefs.add(slot!);
      } else if (tag === 0x17) {
        if (!physical.has(index) || code !== slot || flags !== 0 || !advanced[slot!]) {
          throw new Error("Invalid M484 advanced binding.");
        }
        const assignment = advancedRecord(Uint8Array.from(advanced[slot!]!));
        const owners = advancedRefs.get(slot!) ?? [];
        if (assignment.kind === "rs") {
          if (layer !== "base" || !assignment.keys.every(key => physical.get(key.index) === key.usage)
            || !assignment.keys.some(key => key.index === index) || owners.length >= 2) throw new Error("Invalid M484 Rapid Switch pair.");
        } else if (owners.length) throw new Error("Invalid or shared M484 advanced binding.");
        advancedRefs.set(slot!, [...owners, index]);
      } else checkOrdinary(binding, layer);
    }
  }
  for (const [slot, owners] of advancedRefs) {
    const assignment = advancedRecord(Uint8Array.from(advanced[slot]!));
    if (assignment.kind === "rs" && (owners.length !== 2 || !assignment.keys.every(key => owners.includes(key.index)))) {
      throw new Error("Incomplete M484 Rapid Switch pair.");
    }
  }
  if (macros.some((slot, i) => !macroRefs.has(i) && slot.some(Boolean))
    || advanced.some((slot, i) => !advancedRefs.has(i) && slot.some(Boolean))) {
    throw new Error("Unreferenced M484 bank record.");
  }
  return { format: FORMAT, source: "host-managed", identity: { ...identity }, base,
    ...(disabledBase.size ? { disabledBase: [...disabledBase].sort((a, b) => a - b) } : {}), fn, macros, advanced };
}

export function createM484ManagedKeymap(identity: M484Identity, base: Uint8Array): M484ManagedKeymap {
  return parseM484ManagedKeymap({
    format: FORMAT, source: "host-managed", identity, base: [...base],
    fn: Array<number>(M484_KEYMAP_PLANE_SIZE).fill(0),
    macros: Array.from({ length: 10 }, () => Array<number>(256).fill(0)),
    advanced: Array.from({ length: M484_ADVANCED_SLOT_COUNT }, () => Array<number>(M484_ADVANCED_RECORD_SIZE).fill(0)),
  }, identity);
}

export type M484BindingMark = "default" | "remap" | "macro" | "mt" | "dks" | "tgl" | "rs";

/** Inspect a previously parsed host image. The factory plane must match its identity.
 * No device state is inferred, and callers never need to decode wire tags.
 */
export function inspectM484ManagedBinding(image: M484ManagedKeymap, factory: Uint8Array, index: number,
  layer: M484KeymapLayer = "base"): { mark: M484BindingMark; action?: M484OrdinaryAction } {
  const binding = m484KeymapBinding(Uint8Array.from(image[layer]), index);
  const isDefault = layer === "fn" ? !binding.some(Boolean) : equal(binding, m484KeymapBinding(factory, index));
  const action = ordinaryAction(binding);
  if (isDefault) return { mark: "default", action: action?.kind === "disabled" && !physical.has(index) ? undefined : action };
  if (binding[0] === 0x10) return { mark: "macro" };
  if (binding[0] === 0x17) return { mark: advancedRecord(Uint8Array.from(image.advanced[binding[1]!]!)).kind };
  return { mark: "remap", action };
}

/** Zero is the empty/no-output Fn record. Protected firmware shortcuts are not writable. */
export function validateM484ManagedFn(image: M484ManagedKeymap, protectedIndices: readonly number[]): void {
  const fn = Uint8Array.from(image.fn);
  for (const index of protectedIndices) {
    if (m484KeymapBinding(fn, index).some(Boolean)) throw new Error("A protected M484 Fn position was changed.");
  }
}

export function editM484ManagedFn(input: M484ManagedKeymap, index: number,
  assignment: M484ManagedAssignment | "factory", protectedIndices: readonly number[]): M484ManagedKeymap {
  const next = editManagedLayer(input, "fn", index, assignment, protectedIndices);
  validateM484ManagedFn(next, protectedIndices);
  return next;
}

/** RS is parseable for legacy recovery, but cannot be installed on the reference firmware. */
export function validateM484ManagedInstallation(image: M484ManagedKeymap): void {
  if (hasM484ManagedRapidSwitch(image)) throw new Error("Rapid Switch installation is not hardware-verified.");
}

/** Explicit recovery transformation: retain all verified assignments in an older image. */
export function removeM484UnverifiedAssignments(input: M484ManagedKeymap): M484ManagedKeymap {
  const image = parseM484ManagedKeymap(input, input.identity);
  const factory = m484FactoryKeymap(image.identity)!;
  const base = [...image.base];
  const advanced = image.advanced.map(slot => [...slot]);
  for (const record of advanced) {
    if (record[0] !== 4) continue;
    const pair = advancedRecord(Uint8Array.from(record));
    if (pair.kind !== "rs") throw new Error("Invalid M484 Rapid Switch record.");
    for (const key of pair.keys) {
      const offset = key.index * M484_KEYMAP_RECORD_SIZE;
      base.splice(offset, M484_KEYMAP_RECORD_SIZE, ...m484KeymapBinding(factory.base, key.index));
    }
    record.fill(0);
  }
  return parseM484ManagedKeymap({ ...image, base, advanced }, image.identity);
}

export function encodeM484ManagedKeymap(input: M484ManagedKeymap, identity: M484Identity): Uint8Array<ArrayBuffer>[] {
  const image = parseM484ManagedKeymap(input, identity);
  const frames: Uint8Array<ArrayBuffer>[] = [];
  for (const layer of ["base", "fn"] as const) {
    const plane = Uint8Array.from(image[layer]);
    for (let page = 0; page < M484_KEYMAP_PAGE_COUNT; page++) frames.push(encodeM484KeymapPage(layer, page, plane, image.disabledBase));
  }
  image.macros.forEach((slot, index) => frames.push(...encodeM484MacroSlot(index, Uint8Array.from(slot))));
  image.advanced.forEach((slot, index) => frames.push(encodeM484Request([M484_COMMAND.advancedKeys, index, 0, 0, slot.length, ...slot])));
  return frames;
}

/** Edit one assignment in the host image, preserving every unrelated record.
 * The entire resulting image is uploaded in vendor order, never as isolated writes.
 */
export function editM484ManagedAssignment(input: M484ManagedKeymap, index: number,
  assignment: M484ManagedAssignment | "factory"): M484ManagedKeymap {
  return editManagedLayer(input, "base", index, assignment, []);
}

function editManagedLayer(input: M484ManagedKeymap, layer: M484KeymapLayer, index: number,
  assignment: M484ManagedAssignment | "factory", protectedIndices: readonly number[]): M484ManagedKeymap {
  const image = parseM484ManagedKeymap(input, input.identity);
  if (layer === "fn" ? !physical.has(index) || protectedIndices.includes(index) : !editable.has(index)) {
    throw new Error("A reserved or protected M484 position was changed.");
  }
  const factory = m484FactoryKeymap(image.identity)!;
  const plane = Uint8Array.from(image[layer]);
  const old = m484KeymapBinding(plane, index);
  const macros = image.macros.map(slot => [...slot]);
  const advanced = image.advanced.map(slot => [...slot]);
  if (old[0] === 0x10) macros[old[2]!] = Array<number>(256).fill(0);
  if (old[0] === 0x17) {
    if (advanced[old[1]!]![0] === 4) throw new Error("Remove the complete M484 Rapid Switch pair before editing either key.");
    advanced[old[1]!] = Array<number>(M484_ADVANCED_RECORD_SIZE).fill(0);
  }
  const disabledBase = new Set(image.disabledBase);
  if (layer === "base") {
    disabledBase.delete(index);
    if (assignment !== "factory" && assignment.kind === "disabled") {
      if (!physical.has(index)) throw new Error("M484 disabling requires a physical key.");
      disabledBase.add(index);
    }
  }
  let binding: Uint8Array;
  if (assignment === "factory") binding = layer === "fn" ? new Uint8Array(4) : m484KeymapBinding(factory.base, index);
  else if (assignment.kind === "macro") {
    const usage = physical.get(index);
    if (usage === undefined) throw new Error("M484 macros require a physical key.");
    const slot = old[0] === 0x10 ? old[2]! : macros.findIndex(record => !record.some(Boolean));
    if (slot < 0) throw new Error("All ten M484 macro slots are occupied.");
    macros[slot] = [...encodeM484ManagedMacro(slot, assignment.events)];
    binding = Uint8Array.of(0x10, usage, slot, 0);
  } else if (assignment.kind === "mt" || assignment.kind === "tgl" || assignment.kind === "dks") {
    if (!physical.has(index)) throw new Error("M484 advanced assignments require a physical key.");
    const slot = old[0] === 0x17 ? old[1]! : advanced.findIndex(record => !record.some(Boolean));
    if (slot < 0) throw new Error("All forty M484 advanced slots are occupied.");
    advanced[slot] = [...encodeM484AdvancedRecord(assignment)];
    binding = Uint8Array.of(0x17, slot, slot, 0);
  } else binding = encodeM484OrdinaryBinding(assignment);
  return parseM484ManagedKeymap({ ...image, [layer]: [...withM484KeymapBinding(plane, index, binding)],
    disabledBase: [...disabledBase], macros, advanced }, image.identity);
}

export function readM484ManagedSpecial(input: M484ManagedKeymap, index: number, layer: M484KeymapLayer = "base"):
  PhysicalAdvanced | { kind: "macro"; events: readonly M484MacroEvent[] } | undefined {
  const image = parseM484ManagedKeymap(input, input.identity);
  const binding = m484KeymapBinding(Uint8Array.from(image[layer]), index);
  if (binding[0] === 0x10) return { kind: "macro", events: decodeM484ManagedMacro(binding[2]!, Uint8Array.from(image.macros[binding[2]!]!)) };
  if (binding[0] === 0x17) {
    const value = advancedRecord(Uint8Array.from(image.advanced[binding[1]!]!));
    if (value.kind !== "rs") return value;
  }
}

export function validateM484ManagedTravel(image: M484ManagedKeymap, minimumMm: number, maximumMm: number): void {
  for (const slot of image.advanced) {
    if (!slot.some(Boolean)) continue;
    const value = advancedRecord(Uint8Array.from(slot));
    if (value.kind === "dks" && value.thresholdsMm.some(mm => mm < minimumMm - 1e-8 || mm > maximumMm + 1e-8)) {
      throw new RangeError("M484 DKS thresholds are outside the reported travel range.");
    }
  }
}

/** Experimental RS pair: both keys must be factory bindings before allocating a shared record.
 * This makes complete pair removal deterministic and avoids silently replacing custom assignments.
 */
export function addM484ManagedRapidSwitch(input: M484ManagedKeymap, first: number, second: number): M484ManagedKeymap {
  const image = parseM484ManagedKeymap(input, input.identity);
  const a = physical.get(first), b = physical.get(second);
  if (a === undefined || b === undefined || first === second) throw new Error("Choose two distinct physical M484 keys.");
  const factory = m484FactoryKeymap(image.identity)!;
  let plane = Uint8Array.from(image.base);
  for (const key of [first, second]) {
    if (!equal(m484KeymapBinding(plane, key), m484KeymapBinding(factory.base, key))) {
      throw new Error("Rapid Switch requires two default bindings.");
    }
  }
  const slot = image.advanced.findIndex(record => !record.some(Boolean));
  if (slot < 0) throw new Error("All forty M484 advanced slots are occupied.");
  const advanced = image.advanced.map(record => [...record]);
  advanced[slot] = [...encodeM484AdvancedRecord({ kind: "rs", keys: [{ index: first, usage: a }, { index: second, usage: b }] })];
  const binding = Uint8Array.of(0x17, slot, slot, 0);
  plane = withM484KeymapBinding(plane, first, binding);
  plane = withM484KeymapBinding(plane, second, binding);
  return parseM484ManagedKeymap({ ...image, base: [...plane], advanced }, image.identity);
}

export function readM484ManagedRapidSwitch(input: M484ManagedKeymap, index: number): M484DepthPriorityAssignment | undefined {
  const image = parseM484ManagedKeymap(input, input.identity);
  const binding = m484KeymapBinding(Uint8Array.from(image.base), index);
  if (binding[0] === 0x17) {
    const value = advancedRecord(Uint8Array.from(image.advanced[binding[1]!]!));
    if (value.kind === "rs") return value;
  }
}

export function removeM484ManagedRapidSwitch(input: M484ManagedKeymap, index: number): M484ManagedKeymap {
  const image = parseM484ManagedKeymap(input, input.identity);
  const pair = readM484ManagedRapidSwitch(image, index);
  if (!pair) throw new Error("This key has no M484 Rapid Switch pair.");
  const factory = m484FactoryKeymap(image.identity)!;
  let plane = Uint8Array.from(image.base);
  const slot = m484KeymapBinding(plane, index)[1]!;
  for (const key of pair.keys) plane = withM484KeymapBinding(plane, key.index, m484KeymapBinding(factory.base, key.index));
  const advanced = image.advanced.map(record => [...record]);
  advanced[slot] = Array<number>(M484_ADVANCED_RECORD_SIZE).fill(0);
  return parseM484ManagedKeymap({ ...image, base: [...plane], advanced }, image.identity);
}

export function hasM484ManagedRapidSwitch(image: M484ManagedKeymap): boolean {
  return image.advanced.some(record => record[0] === 4);
}
