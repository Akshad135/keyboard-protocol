import assert from "node:assert/strict";
import test from "node:test";
import { LogitechOnboardFilesystem } from "./onboard.ts";

// The three factory-equivalent profile files, captured over LIGHTSPEED.
const rawProfile = Buffer.from("0101003c012cffffffffffffffffffffffffffffffffffffffffffffffff18ff008180aaff00006400000000000000000000000019ff008180aaff0000640000000000000000000000000300000000000000000000000044001808ffffffffffffffff", "hex");
const rawDirectory = Buffer.from("b83806b203018101406331dc3109080281014063f502350e090381014063006734cc0aff", "hex");

function emulatedMemory() {
  const sectors = new Map<number, Buffer>([[0, rawDirectory]]);
  for (let slot = 1; slot <= 3; slot++) {
    const data = Buffer.from(rawProfile);
    data[0] = slot;
    sectors.set(slot + 7, data);
  }
  let buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  let page = 0;
  let mode = 0;
  let active = 1;
  const commits: number[] = [];
  const faults = { badStagedSector: false, loseDirectoryReply: false, rejectSelection: false };
  const filesystem = new LogitechOnboardFilesystem(async (fn, params = []) => {
    const data = Buffer.from(params);
    switch (fn) {
      case 0: return Buffer.from("0101008005807f7f0714ffffff200307", "hex");
      case 2: buffer = Buffer.alloc(data.readUInt16BE()); page = 0; break;
      case 3: {
        data.copy(buffer, page++ * 16);
        const reply = Buffer.alloc(16);
        reply.writeUInt16BE(page);
        return reply;
      }
      case 6: {
        const command = data[0] ?? 0;
        if (command & 1) mode = (mode & ~1) | ((command >> 1) & 1);
        if (command & 4) mode = (mode & ~2) | ((command >> 2) & 2);
        return Uint8Array.of(mode, 0, active);
      }
      case 7: {
        const sector = data[1]!;
        const written = Buffer.from(buffer);
        if (faults.badStagedSector && sector !== 0) written[10] ^= 128;
        sectors.set(sector, written);
        commits.push(sector);
        if (faults.loseDirectoryReply && sector === 0) throw new Error("lost acknowledgement");
        break;
      }
      case 8:
        buffer = Buffer.alloc(data.readUInt16BE(2));
        sectors.get(data[1]!)?.copy(buffer);
        break;
      case 9:
        if (faults.rejectSelection) throw new Error("profile rejected");
        active = data[4]!;
        break;
      case 12: {
        const reply = Buffer.alloc(16);
        const offset = data.readUInt16BE();
        buffer.copy(reply, 0, offset, offset + 16);
        return reply;
      }
      default: throw new Error(`unexpected function ${fn}`);
    }
    return new Uint8Array(16);
  });
  return { filesystem, sectors, commits, faults, mode: () => mode };
}

test("saving onboard writes and verifies a new sector before replacing the directory entry", async () => {
  const { filesystem, sectors, commits, faults, mode } = emulatedMemory();
  const before = await filesystem.read();
  faults.loseDirectoryReply = true;
  const changed = await filesystem.save(3, before.profiles[2]!.revision, { name: "Noche ñ", dimAfterSeconds: 30 });
  assert.deepEqual(commits, [11, 0]);
  assert.equal(changed.name, "Noche ñ");
  assert.equal(changed.dimAfterSeconds, 30);
  const after = await filesystem.read();
  assert.deepEqual(after.profiles, [...before.profiles.slice(0, 2), changed]);
  assert.deepEqual(sectors.get(11)?.subarray(30), sectors.get(10)?.subarray(30));
  assert.deepEqual(await filesystem.activate(3), { enabled: true, activeSlot: 3 });
  assert.equal(mode(), 3);
  assert.deepEqual(await filesystem.leave(), { enabled: false, activeSlot: 3 });
});

