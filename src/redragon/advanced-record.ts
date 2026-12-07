import { m484MatrixAddress, M484_MATRIX_COLUMNS, M484_MATRIX_ROWS } from "./matrix.ts";

export const M484_ADVANCED_SLOT_COUNT = 40;
export const M484_ADVANCED_RECORD_SIZE = 50;
export const M484_ADVANCED_BINDING_TAG = 0x17;

const recordType = { dks: 1, mt: 2, tgl: 3, rs: 4, rkrt: 5 } as const;
const dksActionOffset = 5;
const dksActionSize = 8;

/** DKS step bytes in order from initial press to final release. */
export type M484DksSteps = readonly [0 | 1 | 2, 0 | 1 | 2 | 3, 0 | 1 | 2 | 3, 0 | 1];

export type M484DepthPriorityKey = { index: number; usage: number };
export type M484SingleKeyAdvancedAssignment =
  | { kind: "mt"; tapUsage: number; holdUsage: number; holdMs: number }
  | { kind: "tgl"; usage: number }
  | { kind: "rkrt"; pressUsage: number; releaseUsage: number }
  | {
    kind: "dks";
    /** In travel order: shallow press, deep press, deep release, shallow release. */
    thresholdsMm: readonly [number, number, number, number];
    actions: readonly ({ usage: number; steps: M484DksSteps } | null)[];
  };
export type M484DepthPriorityAssignment = { kind: "rs"; keys: readonly [M484DepthPriorityKey, M484DepthPriorityKey] };
export type M484AdvancedAssignment = M484SingleKeyAdvancedAssignment | M484DepthPriorityAssignment;

function isKeyboardUsage(usage: number): boolean {
  return Number.isInteger(usage) && ((usage >= 4 && usage <= 0xa4) || (usage >= 0xe0 && usage <= 0xe7));
}

function writeKeyboardAction(record: Uint8Array, offset: number, usage: number): void {
  if (!isKeyboardUsage(usage)) throw new RangeError("Invalid M484 advanced keyboard usage.");
  record[offset + 1] = usage;
}

function readKeyboardAction(record: Uint8Array, offset: number): number | undefined {
  const [type, usage, extra, flags] = record.subarray(offset, offset + 4);
  if (type === 0 && isKeyboardUsage(usage!) && extra === 0 && flags === 0) return usage;
}

function validDksSteps(steps: readonly number[]): steps is M484DksSteps {
  if (steps.length !== 4 || steps.some(code => !Number.isInteger(code) || code < 0 || code > 3)) return false;
  const [first, second, third, last] = steps;
  return first! <= 2 && last! <= 1 && (second !== 3 || first === 2) && (third !== 3 || second! >= 2);
}

function validDksThresholds(units: readonly number[]): boolean {
  return units.length === 4 && units.every(value => Number.isInteger(value) && value >= 1 && value <= 255)
    && units[0]! <= units[1]! && units[2]! >= units[3]!;
}

