import assert from "node:assert/strict";
import test from "node:test";
import { editM484ManagedFn, addM484ManagedRapidSwitch, createM484ManagedKeymap, encodeM484ManagedKeymap, m484FactoryKeymap, encodeM484Request as frame, M484Session, type M484ReportTransport, type M484ManagedAssignment } from "../../redragon/index.ts";
import { createSupportedClient } from "../registry.ts";
import { RedragonM484HidClient } from "./hid.ts";
import { decodeM484RawHallRow } from "../../redragon/raw-hall.ts";

const IDENTITY = frame([13, 0, 0, 0, 50, ...Buffer.from("M484,22,KB,FR,7272USZAXNHJHERGB,V1_13_00")]);
const BUILD = frame([13, 0, 0, 1, 50, ...Buffer.from("Aug 19 2024,13:42:28")]);
const HEARTBEAT = frame([1, 0, 0, 0, 6, 0, 2, 1, 0, 100]);
const TRAVEL = frame([0x21, 0, 0, 0, 3, 1, 3, 2, 27]);

const report = { reportId: 1, items: [{ reportSize: 8, reportCount: 63 }] };
const collection: HIDCollectionInfo = {
  usagePage: 0xff1b, usage: 0x91, inputReports: [report], outputReports: [report], children: [], featureReports: [],
};

class Device {
  readonly vendorId = 0x0416;
  readonly productId = 0x7372;
  readonly productName = "USB gaming keyboard";
  opened = false;
  sent: Uint8Array[] = [];
  listener?: (event: HIDInputReportEvent) => void;

  constructor(readonly collections: HIDCollectionInfo[], readonly reply: (device: Device, request: Uint8Array) => void) {}

  async open() { this.opened = true; }
  async close() { this.opened = false; }

  async sendReport(id: number, request: Uint8Array) {
    assert.equal(id, 1);
    const antiShakeWrite = request[0] === 0x21 && request[5] === 0x0a && request[6] === 1;
    if (!antiShakeWrite) assert.ok(this.listener, "listener installed before the output report");
    this.sent.push(request);
    this.reply(this, request);
  }

  addEventListener(_type: string, handler: (event: HIDInputReportEvent) => void) { this.listener = handler; }
  removeEventListener() { this.listener = undefined; }
  emit(frame: Uint8Array, reportId = 1) {
    const buffer = new ArrayBuffer(frame.length + 2);
    new Uint8Array(buffer).set(frame, 2);
    this.listener?.({ device: this, reportId, data: new DataView(buffer, 2, frame.length) } as unknown as HIDInputReportEvent);
  }
  asHid(): HIDDevice { return this as unknown as HIDDevice; }
}

test("an exact input/output collection is only an M484 candidate before identification", async () => {
  const boot = { ...collection, usagePage: 1, usage: 6 };
  const features = { ...collection, outputReports: [], featureReports: [report] };
  const tooShort = { ...collection, outputReports: [{ ...report, items: [{ reportSize: 8, reportCount: 62 }] }] };
  for (const descriptor of [boot, features, tooShort]) {
    const device = new Device([descriptor], () => assert.fail("ordinary HID collections should never send"));
    assert.equal(createSupportedClient(device.asHid()), null);
  }

  const other = frame([13, 0, 0, 0, 50, ...Buffer.from("M484,20,KB,FQ,X82HERGB,V1_11_05")]);
  const device = new Device([collection], (device) => { device.emit(other); device.emit(BUILD); });
  const client = createSupportedClient(device.asHid());
  assert.ok(client instanceof RedragonM484HidClient);
  await assert.rejects(client.readConfiguration(), /unsupported M484 keyboard product: X82HERGB/i);
  assert.equal(device.opened, false);
  assert.deepEqual(device.sent.map(request => request[0]), [13]);
});

