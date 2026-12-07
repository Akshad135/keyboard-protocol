import assert from "node:assert/strict";
import test from "node:test";

import {
  LOGITECH_KEYBOARD_PRODUCT_IDS,
  LOGITECH_KEYBOARD_PRODUCTS,
  LOGITECH_LONG_DATA_LENGTH,
  LOGITECH_LONG_REPORT_ID,
  LOGITECH_SHORT_DATA_LENGTH,
  LOGITECH_SHORT_REPORT_ID,
  LOGITECH_SOFTWARE_ID,
  decodeLogitechBattery,
  decodeLogitechBatteryStatus,
  decodeLogitechBatteryVoltage,
  decodeLogitechFnInversion,
  decodeLogitechPairingInfo,
  decodeLogitechConnectionNotification,
  decodeLogitechWirelessStatus,
  decodeLogitechDisableKeyMask,
  decodeLogitechGestureLayout,
  encodeLogitechDisableKeyMask,
  estimateLogitechBatteryPercent,
  decodeLogitechBrightness,
  decodeLogitechBrightnessInfo,
  decodeLogitechAnalogKeyTagRows,
  encodeLogitechAnalogKeyTagRows,
  encodeLogitechTagStartRead,
  encodeLogitechTagStartWrite,
  encodeLogitechTagWriteFragment,
  patchLogitechAnalogKeyTagRow,
  LOGITECH_ANALOG_ACTUATION_TAG_ID,
  LOGITECH_ANALOG_KEYS_TAG_ID,
  decodeLogitechDeviceInformation,
  decodeLogitechLegacyLightingInfo,
  decodeLogitechLegacyZoneInfo,
  decodeLogitechLegacyEffectInfo,
  decodeLogitechFeatureInfo,
  decodeLogitechFirmwareInfo,
  decodeLogitechReportRate,
  decodeLogitechReportRates,
  decodeLogitechResponse,
  encodeLogitechReportRate,
  encodeLogitechRequest,
} from "./index.ts";

const bytes = (values: readonly number[]): Uint8Array => Uint8Array.from(values);

test("short requests carry three parameters and the software id", () => {
  const { reportId, data } = encodeLogitechRequest(0xff, 0x00, 0, [0x10, 0x04, 0x00], false);
  assert.equal(reportId, LOGITECH_SHORT_REPORT_ID);
  assert.equal(data.length, LOGITECH_SHORT_DATA_LENGTH);
  assert.deepEqual([...data], [0xff, 0x00, LOGITECH_SOFTWARE_ID, 0x10, 0x04, 0x00]);
});

test("long requests carry sixteen parameters", () => {
  const params = Array.from({ length: 16 }, (_, index) => index);
  const { reportId, data } = encodeLogitechRequest(0xff, 0x05, 1, params, true);
  assert.equal(reportId, LOGITECH_LONG_REPORT_ID);
  assert.equal(data.length, LOGITECH_LONG_DATA_LENGTH);
  assert.deepEqual([...data], [0xff, 0x05, (1 << 4) | LOGITECH_SOFTWARE_ID, ...params]);
});

test("parameter counts above the report size are rejected", () => {
  assert.throws(() => encodeLogitechRequest(0xff, 0, 0, [0, 0, 0, 0], false), /at most 3/);
  assert.throws(() => encodeLogitechRequest(0xff, 0, 0, new Array(17).fill(0), true), /at most 16/);
});

test("responses decode normal and error frames and ignore unrelated report ids", () => {
  const normal = decodeLogitechResponse(LOGITECH_SHORT_REPORT_ID, bytes([0xff, 0x05, (1 << 4) | LOGITECH_SOFTWARE_ID, 1, 2, 3]));
  assert.equal(normal?.featureIndex, 0x05);
  assert.equal(normal?.functionId, 1);
  assert.equal(normal?.softwareId, LOGITECH_SOFTWARE_ID);

  const error = decodeLogitechResponse(LOGITECH_SHORT_REPORT_ID, bytes([0xff, 0xff, 0x05, (2 << 4) | LOGITECH_SOFTWARE_ID, 0x07, 0x00]));
  assert.equal(error?.errorCode, 0x07);
  assert.equal(error?.requestFeatureIndex, 0x05);
  assert.equal(error?.requestFunctionByte, (2 << 4) | LOGITECH_SOFTWARE_ID);

  assert.equal(decodeLogitechResponse(0x01, bytes([0, 0, 0, 0, 0, 0])), null);
});

