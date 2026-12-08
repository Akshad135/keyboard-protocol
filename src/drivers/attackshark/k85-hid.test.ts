import assert from "node:assert/strict";
import test from "node:test";
import { AttackSharkK85KeyboardHidClient } from "./k85-hid.ts";
import { createSupportedClient, deviceBrand } from "../registry.ts";

class FakeK85 {
  vendorId = 0x3151;
  productId = 0x4015;
  productName = "Gaming Keyboard";
  opened = false;
  collections = [{ usagePage: 0xffff, usage: 0x0002, inputReports: [], outputReports: [], featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }], children: [] }];
  sent: Uint8Array[] = [];
  deviceId = 1466;
  profileRaw = 5;
  columns: Record<number, number[]> = {
    0: Array.from({ length: 128 }, () => 4),
    1: Array.from({ length: 128 }, () => 4),
    2: Array.from({ length: 128 }, () => 0),
    3: Array.from({ length: 128 }, () => 4),
    6: Array.from({ length: 128 }, () => 36),
    7: Array.from({ length: 128 }, () => 0),
  };
  lighting = [0x87, 1, 5, 4, 0x08, 0xfa, 0xff, 0xfa];
  macro = new Uint8Array(256);
  calibrationValues = Array.from({ length: 128 }, (_, index) => 100 + index);
  calibrationMaximums = Array.from({ length: 128 }, (_, index) => 400 + index);
  calibrationFrames: Uint8Array[] = [];

  async open() { this.opened = true; }
  async close() { this.opened = false; }

  async sendFeatureReport(reportId: number, data: BufferSource) {
    assert.equal(reportId, 0);
    const frame = Uint8Array.from(data as Uint8Array);
    this.sent.push(frame);
    if (frame[0] === 0x65) {
      const subop = frame[1] ?? 0;
      const column = this.columns[subop] ?? (this.columns[subop] = Array.from({ length: 128 }, () => 0));
      if (frame[2] === 1) {
        const first = (frame[3] ?? 0) * 56;
        for (let index = 0; index < 56 && first + index < 128; index += 1) column[first + index] = frame[8 + index] ?? 0;
      } else {
        column[frame[3] ?? 0] = frame[8] ?? 0;
      }
    }
    if (frame[0] === 0x07) this.lighting = [0x87, ...frame.slice(1, 8)];
    if (frame[0] === 0x16) {
      const first = (frame[2] ?? 0) * 56;
      for (let index = 0; index < 56; index += 1) this.macro[first + index] = frame[8 + index] ?? 0;
    }
    if (frame[0] === 0x1c || frame[0] === 0x1e) this.calibrationFrames.push(frame);
  }

  async receiveFeatureReport() {
    const request = this.sent.at(-1) ?? new Uint8Array(64);
    const reply = new Uint8Array(64);
    switch (request[0]) {
      case 0x8f:
        reply.set([0x8f, this.deviceId & 0xff, this.deviceId >> 8]);
        break;
      case 0x80:
        reply.set([0x80, 0x01, 0x02]);
        break;
      case 0x85:
        reply.set([0x85, this.profileRaw]);
        break;
      case 0xe5: {
        const column = this.columns[request[1] ?? 0] ?? [];
        const first = (request[3] ?? 0) * 64;
        for (let index = 0; index < 64; index += 1) reply[index] = column[first + index] ?? 0;
        break;
      }
      case 0x89: {
        const first = (request[2] ?? 0) * 64;
        for (let index = 0; index < 64; index += 1) {
          const slot = Math.floor((first + index) / 4);
          reply[index] = (first + index) % 4 === 2 ? slot : 0;
        }
        break;
      }
      case 0x87:
        reply.set(this.lighting);
        break;
      case 0x8b: {
        const first = (request[2] ?? 0) * 64;
        reply.set(this.macro.slice(first, first + 64));
        break;
      }
      case 0x9c:
      case 0x9e: {
        const source = request[0] === 0x9e ? this.calibrationMaximums : this.calibrationValues;
        const first = (request[1] ?? 0) * 32;
        for (let index = 0; index < 32; index += 1) {
          const value = source[first + index] ?? 0;
          reply[index * 2] = value & 0xff;
          reply[index * 2 + 1] = value >> 8;
        }
        break;
      }
      case 0x91:
        reply.set([0x91, 0, 1]);
        break;
      case 0x92:
        reply.set([0x92, 0x78, 0, 0x78, 0, 0x90, 0x06, 0x90, 0x06]);
        break;
      case 0x9d:
        reply.set([0x9d, 3]);
        break;
    }
    return new DataView(reply.buffer);
  }

  get hid(): HIDDevice { return this as unknown as HIDDevice; }
}