test("read-only configuration follows sparse addresses and rejects asynchronous and malformed frames", async () => {
  let reportPolling = false;
  const device = new Device([collection], (device, request) => {
    switch (request[0]) {
      case 13:
        device.emit(TRAVEL);
        device.emit(IDENTITY, 2);
        device.emit(IDENTITY.subarray(0, 61));
        device.emit(BUILD);
        device.emit(IDENTITY);
        return;
      case 1: {
        const status = HEARTBEAT.slice();
        if (reportPolling) status[17] = 8;
        device.emit(status);
        return;
      }
      case 0x0e: device.emit(frame([0x0e, 0, 0, 0, 22, 1])); return;
      case 0x0a: device.emit(frame([0x0a, 0, 0, 0, 5, 2, 0xa5, 0x5a, 4, 4])); return;
      case 2: device.emit(frame([2, 0, 0, 0, 4, 0xa5, 0x5a, 4, 4])); return;
      case 7:
        assert.deepEqual(request, frame([7, 1]));
        device.emit(frame([7, 0, 0, 0, 12, 2, 0, 3, 255, 0, 0, 0, 0, 0, 0, 1, 0]));
        return;
      case 0x21: {
        device.emit(TRAVEL);
        device.emit(frame([0x21, 0, 0, 0, 1]));
        if (request[5] === 4) {
          device.emit(frame([0x21, 0, 0, 0, 2, 4, 40]));
        } else if (request[5] === 9) {
          assert.deepEqual(request, frame([0x21, 0, 0, 0, 1, 9]));
          device.emit(frame([0x21, 0, 0, 0, 2, 9, reportPolling ? 4 : 8]));
        } else {
          assert.equal(request[5], 5);
          const actuation = request[6] === 2 && request[7] === 2 ? 1 : 5;
          device.emit(frame([0x21, 0, 0, 0, 4, 5, 13, actuation, actuation, 1, 2]));
        }
        return;
      }
    }
    assert.fail(`unexpected command ${request[0]}`);
  });
  const client = new RedragonM484HidClient(device.asHid());
  await Promise.all([client.open(), client.open()]);
  const status = await client.readStatus();
  const { m484 } = status;
  assert.equal(m484?.identity.product, "7272USZAXNHJHERGB");
  assert.equal(m484?.configuration.capabilities.pollingRate, false);
  assert.equal(m484?.configuration.pollingRateHz, 8000);
  assert.equal(status.pollingRateHz, 8000);
  assert.equal(m484?.configuration.sideLighting, null);
  assert.deepEqual(m484?.configuration.fnMask, [0]);
  assert.equal(m484?.configuration.keys.length, 81);
  assert.equal(m484?.configuration.keys.find(key => key.index === 46)?.actuationSteps, 1);
  assert.equal(m484?.configuration.keys.find(key => key.index === 68)?.actuationSteps, 5);
  assert.equal(device.sent.filter(request => request[0] === 13).length, 1);
  const slots = device.sent.filter(request => request[0] === 0x21 && request[5] === 5)
    .map(request => request[6]! * 22 + request[7]!);
  assert.equal(slots.length, 82);
  assert.ok(slots.includes(15) && !slots.includes(1));
  assert.ok(device.sent.some(request => request[0] === 0x21 && request[5] === 9));
  reportPolling = true;
  const secondRead = await client.readConfiguration();
  assert.equal(secondRead.pollingRateHz, 4000);
  assert.deepEqual(secondRead.keys, m484?.configuration.keys);
  assert.deepEqual(secondRead.lighting, m484?.configuration.lighting);
  assert.equal(device.listener, undefined);
  await client.close();
  assert.equal(device.opened, false);
});

test("only the correct report ID can supply an identification page", async () => {
  const device = new Device([collection], device => {
    device.emit(IDENTITY, 2);
    device.emit(BUILD);
  });
  const client = new RedragonM484HidClient(device.asHid());
  await assert.rejects(client.open(), /timed out/);
  assert.equal(device.opened, false);
});