test("root feature replies decode index, type and version", () => {
  assert.deepEqual(decodeLogitechFeatureInfo(bytes([0x05, 0x00, 0x04])), { index: 5, type: 0, version: 4 });
  assert.equal(decodeLogitechFeatureInfo(bytes([0x00, 0x00, 0x00])), null);
});

test("device information decodes unit id, transport, model ids, serial capability", () => {
  const info = decodeLogitechDeviceInformation(bytes([
    0x03, 0x01, 0x02, 0x03, 0x04, 0x00, 0x08, 0xc3, 0x52, 0x00, 0x00, 0x00, 0x00, 0x02, 0x01, 0x00,
  ]));
  assert.deepEqual(info, {
    entityCount: 3,
    unitId: "01020304",
    transport: ["USB"],
    modelIds: [0xc352],
    extendedModelId: 2,
    serialNumber: true,
  });
  assert.equal(decodeLogitechDeviceInformation(bytes([0x03])), null);
});

test("firmware BCD fields decode into version and build", () => {
  const info = decodeLogitechFirmwareInfo(bytes([0x00, 0x4b, 0x42, 0x44, 0x01, 0x23, 0x04, 0x56, 0x01, 0, 0, 0, 0, 0, 0, 0]));
  assert.deepEqual(info, { entityType: 0, prefix: "KBD", version: "1.23", build: 456, active: true });
  assert.deepEqual(
    decodeLogitechFirmwareInfo(bytes([0x00, 0x4b, 0x42, 0x44, 0x01, 0x23, 0x04, 0x56, 0x00])),
    { entityType: 0, prefix: "KBD", version: "1.23", build: 456, active: false },
  );
  assert.equal(decodeLogitechFirmwareInfo(bytes([0x00, 0x4b])), null);
});

test("battery decodes gauge percentage, level and status", () => {
  assert.deepEqual(decodeLogitechBattery(bytes([0x4e, 0x04, 0x01, 0x00]), true), {
    percent: 0x4e, level: "good", status: "charging",
  });
  assert.deepEqual(decodeLogitechBattery(bytes([0x4e, 0x04, 0x01, 0x00]), false), {
    percent: null, level: "good", status: "charging",
  });
  assert.deepEqual(decodeLogitechBattery(bytes([0x00, 0x00, 0x09]), true), {
    percent: 0, level: null, status: null,
  });
});

test("report-rate masks and discriminants decode in both directions", () => {
  assert.deepEqual(decodeLogitechReportRates(bytes([0x00, 0b01000111])), [125, 250, 500, 8000]);
  assert.equal(decodeLogitechReportRate(bytes([0x03])), 1000);
  assert.equal(decodeLogitechReportRate(bytes([0x07])), null);
  for (const hz of [125, 250, 500, 1000, 2000, 4000, 8000]) {
    assert.equal(decodeLogitechReportRate(bytes([encodeLogitechReportRate(hz) ?? 0xff])), hz);
  }
  assert.equal(encodeLogitechReportRate(300), null);
});

test("brightness info and value decode", () => {
  const info = decodeLogitechBrightnessInfo(bytes([0x03, 0xe8, 0x64, 0x04, 0x00, 0x00, 0x00]));
  assert.deepEqual(info, { min: 0, max: 1000, steps: 100, illumination: true });
  assert.equal(decodeLogitechBrightness(bytes([0x01, 0xf4])), 500);
  assert.equal(decodeLogitechBrightness(bytes([0x01])), null);
});