test("the K85 vendor collection is registered and named only after identity confirmation", async () => {
  const fake = new FakeK85();
  assert.equal(AttackSharkK85KeyboardHidClient.isSupported(fake.hid), true);
  const client = createSupportedClient(fake.hid);
  assert.ok(client instanceof AttackSharkK85KeyboardHidClient);
  assert.equal(deviceBrand(client), "Attack Shark");
  const status = await client.readStatus();
  assert.equal(status.name, "Attack Shark K85");
  assert.equal(status.firmwareVersion, "2.01");
  assert.equal(status.activeProfile, 1);
  assert.equal(status.ui?.settingsReady, true);
  assert.equal(fake.sent[0]?.[0], 0x8f);
  assert.equal(fake.sent[1]?.[0], 0x80);
});

test("a shared vendor id or a mismatched internal model id is not enough", async () => {
  const unrelated = new FakeK85();
  unrelated.productId = 0x502d;
  assert.equal(AttackSharkK85KeyboardHidClient.isSupported(unrelated.hid), false);
  unrelated.productId = 0x4015;
  unrelated.deviceId = 2844;
  const client = new AttackSharkK85KeyboardHidClient(unrelated.hid);
  await assert.rejects(client.readStatus(), /unexpected keyboard model/);
});

test("travel, rapid trigger and dead zone columns decode with the vendor scales", async () => {
  const fake = new FakeK85();
  fake.columns[2]![10] = 5;
  fake.columns[6]![10] = 27;
  const client = new AttackSharkK85KeyboardHidClient(fake.hid);
  const travel = await client.readTravelMm();
  assert.equal(travel.length, 128);
  assert.equal(travel[0], 0.5);
  assert.equal((await client.readRapidTriggerPressMm())[10], 0.6);
  assert.equal((await client.readDeadzoneMm())[10], 1.2);
  assert.deepEqual((await client.readMagnetismModes())[0], { raw: 0, fire: false, mode: "normal" });
});

test("a travel write uses one committed 0x65 slot and verifies the read-back", async () => {
  const fake = new FakeK85();
  const client = new AttackSharkK85KeyboardHidClient(fake.hid);
  await client.writeTravelMm(10, 1.5);
  const write = fake.sent.filter((frame) => frame[0] === 0x65).at(-1)!;
  assert.equal(write[1], 0);
  assert.equal(write[2], 0);
  assert.equal(write[3], 10);
  assert.equal(write[4], 1);
  assert.equal(write[8], 14);
  assert.equal(fake.columns[0]![10], 14);
  assert.equal(fake.columns[0]![9], 4);
});

test("the keymap page request uses the packed profile and OS layer", async () => {
  const fake = new FakeK85();
  const client = new AttackSharkK85KeyboardHidClient(fake.hid);
  const entries = await client.readKeymap(2);
  assert.equal(entries.length, 128);
  assert.equal(entries[0]?.usage, 0);
  assert.equal(entries[1]?.usage, 1);
  const requests = fake.sent.filter((frame) => frame[0] === 0x89);
  assert.equal(requests.length, 8);
  assert.equal(requests[0]?.[1], 6);
  assert.equal(requests[0]?.[2], 0);
  assert.equal(requests[7]?.[2], 7);
});

test("lighting writes use the byte-8 checksum and are confirmed by read-back", async () => {
  const fake = new FakeK85();
  const client = new AttackSharkK85KeyboardHidClient(fake.hid);
  const confirmed = await client.writeLighting({
    effect: 3,
    speed: 2,
    brightness: 4,
    option: 1,
    dazzle: false,
    rgb: { r: 10, g: 20, b: 30 },
  });
  assert.equal(confirmed.effect, 3);
  assert.equal(confirmed.brightness, 4);
  assert.equal(confirmed.speed, 2);
  assert.equal(confirmed.option, 1);
  assert.equal(confirmed.dazzle, false);
  const write = fake.sent.filter((frame) => frame[0] === 0x07).at(-1)!;
  assert.equal(write[1], 3);
  assert.equal(write[2], 3);
  assert.equal(write[3], 4);
  assert.equal(write[4], 0x17);
  assert.deepEqual([...write.slice(5, 8)], [10, 20, 30]);
  const sum = write.slice(0, 8).reduce((total, byte) => total + byte, 0);
  assert.equal((sum + (write[8] ?? 0)) & 0xff, 0xff);
});

