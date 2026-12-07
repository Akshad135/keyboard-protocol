import assert from "node:assert/strict";
import test from "node:test";
import {
  AULA_COMMAND,
  AULA_HERO_68_XS_KEYS,
  AULA_HERO_68_XS_MODEL_ID,
  AULA_INFO_PARAM,
  AULA_PARAM,
  aulaCodeToPollingRate,
  aulaLayerSystem,
  aulaPollingRateToCode,
  decodeAulaAdvancedKey,
  decodeAulaAdvancedKeyCaps,
  decodeAulaBattery,
  decodeAulaDeadzoneRecords,
  decodeAulaFirmwareVersion,
  decodeAulaKeyRgbRecords,
  decodeAulaKeymapRecords,
  decodeAulaLighting,
  decodeAulaMacroCapacity,
  decodeAulaMacroTable,
  decodeAulaModelId,
  decodeAulaRapidTriggerRecords,
  decodeAulaReport09,
  decodeAulaTravelRecords,
  decodeAulaV3Event,
  decodeAulaV3Reply,
  encodeAulaAck,
  encodeAulaAdvancedKey,
  encodeAulaDeadzoneRecords,
  encodeAulaKeyRgbRecords,
  encodeAulaKeymapRecords,
  encodeAulaLighting,
  encodeAulaMacroKeycode,
  encodeAulaMacroTable,
  encodeAulaRapidTriggerRecords,
  encodeAulaTravelRecords,
  encodeAulaV3Request,
  fragmentAulaPacket,
} from "./index.ts";

function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(hex.trim().split(/\s+/).map((byte) => Number.parseInt(byte, 16)));
}

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0").toUpperCase()).join(" ");
}

test("AULA Report 0x09 fragmentation and ACK match captured hardware frames", () => {
  const txPacket = encodeAulaV3Request({
    cmd: AULA_COMMAND.readInfo,
    param: AULA_INFO_PARAM.modelId,
    data: [0, 0, 0, 0, 0, 0],
  });
  const { fragments, nextSeq } = fragmentAulaPacket(txPacket, 1);
  assert.equal(fragments.length, 5);
  assert.equal(nextSeq, 6);

  // §2.1 captured TX fragment 1/5 (without leading 0x09 report ID) and ACK
  assert.equal(
    toHex(fragments[0]!.frame),
    "66 05 01 8E 09 82 01 00 01 00 06 00 00 00 00 00 00 00 8D",
  );
  assert.equal(
    toHex(encodeAulaAck(1, 5, 1)),
    "66 05 01 80 EC 00 00 00 00 00 00 00 00 00 00 00 00 00 00",
  );

  // Decode with and without leading report ID 0x09
  const decodedTx = decodeAulaReport09(fromHex("09 66 05 01 8e 09 82 01 00 01 00 06 00 00 00 00 00 00 00 8d"));
  assert.equal(decodedTx?.kind, "data");
  if (decodedTx?.kind === "data") {
    assert.equal(decodedTx.seq, 1);
    assert.equal(decodedTx.total, 5);
    assert.equal(decodedTx.index, 1);
    assert.equal(decodedTx.data.length, 14);
  }
  const decodedAck = decodeAulaReport09(fromHex("09 66 05 01 80 ec 00 00 00 00 00 00 00 00 00 00 00 00 00 00"));
  assert.deepEqual(decodedAck, { kind: "ack", seq: 1, total: 5, index: 1 });

  // §2.2 receiver link events
  assert.deepEqual(
    decodeAulaReport09(fromHex("09 0A 01 00 04 02 00 00 00 00 00 00 00 00 00 00 00 00 00 1A")),
    { kind: "receiver-link", connected: false },
  );
  assert.deepEqual(
    decodeAulaReport09(fromHex("09 0A 01 00 04 02 01 00 00 00 00 00 00 00 00 00 00 00 00 1B")),
    { kind: "receiver-link", connected: true },
  );

  // Bad checksum is rejected
  const bad = fromHex("09 66 05 01 80 ed 00 00 00 00 00 00 00 00 00 00 00 00 00 00");
  assert.equal(decodeAulaReport09(bad), null);
});

