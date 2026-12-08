import assert from "node:assert/strict";
import test from "node:test";
import { HOLTEK_CMD } from "../../holtek/index.js";
import { HoltekKeyboardHidClient } from "./hid.ts";

function fakeHidDevice(overrides: Partial<HIDDevice> = {}): HIDDevice & {
  sent: Array<{ reportId: number; data: number[] }>;
  replyQueue: Uint8Array[];
} {
  const sent: Array<{ reportId: number; data: number[] }> = [];
  const replyQueue: Uint8Array[] = [];
  let opened = false;
  return {
    sent,
    replyQueue,
    vendorId: 0x04d9,
    productId: 0xa1ce,
    productName: "HT ARTEMIS KEYBOARD",
    get opened() { return opened; },
    collections: [{
      usagePage: 0xff01,
      usage: 0x0001,
      type: 1,
      children: [],
      inputReports: [],
      outputReports: [],
      featureReports: [],
    }],
    async open() { opened = true; },
    async close() { opened = false; },
    async forget() {},
    async sendReport() {},
    async sendFeatureReport(reportId: number, data: BufferSource) {
      const view = data instanceof ArrayBuffer
        ? new Uint8Array(data)
        : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      sent.push({ reportId, data: [...view] });
    },
    async receiveFeatureReport() {
      const next = replyQueue.shift() ?? new Uint8Array(8);
      return new DataView(next.buffer, next.byteOffset, next.byteLength);
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
    ...overrides,
  } as unknown as HIDDevice & {
    sent: Array<{ reportId: number; data: number[] }>;
    replyQueue: Uint8Array[];
  };
}

test("HoltekKeyboardHidClient matches only supported descriptor", () => {
  assert.equal(HoltekKeyboardHidClient.isSupported(fakeHidDevice()), true);
  assert.equal(HoltekKeyboardHidClient.isSupported(fakeHidDevice({ vendorId: 0x1234 })), false);
  assert.equal(HoltekKeyboardHidClient.isSupported(fakeHidDevice({ collections: [] })), false);
});

test("HoltekKeyboardHidClient reads status, retries mismatched echo, and writes LED/profile/reset", async () => {
  const device = fakeHidDevice();
  device.replyQueue.push(
    Uint8Array.from([0x00, 0x00, 0, 0, 0, 0, 0, 0]),
    Uint8Array.from([0x00, HOLTEK_CMD.GET_FW_VERSION, 0x06, 0x05, 0x00, 0x53, 0x08, 0xaa, 0x00]),
    Uint8Array.from([HOLTEK_CMD.GET_PROFILE, 0x02, 0, 0, 0, 0, 0x55, 0xaa]),
    Uint8Array.from([HOLTEK_CMD.GET_LED, 0x06, 0x18, 0x05, 0x00, 0x01, 0xc4, 0x3c]),
  );
  const client = new HoltekKeyboardHidClient(device, async () => {});
  const status = await client.readStatus();
  assert.equal(status.brand, "Cosmic Byte");
  assert.equal(status.firmwareVersion, "6.05");
  assert.equal(status.activeProfile, 2);
  assert.equal(status.holtek?.led.brightness, 24);
  assert.equal(device.sent.length, 4);

  await client.setProfile(1);
  assert.deepEqual(device.sent.at(-1)?.data, [HOLTEK_CMD.SET_PROFILE, 1, 0, 0, 0, 0, 0x55, 0xaa]);

  await client.setLed({ effect: 1, brightness: 40, speed: 4, direction: 1, color: 7, bl0: 0xc4, bl1: 0x3c });
  assert.deepEqual(device.sent.at(-1)?.data, [HOLTEK_CMD.SET_LED, 1, 40, 4, 1, 7, 0xc4, 0x3c]);

  await client.factoryReset();
  assert.deepEqual(device.sent.at(-1)?.data, [HOLTEK_CMD.SET_RECOVERY, 0xff, 0x1f, 0, 0, 0x55, 0xaa, 0]);
});
