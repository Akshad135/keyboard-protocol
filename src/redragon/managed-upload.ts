import { encodeM484Request, M484_COMMAND, M484_REPORT_ID, M484_PAYLOAD_SIZE } from "./packets.ts";
import type { M484ReportTransport } from "./session.ts";

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Internal full-upload pacing, based on the successful reference-device trial.
 * ACKs are unaddressed and cannot verify individual records or persistence.
 * The session owns serialization, send deadlines, and disconnect handling.
 */
export async function uploadM484ManagedReports(
  transport: M484ReportTransport,
  frames: readonly Uint8Array<ArrayBuffer>[],
  send: (frame: Uint8Array<ArrayBuffer>) => Promise<void>,
  pause: (ms: number) => Promise<void> = sleep,
) {
  if (frames.length !== 110) throw new Error("A complete M484 upload needs 110 reports.");
  const acks = { keymap: 0, macro: 0, advanced: 0 };
  const statusByte13: number[] = [];
  let sent = 0;
  const detach = transport.onInputReport((id, frame) => {
    if (id !== M484_REPORT_ID || frame.length !== M484_PAYLOAD_SIZE) return;
    if (frame[0] === M484_COMMAND.status) statusByte13.push(frame[13]!);
    else if (frame.subarray(1).every(byte => byte === 0)) {
      if (frame[0] === M484_COMMAND.keymap) acks.keymap++;
      if (frame[0] === M484_COMMAND.macro) acks.macro++;
      if (frame[0] === M484_COMMAND.advancedKeys) acks.advanced++;
    }
  });
  try {
    for (const frame of frames) {
      const stage = frame[0] === M484_COMMAND.keymap ? "keymap"
        : frame[0] === M484_COMMAND.macro ? "macro"
        : frame[0] === M484_COMMAND.advancedKeys ? "advanced" : undefined;
      if (!stage) throw new Error("Unexpected M484 managed upload command.");
      const prior = acks[stage];
      await send(frame);
      sent++;
      // Replies are unaddressed. Keep at most one write outstanding.
      // In native traces, consecutive advanced writes less than 1 ms apart
      // lost acknowledgments. The first macro flash erase took about 91 ms.
      for (let attempt = 0; attempt < 50 && acks[stage] === prior; attempt++) await pause(5);
      if (acks[stage] !== prior + 1) {
        throw new Error(`Unconfirmed M484 ${stage} write (bank/slot ${frame[1]}, page ${frame[3]}).`);
      }
      // Preserve a small inter-write settling interval even for immediate ACKs.
      await pause(1);
    }
    for (let i = 0; i < 3; i++) {
      await pause(i === 0 ? 200 : 1000);
      await send(encodeM484Request([M484_COMMAND.status]));
    }
    await pause(200);
    // Counts are evidence of transport only, not record readback.
    if (acks.keymap !== 20 || acks.macro !== 50
      || acks.advanced !== 40 || !statusByte13.length) {
      throw new Error(`Incomplete M484 upload acknowledgments (${acks.keymap}/${acks.macro}/${acks.advanced}) or missing status response.`);
    }
    return { sent, acks, macroWaitTimeouts: 0, statusByte13 };
  } finally { detach(); }
}