test("ownership is acquired on open, not construction, and released after close", async () => {
  const device = new Device([collection], device => { device.emit(IDENTITY); device.emit(BUILD); });
  const owner = new RedragonM484HidClient(device.asHid());
  const contender = new RedragonM484HidClient(device.asHid());
  const unopened = new RedragonM484HidClient(device.asHid());
  const next = new RedragonM484HidClient(device.asHid());
  const opened = owner.open();
  await assert.rejects(contender.open(), /already owns/);
  await opened;
  await unopened.close();
  await contender.close();
  assert.equal(device.opened, true);
  assert.equal((await owner.readIdentity()).identity.product, "7272USZAXNHJHERGB");
  assert.equal(device.sent.length, 1);
  await owner.close();
  await next.open();
  assert.equal(device.sent.length, 2);
  await next.close();
});

test("failed identification releases the device for a new client", async () => {
  let reply = false;
  const device = new Device([collection], device => {
    device.emit(IDENTITY);
    if (reply) device.emit(BUILD);
  });
  const first = new RedragonM484HidClient(device.asHid());
  await assert.rejects(first.open(), /timed out/);
  reply = true;
  const next = new RedragonM484HidClient(device.asHid());
  await next.open();
  await next.close();
});

test("pre-aborted diagnostics never open or send to the device", async () => {
  const device = new Device([collection], () => assert.fail("cancelled diagnostic sent a report"));
  const client = new RedragonM484HidClient(device.asHid());
  const signal = AbortSignal.abort();
  const listener = () => assert.fail("cancelled diagnostic emitted data");
  await client.monitorTravel(68, signal, listener);
  await client.monitorRawHall(signal, listener);
  assert.equal(await client.calibrateAll("experimental-all-key-calibration", signal, listener), "stopped");
  assert.equal(device.opened, false);
  assert.equal(device.sent.length, 0);
});

test("a missing identification page faults the session and prevents sending a second request", async () => {
  const device = new Device([collection], device => device.emit(IDENTITY));
  const client = new RedragonM484HidClient(device.asHid());
  await assert.rejects(client.open(), /timed out/);
  assert.equal(client.faulted, true);
  assert.equal(device.opened, false);
  assert.equal(device.listener, undefined);
  await assert.rejects(client.readConfiguration(), /reconnect/i);
  assert.equal(device.sent.length, 1);
});

test("a matching reply cannot hide a stuck transport send", async () => {
  let listener: Parameters<M484ReportTransport["onInputReport"]>[0] | undefined;
  const session = new M484Session({
    onInputReport: handle => { listener = handle; return () => { listener = undefined; }; },
    sendReport: async () => {
      listener?.(1, IDENTITY);
      listener?.(1, BUILD);
      return new Promise(() => {});
    },
  }, 20);
  await assert.rejects(session.identify(), /timed out/);
  assert.equal(listener, undefined);
  assert.equal(session.faulted, true);
});

test("transport close cancels the pending reply and stops queued transactions", async () => {
  let sent = 0;
  let listening = false;
  let onSend!: () => void;
  const sending = new Promise<void>(resolve => { onSend = resolve; });
  const session = new M484Session({
    onInputReport() { listening = true; return () => { listening = false; }; },
    async sendReport() { sent++; onSend(); },
  });
  const first = session.identify();
  const second = session.readConfiguration();
  await sending;
  session.close();
  await assert.rejects(first, /closed/i);
  await assert.rejects(second, /reconnect/i);
  assert.equal(listening, false);
  assert.equal(sent, 1);
});


test("key update selection and patch are captured before identification", async () => {
  const device = new Device([collection], (device, request) => {
    if (request[0] === 13) { device.emit(IDENTITY); device.emit(BUILD); return; }
    if (request[0] === 1) { device.emit(HEARTBEAT); return; }
    assert.equal(request[0], 0x21);
    if (request[5] === 4) device.emit(frame([0x21, 0, 0, 0, 2, 4, 40]));
    else if (request[5] === 5) {
      assert.deepEqual([...request.slice(6, 8)], [2, 2]);
      device.emit(frame([0x21, 0, 0, 0, 4, 5, 13, 5, 5, 1, 2]));
    } else assert.fail("unchanged key settings should not require a write");
  });
  const client = new RedragonM484HidClient(device.asHid());
  const indices = [46];
  const patch = { actuationSteps: 5 };
  const pending = client.updateKeysSettings(indices, patch);
  indices[0] = 68;
  patch.actuationSteps = 7;
  assert.equal((await pending)[0]!.index, 46);
  await client.close();
});