test("G HUB analog-key tag body stores an 8-bit control index and BE u16 value", () => {
  const encoded = encodeLogitechAnalogKeyTagRows([{ controlIndex: 0x1f, value: 0x1234 }, { controlIndex: 0x20, value: 0xabcd }]);
  assert.deepEqual([...encoded], [0x1f, 0x12, 0x34, 0x20, 0xab, 0xcd]);
  assert.deepEqual(decodeLogitechAnalogKeyTagRows(encoded), [{ controlIndex: 0x1f, value: 0x1234 }, { controlIndex: 0x20, value: 0xabcd }]);
  assert.equal(decodeLogitechAnalogKeyTagRows(bytes([0x1f, 0x12])), null);
  assert.throws(() => encodeLogitechAnalogKeyTagRows([{ controlIndex: 256, value: 1 }]), RangeError);
});

test("G HUB modular profile tag requests use BE IDs, sizes and 15-byte fragments", () => {
  assert.equal(LOGITECH_ANALOG_KEYS_TAG_ID, 0x1b08);
  assert.deepEqual([...encodeLogitechTagStartRead(0, LOGITECH_ANALOG_ACTUATION_TAG_ID, [7])], [0, 1, 0x23, 7]);
  assert.deepEqual([...encodeLogitechTagStartWrite(LOGITECH_ANALOG_ACTUATION_TAG_ID, 0x1234, [2])], [1, 0x23, 0x12, 0x34, 2]);
  assert.deepEqual([...encodeLogitechTagWriteFragment(3, bytes([1, 2]))], [3, 1, 2, ...new Array(13).fill(0)]);
  assert.throws(() => encodeLogitechTagWriteFragment(0, bytes(new Array(16).fill(1))), RangeError);
});

test("raw Logitech per-key actuation edits retain other tag rows", () => {
  const original = bytes([0x1f, 0, 10, 0x20, 0, 20]);
  assert.deepEqual([...patchLogitechAnalogKeyTagRow(original, 0x1f, 30)], [0x1f, 0, 30, 0x20, 0, 20]);
  assert.deepEqual([...patchLogitechAnalogKeyTagRow(original, 0x21, 40)], [0x1f, 0, 10, 0x20, 0, 20, 0x21, 0, 40]);
  assert.throws(() => patchLogitechAnalogKeyTagRow(bytes([1, 0, 1, 1, 0, 2]), 1, 3), /Duplicate/);
});

test("0x8070 info, zone and zone-local effect replies decode capabilities and BE fields", () => {
  assert.deepEqual(decodeLogitechLegacyLightingInfo(bytes([2, 0, 0, 0, 1])), { zoneCount: 2, canReadEffect: true });
  assert.deepEqual(decodeLogitechLegacyLightingInfo(bytes([1, 0, 0, 0, 0])), { zoneCount: 1, canReadEffect: false });
  assert.deepEqual(decodeLogitechLegacyZoneInfo(bytes([1, 0x12, 0x34, 3, 0]), 1), { location: 0x1234, effectCount: 3 });
  assert.deepEqual(decodeLogitechLegacyEffectInfo(bytes([1, 2, 0, 1, 0, 0, 0x13, 0x88]), 1, 2), { index: 2, id: 1, period: 5000 });
  assert.equal(decodeLogitechLegacyLightingInfo(bytes([1, 0, 0, 0])), null);
  assert.equal(decodeLogitechLegacyZoneInfo(bytes([0, 0, 1, 2, 0]), 1), null);
  assert.equal(decodeLogitechLegacyEffectInfo(bytes([1, 1, 0, 1, 0, 0, 0x13, 0x88]), 1, 2), null);
});

