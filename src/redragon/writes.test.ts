import assert from "node:assert/strict";
import test from "node:test";
import {
  encodeM484Request as frame, M484Session, m484LightingEffectControls, m484WritableLighting, M484_MODELS, createM484SettingsBackup, type M484ReportTransport,
} from "./index.ts";
import { encodeM484KeyWrite, encodeM484LightingWrite, patchM484LightingRegister } from "./writes.ts";

const original = { mode: 0x0d, actuationSteps: 5, secondaryActuationSteps: 5, rapidPressSteps: 1, rapidReleaseSteps: 2 };
const lightRegister = [2, 0, 3, 255, 0, 0, 0, 0, 0, 5, 1, 0];

test("captured D write selects exactly row 3, column 4 and preserves the split threshold words", () => {
  const request = frame(encodeM484KeyWrite(70, { mode: 0x0d, actuationSteps: 1, secondaryActuationSteps: 1, rapidPressSteps: 1, rapidReleaseSteps: 3 }));
  assert.deepEqual(request, frame([0x21, 0, 0, 0, 0x18, 0x0d, 0, 0, 0, 0, 8, ...Array(17).fill(0), 1, 1, 1, 3]));
  const high = encodeM484KeyWrite(46, { ...original, actuationSteps: 0x105, secondaryActuationSteps: 0x206 });
  assert.deepEqual(high.slice(28, 36), [5, 6, 1, 2, 1, 2, 0, 0]);
  assert.throws(() => encodeM484KeyWrite(46, { ...original, mode: 3 }));
  assert.deepEqual(encodeM484LightingWrite(lightRegister), [7, 0, 0, 0, 14, ...lightRegister, 0, 0]);
  assert.throws(() => encodeM484LightingWrite([...lightRegister, 4]));
});

class Transport implements M484ReportTransport {
  private listener?: (reportId: number, payload: Uint8Array) => void;
  key = { ...original };
  anotherKey = { ...original, rapidPressSteps: 3, rapidReleaseSteps: 4 };
  pollingRate = 8;
  pollingWrites = 0;
  lighting = lightRegister.slice();
  corruptEffect?: number;
  keyWrites: Uint8Array[] = [];
  lightingWrites: Uint8Array[] = [];
  ignoreChange = false;
  ignoreKey?: number;
  // Inject faults after a physical write, before its readback.
  afterKeyWrite?: (transport: Transport, index: number) => void;
  afterLightingWrite?: (transport: Transport) => void;
  afterPollingWrite?: (transport: Transport) => void;
  antiShake = 3;
  dropKeyAckAt = -1;
  firmware = "V1_13_00";
  build = "Aug 19 2024,13:42:28";

  onInputReport(listener: (reportId: number, payload: Uint8Array) => void) {
    this.listener = listener;
    return () => { this.listener = undefined; };
  }