test("close disarms an active travel stream before releasing the WebHID handle", async () => {
  let arm!: () => void;
  const armed = new Promise<void>(resolve => { arm = resolve; });
  const commands: number[] = [];
  const device = new Device([collection], (device, request) => {
    if (request[0] === 13) {
      device.emit(IDENTITY);
      device.emit(BUILD);
      return;
    }
    assert.equal(request[0], 0x21);
    commands.push(request[5]!);
    device.emit(frame([0x21, 0, 0, 0, 1, 0]));
    if (request[5] === 2) arm();
    if (request[5] === 3) assert.equal(device.opened, true);
  });
  const client = new RedragonM484HidClient(device.asHid());
  const sink = new AbortController();
  const running = client.monitorTravel(68, sink.signal, () => undefined);
  await armed;
  await client.close();
  await running;
  assert.deepEqual(commands, [2, 3]);
  assert.equal(device.listener, undefined);
  assert.equal(device.opened, false);
});

function managedUploadDevice({ failAt = -1, drift = false, advertisedRs = false, allowAntiShake = false, rejectAntiShake = false, missingAckAt = -1 } = {}) {
  let writes = 0;
  let antiShake = 3;
  return new Device([collection], (device, request) => {
    switch (request[0]) {
      case 13: device.emit(IDENTITY); device.emit(BUILD); return;
      case 1: { const reply = HEARTBEAT.slice(); if (advertisedRs) reply[18] = 8; device.emit(reply); return; }
      case 0x0e: device.emit(frame([0x0e, 0, 0, 0, 22, 1])); return;
      case 0x0a: device.emit(frame([0x0a, 0, 0, 0, 5, 2, 0xa5, 0x5a, 4, 4])); return;
      case 2: device.emit(frame([2, 0, 0, 0, 4, 0xa5, 0x5a, 4, 4])); return;
      case 7: device.emit(frame([7, 0, 0, 0, 12, 2, 0, 3, 255, 0, 0, 0, 0, 0, 0, 1, 0])); return;
      case 0x21:
        if (request[5] === 4) device.emit(frame([0x21, 0, 0, 0, 2, 4, 40]));
        else if (request[5] === 9) device.emit(frame([0x21, 0, 0, 0, 2, 9, 8]));
        else if (request[5] === 0x0a) {
          if (request[6] === 1) {
            assert.ok(allowAntiShake, "keymap upload must never write the anti-shake register");
            if (!rejectAntiShake) antiShake = request[7]!;
          } else {
            assert.equal(request[6], 0);
            device.emit(frame([0x21, 0, 0, 0, 2, 0x0a, drift && writes ? 4 : antiShake]));
          }
        }
        else if (request[5] === 5) device.emit(frame([0x21, 0, 0, 0, 4, 5, 13, 5, 5, 1, 2]));
        else assert.fail("unexpected magnetic command");
        return;
      case 0x18:
      case 0x19:
      case 0x22:
        if (writes++ === failAt) throw new Error("USB disconnected");
        if (writes - 1 !== missingAckAt) device.emit(frame([request[0]]));
        return;
      default: assert.fail("unexpected managed upload command");
    }
  });
}

const isMapWrite = (request: Uint8Array) => [0x18, 0x19, 0x22].includes(request[0]!);

