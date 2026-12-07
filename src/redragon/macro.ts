import { encodeM484Request, M484_COMMAND } from "./packets.ts";

const macroSlotCount = 10;
const macroSlotSize = 256;
const macroPageSize = 58;

/** Serialize one complete macro slot; the caller owns the source bytes. */
export function encodeM484MacroSlot(slot: number, record: Uint8Array): Uint8Array<ArrayBuffer>[] {
  if (!Number.isInteger(slot) || slot < 0 || slot >= macroSlotCount || record.length !== macroSlotSize) {
    throw new RangeError("Invalid M484 macro slot or incomplete record.");
  }
  const reports = [];
  for (let start = 0, page = 0; start < macroSlotSize; start += macroPageSize, page++) {
    const body = record.subarray(start, start + macroPageSize);
    reports.push(encodeM484Request([M484_COMMAND.macro, slot, 0, page, body.length, ...body]));
  }
  return reports;
}
