export * from "./yc3121.js";

/** USB identity observed on the Attack Shark R82 HE (VID:PID 3151:502D). */
export const ATTACK_SHARK_VENDOR_ID = 0x3151;
export const ATTACK_SHARK_R82_HE_PRODUCT_ID = 0x502d;
export const ATTACK_SHARK_R82_HE_DEVICE_ID = 2844;
export const ATTACK_SHARK_R82_HE_CONFIG_USAGE_PAGE = 0xffff;
export const ATTACK_SHARK_R82_HE_CONFIG_USAGE = 0x0002;
/** @deprecated Use ATTACK_SHARK_VENDOR_ID. */
export const RY5088_VENDOR_ID = ATTACK_SHARK_VENDOR_ID;
/** @deprecated Use ATTACK_SHARK_R82_HE_PRODUCT_ID. */
export const RY5088_R82_HE_PRODUCT_ID = ATTACK_SHARK_R82_HE_PRODUCT_ID;
/** @deprecated Use ATTACK_SHARK_R82_HE_DEVICE_ID. */
export const RY5088_R82_HE_DEVICE_ID = ATTACK_SHARK_R82_HE_DEVICE_ID;
/** @deprecated Use ATTACK_SHARK_R82_HE_CONFIG_USAGE_PAGE. */
export const RY5088_CONFIG_USAGE_PAGE = ATTACK_SHARK_R82_HE_CONFIG_USAGE_PAGE;
/** @deprecated Use ATTACK_SHARK_R82_HE_CONFIG_USAGE. */
export const RY5088_CONFIG_USAGE = ATTACK_SHARK_R82_HE_CONFIG_USAGE;
export const RY5088_FEATURE_REPORT_ID = 0;
export const RY5088_FEATURE_REPORT_SIZE = 64;
export const RY5088_MAGNETIC_SLOT_COUNT = 128;
export const RY5088_MAGNETIC_READ_PAGE_COUNT = 4;
export const RY5088_MAGNETIC_WRITE_PAGE_COUNT = 5;
export const RY5088_MAGNETIC_MIN_COUNT = 20;
export const RY5088_MAGNETIC_MAX_COUNT = 660;
export const RY5088_MAGNETIC_VALUES_PER_READ_PAGE = 32;
export const RY5088_MAGNETIC_VALUES_PER_WRITE_PAGE = 28;
export const RY5088_MAGNETIC_ACTUATION_SUBOP = 0;
export const RY5088_MAGNETIC_RELEASE_SUBOP = 1;
export const RY5088_KEYMAP_SLOT_COUNT = 128;
export const RY5088_KEYMAP_PAGE_COUNT = 8;
export const RY5088_KEYMAP_ENTRIES_PER_PAGE = 16;
export const ATTACK_SHARK_R82_HE_PROFILE_COUNT = 4;
/** @deprecated Use ATTACK_SHARK_R82_HE_PROFILE_COUNT. */
export const RY5088_R82_HE_PROFILE_COUNT = ATTACK_SHARK_R82_HE_PROFILE_COUNT;

/** One four-byte entry from an Attack Shark gen2 base keymap slot. */
export interface AttackSharkKeymapEntry {
  kind: number;
  modifier: number;
  usage: number;
  extra: number;
}

/** @deprecated Use AttackSharkKeymapEntry. */
export type Ry5088KeymapEntry = AttackSharkKeymapEntry;

export interface Ry5088DeviceInfo {
  deviceId: number;
}

function ry5088Checksum(frame: Uint8Array): void {
  frame[7] = (0xff - frame.subarray(0, 7).reduce((sum, byte) => sum + byte, 0)) & 0xff;
}

function assertMagneticSubop(subop: number): void {
  if (subop !== RY5088_MAGNETIC_ACTUATION_SUBOP && subop !== RY5088_MAGNETIC_RELEASE_SUBOP) {
    throw new RangeError("Only the R82 HE actuation and release columns are implemented.");
  }
}