test("WebHID managed upload serializes a complete image, reads settings, and reports submission without readback", async () => {
  const device = managedUploadDevice();
  const client = new RedragonM484HidClient(device.asHid());
  const { identity } = await client.readIdentity();
  const image = createM484ManagedKeymap(identity, m484FactoryKeymap(identity)!.base);
  const expected = encodeM484ManagedKeymap(image, identity);
  const resultPromise = client.applyManagedKeymap(image, "replace-both-maps-and-banks");
  // Mutate the caller-owned nested image while the facade is awaiting identity.
  (image.base as number[]).fill(0);
  (image.macros[0] as number[]).fill(255);
  const readPromise = client.readConfiguration();
  const [result, read] = await Promise.all([resultPromise, readPromise]);
  assert.equal(result.verification, "submitted-not-readback");
  assert.deepEqual(result.configuration, read);
  assert.deepEqual(result.receipt.acks, { keymap: 20, macro: 50, advanced: 40 });
  const first = device.sent.findIndex(isMapWrite);
  assert.deepEqual(device.sent.slice(first, first + 110), expected);
  assert.equal(device.sent.filter(isMapWrite).length, 110);
  assert.equal(device.listener, undefined);
  await client.close();
});

test("WebHID rejects an unsupported image before writes and faults on a partial upload or settings drift", async () => {
  for (const [options, expectedWrites] of [[{ failAt: 30 }, 31], [{ drift: true }, 110],
    [{ missingAckAt: 0 }, 1], [{ missingAckAt: 25 }, 26], [{ missingAckAt: 75 }, 76], [{ missingAckAt: 109 }, 110]] as const) {
    const device = managedUploadDevice(options);
    const client = new RedragonM484HidClient(device.asHid());
    const { identity } = await client.readIdentity();
    const image = createM484ManagedKeymap(identity, m484FactoryKeymap(identity)!.base);
    await assert.rejects(client.applyManagedKeymap({ ...image, fn: [] }, "replace-both-maps-and-banks"));
    assert.equal(device.sent.filter(isMapWrite).length, 0);
    assert.equal(client.faulted, false);
    await assert.rejects(client.applyManagedKeymap(image, "replace-both-maps-and-banks"), /could not be confirmed/);
    assert.equal(device.sent.filter(isMapWrite).length, expectedWrites);
    assert.equal(client.faulted, true);
    assert.equal(device.opened, false);
    assert.equal(device.listener, undefined);
    await assert.rejects(client.applyManagedKeymap(image, "replace-both-maps-and-banks"), /Reconnect/);
    assert.equal(device.sent.filter(isMapWrite).length, expectedWrites);
  }
});

test("RS installation is blocked even with advertised support and experimental authorization", async () => {
  const device = managedUploadDevice({ advertisedRs: true });
  const client = new RedragonM484HidClient(device.asHid());
  const { identity } = await client.readIdentity();
  const clean = createM484ManagedKeymap(identity, m484FactoryKeymap(identity)!.base);
  const pair = addM484ManagedRapidSwitch(clean, 68, 70);
  for (const authorization of ["replace-both-maps-and-banks", "replace-with-experimental-rapid-switch"] as const) {
    await assert.rejects(client.applyManagedKeymap(pair, authorization), /not hardware-verified/);
  }
  assert.equal(device.sent.filter(isMapWrite).length, 0);
  assert.equal(client.faulted, false);
  await client.close();
});

test("Fn mask is checked against the live keyboard before any upload", async () => {
  const device = managedUploadDevice();
  const client = new RedragonM484HidClient(device.asHid());
  const { identity } = await client.readIdentity();
  const clean = createM484ManagedKeymap(identity, m484FactoryKeymap(identity)!.base);
  const blocked = editM484ManagedFn(clean,0,{kind:"keyboard",usage:0x68},[]);
  await assert.rejects(client.applyManagedKeymap(blocked,"replace-both-maps-and-banks"),/protected/);
  assert.equal(device.sent.filter(isMapWrite).length,0);
  assert.equal(client.faulted,false);
  await client.close();
});

