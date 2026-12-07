import assert from "node:assert/strict";
import test from "node:test";
import { encodeM484Request as frame, M484Session, type M484ReportTransport } from "./index.ts";

test("travel monitors selected slots, ignores other samples and disarms on abort", async () => {
  let report: Parameters<M484ReportTransport["onInputReport"]>[0] | undefined;
  let ready!: () => void;
  const started = new Promise<void>(resolve => { ready = resolve; });
  const commands: Uint8Array[] = [];
  const emit = (bytes: number[], id = 1) => report?.(id, frame(bytes));
  const stop = new AbortController();
  const session = new M484Session({
    onInputReport(listener) { report = listener; return () => { report = undefined; }; },
    async sendReport(id, payload) {
      assert.equal(id, 1);
      commands.push(payload);
      if (payload[0] === 13) {
        emit([13, 0, 0, 0, 50, ...Buffer.from("M484,22,KB,FR,7272USZAXNHJHERGB,V1_13_00")]);
        emit([13, 0, 0, 1, 50, ...Buffer.from("Aug 19 2024,13:42:28")]);
      } else {
        emit([0x21, 0, 0, 0, 1, 0]);
        if (payload[5] === 2) setImmediate(ready);
      }
    },
  });
  const samples: [number, number][] = [];
  const running = session.monitorTravel([68, 70], stop.signal, sample => samples.push([sample.index, sample.steps]));
  await started;
  emit([0x21, 0, 0, 0, 3, 1, 3, 1, 20]);
  emit([0x21, 0, 0, 0, 3, 1, 3, 2, 10]);
  emit([0x21, 0, 0, 0, 3, 1, 3, 4, 10], 2);
  emit([0x21, 0, 0, 0, 3, 1, 3, 4, 40]);
  emit([0x21, 0, 0, 0, 3, 1, 3, 4, 0]);
  stop.abort();
  await running;
  assert.deepEqual(samples, [[68, 10], [70, 40], [70, 0]]);
  assert.deepEqual(commands[1], frame([0x21, 0, 0, 0, 0x18, 2, 0, 0, 8, 0, 8]));
  assert.deepEqual(commands[2], frame([0x21, 0, 0, 0, 0x18, 3]));
  assert.equal(report, undefined);
  assert.equal(session.faulted, false);
});

test("travel sends stop even when arm times out", async () => {
  let report: Parameters<M484ReportTransport["onInputReport"]>[0] | undefined;
  const commands: number[] = [];
  const session = new M484Session({
    onInputReport(listener) { report = listener; return () => { report = undefined; }; },
    async sendReport(id, payload) {
      if (payload[0] === 13) {
        report?.(id, frame([13, 0, 0, 0, 50, ...Buffer.from("M484,22,KB,FR,7272USZAXNHJHERGB,V1_13_00")]));
        report?.(id, frame([13, 0, 0, 1, 50, ...Buffer.from("Aug 19 2024,13:42:28")]));
        return;
      }
      commands.push(payload[5]!);
      if (payload[5] === 3) report?.(id, frame([0x21, 0, 0, 0, 1, 0]));
    },
  }, 20);
  await assert.rejects(session.monitorTravel(70, new AbortController().signal, () => undefined), /timed out/);
  assert.deepEqual(commands, [2, 3]);
  assert.equal(report, undefined);
  assert.equal(session.faulted, true);
});
