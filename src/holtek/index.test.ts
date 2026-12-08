import assert from "node:assert/strict";
import test from "node:test";
import {
  HOLTEK_CMD,
  holtekFactoryResetCommand,
  holtekReadFwCommand,
  holtekReadLedCommand,
  holtekReadProfileCommand,
  holtekSetLedCommand,
  holtekSetProfileCommand,
  parseHoltekFwResponse,
  parseHoltekLedResponse,
  parseHoltekProfileResponse,
} from "./index.ts";

test("Holtek command builders encode 8-byte feature payloads", () => {
  assert.deepEqual(
    [...holtekReadFwCommand()],
    [HOLTEK_CMD.GET_FW_VERSION, 0, 0, 0, 0, 0, 0x55, 0xaa],
  );
  assert.deepEqual(
    [...holtekReadProfileCommand()],
    [HOLTEK_CMD.GET_PROFILE, 0, 0, 0, 0, 0, 0x55, 0xaa],
  );
  assert.deepEqual(
    [...holtekSetProfileCommand(2)],
    [HOLTEK_CMD.SET_PROFILE, 2, 0, 0, 0, 0, 0x55, 0xaa],
  );
  assert.deepEqual(
    [...holtekReadLedCommand()],
    [HOLTEK_CMD.GET_LED, 0, 0, 0, 0, 0, 0x55, 0xaa],
  );
  assert.deepEqual(
    [...holtekSetLedCommand({ effect: 6, brightness: 24, speed: 5, direction: 0, color: 1, bl0: 0xc4, bl1: 0x3c })],
    [HOLTEK_CMD.SET_LED, 6, 24, 5, 0, 1, 0xc4, 0x3c],
  );
  assert.deepEqual(
    [...holtekFactoryResetCommand()],
    [HOLTEK_CMD.SET_RECOVERY, 0xff, 0x1f, 0, 0, 0x55, 0xaa, 0],
  );
});

test("Holtek parsers decode live hardware 8-byte and 9-byte feature responses", () => {
  const fw = parseHoltekFwResponse(Uint8Array.from([0x00, 0x80, 0x06, 0x05, 0x00, 0x53, 0x08, 0xaa, 0x00]));
  assert.equal(fw.version, "6.05");
  assert.equal(fw.layoutMode, 0);

  assert.equal(
    parseHoltekProfileResponse(Uint8Array.from([0xa1, 0x01, 0x00, 0x00, 0x00, 0x00, 0x55, 0xaa])),
    1,
  );

  const led = parseHoltekLedResponse(Uint8Array.from([0x00, 0x88, 0x06, 0x18, 0x05, 0x00, 0x01, 0xc4, 0x3c]));
  assert.deepEqual(led, {
    effect: 6,
    brightness: 24,
    speed: 5,
    direction: 0,
    color: 1,
    bl0: 0xc4,
    bl1: 0x3c,
  });
});

test("Holtek helpers clamp out-of-range inputs and reject malformed replies", () => {
  assert.deepEqual([...holtekSetProfileCommand(99)], [HOLTEK_CMD.SET_PROFILE, 3, 0, 0, 0, 0, 0x55, 0xaa]);
  assert.deepEqual(
    [...holtekSetLedCommand({ effect: 6, brightness: 99, speed: 0, direction: 5, color: -1, bl0: 0, bl1: 0 })],
    [HOLTEK_CMD.SET_LED, 6, 60, 1, 1, 0, 0, 0],
  );
  assert.throws(() => parseHoltekFwResponse(new Uint8Array(4)));
  assert.throws(() => parseHoltekProfileResponse(new Uint8Array(8)));
  assert.throws(() => parseHoltekLedResponse(new Uint8Array(8)));
});