  async sendReport(id: number, request: Uint8Array) {
    const reply = (bytes: number[]) => this.listener?.(id, frame(bytes));
    const opcode = request[0];
    const sub = request[5];
    if (opcode === 13) {
      reply([13, 0, 0, 0, 50, ...Buffer.from(`M484,22,KB,FR,7272USZAXNHJHERGB,${this.firmware}`)]);
      reply([13, 0, 0, 1, 50, ...Buffer.from(this.build)]);
    } else if (opcode === 1) {
      reply([1, 0, 0, 0, 6, 0, 2, 1, 0, 100]);
    } else if (opcode === 0x0e) {
      reply([0x0e, 0, 0, 0, 22, 1]);
    } else if (opcode === 2) {
      reply([2, 0, 0, 0, 4, 0xa5, 0x5a, 4, 4]);
    } else if (opcode === 0x21 && sub === 0x0a && request[6] === 0) {
      reply([0x21, 0, 0, 0, 2, 0x0a, this.antiShake]);
    } else if (opcode === 0x21 && sub === 4) {
      reply([0x21, 0, 0, 0, 2, 4, 40]);
    } else if (opcode === 0x21 && sub === 5) {
      const index = request[6]! * 22 + request[7]!;
      const { mode, actuationSteps, secondaryActuationSteps, rapidPressSteps, rapidReleaseSteps } =
        index === 2 ? this.anotherKey : index === 3 ? this.key : original;
      reply([0x21, 0, 0, 0, 4, 5, mode, actuationSteps, secondaryActuationSteps, rapidPressSteps, rapidReleaseSteps]);
    } else if (opcode === 0x21 && sub === 9) {
      if (request[4] === 1) reply([0x21, 0, 0, 0, 2, 9, this.pollingRate]);
      else {
        this.pollingWrites++;
        assert.deepEqual([...request.slice(0, 7)], [0x21, 0, 0, 0, 0, 9, 1]);
        if (!this.ignoreChange) this.pollingRate = request[7]!;
        this.afterPollingWrite?.(this);
      }
    } else if (opcode === 0x21) {
      this.keyWrites.push(request);
      const at = request[8] === 1 ? 2 : 3;
      assert.deepEqual([...request.slice(6, 28)], Array.from({ length: 22 }, (_, col) => col === at ? 1 : 0));
      const [actuationSteps, secondaryActuationSteps, rapidPressSteps, rapidReleaseSteps] = request.slice(28, 32);
      if (!this.ignoreChange && this.ignoreKey !== at) {
        this[at === 2 ? "anotherKey" : "key"] = {
          mode: sub!, actuationSteps: actuationSteps!, secondaryActuationSteps: secondaryActuationSteps!,
          rapidPressSteps: rapidPressSteps!, rapidReleaseSteps: rapidReleaseSteps!,
        };
      }
      this.afterKeyWrite?.(this, at);
      reply([0x21, 0, 0, 0, 3, 1, 3, 2, 24]);
      if (this.keyWrites.length === this.dropKeyAckAt) return;
      reply([0x21, 0, 0, 0, 1, 0]);
    } else if (opcode === 0x0a) {
      reply([0x0a, 0, 0, 0, 18, 2, 1, 3, 9, 4, 0, 14, 15, 6, 7, 11, 12, 16, 8, 0xa5, 0x5a, 4, 4]);
    } else if (opcode === 7 && request[1] === 1) {
      reply([7, 0, 0, 0, 12, ...this.lighting]);
    } else if (opcode === 7) {
      this.lightingWrites.push(request);
      if (!this.ignoreChange) {
        this.lighting = [...request.slice(5, 17)];
        const [effect] = this.lighting;
        if (effect === 0) this.lighting[10] = 0;
        if ((effect === 4 || effect === 15) && this.lighting[9]! < 2) this.lighting[9]! += 6;
        if (effect === 7 && this.lighting[9] === 0) this.lighting[9] = 4;
        if (effect === 12 && this.lighting[9] === 0) {
          this.lighting[2] = 2;
          this.lighting[9] = 2;
        }
        if (effect === this.corruptEffect) this.lighting[3] ^= 0xff;
      }
      this.afterLightingWrite?.(this);
    } else {
      assert.fail(`unexpected opcode ${opcode}`);
    }
  }
}

test("key updates target one slot and read-modify-write independent thresholds", async () => {
  const transport = new Transport();
  const session = new M484Session(transport);
  assert.deepEqual(await session.updateKeySettings(3, { actuationSteps: 6 }), { ...original, actuationSteps: 6, secondaryActuationSteps: 6 });
  const results = await Promise.all([
    session.updateKeySettings(3, { rapidPressSteps: 2 }),
    session.updateKeySettings(3, { rapidReleaseSteps: 3 }),
  ]);
  assert.equal(results[1]?.rapidPressSteps, 2);
  assert.equal(results[1]?.rapidReleaseSteps, 3);
  assert.equal((await session.updateKeySettings(3, { rapidTrigger: false })).mode, 0);
  assert.deepEqual(await session.updateKeySettings(3, { actuationSteps: 5, rapidTrigger: true, rapidPressSteps: 1, rapidReleaseSteps: 2 }), original);
  assert.equal(transport.keyWrites.length, 5);
  await assert.rejects(session.updateKeySettings(15, { actuationSteps: 6 }), /choose positions/i);
  await assert.rejects(session.updateKeySettings(3, { rapidReleaseSteps: 50 }), /outside/);
  await assert.rejects(session.updateKeySettings(3, { rapidTrigger: false, rapidReleaseSteps: 2 }), /enable rapid trigger/i);
  transport.key.mode = 0x0b;
  await assert.rejects(session.updateKeySettings(3, { actuationSteps: 6 }), /read-only/);
  transport.key.mode = 0x0d;
  transport.key.secondaryActuationSteps = 7;
  await assert.rejects(session.updateKeySettings(3, { actuationSteps: 6 }), /distinct actuation/);
  assert.equal(transport.keyWrites.length, 5);
});