test("a whole-column write sends three 56-value pages and commits only the last", async () => {
  const fake = new FakeK85();
  const client = new AttackSharkK85KeyboardHidClient(fake.hid);
  const values = Array.from({ length: 128 }, (_, index) => index & 0xff);
  await client.writeMagnetismColumn(0, values);
  const writes = fake.sent.filter((frame) => frame[0] === 0x65 && frame[2] === 1);
  assert.equal(writes.length, 3);
  assert.deepEqual(writes.map((frame) => frame[3]), [0, 1, 2]);
  assert.deepEqual(writes.map((frame) => frame[4]), [0, 0, 1]);
  assert.deepEqual(fake.columns[0], values);
});

test("macro slots read and write through 0x8B/0x16 and verify the buffer", async () => {
  const fake = new FakeK85();
  const client = new AttackSharkK85KeyboardHidClient(fake.hid);
  const buffer = Uint8Array.from({ length: 120 }, (_, index) => index + 1);
  const confirmed = await client.writeMacroRaw(3, buffer);
  assert.deepEqual([...confirmed.slice(0, 120)], [...buffer]);
  const writes = fake.sent.filter((frame) => frame[0] === 0x16);
  assert.equal(writes.length, 3);
  assert.deepEqual(writes.map((frame) => frame[4]), [0, 0, 1]);
  const read = await client.readMacroRaw(3);
  assert.deepEqual([...read.slice(0, 120)], [...buffer]);
});

test("macro writes count through the last occupied chunk and verify identity first", async () => {
  const fake = new FakeK85();
  const client = new AttackSharkK85KeyboardHidClient(fake.hid);
  const buffer = new Uint8Array(256);
  buffer[56] = 1;
  const confirmed = await client.writeMacroRaw(0, buffer);
  assert.equal(confirmed[56], 1);
  const writes = fake.sent.filter((frame) => frame[0] === 0x16);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes.map((frame) => frame[4]), [0, 1]);
  assert.ok(fake.sent.findIndex((frame) => frame[0] === 0x16) > fake.sent.findIndex((frame) => frame[0] === 0x8f));
});

test("calibration pages decode 32 u16 values each and toggles follow the vendor sequence", async () => {
  const fake = new FakeK85();
  const client = new AttackSharkK85KeyboardHidClient(fake.hid);
  const calibration = await client.readCalibration();
  assert.equal(calibration.values.length, 128);
  assert.equal(calibration.maximums.length, 128);
  assert.equal(calibration.values[0], 100);
  assert.equal(calibration.maximums[127], 527);
  await client.setCalibration(true);
  assert.deepEqual(fake.calibrationFrames.map((frame) => [frame[0], frame[1]]), [[0x1c, 1], [0x1c, 0], [0x1e, 1]]);
  fake.calibrationFrames = [];
  await client.setCalibration(false);
  assert.deepEqual(fake.calibrationFrames.map((frame) => [frame[0], frame[1]]), [[0x1e, 0]]);
});

test("unknown magnetism columns and out-of-range lighting are rejected before any write", async () => {
  const fake = new FakeK85();
  const client = new AttackSharkK85KeyboardHidClient(fake.hid);
  await client.readStatus();
  const before = fake.sent.length;
  await assert.rejects(client.writeMagnetismSlot(8, 0, 1), /not a known setting/);
  await assert.rejects(client.writeMagnetismSlot(0x100, 0, 1), /not a known setting/);
  await assert.rejects(client.writeMagnetismColumn(11, Array.from({ length: 128 }, () => 0)), /not a known setting/);
  const lighting = { effect: 1, speed: 0, brightness: 0, option: 0, dazzle: false, rgb: { r: 0, g: 0, b: 0 } };
  await assert.rejects(client.writeLighting({ ...lighting, option: 16 }), /option must be 0-15/);
  await assert.rejects(client.writeLighting({ ...lighting, rgb: { r: 300, g: 0, b: 0 } }), /red must be 0-255/);
  await assert.rejects(client.writeLighting({ ...lighting, rgb: { r: 0, g: 0, b: 1.5 } }), /blue must be 0-255/);
  assert.equal(fake.sent.filter((frame, index) => index >= before && (frame[0] === 0x65 || frame[0] === 0x07)).length, 0);
});
