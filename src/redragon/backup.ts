import type { M484KeySettings } from "./configuration.ts";
import type { M484Identity } from "./identity.ts";
import { M484_MATRIX_COLUMNS, M484_MATRIX_ROWS } from "./matrix.ts";
import type { M484Configuration } from "./session.ts";

type KeyRecord = M484KeySettings & { index: number };
const IDENTITY_FIELDS = ["board", "hardwareCode", "deviceClass", "makerCode", "product", "firmware", "build"] as const;
const KEY_FIELDS = ["index", "mode", "actuationSteps", "secondaryActuationSteps", "rapidPressSteps", "rapidReleaseSteps"] as const;
const FORMAT = "openmouse-m484-settings-v1";
const MATRIX_SIZE = M484_MATRIX_ROWS * M484_MATRIX_COLUMNS;

export interface M484SettingsBackup {
  format: typeof FORMAT;
  identity: M484Identity;
  pollingRateHz: number | null;
  lighting: readonly number[];
  keys: readonly KeyRecord[];
}

export function createM484SettingsBackup(identity: M484Identity, config: M484Configuration): M484SettingsBackup {
  return {
    format: FORMAT, identity: { ...identity }, pollingRateHz: config.pollingRateHz,
    lighting: config.lighting.raw.slice(), keys: config.keys.map(key => ({ ...key })),
  };
}

export function matchesM484BackupIdentity(backup: M484SettingsBackup, identity: M484Identity): boolean {
  return IDENTITY_FIELDS.every(field => identity[field] === backup.identity[field]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unsigned(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;
}

export function parseM484SettingsBackup(input: unknown): M484SettingsBackup {
  const invalid = () => new TypeError("Invalid M484 settings backup.");
  if (!isRecord(input) || input.format !== FORMAT) throw invalid();
  const { identity, pollingRateHz, lighting, keys } = input;
  if (!isRecord(identity) || (pollingRateHz !== null && !unsigned(pollingRateHz, 0xffff))
    || !Array.isArray(lighting) || lighting.length !== 12 || !Array.from(lighting).every(value => unsigned(value, 255))
    || lighting[11] > 1 || !Array.isArray(keys) || keys.length === 0 || keys.length > MATRIX_SIZE) throw invalid();
  const device = Object.fromEntries(IDENTITY_FIELDS.map(field => {
    const value = identity[field];
    if (typeof value !== "string" || value.length === 0 || value.length > 64) throw invalid();
    return [field, value];
  })) as unknown as M484Identity;
  const indices = new Set<number>();
  const records = Array.from(keys, key => {
    if (!isRecord(key) || !unsigned(key.index, MATRIX_SIZE - 1) || indices.has(key.index) || !unsigned(key.mode, 255)) throw invalid();
    indices.add(key.index);
    return Object.fromEntries(KEY_FIELDS.map(field => {
      const value = key[field];
      if (!unsigned(value, 0xffff)) throw invalid();
      return [field, value];
    })) as unknown as KeyRecord;
  });
  return { format: FORMAT, identity: device, pollingRateHz, lighting: lighting.slice(), keys: records };
}