test("0x1001 voltage maps onto the Logitech percentage curve", () => {
  assert.equal(estimateLogitechBatteryPercent(4200), 100);
  assert.equal(estimateLogitechBatteryPercent(3500), 0);
  assert.equal(estimateLogitechBatteryPercent(3989), 80);
  assert.equal(estimateLogitechBatteryPercent(3600), 3);
  const charging = decodeLogitechBatteryVoltage(Uint8Array.from([0x10, 0x15, 0x80]));
  assert.equal(charging?.voltageMv, 4117);
  assert.equal(charging?.percent, 94);
  assert.equal(charging?.level, "full");
  assert.equal(charging?.status, "charging");
  const discharging = decodeLogitechBatteryVoltage(Uint8Array.from([0x0e, 0x4a, 0x00]));
  assert.equal(discharging?.status, "discharging");
  assert.equal(discharging?.percent, 7);
  assert.equal(decodeLogitechBatteryVoltage(Uint8Array.from([0x00, 0x00, 0x00])), null);
  // Charge status occupies bits 0-2: 1 is full, 3 is undefined.
  assert.equal(decodeLogitechBatteryVoltage(Uint8Array.from([0x0e, 0xe3, 0x81]))?.status, "full");
  assert.equal(decodeLogitechBatteryVoltage(Uint8Array.from([0x0e, 0xe3, 0x83]))?.status, null);
  // Bit 5 is the firmware's critical marker and wins over the voltage estimate.
  const critical = decodeLogitechBatteryVoltage(Uint8Array.from([0x0e, 0xe3, 0x20]));
  assert.equal(critical?.level, "critical");
  assert.equal(critical?.percent, 50);
});

test("the keyboard catalog carries no duplicate product ids and marks nothing verified", () => {
  assert.equal(new Set(LOGITECH_KEYBOARD_PRODUCT_IDS).size, LOGITECH_KEYBOARD_PRODUCT_IDS.length);
  for (const product of LOGITECH_KEYBOARD_PRODUCTS.values()) {
    assert.equal(product.verified, false);
    assert.ok(product.name.length > 0);
  }
});

// Replies captured from a K400 Plus (wpid 0x404D) on a C52B Unifying receiver,
// read with a read-only hidapi probe; parameters start after `[devIx, feat, fn]`.
const K400_PLUS = {
  pairingSlot1: [0x20, 0x07, 0x08, 0x40, 0x4d, 0x04, 0x02, 0x01, 0x47, 0x00, 0x00, 0x00],
  batteryStatus: [0x5a, 0x32, 0x00, 0x00, 0x00, 0x00],
  newFnInversion: [0x01, 0x01, 0x00, 0x00, 0x00, 0x00],
  disableKeysCapabilities: 0x1d,
};

test("captured K400 Plus replies decode to its real state", () => {
  assert.deepEqual(decodeLogitechPairingInfo(bytes(K400_PLUS.pairingSlot1), 1), { wirelessProductId: 0x404d, kind: 1 });
  assert.deepEqual(decodeLogitechBatteryStatus(bytes(K400_PLUS.batteryStatus)), { percent: 90, level: "full", status: "discharging" });
  assert.equal(decodeLogitechFnInversion(bytes(K400_PLUS.newFnInversion)), true);
  // Caps Lock, Scroll Lock, Insert and Win; this board cannot disable Num Lock.
  assert.deepEqual(decodeLogitechDisableKeyMask(K400_PLUS.disableKeysCapabilities), ["capsLock", "scrollLock", "insert", "windows"]);
});

test("0x1000 batteryStatus decodes a percentage and a charging status", () => {
  assert.deepEqual(decodeLogitechBatteryStatus(bytes([70, 50, 0])), { percent: 70, level: "good", status: "discharging" });
  assert.deepEqual(decodeLogitechBatteryStatus(bytes([95, 90, 1])), { percent: 95, level: "full", status: "charging" });
  // A zero level means the firmware does not report a percentage.
  assert.deepEqual(decodeLogitechBatteryStatus(bytes([0, 0, 0])), { percent: null, level: null, status: "discharging" });
  assert.equal(decodeLogitechBatteryStatus(bytes([70, 50])), null);
});