/** Build the gen2 GET_PROFILE frame. It only reads the selected profile. */
export function ry5088BuildGetProfile(): Uint8Array<ArrayBuffer> {
  const frame = new Uint8Array(RY5088_FEATURE_REPORT_SIZE);
  frame[0] = 0x84;
  ry5088Checksum(frame);
  return frame;
}

/** Decode the gen2 GET_PROFILE reply, rejecting profiles outside the R82 HE's four slots. */
export function ry5088DecodeProfile(frame: Uint8Array): number {
  if (frame.length < 8 || frame[0] !== 0x84 || (frame.subarray(0, 8).reduce((sum, byte) => sum + byte, 0) & 0xff) !== 0xff) {
    throw new Error("The Attack Shark R82 HE returned an invalid profile reply.");
  }
  const profile = frame[1] ?? 0xff;
  if (profile >= RY5088_R82_HE_PROFILE_COUNT) throw new Error(`The R82 HE returned an unsupported profile (${profile}).`);
  return profile;
}

/** Build one read-only gen2 keymap request for a 16-slot, 64-byte page. */
export function ry5088BuildKeymapReadPage(profile: number, page: number, osLayer = 0): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(profile) || profile < 0 || profile >= ATTACK_SHARK_R82_HE_PROFILE_COUNT) throw new RangeError("Attack Shark R82 HE profile must be 0–3.");
  if (!Number.isInteger(page) || page < 0 || page >= RY5088_KEYMAP_PAGE_COUNT) throw new RangeError("Attack Shark R82 HE keymap page must be 0–7.");
  if (!Number.isInteger(osLayer) || osLayer < 0 || osLayer > 3) throw new RangeError("Attack Shark R82 HE OS layer must be 0–3.");
  const frame = new Uint8Array(RY5088_FEATURE_REPORT_SIZE);
  frame[0] = 0x8a;
  frame[1] = profile;
  frame[2] = 0xff;
  frame[3] = page;
  frame[4] = osLayer;
  ry5088Checksum(frame);
  return frame;
}

/** Decode one raw 64-byte gen2 keymap page into 16 four-byte slot entries. */
export function ry5088DecodeKeymapReadPage(frame: Uint8Array): AttackSharkKeymapEntry[] {
  if (frame.length < RY5088_FEATURE_REPORT_SIZE) throw new Error("The Attack Shark R82 HE returned a short keymap page.");
  return Array.from({ length: RY5088_KEYMAP_ENTRIES_PER_PAGE }, (_, index) => {
    const offset = index * 4;
    return {
      kind: frame[offset] ?? 0,
      modifier: frame[offset + 1] ?? 0,
      usage: frame[offset + 2] ?? 0,
      extra: frame[offset + 3] ?? 0,
    };
  });
}

/** Read one 32-value u16 magnetic-settings page with command 0xE5. */
export function ry5088BuildMagneticReadPage(subop: number, page: number): Uint8Array<ArrayBuffer> {
  assertMagneticSubop(subop);
  if (!Number.isInteger(page) || page < 0 || page >= RY5088_MAGNETIC_READ_PAGE_COUNT) throw new RangeError("Attack Shark R82 HE magnetic read page must be 0–3.");
  const frame = new Uint8Array(RY5088_FEATURE_REPORT_SIZE);
  frame[0] = 0xe5;
  frame[1] = subop;
  frame[2] = 1;
  frame[3] = page;
  ry5088Checksum(frame);
  return frame;
}

/** Decode a raw 64-byte magnetic read page into 32 little-endian u16 values. */
export function ry5088DecodeMagneticReadPage(frame: Uint8Array): number[] {
  if (frame.length < RY5088_FEATURE_REPORT_SIZE) throw new Error("The Attack Shark R82 HE returned a short magnetic page.");
  return Array.from({ length: RY5088_MAGNETIC_VALUES_PER_READ_PAGE }, (_, index) => {
    const offset = index * 2;
    return (frame[offset] ?? 0) | ((frame[offset + 1] ?? 0) << 8);
  });
}

