/**
 * AULA HUB Bytech V3 / Wireless8K transport framing (USB Report 0x09).
 *
 * Two layers carry configuration traffic over the 0xFF60:0x61 collection:
 * 1. Report 0x09 fragmentation with 3-bit sequence numbers, 14-byte chunks,
 *    bidirectional zero-length ACKs, and 8-bit additive checksums.
 * 2. 63-byte V3 business packets (`0x09 || B[0..62]` on TX, `B[0..62]` on RX)
 *    carrying command, param, aux, page counters, payload length, up to 56
 *    payload bytes, and a complemented checksum.
 *
 * Evidence: hardware captures and independent read-back tests on an AULA
 * HERO 68 XS through its 8K wireless receiver (372E:106C, firmware 0x0117).
 */

export const AULA_VENDOR_ID = 0x372e;
export const AULA_HERO_68_XS_RECEIVER_PID = 0x106c;
export const AULA_CONFIG_USAGE_PAGE = 0xff60;
export const AULA_CONFIG_USAGE = 0x61;

/** HID report ID for Wireless8K fragmented packets and receiver link events. */
export const AULA_REPORT_ID = 0x09;
/** WebHID payload size for report 0x09 (hidraw prepends 0x09 for 20 bytes). */
export const AULA_REPORT_DATA_SIZE = 19;
export const AULA_FRAGMENT_MAGIC = 0x66;
export const AULA_RECEIVER_EVENT_MAGIC = 0x0a;
export const AULA_FRAGMENT_MAX_DATA = 14;

/** Host-to-device V3 business packet length (`0x09` prefix + 63-byte body). */
export const AULA_TX_PACKET_SIZE = 64;
/** Device-to-host V3 business packet length (63-byte body). */
export const AULA_RX_PACKET_SIZE = 63;
/** Maximum payload bytes in a single V3 business packet. */
export const AULA_V3_MAX_PAYLOAD = 56;

export interface AulaDataFragment {
  kind: "data";
  seq: number;
  total: number;
  index: number;
  data: Uint8Array;
}

export interface AulaAckFragment {
  kind: "ack";
  seq: number;
  total: number;
  index: number;
}

export interface AulaReceiverLinkEvent {
  kind: "receiver-link";
  connected: boolean;
}

export type AulaReport09Frame = AulaDataFragment | AulaAckFragment | AulaReceiverLinkEvent;

export interface AulaFragmentEntry {
  seq: number;
  total: number;
  index: number;
  frame: Uint8Array<ArrayBuffer>;
}

export interface AulaV3Packet {
  cmd: number;
  param: number;
  aux: number;
  pages: number;
  page: number;
  len: number;
  /** Full 56-byte data region `B[6..61]`. Some `0x82` replies populate bytes while setting `len = 0`. */
  data: Uint8Array;
  /** Slice `B[6..6+len]` when `len <= 56`. */
  payload: Uint8Array;
  raw: Uint8Array;
}

export type AulaV3Event =
  | { kind: "link"; connected: boolean }
  | { kind: "battery"; percent: number; charging: boolean; full: boolean; statusByte: number }
  | { kind: "system"; system: number }
  | { kind: "profile"; profileIndex: number }
  | { kind: "lighting"; selector: number; value: number; rgb?: readonly [number, number, number] }
  | { kind: "flags"; winLock: boolean; wasdSwap: boolean; fullKeyLock: boolean; sideSync: boolean; raw: number };

/** Low 8 bits of the sum of `bytes[0..length-1]`. */
export function aulaSum8(bytes: ArrayLike<number>, length = bytes.length): number {
  let sum = 0;
  for (let i = 0; i < length; i += 1) sum = (sum + (bytes[i]! & 0xff)) & 0xff;
  return sum;
}

/**
 * V3 business packet checksum over the 62-byte body prefix `B[0..61]`:
 * `(0xFF - ((0x09 + sum(B[0..61])) & 0xFF)) & 0xFF`.
 */
export function aulaV3Checksum(bodyPrefix62: ArrayLike<number>): number {
  if (bodyPrefix62.length < 62) throw new RangeError("V3 checksum requires 62 body bytes.");
  return (0xff - ((AULA_REPORT_ID + aulaSum8(bodyPrefix62, 62)) & 0xff)) & 0xff;
}

