import { M484_COMMAND, M484_PAYLOAD_SIZE } from "./packets.ts";

export interface M484Identity {
  board: string;
  hardwareCode: string;
  deviceClass: string;
  makerCode: string;
  product: string;
  firmware: string;
  build: string;
}

type IdentityFields = Omit<M484Identity, "build">;
type IdentityPage = { page: 0; fields: IdentityFields } | { page: 1; build: string };

export function decodeM484IdentityPage(frame: Uint8Array): IdentityPage | undefined {
  if (frame.length !== M484_PAYLOAD_SIZE || frame[0] !== M484_COMMAND.identity
    || frame[1] !== 0 || frame[2] !== 0 || frame[4] === 0 || frame[4]! > M484_PAYLOAD_SIZE - 5) return;
  const body = frame.subarray(5, 5 + frame[4]!);
  const end = body.indexOf(0);
  const text = new TextDecoder().decode(end < 0 ? body : body.subarray(0, end));
  if (frame[3] === 0) {
    const values = text.split(",");
    if (values.length !== 6 || values.some(value => !/^[A-Za-z0-9_]+$/.test(value))) return;
    const [board, hardwareCode, deviceClass, makerCode, product, firmware] = values as [string, string, string, string, string, string];
    return { page: 0, fields: { board, hardwareCode, deviceClass, makerCode, product, firmware } };
  }
  if (frame[3] === 1 && /^[A-Z][a-z]{2} [ \d]\d \d{4},\d{2}:\d{2}:\d{2}$/.test(text)) {
    return { page: 1, build: text.replace(",", " ") };
  }
}