/** Serialize the vendor record layout. A device adapter must establish writable ranges and support. */
export function encodeM484AdvancedRecord(assignment: M484AdvancedAssignment): Uint8Array {
  const record = new Uint8Array(M484_ADVANCED_RECORD_SIZE);
  record[0] = recordType[assignment.kind];
  switch (assignment.kind) {
    case "mt": {
      const units = assignment.holdMs / 10;
      if (!Number.isInteger(units) || units < 1 || units > 255) throw new RangeError("Invalid M484 Mod-Tap duration.");
      writeKeyboardAction(record, 1, assignment.holdUsage);
      writeKeyboardAction(record, 5, assignment.tapUsage);
      record[9] = units;
      break;
    }
    case "tgl":
      writeKeyboardAction(record, 1, assignment.usage);
      break;
    case "dks": {
      const units = assignment.thresholdsMm.map(value => value * 10);
      if (!validDksThresholds(units)) throw new RangeError("Invalid M484 DKS thresholds.");
      if (assignment.actions.length > 4 || !assignment.actions.some(action => action !== null)) {
        throw new RangeError("M484 DKS needs between one and four actions.");
      }
      record.set(units, 1);
      assignment.actions.forEach((action, index) => {
        if (action === null) return;
        if (!validDksSteps(action.steps) || action.steps.every(step => step === 0)) throw new RangeError("Invalid M484 DKS steps.");
        const offset = dksActionOffset + index * dksActionSize;
        writeKeyboardAction(record, offset, action.usage);
        record.set(action.steps, offset + 4);
      });
      break;
    }
    case "rkrt":
      writeKeyboardAction(record, 1, assignment.pressUsage);
      writeKeyboardAction(record, 7, assignment.releaseUsage);
      break;
    case "rs":
      if (assignment.keys[0].index === assignment.keys[1].index) throw new RangeError("M484 depth priority needs two different keys.");
      assignment.keys.forEach(({ index, usage }, key) => {
        const offset = 1 + key * 6;
        const { row, column } = m484MatrixAddress(index);
        writeKeyboardAction(record, offset, usage);
        record.set([row, column], offset + 4);
      });
      break;
  }
  return record;
}

/** Interpret known ordinary-key actions. Callers must retain the original bytes for other records. */
export function decodeM484AdvancedRecord(record: Uint8Array): M484AdvancedAssignment | undefined {
  if (record.length !== M484_ADVANCED_RECORD_SIZE) return;
  switch (record[0]) {
    case recordType.mt: {
      const holdUsage = readKeyboardAction(record, 1);
      const tapUsage = readKeyboardAction(record, 5);
      const holdMs = record[9]! * 10;
      if (holdUsage !== undefined && tapUsage !== undefined && holdMs) return { kind: "mt", tapUsage, holdUsage, holdMs };
      return;
    }
    case recordType.tgl: {
      const usage = readKeyboardAction(record, 1);
      if (usage !== undefined) return { kind: "tgl", usage };
      return;
    }
    case recordType.dks: {
      const units = Array.from(record.subarray(1, 5));
      if (!validDksThresholds(units)) return;
      const actions: ({ usage: number; steps: M484DksSteps } | null)[] = [];
      for (let offset = dksActionOffset; offset < dksActionOffset + 4 * dksActionSize; offset += dksActionSize) {
        const entry = record.subarray(offset, offset + dksActionSize);
        if (entry.every(byte => byte === 0)) {
          actions.push(null);
          continue;
        }
        const usage = readKeyboardAction(record, offset);
        const steps = Array.from(entry.subarray(4));
        if (usage === undefined || !validDksSteps(steps) || steps.every(step => step === 0)) return;
        actions.push({ usage, steps });
      }
      if (!actions.some(action => action !== null)) return;
      const [a, b, c, d] = units.map(value => value / 10);
      return { kind: "dks", thresholdsMm: [a!, b!, c!, d!], actions };
    }
    case recordType.rkrt: {
      const pressUsage = readKeyboardAction(record, 1);
      const releaseUsage = readKeyboardAction(record, 7);
      if (pressUsage !== undefined && releaseUsage !== undefined) return { kind: "rkrt", pressUsage, releaseUsage };
      return;
    }
    case recordType.rs: {
      const first = readDepthPriorityKey(record, 1);
      const second = readDepthPriorityKey(record, 7);
      if (first && second && first.index !== second.index) return { kind: "rs", keys: [first, second] };
    }
  }
}

function readDepthPriorityKey(record: Uint8Array, offset: number): M484DepthPriorityKey | undefined {
  const usage = readKeyboardAction(record, offset);
  const row = record[offset + 4]!;
  const column = record[offset + 5]!;
  if (usage !== undefined && row < M484_MATRIX_ROWS && column < M484_MATRIX_COLUMNS) {
    return { usage, index: row * M484_MATRIX_COLUMNS + column };
  }
}
