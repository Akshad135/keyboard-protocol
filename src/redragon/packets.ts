export const M484_VENDOR_ID = 0x0416;
export const M484_USB_PRODUCT_ID = 0x7372;
export const M484_USAGE_PAGE = 0xff1b;
export const M484_USAGE = 0x91;
export const M484_REPORT_ID = 1;
export const M484_PAYLOAD_SIZE = 63;

export const M484_COMMAND = {
  status: 0x01,
  sideLightingModes: 0x02,
  lighting: 0x07,
  sideLighting: 0x08,
  lightingModes: 0x0a,
  identity: 0x0d,
  fnMask: 0x0e,
  keymap: 0x18,
  macro: 0x19,
  magnetic: 0x21,
  advancedKeys: 0x22,
  rawHall: 0x23,
  prcs: 0x24,
} as const;

export const M484_MAGNETIC = {
  travelSample: 0x01,
  startTravel: 0x02,
  stopTravel: 0x03,
  travelLimits: 0x04,
  keySettings: 0x05,
  pollingRate: 0x09,
  antiShake: 0x0a,
  calibrateAll: 0x08,
} as const;

export function encodeM484Request(prefix: readonly number[]): Uint8Array<ArrayBuffer> {
  if (!prefix.length || prefix.length > M484_PAYLOAD_SIZE
    || prefix.some(byte => !Number.isInteger(byte) || byte < 0 || byte > 0xff)) {
    throw new RangeError("Invalid M484 report bytes.");
  }
  const report = new Uint8Array(M484_PAYLOAD_SIZE);
  report.set(prefix);
  return report;
}

export function matchesM484Reply(frame: Uint8Array, opcode: number): boolean {
  return frame.length === M484_PAYLOAD_SIZE
    && frame[0] === opcode && frame[1] === 0 && frame[2] === 0 && frame[3] === 0;
}

/** Commands with a conventional length byte, excluding the legacy 0x21 formats. */
export function m484ReplyBody(frame: Uint8Array, opcode: number): Uint8Array | undefined {
  if (!matchesM484Reply(frame, opcode) || frame[4]! > M484_PAYLOAD_SIZE - 5) return;
  return frame.subarray(5, 5 + frame[4]!);
}