test("linked rapid trigger uses the saved press sensitivity for both directions and preserves the other key", async () => {
  const transport = new Transport();
  const session = new M484Session(transport);
  const other = { ...transport.anotherKey };
  const linked = { ...original, mode: 0x0c, rapidReleaseSteps: original.rapidPressSteps };
  assert.deepEqual(await session.updateKeySettings(3, { rapidLinked: true }), linked);
  assert.deepEqual(transport.keyWrites[0], frame(encodeM484KeyWrite(3, linked)));
  assert.deepEqual(await session.updateKeySettings(3, { rapidTrigger: true }), linked);
  assert.equal(transport.keyWrites.length, 1);
  assert.deepEqual(await session.updateKeySettings(3, { rapidPressSteps: 3 }),
    { ...linked, rapidPressSteps: 3, rapidReleaseSteps: 3 });
  await assert.rejects(session.updateKeySettings(3, { rapidPressSteps: 1, rapidReleaseSteps: 2 }), /equal thresholds/);
  await assert.rejects(session.updateKeySettings(3, { rapidTrigger: false, rapidLinked: true }), /enable rapid trigger/i);
  assert.equal(transport.keyWrites.length, 2);
  assert.deepEqual(await session.updateKeySettings(3, { rapidLinked: false, rapidPressSteps: 1, rapidReleaseSteps: 2 }), original);
  assert.deepEqual(transport.anotherKey, other);
});

test("ACK alone cannot verify a key write, and a mismatch can be checked without faulting", async () => {
  const transport = new Transport();
  const session = new M484Session(transport);
  transport.ignoreChange = true;
  await assert.rejects(session.updateKeySettings(3, { actuationSteps: 6 }), /did not confirm/);
  assert.equal(session.faulted, false);
  assert.deepEqual(await session.updateKeySettings(3, { actuationSteps: 5, rapidTrigger: true, rapidPressSteps: 1, rapidReleaseSteps: 2 }), original);
  assert.equal(transport.keyWrites.length, 1);
});

test("main lighting preserves direction and colour mode and verifies read-back", async () => {
  const transport = new Transport();
  const session = new M484Session(transport);
  const updated = lightRegister.slice();
  updated[1] = 1;
  assert.deepEqual((await session.setLightingBrightness(1)).raw, updated);
  assert.deepEqual(transport.lightingWrites[0], frame([7, 0, 0, 0, 14, ...updated]));
  transport.ignoreChange = true;
  await assert.rejects(session.setLightingBrightness(2), /did not confirm/);
  transport.ignoreChange = false;
  assert.deepEqual((await session.setLightingBrightness(0)).raw, lightRegister);
  await assert.rejects(session.setLightingBrightness(5), /out of range/);
  assert.equal(transport.lightingWrites.length, 3);
});

test("writes and diagnostic streams require the exact reference firmware and build", async () => {
  for (const alternate of [{ firmware: "V1_14_00" }, { build: "Aug 20 2024,13:42:28" }]) {
    const transport = Object.assign(new Transport(), alternate);
    const session = new M484Session(transport);
    await assert.rejects(session.updateKeySettings(3, { actuationSteps: 6 }), /verified firmware/);
    await assert.rejects(session.setLightingBrightness(1), /verified firmware/);
    await assert.rejects(session.setPollingRate(4000), /verified|polling/i);
    await assert.rejects(session.setAntiShake(7), /verified firmware/);
    const signal = new AbortController().signal;
    await assert.rejects(session.monitorTravel(3, signal, () => {}), /verified firmware/);
    await assert.rejects(session.monitorRawHall(signal, () => {}), /verified firmware/);
    await assert.rejects(session.calibrateAll("experimental-all-key-calibration", signal, () => {}), /verified firmware/);
    assert.equal(transport.keyWrites.length + transport.lightingWrites.length + transport.pollingWrites, 0);
    assert.equal(session.faulted, false);
  }
});