test("RS capability gate prevents writes even with experimental authorization", async () => {
  const device = managedUploadDevice();
  const client = new RedragonM484HidClient(device.asHid());
  const { identity } = await client.readIdentity();
  const clean = createM484ManagedKeymap(identity, m484FactoryKeymap(identity)!.base);
  const pair = addM484ManagedRapidSwitch(clean, 68, 70);
  await assert.rejects(client.applyManagedKeymap(pair, "replace-with-experimental-rapid-switch"), /not hardware-verified/);
  assert.equal(device.sent.filter(isMapWrite).length, 0);
  assert.equal(client.faulted, false);
  await client.close();
});

test("anti-shake reads and verifies the endpoints and restoration without map writes", async () => {
  const device = managedUploadDevice({ allowAntiShake: true });
  const client = new RedragonM484HidClient(device.asHid());
  assert.equal(await client.readAntiShake(), 3);
  for (const invalid of [-1, 8, 1.5, NaN]) await assert.rejects(client.setAntiShake(invalid), /integer/);
  for (const value of [0, 7, 3]) {
    assert.equal(await client.setAntiShake(value), value);
    assert.equal(await client.readAntiShake(), value);
  }
  const reports = device.sent.filter(r => r[0] === 0x21 && r[5] === 0x0a);
  assert.deepEqual(reports.filter(r => r[6] === 1).map(r => r[7]), [0, 7, 3]);
  for (const [index, report] of reports.entries()) {
    if (report[6] === 1) assert.equal(reports[index + 1]?.[6], 0);
  }
  assert.equal(device.sent.filter(isMapWrite).length, 0);
  await client.close();
});

test("anti-shake reports a rejected write without publishing the candidate", async () => {
  const device = managedUploadDevice({ allowAntiShake: true, rejectAntiShake: true });
  const client = new RedragonM484HidClient(device.asHid());
  await assert.rejects(client.setAntiShake(7), /Original settings were verified/);
  assert.equal(client.faulted, false);
  assert.equal(await client.readAntiShake(), 3);
  await client.close();
});

test("raw Hall decoder validates framing and preserves big-endian unsigned counts", () => {
  const values = Array.from({ length: 22 }, (_, i) => i === 21 ? 65535 : 256 + i);
  const row = frame([0x23, 0, 0, 6, 44, ...values.flatMap(v => [v >> 8, v & 255])]);
  assert.deepEqual(decodeM484RawHallRow(row), { row: 5, samples: Uint16Array.from(values) });
  for (const [index, value] of [[0, 0x21], [1, 1], [2, 1], [3, 0], [3, 7], [4, 43]] as const) {
    const bad = row.slice();
    bad[index] = value;
    assert.equal(decodeM484RawHallRow(bad), undefined);
  }
  assert.equal(decodeM484RawHallRow(row.subarray(0, 62)), undefined);
});

test("raw Hall capture arms with a listener, excludes concurrent monitors, and disables before closing", async () => {
  let arm!: () => void;
  const armed = new Promise<void>(resolve => { arm = resolve; });
  const commands: number[] = [];
  const device = new Device([collection], (device, request) => {
    if (request[0] === 13) { device.emit(IDENTITY); device.emit(BUILD); return; }
    assert.equal(request[0], 0x23);
    assert.deepEqual(request, frame([0x23, 0, 0, 0, 1, request[5]!]));
    commands.push(request[5]!);
    if (request[5] === 1) {
      device.emit(frame([0x23, 0, 0, 1, 44, 0x12, 0x34]));
      arm();
    } else assert.equal(device.opened, true);
  });
  const client = new RedragonM484HidClient(device.asHid());
  const sink = new AbortController();
  const values: number[] = [];
  const running = client.monitorRawHall(sink.signal, row => values.push(row.samples[0]!));
  await armed;
  await assert.rejects(client.monitorTravel(68, sink.signal, () => undefined), /already running/);
  await client.close();
  await running;
  assert.deepEqual(commands, [1, 0]);
  assert.deepEqual(values, [0x1234]);
  assert.equal(device.listener, undefined);
  assert.equal(device.opened, false);
});