test("AULA V3 business packets match Appendix B captures byte-for-byte", () => {
  // 82 01: Model ID
  const tx8201 = encodeAulaV3Request({ cmd: 0x82, param: 0x01, data: [0, 0, 0, 0, 0, 0] });
  assert.equal(
    toHex(tx8201),
    "09 82 01 00 01 00 06 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 6C",
  );
  const rx8201 = decodeAulaV3Reply(fromHex(
    "82 01 00 01 00 06 12 00 00 00 00 10 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 4A",
  ));
  assert.ok(rx8201);
  const model = decodeAulaModelId(rx8201.payload);
  assert.equal(model.id, AULA_HERO_68_XS_MODEL_ID);
  assert.equal(model.hex, "120000000010");

  // 82 02: Firmware version
  const tx8202 = encodeAulaV3Request({ cmd: 0x82, param: 0x02, data: [0, 0] });
  assert.equal(tx8202[63], 0x6f);
  const rx8202 = decodeAulaV3Reply(fromHex(
    "82 02 00 01 00 02 17 01 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 57",
  ));
  assert.ok(rx8202);
  assert.deepEqual(decodeAulaFirmwareVersion(rx8202.payload), { raw: 0x0117, label: "V1.170" });

  // 84 01 & 84 06: Main & side lighting
  assert.equal(encodeAulaV3Request({ cmd: 0x84, param: AULA_PARAM.mainLighting })[63], 0x70);
  const rx8401 = decodeAulaV3Reply(fromHex(
    "84 01 00 01 00 07 09 07 FF 00 00 0C 01 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 4D",
  ));
  assert.ok(rx8401);
  assert.deepEqual(decodeAulaLighting(rx8401.payload), {
    mode: 9,
    colorful: true,
    r: 255,
    g: 0,
    b: 0,
    brightness: 12,
    speed: 1,
  });

  assert.equal(encodeAulaV3Request({ cmd: 0x84, param: AULA_PARAM.sideLighting })[63], 0x6b);
  const rx8406 = decodeAulaV3Reply(fromHex(
    "84 06 00 01 00 07 01 07 00 00 00 02 01 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 59",
  ));
  assert.ok(rx8406);
  assert.deepEqual(decodeAulaLighting(rx8406.payload), {
    mode: 1,
    colorful: true,
    r: 0,
    g: 0,
    b: 0,
    brightness: 2,
    speed: 1,
  });

  // 83 00: Esc keymap read
  const tx8300 = encodeAulaV3Request({ cmd: 0x83, param: 0x00, data: [0x00, 0x01] });
  assert.equal(tx8300[63], 0x6f);
  const rx8300 = decodeAulaV3Reply(fromHex(
    "83 00 00 01 00 06 00 01 00 00 00 29 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 42",
  ));
  assert.ok(rx8300);
  assert.deepEqual(decodeAulaKeymapRecords(rx8300.payload), [{ keyId: 0x0001, keycode: 0x00000029 }]);

  // 99 00: Esc RT read
  const tx9900 = encodeAulaV3Request({ cmd: 0x99, param: 0x00, data: [0x00, 0x01] });
  assert.equal(tx9900[63], 0x59);
  const rx9900 = decodeAulaV3Reply(fromHex(
    "99 00 00 01 00 08 00 01 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 53",
  ));
  assert.ok(rx9900);
  assert.deepEqual(decodeAulaRapidTriggerRecords(rx9900.payload), [{
    keyId: 0x0001,
    enabled: false,
    pressUm: 0,
    releaseUm: 0,
  }]);

  // FE 05: Unsolicited battery event
  const rxFe05 = decodeAulaV3Reply(fromHex(
    "FE 05 2B 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 C8",
  ));
  assert.ok(rxFe05);
  assert.deepEqual(decodeAulaV3Event(rxFe05), {
    kind: "battery",
    percent: 43,
    charging: false,
    full: false,
    statusByte: 0,
  });
});

