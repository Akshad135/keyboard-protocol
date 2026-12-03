import type { LogitechRgbColor } from "./index.js";

export interface LogitechAnimationSlot {
  slot: 0 | 1;
  name: string | null;
}

export interface LogitechAnimationFrame {
  colors: readonly (LogitechRgbColor & { zone: number })[];
}

export interface LogitechAnimation {
  name: string;
  frames: readonly LogitechAnimationFrame[];
  frameMs: number;
}

const HEADER = 0x4b;
const BODY = 12304;
const PACKET = 16;
const RECORD = 17;

type Request = (fn: number, params: readonly number[]) => Promise<Uint8Array>;

export async function readLogitechAnimationSlot(request: Request, slot: 0 | 1): Promise<LogitechAnimationSlot> {
  const name = new Uint8Array(33);
  for (let part = 0; part < 3; part++) {
    const reply = await request(0, [0xff, 0, 1, slot, part + 4]);
    if (reply.length !== 16 || reply[0] !== 0xff || reply[2] !== 1) throw new Error("Invalid Logitech animation metadata.");
    name.set(reply.subarray(5), 11 * part);
  }
  const end = name.findIndex(byte => byte === 0 || byte === 0xff);
  const decoded = new TextDecoder().decode(end < 0 ? name : name.subarray(0, end)).trim();
  return { slot, name: decoded || null };
}

export function encodeLogitechAnimation(animation: LogitechAnimation, uuid: Uint8Array): Uint8Array {
  const name = animation.name.trim();
  if (!/^[\x20-\x7e]{1,31}$/.test(name) || !Number.isInteger(animation.frameMs) || animation.frameMs < 20 || animation.frameMs > 5000 ||
    animation.frames.length < 1 || animation.frames.length > 64 || uuid.length !== 16) throw new RangeError("Invalid Logitech onboard animation.");
  const data = new Uint8Array(BODY + PACKET).fill(0xff);
  data.fill(0, 0, HEADER);
  data[0] = 1;
  data[7] = 0x30;
  data.set(new TextEncoder().encode(name), 0x10);
  data.set(uuid, 0x30);
  const header = new DataView(data.buffer);
  header.setUint16(0x40, animation.frames.length);
  header.setUint16(0x46, animation.frames.length);
  header.setUint16(0x48, animation.frameMs);
  data[0x4a] = 100;
  let offset = HEADER;
  function record(op: number, fields: readonly number[]): void {
    if (offset + RECORD > BODY) throw new RangeError("The animation is too large for the Logitech onboard slot.");
    data.fill(0, offset, offset + RECORD);
    data[offset] = op;
    data.set(fields, offset + 1);
    offset += RECORD;
  }
  let previous = new Map<number, number>();
  animation.frames.forEach(({ colors }, index) => {
    const current = new Map<number, number>();
    const byColor = new Map<number, number[]>();
    for (const { zone, red, green, blue } of colors) {
      if (!Number.isInteger(zone) || zone < 1 || zone > 254 || current.has(zone) ||
        ![red, green, blue].every(value => Number.isInteger(value) && value >= 0 && value <= 255)) {
        throw new RangeError("Invalid key color in the onboard animation.");
      }
      const color = (red << 16) | (green << 8) | blue;
      current.set(zone, color);
      if (previous.get(zone) === color) continue;
      const group = byColor.get(color) ?? [];
      group.push(zone);
      byColor.set(color, group);
    }
    if (!current.size || (previous.size > 0 && current.size !== previous.size) || [...previous.keys()].some(zone => !current.has(zone))) throw new RangeError("Every animation frame must contain the same keys.");
    const separate: number[] = [];
    for (const [color, zones] of byColor) {
      const rgb = [color >>> 16, (color >>> 8) & 255, color & 255];
      if (zones.length < 4) {
        for (const zone of zones) separate.push(zone, ...rgb);
      } else {
        for (let i = 0; i < zones.length; i += 13) record(0x6b, [...rgb, ...zones.slice(i, i + 13)]);
      }
    }
    for (let i = 0; i < separate.length; i += 16) record(0x1b, separate.slice(i, i + 16));
    record(0x7b, [0, index >>> 8, index & 255, 0, 1]);
    previous = current;
  });
  data.fill(0, BODY);
  data[BODY] = 3;
  return data;
}

export async function uploadLogitechAnimation(request: Request, slot: 0 | 1, data: Uint8Array, waitUntilReady: () => Promise<void>): Promise<void> {
  const header = Array.from(new TextEncoder().encode("RGB_V0000"));
  const opening = await request(4, [4, slot, ...header]);
  if (opening[4] !== 1 && opening[4] !== 3) throw new Error("The keyboard refused the onboard animation upload.");
  await waitUntilReady();
  const count = data.length / PACKET;
  for (let packet = 1; packet <= count; packet++) {
    const reply = await request(packet % 4, Array.from(data.subarray((packet - 1) * PACKET, packet * PACKET)));
    if (((reply[2] ?? 0) << 8 | (reply[3] ?? 0)) !== packet || reply[4] !== (packet === count ? 2 : 1)) {
      throw new Error(`The keyboard stopped the onboard animation upload at packet ${packet}.`);
    }
  }
}