test("0x40A0 Fn inversion reads bit 0 of the first byte", () => {
  assert.equal(decodeLogitechFnInversion(bytes([0x01, 0, 0])), true);
  assert.equal(decodeLogitechFnInversion(bytes([0x00, 0x01, 0])), false);
  assert.equal(decodeLogitechFnInversion(bytes([])), null);
});

test("Unifying pairing information yields the slot's wpid and kind", () => {
  const reply = bytes([0x21, 0x11, 0x08, 0x40, 0x4d, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(decodeLogitechPairingInfo(reply, 2), { wirelessProductId: 0x404d, kind: 1 });
  // A reply for another slot, an empty slot or a short frame is ignored.
  assert.equal(decodeLogitechPairingInfo(reply, 1), null);
  assert.equal(decodeLogitechPairingInfo(bytes([0x20, 0, 0, 0, 0, 0, 0, 0]), 1), null);
  assert.equal(decodeLogitechPairingInfo(bytes([0x20, 0, 0]), 1), null);
});

test("the K400 family is catalogued by its Unifying wpids", () => {
  assert.equal(LOGITECH_KEYBOARD_PRODUCTS.get(0x400e)?.name, "K400");
  assert.equal(LOGITECH_KEYBOARD_PRODUCTS.get(0x4024)?.name, "K400");
  assert.equal(LOGITECH_KEYBOARD_PRODUCTS.get(0x404d)?.name, "K400 Plus");
  assert.equal(LOGITECH_KEYBOARD_PRODUCTS.get(0x404d)?.verified, false);
});

test("0x4521 masks round-trip through key names", () => {
  assert.deepEqual(decodeLogitechDisableKeyMask(0x1d), ["capsLock", "scrollLock", "insert", "windows"]);
  assert.equal(encodeLogitechDisableKeyMask(["capsLock", "windows"]), 0x11);
  assert.deepEqual(decodeLogitechDisableKeyMask(0xe0), []);
});

test("0x6501 layout assigns enable and parameter indexes in field order", () => {
  const layout = decodeLogitechGestureLayout([
    [0x42, 3], [0x22, 4], [0x80, 20], [0xa3, 1], [0x85, 45], [0x82, 44], [0x91, 34], [0x01, 0], [0xa3, 2],
  ]);
  assert.deepEqual(layout.params, [{ id: 4, size: 2, index: 0 }]);
  assert.deepEqual(layout.gestures.map(gesture => [gesture.id, gesture.enableIndex]), [[20, null], [1, 0], [45, 1], [44, null], [34, 2]]);
  assert.equal(layout.gestures.find(gesture => gesture.id === 34)?.persistent, true);
});

test("captured K400 Plus power-cycle notifications decode", () => {
  assert.deepEqual(decodeLogitechConnectionNotification(Uint8Array.of(0x01, 0x41, 0x04, 0x61, 0x4d, 0x40)),
    { deviceIndex: 1, linkEstablished: false, wirelessProductId: 0x404d });
  assert.deepEqual(decodeLogitechConnectionNotification(Uint8Array.of(0x01, 0x41, 0x04, 0xa1, 0x4d, 0x40)),
    { deviceIndex: 1, linkEstablished: true, wirelessProductId: 0x404d });
  assert.equal(decodeLogitechConnectionNotification(Uint8Array.of(0xff, 0x41, 0x04, 0xa1, 0x4d, 0x40)), null);
  assert.equal(decodeLogitechConnectionNotification(Uint8Array.of(0x01, 0x40, 0x04, 0xa1, 0x4d, 0x40)), null);
  // 0x1D4B params after `11 01 04 00`: reconnection, reconfigure, power switch.
  assert.deepEqual(decodeLogitechWirelessStatus(Uint8Array.of(0x01, 0x01, 0x01)), { status: 1, request: 1, reason: 1 });
  assert.equal(decodeLogitechWirelessStatus(Uint8Array.of(0x01)), null);
});