test("AULA codecs round-trip capabilities, magnetic trigger settings, advanced keys and macros", () => {
  assert.equal(AULA_HERO_68_XS_KEYS.length, 68);
  assert.equal(aulaLayerSystem(1, 1), 0x05);
  assert.equal(aulaPollingRateToCode(8000), 0x04);
  assert.equal(aulaCodeToPollingRate(0x04), 8000);
  assert.throws(() => aulaPollingRateToCode(3000), RangeError);

  assert.equal(decodeAulaMacroCapacity(Uint8Array.from([0x00, 0x00, 0x10, 0x00])), 4096);
  assert.deepEqual(decodeAulaBattery(Uint8Array.from([0x2b, 0x00])), {
    percent: 43,
    charging: false,
    full: false,
    statusByte: 0,
  });
  const advCaps = decodeAulaAdvancedKeyCaps(Uint8Array.from([0x01, 0x7f]));
  assert.equal(advCaps.tgl && advCaps.mt && advCaps.dks && advCaps.socd && advCaps.mpt && advCaps.end && advCaps.rs, true);

  // Lighting range validation
  assert.deepEqual(
    encodeAulaLighting("main", { mode: 17, colorful: true, r: 255, g: 0, b: 0, brightness: 12, speed: 2 }),
    [17, 7, 255, 0, 0, 12, 2],
  );
  assert.throws(() => encodeAulaLighting("side", { mode: 1, colorful: true, r: 0, g: 0, b: 0, brightness: 5, speed: 1 }), RangeError);

  // Travel, deadzone, RT, keymap, RGB round-trips
  const travelBytes = encodeAulaTravelRecords([{ keyId: 0x0001, travelUm: 200 }])[0]!;
  assert.deepEqual(travelBytes, [0x00, 0x01, 0x00, 0xc8, 0x00]);
  assert.deepEqual(decodeAulaTravelRecords(Uint8Array.from(travelBytes)), [{ keyId: 0x0001, travelUm: 200 }]);

  const dzBytes = encodeAulaDeadzoneRecords([{ keyId: 0x0001, topUm: 26, bottomUm: 25, enabled: false }])[0]!;
  assert.deepEqual(dzBytes, [0x00, 0x01, 0x00, 0x1a, 0x00, 0x19, 0x00, 0x00]);
  assert.deepEqual(decodeAulaDeadzoneRecords(Uint8Array.from(dzBytes)), [
    { keyId: 0x0001, topUm: 26, bottomUm: 25, enabled: false },
  ]);

  const rtBytes = encodeAulaRapidTriggerRecords([{ keyId: 0x0067, enabled: true, pressUm: 100, releaseUm: 100 }])[0]!;
  assert.deepEqual(decodeAulaRapidTriggerRecords(Uint8Array.from(rtBytes)), [
    { keyId: 0x0067, enabled: true, pressUm: 100, releaseUm: 100 },
  ]);

  const kmBytes = encodeAulaKeymapRecords([{ keyId: 0x0067, keycode: 0x0000004b }])[0]!;
  assert.deepEqual(decodeAulaKeymapRecords(Uint8Array.from(kmBytes)), [{ keyId: 0x0067, keycode: 0x0000004b }]);

  const rgbBytes = encodeAulaKeyRgbRecords([{ keyId: 0x0067, r: 1, g: 0, b: 0 }])[0]!;
  assert.deepEqual(decodeAulaKeyRgbRecords(Uint8Array.from(rgbBytes)), [{ keyId: 0x0067, r: 1, g: 0, b: 0 }]);

  // Advanced keys round-trip
  const socd = encodeAulaAdvancedKey({ type: "socd", keyIds: [0x002b, 0x002d], responseMode: 1 });
  assert.deepEqual(decodeAulaAdvancedKey(socd.aux, Uint8Array.from(socd.data)), {
    type: "socd",
    keyIds: [0x002b, 0x002d],
    responseMode: 1,
  });

  // Action macro table round-trip and erased table
  assert.deepEqual(decodeAulaMacroTable(Uint8Array.from([0xff, 0xff])), []);
  const macroBytes = encodeAulaMacroTable([{
    name: "test",
    actions: [
      { release: false, kind: 0, delayMs: 25, code: 0x04 },
      { release: true, kind: 0, delayMs: 0, code: 0x04 },
    ],
  }]);
  assert.deepEqual(decodeAulaMacroTable(macroBytes), [{
    name: "test",
    actions: [
      { release: false, kind: 0, delayMs: 25, code: 0x04 },
      { release: true, kind: 0, delayMs: 0, code: 0x04 },
    ],
  }]);
  assert.equal(encodeAulaMacroKeycode(0, 1, 2), 0x03010200);
});
