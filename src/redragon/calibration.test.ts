import assert from "node:assert/strict";
import test from "node:test";
import { decodeM484CalibrationReport, m484CalibrationRequest } from "./calibration.ts";
import { encodeM484Request as frame } from "./packets.ts";
import { M484Session, type M484ReportTransport } from "./session.ts";

test("all-key calibration decodes the vendor column mask and terminal codes", () => {
  const progress = frame([0x21,0,0,0,0x18,8,1,1,0,8,0,8]);
  assert.deepEqual(decodeM484CalibrationReport(progress), {kind:"progress",indices:[0,68,70]});
  assert.deepEqual(decodeM484CalibrationReport(frame([0x21,0,0,0,2,8,0])), {kind:"finished"});
  assert.deepEqual(decodeM484CalibrationReport(frame([0x21,0,0,0,2,8,4])), {kind:"failed",status:4});
  assert.equal(decodeM484CalibrationReport(frame([0x21,0,0,0,1,0])), undefined);
  assert.equal(decodeM484CalibrationReport(frame([0x21,0,0,0,2,15,0])), undefined);
  assert.equal(decodeM484CalibrationReport(progress.subarray(0,20)), undefined);
  assert.deepEqual(m484CalibrationRequest(false),[0x21,0,0,0,0x18,8,0]);
  assert.deepEqual(m484CalibrationRequest(true),[0x21,0,0,0,0x18,8,1]);
});

function calibrationFixture() {
  const listeners = new Set<Parameters<M484ReportTransport["onInputReport"]>[0]>();
  const commands: number[][] = [];
  let started!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  const emit = (bytes: number[]) => { for (const listener of listeners) listener(1,frame(bytes)); };
  const session = new M484Session({
    onInputReport(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async sendReport(id, payload) {
      assert.equal(id,1);
      if (payload[0] === 13) {
        emit([13,0,0,0,50,...Buffer.from("M484,22,KB,FR,7272USZAXNHJHERGB,V1_13_00")]);
        emit([13,0,0,1,50,...Buffer.from("Aug 19 2024,13:42:28")]);
      } else {
        commands.push([...payload.slice(0,7)]);
        if (payload[6] === 0) started();
        else emit([0x21,0,0,0,2,8,0]);
      }
    },
  }, 50);
  return { session, commands, ready, emit, listeners };
}
test("native calibration keeps the listener armed through the terminal reply", async () => {
  const f = calibrationFixture();
  const updates: unknown[] = [];
  const result = f.session.calibrateAll("experimental-all-key-calibration",new AbortController().signal,r=>updates.push(r));
  await f.ready;
  f.emit([0x21,0,0,0,0x18,8,1,1]);
  f.emit([0x21,0,0,0,2,8,0]);
  assert.equal(await result,"finished");
  assert.deepEqual(updates,[{kind:"progress",indices:[0]},{kind:"finished"}]);
  assert.deepEqual(f.commands,[m484CalibrationRequest(false)]);
  assert.equal(f.listeners.size,0);
  assert.equal(f.session.faulted,false);
});
test("stopping calibration sends the vendor stop command and waits for terminal status",async()=>{
  const f=calibrationFixture();
  const abort=new AbortController();
  const result=f.session.calibrateAll("experimental-all-key-calibration",abort.signal,()=>{});
  await f.ready;
  abort.abort();
  assert.equal(await result,"stopped");
  assert.deepEqual(f.commands,[m484CalibrationRequest(false),m484CalibrationRequest(true)]);
  assert.equal(f.listeners.size,0);
});
test("firmware failure is not reported as success",async()=>{
  const f=calibrationFixture();
  const result=f.session.calibrateAll("experimental-all-key-calibration",new AbortController().signal,()=>{});
  await f.ready;
  f.emit([0x21,0,0,0,2,8,2]);
  assert.equal(await result,"failed");
  assert.equal(f.listeners.size,0);
});

test("calibration cancelled before start sends no commands", async () => {
  const f = calibrationFixture();
  const abort = new AbortController();
  abort.abort();
  assert.equal(await f.session.calibrateAll("experimental-all-key-calibration", abort.signal, () => {}), "stopped");
  assert.deepEqual(f.commands, []);
  assert.equal(f.listeners.size, 0);
});

test("calibration requires explicit authorization", async () => {
  const f = calibrationFixture();
  await assert.rejects(f.session.calibrateAll("invalid" as "experimental-all-key-calibration",
    new AbortController().signal, () => {}), /authorization/);
  assert.deepEqual(f.commands, []);
});