test("bulk updates preflight every target and preserve independent thresholds for each key", async () => {
  const transport = new Transport();
  const session = new M484Session(transport);
  const updated = await session.updateKeysSettings([2, 3, 2], { actuationSteps: 6 });
  assert.deepEqual(updated, [
    { ...original, index: 2, actuationSteps: 6, secondaryActuationSteps: 6, rapidPressSteps: 3, rapidReleaseSteps: 4 },
    { ...original, index: 3, actuationSteps: 6, secondaryActuationSteps: 6 },
  ]);
  assert.equal(transport.keyWrites.length, 2);
  transport.key.secondaryActuationSteps = 7;
  await assert.rejects(session.updateKeysSettings([2, 3], { actuationSteps: 9 }), /distinct actuation/);
  assert.equal(transport.keyWrites.length, 2);
  assert.equal(transport.anotherKey.actuationSteps, 6);
});

test("polling verifies all four hardware-tested rates and rejects unverified targets", async () => {
  const transport = new Transport();
  const session = new M484Session(transport);
  for (const rate of [1000, 2000, 4000, 8000]) {
    assert.equal(await session.setPollingRate(rate), rate);
    assert.equal(transport.pollingRate, rate / 1000);
  }
  assert.equal(await session.setPollingRate(8000), 8000);
  await assert.rejects(session.setPollingRate(16000), /not been verified/);
  transport.ignoreChange = true;
  await assert.rejects(session.setPollingRate(4000), /did not confirm/);
  assert.equal(transport.pollingWrites, 5);
});


test("main lighting patches preserve untouched fields and require model and effect support", async () => {
  const modes = { effects: [0, 2], maxSpeed: 4, maxBrightness: 4 };
  const full = ["effect", "speed", "direction", "foreground", "background", "multicolor", "enabled"] as const;
  const changed = patchM484LightingRegister(lightRegister, modes,
    { speed: 4, direction: 2, foreground: { r: 0, g: 128, b: 255 }, enabled: false }, full, [0, 2]);
  assert.deepEqual(changed, [2, 0, 4, 0, 128, 255, 0, 0, 0, 2, 1, 1]);
  assert.deepEqual(lightRegister, [2, 0, 3, 255, 0, 0, 0, 0, 0, 5, 1, 0]);
  assert.throws(() => patchM484LightingRegister(lightRegister, modes, { effect: 10 }, full, [0, 2]), /not available/);
  assert.throws(() => patchM484LightingRegister(lightRegister, modes, { effect: 0, speed: 4 }, full, [0, 2]), /does not accept/);
  assert.throws(() => patchM484LightingRegister(lightRegister, modes, { background: { r: 1, g: 2, b: 3 } }, [], []), /not been verified/);
});

test("the verified firmware can write and restore Wave parameters through read-back", async () => {
  const transport = new Transport();
  const session = new M484Session(transport);
  const expected = lightRegister.slice();
  const changes = [
    { patch: { enabled: false }, offset: 11, bytes: [1] },
    { patch: { speed: 4 }, offset: 2, bytes: [4] },
    { patch: { direction: 2 }, offset: 9, bytes: [2] },
    { patch: { multicolor: false }, offset: 10, bytes: [0] },
    { patch: { foreground: { r: 32, g: 211, b: 73 } }, offset: 3, bytes: [32, 211, 73] },
    { patch: { background: { r: 61, g: 42, b: 196 } }, offset: 6, bytes: [61, 42, 196] },
  ];
  for (const { patch, offset, bytes } of changes) {
    expected.splice(offset, bytes.length, ...bytes);
    assert.deepEqual((await session.updateLighting(patch)).raw, expected);
    assert.deepEqual(transport.lightingWrites.at(-1), frame([7, 0, 0, 0, 14, ...expected]));
  }
  assert.deepEqual((await session.updateLighting({ enabled: true, speed: 3, direction: 5, multicolor: true,
    foreground: { r: 255, g: 0, b: 0 }, background: { r: 0, g: 0, b: 0 } })).raw, lightRegister);
  assert.equal(transport.lightingWrites.length, 7);
});