test("closing the WebHID handle stops calibration before releasing it", async () => {
  let arm!: () => void;
  const armed = new Promise<void>(resolve => { arm = resolve; });
  const commands: number[] = [];
  const device = new Device([collection], (device, request) => {
    if (request[0] === 13) { device.emit(IDENTITY); device.emit(BUILD); return; }
    assert.equal(request[0], 0x21);
    assert.equal(request[5], 8);
    commands.push(request[6]!);
    if (request[6] === 0) arm();
    else { assert.equal(device.opened, true); device.emit(frame([0x21, 0, 0, 0, 2, 8, 0])); }
  });
  const client = new RedragonM484HidClient(device.asHid());
  const signal = new AbortController().signal;
  const running = client.calibrateAll("experimental-all-key-calibration", signal, () => {});
  await armed;
  await assert.rejects(client.monitorRawHall(signal, () => {}), /already running/);
  await client.close();
  assert.equal(await running, "stopped");
  assert.deepEqual(commands, [0, 1]);
  assert.equal(device.listener, undefined);
  assert.equal(device.opened, false);
});

test("M484 construction and closing an unused candidate do not open HID", async () => {
  const device = new Device([collection], () => assert.fail("unused candidate must not send"));
  const client = new RedragonM484HidClient(device.asHid());
  assert.equal(client.faulted, false);
  assert.equal(device.opened, false);
  await client.close();
  await assert.rejects(client.open(), /Reconnect/);
  assert.equal(device.opened, false);
  assert.deepEqual(device.sent, []);
});

test("closing during lazy initialization cannot send identity or leak a handle", async () => {
  const device = new Device([collection], () => assert.fail("closed candidate must not send"));
  const client = new RedragonM484HidClient(device.asHid());
  const opening = client.open();
  const closed = client.close();
  await assert.rejects(opening, /closed/i);
  await closed;
  assert.equal(device.opened, false);
  assert.equal(device.listener, undefined);
});

test("close waits for an in-flight HID open without sending identity", async () => {
  let entered!: () => void;
  let release!: () => void;
  const opening = new Promise<void>(resolve => { entered = resolve; });
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const device = new Device([collection], () => assert.fail("closing candidate must not send"));
  device.open = async () => { entered(); await blocked; device.opened = true; };
  const client = new RedragonM484HidClient(device.asHid());
  const pending = client.open();
  await opening;
  const closed = client.close();
  release();
  await assert.rejects(pending, /closed/i);
  await closed;
  assert.equal(device.opened, false);
});

test("verified Fn macro, MT, DKS and toggle assignments upload through the live protection mask", async () => {
  const device = managedUploadDevice();
  const client = new RedragonM484HidClient(device.asHid());
  const { identity } = await client.readIdentity();
  let image = createM484ManagedKeymap(identity, m484FactoryKeymap(identity)!.base);
  const assignments: readonly [number, M484ManagedAssignment][] = [
    [68, { kind: "macro", events: [{ usage: 4, pressed: true, delayMs: 20 }, { usage: 4, pressed: false, delayMs: 0 }] }],
    [69, { kind: "mt", tapUsage: 4, holdUsage: 5, holdMs: 150 }],
    [70, { kind: "dks", thresholdsMm: [0.2, 3.6, 3.6, 0.2], actions: [{ usage: 13, steps: [1, 0, 0, 0] }, null, null, null] }],
    [91, { kind: "tgl", usage: 4 }],
  ];
  for (const [index, assignment] of assignments) {
    const blocked = editM484ManagedFn(image, 0, assignment, []);
    await assert.rejects(client.applyManagedKeymap(blocked, "replace-both-maps-and-banks"), /protected/);
    image = editM484ManagedFn(image, index, assignment, []);
  }
  assert.equal(device.sent.filter(isMapWrite).length, 0);
  const result = await client.applyManagedKeymap(image, "replace-both-maps-and-banks");
  assert.equal(result.verification, "submitted-not-readback");
  assert.deepEqual(device.sent.filter(isMapWrite), encodeM484ManagedKeymap(image, identity));
  assert.equal(client.faulted, false);
  await client.close();
});