test("editing onboard effects enables independent zones only for the edited power state", async () => {
  const { filesystem, sectors } = emulatedMemory();
  const initial = await filesystem.read();
  const profile = initial.profiles[2]!;
  const staticCyan = [1, 0, 204, 255, 2, 0, 0, 0, 0, 0, 0];
  const dimmed = [1, 0, 25, 30, 2, 0, 0, 0, 0, 0, 0];
  const edited = await filesystem.save(3, profile.revision, { effects: { keys: staticCyan } });
  const active = sectors.get(11)!;
  assert.equal(active[74], 2);
  assert.deepEqual([...active.subarray(30, 34)], [1, 255, 0, 129]);
  assert.deepEqual([...active.subarray(41, 52)], staticCyan);
  assert.deepEqual(active.subarray(52, 74), rawProfile.subarray(52, 74));
  assert.deepEqual(edited.effects.keys.color, { red: 0, green: 204, blue: 255 });
  assert.equal(edited.effects.idleKeys.effectId, 0x19);

  const updated = await filesystem.save(3, edited.revision, { effects: { idleLogo: dimmed } });
  const idle = sectors.get(10)!;
  assert.equal(idle[74], 0);
  assert.deepEqual([...idle.subarray(52, 63)], dimmed);
  assert.deepEqual(idle.subarray(30, 52), active.subarray(30, 52));
  assert.deepEqual([...idle.subarray(63, 67)], [1, 255, 0, 129]);
  assert.deepEqual(updated.effects.idleLogo.color, { red: 0, green: 25, blue: 30 });
  assert.deepEqual((await filesystem.read()).profiles[2], updated);
});

test("the stored keys animation and idle wave use the primary records", async () => {
  const { filesystem, sectors } = emulatedMemory();
  const profile = (await filesystem.read()).profiles[2]!;
  const animation = [0x0c, 1, 0, 0, 0, 0, 0, 0, 100, 0, 0];
  const wave = [0x16, 0, 255, 0, 0, 0, 0, 11, 184, 100, 1];
  const off = new Array<number>(11).fill(0);
  const updated = await filesystem.save(3, profile.revision, { effects: {
    keys: animation, logo: off, idleKeys: wave, idleLogo: off,
  } });
  assert.deepEqual([...sectors.get(11)!.subarray(30, 74)], [...off, ...animation, ...off, ...wave]);
  assert.equal(updated.effects.keys.animationSlot, 1);
  assert.equal(updated.effects.logo.effectId, 0);
  assert.equal(updated.effects.idleKeys.effectId, 0x16);
  assert.equal(updated.effects.idleLogo.effectId, 0);
});

test("an invalid staged copy or a stale revision cannot replace the onboard directory", async () => {
  const { filesystem, sectors, commits, faults } = emulatedMemory();
  const before = await filesystem.read();
  await assert.rejects(filesystem.save(3, 0, { name: "Noche" }), /changed/);
  assert.deepEqual(commits, []);
  faults.badStagedSector = true;
  await assert.rejects(filesystem.save(3, before.profiles[2]!.revision, { name: "Noche" }), /staged/);
  assert.deepEqual(commits, [11]);
  assert.deepEqual(sectors.get(0), rawDirectory);
  faults.rejectSelection = true;
  await assert.rejects(filesystem.activate(3), /did not activate/);
  assert.deepEqual(await filesystem.read(), before);
});

test("onboard remaps attach a checked base-layer file to only the selected profile", async () => {
  const { filesystem, sectors, commits } = emulatedMemory();
  const initial = await filesystem.read();
  const mapped = await filesystem.save(3, initial.profiles[2]!.revision, { binding: { index: 11, usage: 5, modifiers: 3 } });
  assert.deepEqual(commits, [11, 12, 0]);
  assert.deepEqual([...sectors.get(11)!], [0, 1, 11, 1, 0, 0x80, 0, 0, 0, 0x80, 2, 3, 5]);
  assert.deepEqual(mapped.bindings, [{ index: 11, usage: 5, modifiers: 3 }]);
  assert.deepEqual((await filesystem.read()).profiles, [...initial.profiles.slice(0, 2), mapped]);
  const cleared = await filesystem.save(3, mapped.revision, { binding: { index: 11, usage: null, modifiers: 0 } });
  assert.deepEqual(cleared, initial.profiles[2]);
  assert.equal(sectors.get(0)?.[4], 3);
});

test("an assignment that grows the onboard table beyond its limit leaves the saved profile intact", async () => {
  const { filesystem, commits } = emulatedMemory();
  let profile = (await filesystem.read()).profiles[2]!;
  for (let index = 0; index < 127; index++) {
    profile = await filesystem.save(3, profile.revision, { binding: { index, usage: 5, modifiers: 0 } });
  }
  const commitsBefore = commits.length;
  await assert.rejects(filesystem.save(3, profile.revision, { binding: { index: 127, usage: 5, modifiers: 0 } }), /assignment table is too large/);
  assert.equal(commits.length, commitsBefore);
  assert.deepEqual((await filesystem.read()).profiles[2], profile);
});