test("the verified firmware exposes exactly the hardware-tested controls for all 14 effects", async () => {
  const { identity } = await new M484Session(new Transport()).identify();
  const common = ["effect", "enabled", "brightness"];
  const colors = ["multicolor", "foreground", "background"];
  const animated = [...common, "speed", ...colors];
  const full = [...animated, "direction"];
  const matrix = {
    0: [common.concat("foreground"), []],
    1: [animated, []],
    2: [full, [0, 1, 2, 3, 4, 5]],
    3: [animated, []],
    4: [full, [6, 7]],
    6: [animated, []],
    7: [full, [4, 5]],
    8: [animated, []],
    9: [animated, []],
    11: [animated, []],
    12: [[...common, ...colors, "direction"], [2, 3]],
    14: [animated, []],
    15: [full, [6, 7]],
    16: [animated, []],
  } as const;
  for (const [mode, [fields, directions]] of Object.entries(matrix)) {
    const effect = Number(mode);
    const writable = m484WritableLighting(identity, effect);
    assert.deepEqual(writable.effects, Object.keys(matrix).map(Number));
    assert.deepEqual([...writable.fields].sort(), [...fields].sort(), `fields for effect ${effect}`);
    assert.deepEqual(m484LightingEffectControls(effect).directions, directions, `directions for effect ${effect}`);
  }
  assert.deepEqual(m484WritableLighting(identity, 10).fields, ["effect"]);
  assert.deepEqual(m484WritableLighting({ ...identity, firmware: "V1_14_00" }, 4), { fields: [], effects: [] });
  assert.deepEqual(m484WritableLighting({ ...identity, build: "Aug 20 2024 13:42:28" }, 4), { fields: [], effects: [] });
});

test("lighting rejects fields outside the current effect's controls before sending a write", async () => {
  const transport = new Transport();
  transport.lighting[0] = 0;
  transport.lighting[10] = 0;
  const session = new M484Session(transport);
  await assert.rejects(session.updateLighting({ direction: 0 }), /not been verified/);
  await assert.rejects(session.updateLighting({ speed: 2 }), /not been verified/);
  await assert.rejects(session.updateLighting({ background: { r: 0, g: 0, b: 0 } }), /not been verified/);
  assert.equal(transport.lightingWrites.length, 0);
  assert.equal((await session.setLightingBrightness(1)).brightness, 1);
});

test("Radar and Striation translate stored directions for edits and rollback", async () => {
  for (const effect of [4, 15]) {
    const transport = new Transport();
    transport.lighting[0] = effect;
    transport.lighting[9] = 6;
    const session = new M484Session(transport);
    assert.equal((await session.updateLighting({ direction: 7 })).direction, 7);
    assert.equal(transport.lightingWrites.at(-1)?.[14], 1);
    assert.equal((await session.updateLighting({ direction: 6 })).direction, 6);
    assert.equal(transport.lightingWrites.at(-1)?.[14], 0);
    await assert.rejects(session.updateLighting({ direction: 1 }), /does not accept/);
    await session.updateLighting({ direction: 7 });
    const original = transport.lighting.slice();
    transport.corruptEffect = 2;
    await assert.rejects(session.updateLighting({ effect: 2 }), /original lighting restored/i);
    assert.deepEqual(transport.lighting, original);
    assert.equal(transport.lightingWrites.at(-1)?.[14], 1);
  }
});

test("lighting effect selection verifies captured normalization and supports leaving an external mode", async () => {
  const transport = new Transport();
  transport.lighting[9] = 0;
  const start = transport.lighting.slice();
  const session = new M484Session(transport);
  const changes = [
    { effect: 4, fields: { 9: 6 } },
    { effect: 0, fields: { 10: 0 } },
    { effect: 7, fields: { 9: 4 } },
    { effect: 15, fields: { 9: 6 } },
    { effect: 12, fields: { 2: 2, 9: 2 } },
    ...[1, 3, 6, 8, 9, 11, 14, 16].map(effect => ({ effect, fields: {} })),
  ];
  for (const { effect, fields } of changes) {
    transport.lighting = start.slice();
    assert.deepEqual((await session.updateLighting({ effect })).raw, Object.assign([effect, ...start.slice(1)], fields));
    assert.deepEqual(transport.lightingWrites.at(-1), frame([7, 0, 0, 0, 14, effect, ...start.slice(1)]));
  }
  transport.lighting = [10, ...start.slice(1, 9), 6, ...start.slice(10)];
  assert.deepEqual((await session.updateLighting({ effect: 2 })).raw, start);
  await assert.rejects(session.updateLighting({ effect: 10 }), /not available/);
});

