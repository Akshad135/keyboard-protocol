import assert from "node:assert/strict";
import test from "node:test";
import { AttackSharkR82HEKeyboardHidClient } from "./hid.ts";
import { createSupportedClient, deviceBrand } from "../registry.ts";
import { ATTACK_SHARK_HID_FILTERS, SUPPORTED_HID_FILTERS } from "../vendors.ts";

class FakeR82 {
  vendorId = 0x3151;
  productId = 0x502d;
  productName = "USB Keyboard";
  opened = false;
  collections = [{ usagePage: 0xffff, usage: 0x0002, inputReports: [], outputReports: [], featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }], children: [] }];
  sent: Uint8Array[] = [];
  deviceId = 2844;
  actuation = Array.from({ length: 128 }, () => 300);
  async open() { this.opened = true; }
  async close() { this.opened = false; }
  async sendFeatureReport(reportId: number, data: BufferSource) {
    assert.equal(reportId, 0);
    const frame = Uint8Array.from(data as Uint8Array);
    this.sent.push(frame);
    if (frame[0] === 0x65 && frame[1] === 0 && frame[2] === 1) {
      const page = frame[3] ?? 0;
      for (let index = 0; index < 28 && page * 28 + index < 128; index += 1) {
        this.actuation[page * 28 + index] = (frame[8 + index * 2] ?? 0) | ((frame[9 + index * 2] ?? 0) << 8);
      }
    }
  }
  async receiveFeatureReport() {
    const request = this.sent.at(-1);
    const reply = new Uint8Array(64);
    if (request?.[0] === 0xe5) {
      const first = (request[3] ?? 0) * 32;
      for (let index = 0; index < 32; index += 1) {
        const value = this.actuation[first + index] ?? 0;
        reply[index * 2] = value & 0xff;
        reply[index * 2 + 1] = value >>> 8;
      }
    } else {
      reply.set([0x8f, this.deviceId & 0xff, this.deviceId >> 8, 0, 0, 0, 0x07, 0x05]);
    }
    return new DataView(reply.buffer);
  }
  get hid(): HIDDevice { return this as unknown as HIDDevice; }
}

test("the exact R82 HE configuration interface is registered and named after identity confirmation", async () => {
  const fake = new FakeR82();
  assert.equal(AttackSharkR82HEKeyboardHidClient.isSupported(fake.hid), true);
  assert.deepEqual(ATTACK_SHARK_HID_FILTERS, [
    { vendorId: 0x3151, productId: 0x502d, usagePage: 0xffff, usage: 2 },
    { vendorId: 0x3151, productId: 0x4015, usagePage: 0xffff, usage: 2 },
  ]);
  assert.ok(SUPPORTED_HID_FILTERS.some((filter) => filter.vendorId === 0x3151 && filter.productId === 0x502d));
  const client = createSupportedClient(fake.hid);
  assert.ok(client instanceof AttackSharkR82HEKeyboardHidClient);
  assert.equal(deviceBrand(client), "Attack Shark");
  const status = await client.readStatus();
  assert.equal(status.name, "Attack Shark R82 HE");
  assert.equal(status.firmwareVersion, null);
  assert.equal(status.connectionType, "Wired");
  assert.equal(status.ui.settingsReady, true);
  assert.equal(fake.sent[0]?.[0], 0x8f);
});

test("the shared vendor ID or a mismatched internal model ID is not enough", async () => {
  const unrelated = new FakeR82();
  unrelated.productId = 0x5030;
  assert.equal(AttackSharkR82HEKeyboardHidClient.isSupported(unrelated.hid), false);
  unrelated.productId = 0x502d;
  unrelated.deviceId = 2268;
  const client = new AttackSharkR82HEKeyboardHidClient(unrelated.hid);
  await assert.rejects(client.readStatus(), /unexpected keyboard model/);
});

test("actuation columns read and write through 0xE5/0x65 with a final commit", async () => {
  const fake = new FakeR82();
  const client = new AttackSharkR82HEKeyboardHidClient(fake.hid);
  const values = await client.readActuationTravel();
  assert.equal(values.length, 128);
  assert.ok(values.every((value) => value === 300));

  await client.writeActuationTravel(Array.from({ length: 128 }, () => 280));
  const writes = fake.sent.filter((frame) => frame[0] === 0x65);
  assert.equal(writes.length, 5);
  assert.ok(writes.slice(0, 4).every((frame) => frame[4] === 0));
  assert.equal(writes[4]?.[3], 4);
  assert.equal(writes[4]?.[4], 1);
  assert.ok(fake.actuation.every((value) => value === 280));
});