/** Build a single-slot write for one magnetic setting value. */
export function ry5088BuildMagneticWriteSlot(subop: number, slot: number, value: number, commit = true): Uint8Array<ArrayBuffer> {
  assertMagneticSubop(subop);
  if (!Number.isInteger(slot) || slot < 0 || slot >= RY5088_MAGNETIC_SLOT_COUNT) throw new RangeError("Attack Shark R82 HE magnetic slot must be 0–127.");
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) throw new RangeError("Attack Shark R82 HE magnetic values must be unsigned 16-bit integers.");
  const frame = new Uint8Array(RY5088_FEATURE_REPORT_SIZE);
  frame[0] = 0x65;
  frame[1] = subop;
  frame[2] = 0;
  frame[3] = slot;
  frame[4] = commit ? 1 : 0;
  frame[8] = value & 0xff;
  frame[9] = value >>> 8;
  ry5088Checksum(frame);
  return frame;
}

/** Build one 28-value page for a 128-slot u16 magnetic column (command 0x65). */
export function ry5088BuildMagneticWritePage(
  subop: number,
  page: number,
  values: readonly number[],
  commit = false,
): Uint8Array<ArrayBuffer> {
  assertMagneticSubop(subop);
  if (!Number.isInteger(page) || page < 0 || page >= RY5088_MAGNETIC_WRITE_PAGE_COUNT) throw new RangeError("Attack Shark R82 HE magnetic write page must be 0–4.");
  if (values.length !== RY5088_MAGNETIC_SLOT_COUNT) throw new RangeError("Attack Shark R82 HE magnetic columns must contain exactly 128 values.");
  for (let index = 0; index < RY5088_MAGNETIC_SLOT_COUNT; index += 1) {
    const value = values[index];
    // Zero is the firmware's observed value for unused keymap slots; configured keys use 20–660.
    if (!Number.isInteger(value) || (value !== 0 && (value! < RY5088_MAGNETIC_MIN_COUNT || value! > RY5088_MAGNETIC_MAX_COUNT))) {
      throw new RangeError("R82 HE magnetic values must be zero for unused slots or 0.100–3.300 mm in 0.005 mm steps.");
    }
  }
  const frame = new Uint8Array(RY5088_FEATURE_REPORT_SIZE);
  frame[0] = 0x65;
  frame[1] = subop;
  frame[2] = 1;
  frame[3] = page;
  frame[4] = commit ? 1 : 0;
  const first = page * RY5088_MAGNETIC_VALUES_PER_WRITE_PAGE;
  const count = Math.min(RY5088_MAGNETIC_VALUES_PER_WRITE_PAGE, RY5088_MAGNETIC_SLOT_COUNT - first);
  for (let index = 0; index < count; index += 1) {
    const value = values[first + index]!;
    const offset = 8 + index * 2;
    frame[offset] = value & 0xff;
    frame[offset + 1] = value >>> 8;
  }
  ry5088Checksum(frame);
  return frame;
}

/** GET_INFOR is a zero-filled 64-byte feature report with a Bit7 checksum. */
export function ry5088BuildGetInfo(): Uint8Array<ArrayBuffer> {
  const frame = new Uint8Array(RY5088_FEATURE_REPORT_SIZE);
  frame[0] = 0x8f;
  ry5088Checksum(frame);
  return frame;
}

/** Decode the R82 HE identity response; unknown device IDs stay unknown. */
export function ry5088DecodeDeviceInfo(frame: Uint8Array): Ry5088DeviceInfo {
  if (frame.length < 8 || frame[0] !== 0x8f) throw new Error("The Attack Shark R82 HE returned an invalid identity reply.");
  return {
    deviceId: (frame[1] ?? 0) | ((frame[2] ?? 0) << 8),
  };
}