test("if an effect changes an unrelated register field, restore and verify the original lighting", async () => {
  const transport = new Transport();
  transport.corruptEffect = 4;
  const session = new M484Session(transport);
  await assert.rejects(session.updateLighting({ effect: 4 }), /original lighting restored/i);
  assert.deepEqual(transport.lighting, lightRegister);
  assert.deepEqual(transport.lightingWrites[1], frame([7, 0, 0, 0, 14, ...lightRegister]));
  assert.equal(transport.lightingWrites.length, 2);
});

test("bulk writes report the confirmed prefix and leave an ambiguous edit for refresh", async () => {
  const transport = new Transport();
  transport.ignoreKey = 3;
  const session = new M484Session(transport);
  await assert.rejects(session.updateKeysSettings([2, 3], { actuationSteps: 6 }), /1 changed keys verified; key 3 is unconfirmed/);
  assert.equal(transport.anotherKey.actuationSteps, 6);
  assert.equal(transport.key.actuationSteps, 5);
  assert.equal(transport.keyWrites.length, 2);
  assert.equal(session.faulted, false);
});

test("returned identity and model cannot authorize an unsupported firmware", async () => {
  const transport = Object.assign(new Transport(), { firmware: "V1_14_00" });
  const session = new M484Session(transport);
  const reported = await session.identify();
  reported.identity.firmware = "V1_13_00";
  assert.equal((await session.identify()).identity.firmware, "V1_14_00");
  assert.equal(Object.isFrozen(M484_MODELS), true);
  assert.equal(Object.isFrozen(reported.model), true);
  assert.equal(Object.isFrozen(reported.model.verifiedPollingRates), true);
  assert.equal(Object.isFrozen(reported.model.verifiedLightingEffects), true);
  assert.equal(Object.isFrozen(reported.model.layout), true);
  assert.equal(Object.isFrozen(reported.model.layout.keys), true);
  assert.equal(Object.isFrozen(reported.model.layout.keys[0]), true);
  await assert.rejects(session.updateKeySettings(3, { actuationSteps: 6 }), /verified firmware/);
  assert.equal(transport.keyWrites.length, 0);
});

test("invalid RGB input is rejected without writes or faulting", async () => {
  const transport = new Transport();
  const session = new M484Session(transport);
  await assert.rejects(session.updateLighting({ foreground: { r: 256, g: 0, b: 0 } }), /out of range/);
  assert.equal(session.faulted, false);
  assert.equal(transport.lightingWrites.length, 0);
  await session.setLightingBrightness(1);
});

async function restoreFixture() {
  const transport = new Transport();
  const session = new M484Session(transport);
  const { identity } = await session.identify();
  const before = await session.readConfiguration();
  const backup = createM484SettingsBackup(identity, before);
  const target = { ...backup, pollingRateHz: 4000, lighting: [2, 2, ...lightRegister.slice(2)],
    keys: backup.keys.map(key => key.index === 2 ? { ...key, actuationSteps: 8, secondaryActuationSteps: 8 }
      : key.index === 3 ? { ...key, mode: 0, rapidPressSteps: 3, rapidReleaseSteps: 4 } : key) };
  return { transport, session, before, target };
}

test("complete backup restore verifies heterogeneous keys, lighting and polling", async () => {
  const { transport, session, target } = await restoreFixture();
  const after = await session.restoreSettings(target);
  assert.deepEqual(after.keys, target.keys);
  assert.deepEqual(after.lighting.raw, target.lighting);
  assert.equal(after.pollingRateHz, 4000);
  assert.equal(transport.keyWrites.length, 3);
  assert.equal(transport.antiShake, 3);
});

