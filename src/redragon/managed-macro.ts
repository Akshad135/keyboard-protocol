/** Keyboard-only, play-once macro records from the reference WebHID capture.
 * Each event stores the delay AFTER it (big endian milliseconds).
 * Other playback modes and shared macro IDs are intentionally not exposed yet.
 */
export interface M484MacroEvent {
  usage: number;
  pressed: boolean;
  delayMs: number;
}

export const M484_MACRO_EVENT_LIMIT = 62;

function validUsage(usage: number): boolean {
  return Number.isInteger(usage) && ((usage >= 4 && usage <= 0xa4) || (usage >= 0xe0 && usage <= 0xe7));
}

export function encodeM484ManagedMacro(slot: number, events: readonly M484MacroEvent[]): Uint8Array {
  if (!Number.isInteger(slot) || slot < 0 || slot >= 10 || !Array.isArray(events)
    || events.length < 2 || events.length > M484_MACRO_EVENT_LIMIT) {
    throw new RangeError("M484 macros require 2–62 keyboard events.");
  }
  const bytes = new Uint8Array(256);
  bytes.set([slot, 0, 0, events.length * 4, 0, 1, 0, 0]);
  const down = new Set<number>();
  events.forEach(({ usage, pressed, delayMs }, i) => {
    if (!validUsage(usage) || typeof pressed !== "boolean" || !Number.isInteger(delayMs)
      || delayMs < 0 || delayMs > 65535 || down.has(usage) === pressed
      || (i === events.length - 1 && delayMs !== 0)) throw new Error("Invalid M484 macro event or timing.");
    if (pressed) down.add(usage); else down.delete(usage);
    bytes.set([usage, pressed ? 0x10 : 0, delayMs >> 8, delayMs & 255], 8 + 4 * i);
  });
  if (down.size) throw new Error("Release every pressed key before the M484 macro ends.");
  return bytes;
}

export function decodeM484ManagedMacro(slot: number, bytes: Uint8Array): M484MacroEvent[] {
  const size = bytes[3] ?? 0;
  if (bytes.length !== 256 || size < 8 || size > 248 || size % 4) throw new Error("Invalid M484 macro record.");
  const events = Array.from({ length: size / 4 }, (_, i) => {
    const [usage, action, hi, lo] = bytes.subarray(8 + i * 4, 12 + i * 4);
    if (action !== 0 && action !== 0x10) throw new Error("Unsupported M484 macro event.");
    return { usage: usage!, pressed: action === 0x10, delayMs: (hi! << 8) | lo! };
  });
  if (!encodeM484ManagedMacro(slot, events).every((byte, i) => byte === bytes[i])) {
    throw new Error("Unsupported M484 macro header or trailing bytes.");
  }
  return events;
}