/** Encodes one 19-byte Report 0x09 fragment (or ACK when `chunk` is empty). */
export function encodeAulaFragment(
  seq: number,
  total: number,
  index: number,
  chunk: ArrayLike<number> = [],
): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(seq) || seq < 0 || seq > 7) throw new RangeError(`Invalid AULA fragment seq ${seq}.`);
  if (!Number.isInteger(total) || total < 1 || total > 0x7f) throw new RangeError(`Invalid AULA fragment total ${total}.`);
  if (!Number.isInteger(index) || index < 1 || index > total) throw new RangeError(`Invalid AULA fragment index ${index}.`);
  if (chunk.length > AULA_FRAGMENT_MAX_DATA) throw new RangeError(`AULA fragment data too long (${chunk.length}).`);

  const out = new Uint8Array(AULA_REPORT_DATA_SIZE);
  out[0] = AULA_FRAGMENT_MAGIC;
  out[1] = (((seq >> 2) & 1) << 7) | (total & 0x7f);
  out[2] = (((seq >> 1) & 1) << 7) | (index & 0x7f);
  out[3] = ((seq & 1) << 7) | (chunk.length & 0x7f);
  for (let i = 0; i < chunk.length; i += 1) out[4 + i] = chunk[i]! & 0xff;
  out[4 + chunk.length] = aulaSum8(out, 4 + chunk.length);
  return out;
}

/** Encodes a 19-byte Report 0x09 ACK frame matching `(seq, total, index)`. */
export function encodeAulaAck(seq: number, total: number, index: number): Uint8Array<ArrayBuffer> {
  return encodeAulaFragment(seq, total, index);
}

/** Normalises a Report 0x09 buffer to its 19 data bytes (dropping a leading `0x09` report ID when 20 bytes). */
export function normalizeAulaReport09(source: DataView | Uint8Array): Uint8Array {
  const bytes = source instanceof Uint8Array
    ? source
    : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  if (bytes.length === AULA_REPORT_DATA_SIZE + 1 && bytes[0] === AULA_REPORT_ID) {
    return bytes.subarray(1);
  }
  return bytes;
}

/** Decodes a 19-byte (or 20-byte with report ID) Report 0x09 frame, or returns `null` if invalid. */
export function decodeAulaReport09(source: DataView | Uint8Array): AulaReport09Frame | null {
  const data = normalizeAulaReport09(source);
  if (data.length < AULA_REPORT_DATA_SIZE) return null;

  if (data[0] === AULA_RECEIVER_EVENT_MAGIC) {
    const expectedChecksum = (AULA_REPORT_ID + aulaSum8(data, 18)) & 0xff;
    if (data[18] !== expectedChecksum) return null;
    if (data[4] === 0x02) {
      return { kind: "receiver-link", connected: data[5] !== 0 };
    }
    return null;
  }

  if (data[0] !== AULA_FRAGMENT_MAGIC) return null;
  const seq = (((data[1]! >> 7) & 1) << 2) | (((data[2]! >> 7) & 1) << 1) | ((data[3]! >> 7) & 1);
  const total = data[1]! & 0x7f;
  const index = data[2]! & 0x7f;
  const length = data[3]! & 0x7f;
  if (total < 1 || index < 1 || index > total || length > AULA_FRAGMENT_MAX_DATA) return null;
  const checksumIndex = 4 + length;
  if (data[checksumIndex] !== aulaSum8(data, checksumIndex)) return null;

  if (length === 0) {
    return { kind: "ack", seq, total, index };
  }
  return {
    kind: "data",
    seq,
    total,
    index,
    data: data.slice(4, 4 + length),
  };
}