test("incompatible and non-restorable backups fail before any writes", async () => {
  const { transport, session, target } = await restoreFixture();
  await assert.rejects(session.restoreSettings({ ...target, identity: { ...target.identity, firmware: "V1_14_00" } }), /same M484/);
  await assert.rejects(session.restoreSettings({ ...target, keys: target.keys.slice(1) }), /layout/);
  await assert.rejects(session.restoreSettings({ ...target, pollingRateHz: 16000 }), /polling rate/);
  assert.equal(transport.keyWrites.length + transport.lightingWrites.length + transport.pollingWrites, 0);
  assert.equal(session.faulted, false);
});

test("backup rollback handles a mismatch at each stage of the multi-key transition", async () => {
  for (const stage of [1, 2, 3]) {
    const { transport, session, before, target } = await restoreFixture();
    transport.afterKeyWrite = (device, index) => {
      if (device.keyWrites.length !== stage) return;
      // The write reached hardware, but the firmware reports a different threshold.
      const key = index === 2 ? device.anotherKey : device.key;
      key.rapidPressSteps = 2;
    };
    await assert.rejects(session.restoreSettings(target), /original settings were verified/);
    assert.deepEqual(await session.readConfiguration(), before);
    assert.equal(session.faulted, false);
    assert.equal(transport.lightingWrites.length, 0);
  }
});

test("backup rollback uses observed lighting after either stage of a Wave transition", async () => {
  for (const stage of [1, 2]) {
    const { transport, session, before, target } = await restoreFixture();
    // Solid cannot directly edit speed or direction. Wave stages the saved values.
    const lighting = [0, 2, 4, 255, 0, 0, 0, 0, 0, 2, 0, 0];
    transport.afterLightingWrite = device => {
      if (device.lightingWrites.length === stage) device.lighting[3] = 17;
    };
    await assert.rejects(session.restoreSettings({ ...target, lighting }), /original settings were verified/);
    assert.deepEqual(await session.readConfiguration(), before);
    assert.equal(session.faulted, false);
  }
});

test("backup rollback faults if restoration cannot be verified", async () => {
  const { transport, session, before, target } = await restoreFixture();
  transport.afterKeyWrite = (device, index) => {
    if (index === 3) device.key.rapidPressSteps = 2 === device.key.rapidPressSteps ? 3 : 2;
  };
  await assert.rejects(session.restoreSettings(target), /original settings could not be verified/);
  assert.equal(session.faulted, true);
  const { index: _, ...originalKey } = before.keys.find(key => key.index === 2)!;
  assert.deepEqual(transport.anotherKey, originalKey);
});

test("ambiguous backup transport failure never triggers rollback writes", async () => {
  const { transport, session, target } = await restoreFixture();
  transport.afterKeyWrite = device => {
    if (device.keyWrites.length === 2) throw new Error("USB disconnected");
  };
  await assert.rejects(session.restoreSettings(target), /original settings could not be verified/);
  assert.equal(session.faulted, true);
  assert.equal(transport.keyWrites.length, 2);
  assert.equal(transport.lightingWrites.length, 0);
});

test("backup detects drift in anti-shake, outside the restored fields", async () => {
  const { transport, session, target } = await restoreFixture();
  transport.afterPollingWrite = device => { device.antiShake = 4; };
  await assert.rejects(session.restoreSettings(target), /original settings could not be verified/);
  assert.equal(session.faulted, true);
});

test("polling mismatch restores the original rate or faults on failed restoration", async () => {
  for (const failRestore of [false, true]) {
    const transport = new Transport();
    const session = new M484Session(transport);
    transport.afterPollingWrite = device => {
      if (device.pollingWrites === 1 || failRestore) device.pollingRate = 2;
    };
    await assert.rejects(session.setPollingRate(4000), /did not confirm/);
    assert.equal(transport.pollingWrites, 2);
    assert.equal(transport.pollingRate, failRestore ? 2 : 8);
    assert.equal(session.faulted, failRestore);
  }
});

test("missing backup write acknowledgement faults without speculative rollback", async () => {
  const { transport, session, target } = await restoreFixture();
  transport.dropKeyAckAt = 2;
  await assert.rejects(session.restoreSettings(target), /original settings could not be verified/);
  assert.equal(session.faulted, true);
  assert.equal(transport.keyWrites.length, 2);
  assert.equal(transport.lightingWrites.length, 0);
});