/** Splits a host-to-device V3 business packet (typically 64 bytes) into 19-byte Report 0x09 fragments. */
export function fragmentAulaPacket(
  packet: Uint8Array,
  startSeq = 1,
): { fragments: AulaFragmentEntry[]; nextSeq: number } {
  if (packet.length === 0) throw new RangeError("Cannot fragment an empty AULA packet.");
  const total = Math.ceil(packet.length / AULA_FRAGMENT_MAX_DATA);
  const fragments: AulaFragmentEntry[] = [];
  let seq = startSeq & 7;
  for (let i = 0; i < total; i += 1) {
    const chunk = packet.subarray(i * AULA_FRAGMENT_MAX_DATA, (i + 1) * AULA_FRAGMENT_MAX_DATA);
    const index = i + 1;
    fragments.push({
      seq,
      total,
      index,
      frame: encodeAulaFragment(seq, total, index, chunk),
    });
    seq = (seq + 1) & 7;
  }
  return { fragments, nextSeq: seq };
}

/** Builds a 64-byte host-to-device V3 business packet (`0x09 || B[0..62]`). */
export function encodeAulaV3Request(options: {
  cmd: number;
  param?: number;
  aux?: number;
  pages?: number;
  page?: number;
  data?: ArrayLike<number>;
}): Uint8Array<ArrayBuffer> {
  const { cmd, param = 0, aux = 0, pages = 1, page = 0, data = [] } = options;
  if (data.length > AULA_V3_MAX_PAYLOAD) {
    throw new RangeError(`AULA V3 payload length ${data.length} exceeds ${AULA_V3_MAX_PAYLOAD} bytes.`);
  }
  const out = new Uint8Array(AULA_TX_PACKET_SIZE);
  out[0] = AULA_REPORT_ID;
  const body = out.subarray(1);
  body[0] = cmd & 0xff;
  body[1] = param & 0xff;
  body[2] = aux & 0xff;
  body[3] = pages & 0xff;
  body[4] = page & 0xff;
  body[5] = data.length & 0xff;
  for (let i = 0; i < data.length; i += 1) body[6 + i] = data[i]! & 0xff;
  body[62] = aulaV3Checksum(body);
  return out;
}

/** Decodes a reassembled 63-byte device-to-host V3 business packet, or returns `null` if invalid. */
export function decodeAulaV3Reply(body: Uint8Array): AulaV3Packet | null {
  if (body.length !== AULA_RX_PACKET_SIZE) return null;
  if (body[62] !== aulaV3Checksum(body)) return null;
  const len = body[5]!;
  const safeLen = Math.min(len, AULA_V3_MAX_PAYLOAD);
  const data = body.slice(6, 62);
  return {
    cmd: body[0]!,
    param: body[1]!,
    aux: body[2]!,
    pages: body[3]!,
    page: body[4]!,
    len,
    data,
    payload: data.subarray(0, safeLen),
    raw: body.slice(),
  };
}

/** Decodes an unsolicited `0xFE` V3 event packet, or returns `null` when not a recognised event. */
export function decodeAulaV3Event(packet: AulaV3Packet): AulaV3Event | null {
  if (packet.cmd !== 0xfe) return null;
  const b = packet.raw;
  switch (packet.param) {
    case 0x02:
      return { kind: "link", connected: b[2] !== 0 };
    case 0x05: {
      const statusByte = b[3]!;
      return {
        kind: "battery",
        percent: Math.min(100, b[2]!),
        charging: (statusByte & 0xf0) !== 0,
        full: (statusByte & 0x0f) !== 0,
        statusByte,
      };
    }
    case 0x07:
      return { kind: "system", system: b[2]! };
    case 0x09:
      return { kind: "profile", profileIndex: b[2]! };
    case 0x0b: {
      const selector = b[2]!;
      const value = b[3]!;
      const isColor = selector === 4 || selector === 9 || selector === 14 || selector === 38;
      return isColor
        ? { kind: "lighting", selector, value, rgb: [b[4]!, b[5]!, b[6]!] }
        : { kind: "lighting", selector, value };
    }
    case 0x0e: {
      const raw = (b[2]! << 8) | b[3]!;
      return {
        kind: "flags",
        winLock: (raw & 0x01) !== 0,
        wasdSwap: (raw & 0x02) !== 0,
        fullKeyLock: (raw & 0x04) !== 0,
        sideSync: (raw & 0x08) !== 0,
        raw,
      };
    }
    default:
      return null;
  }
}
