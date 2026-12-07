import assert from "node:assert/strict";
import { test } from "node:test";
import { removeM484UnverifiedAssignments, validateM484ManagedInstallation, createM484ManagedKeymap, encodeM484ManagedKeymap, parseM484ManagedKeymap, editM484ManagedAssignment, readM484ManagedSpecial, validateM484ManagedTravel, addM484ManagedRapidSwitch, readM484ManagedRapidSwitch, removeM484ManagedRapidSwitch, hasM484ManagedRapidSwitch, editM484ManagedFn, validateM484ManagedFn, inspectM484ManagedBinding } from "./managed-keymap.ts";
import { encodeM484OrdinaryBinding, m484FactoryKeymap, withM484KeymapBinding } from "./keymap-pages.ts";
import { encodeM484ManagedMacro, decodeM484ManagedMacro } from "./managed-macro.ts";
import { uploadM484ManagedReports } from "./managed-upload.ts";
import type { M484ReportTransport } from "./session.ts";

const identity = { board: "M484", hardwareCode: "22", deviceClass: "KB", makerCode: "FR",
  product: "7272USZAXNHJHERGB", firmware: "V1_13_00", build: "Aug 19 2024 13:42:28" };
const base = m484FactoryKeymap(identity)!.base;
const image = () => createM484ManagedKeymap(identity, base);
const plan = () => encodeM484ManagedKeymap(image(), identity);

test("managed image matches the hardware-tested full trial and supports JSON recovery", () => {
  const candidate = createM484ManagedKeymap(identity, withM484KeymapBinding(base, 14,
    encodeM484OrdinaryBinding({ kind: "keyboard", usage: 0x68 })));
  const before = plan();
  const after = encodeM484ManagedKeymap(candidate, identity);
  assert.equal(before.length, 110);
  assert.equal(after.length, 110);
  assert.ok(after.every(frame => frame.length === 63));
  for (let page = 0; page < 10; page++) {
    const length = page === 9 ? 24 : 56;
    assert.deepEqual([...before[page]!.subarray(0, 5)], [0x18, 0, 0, page, length]);
    assert.deepEqual(before[page]!.subarray(5, 5 + length), base.subarray(page * 56, page * 56 + length));
    assert.deepEqual([...before[page + 10]!.subarray(0, 5)], [0x18, 2, 0, page, length]);
    assert.ok(before[page + 10]!.subarray(5).every(byte => byte === 0));
  }
  for (let slot = 0; slot < 10; slot++) {
    for (let page = 0; page < 5; page++) {
      const frame = before[20 + 5 * slot + page]!;
      assert.deepEqual([...frame.subarray(0, 5)], [0x19, slot, 0, page, page === 4 ? 24 : 58]);
      assert.ok(frame.subarray(5).every(byte => byte === 0));
    }
  }
  for (let slot = 0; slot < 40; slot++) {
    const frame = before[70 + slot]!;
    assert.deepEqual([...frame.subarray(0, 5)], [0x22, slot, 0, 0, 50]);
    assert.ok(frame.subarray(5).every(byte => byte === 0));
  }
  const differences = before.flatMap((frame, i) => Array.from(frame).flatMap((byte, j) =>
    byte === after[i]![j] ? [] : [[i, j, byte, after[i]![j]]]));
  assert.deepEqual(differences, [[1, 6, 0x45, 0x68]]);
  assert.deepEqual(parseM484ManagedKeymap(JSON.parse(JSON.stringify(candidate)), identity), candidate);
  assert.deepEqual([...encodeM484OrdinaryBinding({ kind: "combination", modifier: 0xe0, usage: 4 })], [0x13, 0xe0, 4, 0]);
  assert.throws(() => encodeM484OrdinaryBinding({ kind: "combination", modifier: 4, usage: 4 }), /Invalid/);
});

test("rejects incomplete, reserved, sparse, foreign and unsupported images", () => {
  const clean = image();
  assert.throws(() => parseM484ManagedKeymap({ ...clean, base: clean.base.slice(1) }, identity));
  assert.throws(() => parseM484ManagedKeymap({ ...clean, base: [...base].map((v, i) => i === 57 ? 0 : v) }, identity));
  assert.throws(() => createM484ManagedKeymap(identity, withM484KeymapBinding(base, 121, Uint8Array.of(0, 4, 0, 0))), /reserved/);
  assert.throws(() => createM484ManagedKeymap(identity, withM484KeymapBinding(base, 90, Uint8Array.of(0x17, 0, 0, 0))), /Unsupported/);
  assert.throws(() => parseM484ManagedKeymap({ ...clean, fn: clean.fn.map((v, i) => i === 5 ? 4 : v) }, identity), /reserved/);
  assert.throws(() => parseM484ManagedKeymap({ ...clean, macros: clean.macros.slice(1) }, identity), /Incomplete/);
  assert.throws(() => parseM484ManagedKeymap(clean, { ...identity, build: "other" }));
});

function transport(failAt = -1, silent = false, missingMacro = false) {
  let listener: ((id: number, bytes: Uint8Array) => void) | undefined;
  const sent: Uint8Array[] = [];
  const io: M484ReportTransport = {
    async sendReport(id, frame) {
      if (sent.length === failAt) throw new Error("Disconnected");
      sent.push(frame.slice());
      if (!silent && !(missingMacro && frame[0] === 0x19 && frame[1] === 0 && frame[3] === 1)) {
        const ack = new Uint8Array(63); ack[0] = frame[0]!;
        listener?.(id, ack);
      }
    },
    onInputReport(fn) { listener = fn; return () => { listener = undefined; }; },
  };
  return { io, sent, detached: () => !listener };
}

test("complete upload confirms all macro pages and sends only ordinary status probes afterward", async () => {
  const fake = transport();
  const frames = plan();
  const receipt = await uploadM484ManagedReports(fake.io, frames, frame => fake.io.sendReport(1, frame), async () => {});
  assert.equal(receipt.sent, 110);
  assert.deepEqual(receipt.acks, { keymap: 20, macro: 50, advanced: 40 });
  assert.equal(receipt.macroWaitTimeouts, 0);
  assert.deepEqual(fake.sent.slice(0, 110), frames);
  assert.deepEqual(fake.sent.slice(110).map(frame => frame[0]), [1, 1, 1]);
  assert.ok(fake.detached());
});

test("Fn macro wire image matches the vendor compiler for J with a 50 ms A tap", () => {
  const draft = editM484ManagedFn(image(), 74, { kind: "macro", events: [
    { usage: 4, pressed: true, delayMs: 50 },
    { usage: 4, pressed: false, delayMs: 0 },
  ] }, []);
  const frames = encodeM484ManagedKeymap(draft, identity);
  // Derived by offline execution of the vendor compiler for this exact input.
  assert.equal(Buffer.from(frames[15]!).toString("hex"),
    "180200053800000000000000000000000000000000100d00000000000000000000000000000000000000000000000000000000000000000000000000000000");
  assert.equal(Buffer.from(frames[20]!).toString("hex"),
    "190000003a00000008000100000410003204000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000");
});

test("macro flash erase reply at 91 ms gates the next page", async () => {
  let listener: ((id: number, bytes: Uint8Array) => void) | undefined;
  let now = 0, due: number | undefined, firstAt = -1, secondAt = -1;
  const reply = (command: number) => {
    const ack = new Uint8Array(63); ack[0] = command;
    listener?.(1, ack);
  };
  const io: M484ReportTransport = {
    async sendReport(_id, frame) {
      if (frame[0] === 0x19 && frame[1] === 0 && frame[3] === 0) {
        firstAt = now; due = now + 91;
        return;
      }
      if (frame[0] === 0x19 && frame[1] === 0 && frame[3] === 1) {
        secondAt = now;
        assert.equal(due, undefined, "next page must wait for flash erase reply");
      }
      reply(frame[0]!);
    },
    onInputReport(fn) { listener = fn; return () => { listener = undefined; }; },
  };
  const receipt = await uploadM484ManagedReports(io, plan(), frame => io.sendReport(1, frame), async ms => {
    now += ms;
    if (due !== undefined && now >= due) { due = undefined; reply(0x19); }
  });
  assert.ok(secondAt - firstAt >= 91);
  assert.equal(receipt.acks.macro, 50);
  assert.equal(listener, undefined);
});

test("missing macro page acknowledgement stops before the next page", async () => {
  const fake = transport(-1, false, true);
  await assert.rejects(uploadM484ManagedReports(fake.io, plan(), frame => fake.io.sendReport(1, frame), async () => {}), /slot 0, page 1/);
  assert.equal(fake.sent.length, 22);
  assert.ok(fake.detached());
});

test("all managed writes wait for their own acknowledgment", async () => {
  let listener: ((id: number, bytes: Uint8Array) => void) | undefined;
  let now = 0;
  let pending: { due: number; command: number } | undefined;
  let writes = 0;
  const reply = (command: number) => {
    const ack = new Uint8Array(63);
    ack[0] = command;
    listener?.(1, ack);
  };
  const io: M484ReportTransport = {
    async sendReport(_id, frame) {
      assert.equal(pending, undefined, "must not overlap unaddressed writes");
      if (frame[0] === 1) { reply(1); return; }
      const delay = writes++ === 20 ? 91 : 2;
      pending = { due: now + delay, command: frame[0]! };
    },
    onInputReport(fn) { listener = fn; return () => { listener = undefined; }; },
  };
  const receipt = await uploadM484ManagedReports(io, plan(), frame => io.sendReport(1, frame), async ms => {
    now += ms;
    if (pending && now >= pending.due) {
      const command = pending.command;
      pending = undefined;
      reply(command);
    }
  });
  assert.equal(writes, 110);
  assert.deepEqual(receipt.acks, { keymap: 20, macro: 50, advanced: 40 });
  assert.equal(listener, undefined);
});

test("interruptions stop without replay and silent stages fail", async () => {
  for (const fake of [transport(31), transport(-1, true)]) {
    await assert.rejects(uploadM484ManagedReports(fake.io, plan(), frame => fake.io.sendReport(1, frame), async () => {}));
    assert.ok(fake.detached());
  }
});

test("full mixed image keeps ordinary and rotary remaps and reclaims only the edited slot", () => {
  let draft = image();
  draft = editM484ManagedAssignment(draft, 14, { kind: "combination", modifier: 0xe0, usage: 4 });
  draft = editM484ManagedAssignment(draft, 16, { kind: "keyboard", usage: 0x68 });
  const mt = { kind: "mt", tapUsage: 13, holdUsage: 14, holdMs: 500 } as const;
  const tgl = { kind: "tgl", usage: 20 } as const;
  const dks = { kind: "dks", thresholdsMm: [0.2, 3.6, 3.6, 0.2], actions: [
    { usage: 13, steps: [1, 0, 0, 0] }, { usage: 14, steps: [0, 1, 0, 0] },
    { usage: 15, steps: [0, 0, 1, 0] }, { usage: 12, steps: [0, 0, 0, 1] },
  ] } as const;
  const events = [{ usage: 4, pressed: true, delayMs: 50 }, { usage: 4, pressed: false, delayMs: 0 }];
  draft = editM484ManagedAssignment(draft, 90, dks);
  draft = editM484ManagedAssignment(draft, 91, mt);
  draft = editM484ManagedAssignment(draft, 92, tgl);
  draft = editM484ManagedAssignment(draft, 69, { kind: "macro", events });
  assert.deepEqual(draft.base.slice(14 * 4, 15 * 4), [0x13, 0xe0, 4, 0]);
  assert.deepEqual(draft.base.slice(16 * 4, 17 * 4), [0, 0x68, 0, 0]);
  assert.deepEqual(readM484ManagedSpecial(draft, 90), dks);
  assert.deepEqual(readM484ManagedSpecial(draft, 91), mt);
  assert.deepEqual(readM484ManagedSpecial(draft, 92), tgl);
  assert.deepEqual(readM484ManagedSpecial(draft, 69), { kind: "macro", events });
  const frames = encodeM484ManagedKeymap(draft, identity);
  assert.equal(frames.length, 110);
  assert.deepEqual([...frames[70]!.slice(0, 10)], [0x22, 0, 0, 0, 50, 1, 2, 36, 36, 2]);
  assert.deepEqual([...frames[20]!.slice(5, 21)], [0, 0, 0, 8, 0, 1, 0, 0, 4, 0x10, 0, 50, 4, 0, 0, 0]);
  assert.throws(() => validateM484ManagedTravel(draft, 0.1, 3), /travel/);
  validateM484ManagedTravel(draft, 0.1, 4);
  const replaced = editM484ManagedAssignment(draft, 91, { ...mt, holdMs: 150 });
  assert.deepEqual(replaced.base, draft.base);
  assert.deepEqual(replaced.advanced[0], draft.advanced[0]);
  assert.deepEqual(replaced.advanced[2], draft.advanced[2]);
  const removed = editM484ManagedAssignment(replaced, 69, "factory");
  assert.ok(removed.macros[0]!.every(byte => byte === 0));
  assert.deepEqual(removed.advanced, replaced.advanced);
  assert.deepEqual(parseM484ManagedKeymap(JSON.parse(JSON.stringify(removed)), identity), removed);
  assert.throws(() => editM484ManagedAssignment(draft, 16, mt), /physical/);
  assert.throws(() => parseM484ManagedKeymap({ ...draft, base: [...withM484KeymapBinding(Uint8Array.from(draft.base), 68, Uint8Array.of(0x17, 1, 1, 0))] }, identity), /shared/);
});

test("macro records require balanced keyboard events and reject unknown headers", () => {
  const events = [{ usage: 4, pressed: true, delayMs: 200 }, { usage: 4, pressed: false, delayMs: 0 }];
  const raw = encodeM484ManagedMacro(2, events);
  assert.deepEqual(decodeM484ManagedMacro(2, raw), events);
  assert.throws(() => encodeM484ManagedMacro(0, [events[0]!, events[0]!]));
  assert.throws(() => encodeM484ManagedMacro(0, [{ ...events[0]!, usage: 0 }, events[1]!]));
  raw[1] = 2;
  assert.throws(() => decodeM484ManagedMacro(2, raw), /header/);
  let draft = image();
  for (const key of [2,3,4,5,7,8,9,10,11,12]) draft = editM484ManagedAssignment(draft, key, { kind: "macro", events });
  assert.throws(() => editM484ManagedAssignment(draft, 13, { kind: "macro", events }), /ten/);
  draft = editM484ManagedAssignment(draft, 2, "factory");
  assert.doesNotThrow(() => editM484ManagedAssignment(draft, 13, { kind: "macro", events }));
});

test("RS owns exactly two factory keys and leaves existing macro and rotary records intact", () => {
  let draft = editM484ManagedAssignment(image(), 16, { kind: "keyboard", usage: 0x68 });
  draft = editM484ManagedAssignment(draft, 69, { kind: "macro", events: [{ usage: 4, pressed: true, delayMs: 50 }, { usage: 4, pressed: false, delayMs: 0 }] });
  const pair = addM484ManagedRapidSwitch(draft, 68, 70);
  assert.equal(hasM484ManagedRapidSwitch(pair), true);
  assert.deepEqual(pair.base.slice(68*4,69*4), [0x17,0,0,0]);
  assert.deepEqual(pair.base.slice(70*4,71*4), [0x17,0,0,0]);
  assert.deepEqual(pair.advanced[0]!.slice(0,13), [4,0,4,0,0,3,2,0,7,0,0,3,4]);
  assert.deepEqual(readM484ManagedRapidSwitch(pair,70), readM484ManagedRapidSwitch(pair,68));
  assert.equal(readM484ManagedSpecial(pair,68), undefined);
  assert.deepEqual(pair.macros,draft.macros);
  assert.throws(() => editM484ManagedAssignment(pair,68,"factory"), /complete/);
  assert.throws(() => addM484ManagedRapidSwitch(draft,68,69), /default/);
  assert.throws(() => parseM484ManagedKeymap({...pair, base:[...withM484KeymapBinding(Uint8Array.from(pair.base),70,Uint8Array.of(0,7,0,0))]},identity), /Incomplete/);
  assert.deepEqual(removeM484ManagedRapidSwitch(pair,70),draft);
  assert.deepEqual(encodeM484ManagedKeymap(pair,identity)[70]!.slice(5,18),Uint8Array.from(pair.advanced[0]!.slice(0,13)));
});

test("ordinary Fn override preserves the base and banks and encodes the Fn plane", () => {
  const clean = image();
  const draft = editM484ManagedFn(clean, 68, { kind: "keyboard", usage: 0x68 }, [0,121]);
  assert.deepEqual(draft.base, clean.base);
  assert.deepEqual(draft.macros, clean.macros);
  assert.deepEqual(draft.advanced, clean.advanced);
  assert.deepEqual(draft.fn.slice(68*4,69*4), [0,0x68,0,0]);
  assert.equal(encodeM484ManagedKeymap(draft,identity)[14]![5+12*4+1],0x68);
  assert.deepEqual(editM484ManagedFn(draft,68,"factory",[0,121]),clean);
  assert.throws(()=>validateM484ManagedFn(draft,[68]),/protected/);
  assert.throws(()=>editM484ManagedFn(clean,0,{kind:"keyboard",usage:4},[0]),/protected/);
  assert.throws(()=>editM484ManagedFn(clean,121,{kind:"keyboard",usage:4},[]),/reserved/);
  assert.throws(()=>parseM484ManagedKeymap({...draft,fn:[...withM484KeymapBinding(Uint8Array.from(draft.fn),68,Uint8Array.of(0x17,0,0,0))]},identity),/Unsupported/);
});

test("base and Fn assignments share banks without aliasing, including the same physical key", () => {
  const clean = image();
  const events = [{usage:4,pressed:true,delayMs:50},{usage:4,pressed:false,delayMs:0}];
  const macro = {kind:"macro",events} as const;
  const mt = {kind:"mt",tapUsage:13,holdUsage:14,holdMs:150} as const;
  const tgl = {kind:"tgl",usage:20} as const;
  const dks = {kind:"dks",thresholdsMm:[0.2,3.6,3.6,0.2],actions:[{usage:13,steps:[1,0,0,0]},null,null,null]} as const;
  let draft = editM484ManagedAssignment(clean,68,macro);
  draft = editM484ManagedFn(draft,68,macro,[]);
  draft = editM484ManagedAssignment(draft,69,mt);
  draft = editM484ManagedFn(draft,69,tgl,[]);
  draft = editM484ManagedFn(draft,70,dks,[]);
  assert.deepEqual(draft.base.slice(68*4,69*4),[0x10,4,0,0]);
  assert.deepEqual(draft.fn.slice(68*4,69*4),[0x10,4,1,0]);
  assert.deepEqual(readM484ManagedSpecial(draft,69),mt);
  assert.deepEqual(readM484ManagedSpecial(draft,69,"fn"),tgl);
  assert.deepEqual(readM484ManagedSpecial(draft,70,"fn"),dks);
  assert.deepEqual(readM484ManagedSpecial(draft,68,"fn"),macro);
  assert.equal(encodeM484ManagedKeymap(draft,identity).length,110);
  assert.throws(()=>parseM484ManagedKeymap({...draft,fn:[...withM484KeymapBinding(Uint8Array.from(draft.fn),68,Uint8Array.of(0x10,4,0,0))]},identity),/shared/);
  assert.throws(()=>parseM484ManagedKeymap({...draft,fn:[...withM484KeymapBinding(Uint8Array.from(draft.fn),69,Uint8Array.of(0x17,0,0,0))]},identity),/shared/);
  const removed = editM484ManagedFn(draft,68,"factory",[]);
  assert.equal(removed.macros[1]!.some(Boolean),false);
  assert.deepEqual(removed.macros[0],draft.macros[0]);
  const restored = editM484ManagedFn(removed,69,"factory",[]);
  assert.equal(restored.advanced[1]!.some(Boolean),false);
  assert.deepEqual(restored.advanced[0],draft.advanced[0]);
  assert.deepEqual(restored.base,draft.base);
  assert.throws(()=>editM484ManagedFn(draft,70,"factory",[70]),/protected/);
});
test("shared macro capacity and recovery of legacy RS images",()=>{
  const macro={kind:"macro",events:[{usage:4,pressed:true,delayMs:0},{usage:4,pressed:false,delayMs:0}]} as const;
  let draft=image();
  for(const key of [2,3,4,5,7]) draft=editM484ManagedAssignment(draft,key,macro);
  for(const key of [2,3,4,5,7]) draft=editM484ManagedFn(draft,key,macro,[]);
  assert.throws(()=>editM484ManagedFn(draft,8,macro,[]),/ten/);
  draft=editM484ManagedFn(draft,2,"factory",[]);
  assert.doesNotThrow(()=>editM484ManagedFn(draft,8,macro,[]));
  const pair=addM484ManagedRapidSwitch(image(),68,70);
  assert.deepEqual(removeM484ManagedRapidSwitch(parseM484ManagedKeymap(pair,identity),68),image());
  assert.throws(()=>parseM484ManagedKeymap({...pair,fn:[...withM484KeymapBinding(Uint8Array.from(pair.fn),68,Uint8Array.of(0x17,0,0,0))]},identity),/Rapid Switch/);
});

test("hardware-confirmed mouse outputs round-trip in the managed image and page upload", () => {
  const clean = image();
  let draft = clean;
  for (const button of [1, 2] as const) {
    draft = editM484ManagedAssignment(draft, 14, { kind: "mouse", button });
    assert.deepEqual(draft.base.slice(14 * 4, 15 * 4), [0x12, 0, button, 0]);
  }
  draft = editM484ManagedAssignment(draft, 17, { kind: "wheel", direction: -1 });
  draft = editM484ManagedAssignment(draft, 18, { kind: "wheel", direction: 1 });
  assert.deepEqual(draft.base.slice(17 * 4, 19 * 4), [0x12, 1, 0xff, 0, 0x12, 1, 1, 0]);
  assert.deepEqual(parseM484ManagedKeymap(JSON.parse(JSON.stringify(draft)), identity), draft);
  const frames = encodeM484ManagedKeymap(draft, identity);
  const page = frames.find(frame => frame[0] === 0x18 && frame[1] === 0 && frame[3] === 1)!;
  assert.deepEqual([...page.slice(5, 25)], draft.base.slice(14 * 4, 19 * 4));
  assert.deepEqual(draft.fn, clean.fn);
  assert.deepEqual(draft.macros, clean.macros);
  assert.deepEqual(draft.advanced, clean.advanced);
  for (const index of [14, 17, 18]) draft = editM484ManagedAssignment(draft, index, "factory");
  assert.deepEqual(draft, clean);
});

test("reject malformed mouse wheel bindings in managed images", () => {
  for (const bytes of [[0x12, 1, 0, 0], [0x12, 1, 2, 0], [0x12, 1, 1, 1], [0x12, 2, 1, 0]]) {
    assert.throws(() => createM484ManagedKeymap(identity, withM484KeymapBinding(base, 17, Uint8Array.from(bytes))));
  }
});

test("managed action inspection identifies defaults and semantic combinations", () => {
  const clean = image();
  assert.equal(inspectM484ManagedBinding(clean, base, 14).mark, "default");
  assert.deepEqual(inspectM484ManagedBinding(clean, base, 14, "fn"), { mark: "default", action: { kind: "disabled" } });
  const action = { kind: "combination", modifier: 0xe0, usage: 4 } as const;
  const draft = editM484ManagedAssignment(clean, 14, action);
  assert.deepEqual(inspectM484ManagedBinding(draft, base, 14), { mark: "remap", action });
});

test("five mouse buttons and wheel directions encode identically on base and Fn", () => {
  const clean = image();
  for (const button of [1, 2, 4, 8, 16] as const) {
    const action = { kind: "mouse", button } as const;
    const baseDraft = editM484ManagedAssignment(clean, 68, action);
    const draft = editM484ManagedFn(baseDraft, 69, action, []);
    assert.deepEqual(draft.base.slice(68 * 4, 69 * 4), [0x12, 0, button, 0]);
    assert.deepEqual(draft.fn.slice(69 * 4, 70 * 4), [0x12, 0, button, 0]);
    assert.deepEqual(inspectM484ManagedBinding(draft, base, 69, "fn"), { mark: "remap", action });
    assert.deepEqual(parseM484ManagedKeymap(JSON.parse(JSON.stringify(draft)), identity), draft);
    assert.throws(() => editM484ManagedFn(clean, 69, action, [69]), /protected/);
  }
  for (const direction of [-1, 1] as const) {
    const action = { kind: "wheel", direction } as const;
    const draft = editM484ManagedFn(clean, 68, action, []);
    assert.deepEqual(draft.fn.slice(68 * 4, 69 * 4), [0x12, 1, direction === 1 ? 1 : 0xff, 0]);
    assert.deepEqual([...encodeM484ManagedKeymap(draft, identity)[14]!.slice(53, 57)], [0x12, 1, direction === 1 ? 1 : 0xff, 0]);
  }
  for (const binding of [[0x12, 0, 3, 0], [0x12, 0, 32, 0], [0x12, 1, 2, 0]]) {
    assert.throws(() => parseM484ManagedKeymap({ ...clean, fn: [...withM484KeymapBinding(Uint8Array.from(clean.fn), 68, Uint8Array.from(binding))] }, identity), /Unsupported/);
  }
  assert.throws(() => editM484ManagedAssignment(clean, 14, { kind: "media", code: 0xff }), /Unsupported/);
});

test("explicit disabled base keys and cleared Fn bindings retain safe full-image semantics", () => {
  const clean = image();
  const action = { kind: "disabled" } as const;
  const macro = { kind: "macro", events: [{ usage: 4, pressed: true, delayMs: 20 }, { usage: 4, pressed: false, delayMs: 0 }] } as const;
  let draft = editM484ManagedAssignment(clean, 46, macro);
  draft = editM484ManagedFn(draft, 68, macro, []);
  draft = editM484ManagedAssignment(draft, 46, action);
  assert.deepEqual(draft.disabledBase, [46]);
  assert.deepEqual(draft.base.slice(46 * 4, 47 * 4), [0, 0, 0, 0]);
  assert.deepEqual(inspectM484ManagedBinding(draft, base, 46), { mark: "remap", action });
  assert.equal(draft.macros[0]!.some(Boolean), false);
  assert.equal(draft.macros[1]!.some(Boolean), true);
  draft = editM484ManagedFn(draft, 68, action, []);
  assert.equal(draft.macros[1]!.some(Boolean), false);
  assert.deepEqual(draft.fn, clean.fn);
  assert.deepEqual(inspectM484ManagedBinding(draft, base, 68, "fn"), { mark: "default", action });
  assert.deepEqual(parseM484ManagedKeymap(JSON.parse(JSON.stringify(draft)), identity), draft);
  assert.deepEqual([...encodeM484ManagedKeymap(draft, identity)[3]!.slice(21, 25)], [0, 0, 0, 0]);
  assert.throws(() => parseM484ManagedKeymap({ ...draft, disabledBase: [] }, identity), /explicit/);
  assert.throws(() => parseM484ManagedKeymap({ ...draft, disabledBase: [46, 46] }, identity), /disabled/);
  assert.throws(() => parseM484ManagedKeymap({ ...clean, disabledBase: [46] }, identity), /disabled/);
  assert.throws(() => editM484ManagedAssignment(clean, 16, action), /physical/);
  assert.throws(() => editM484ManagedFn(clean, 68, action, [68]), /protected/);
  assert.throws(() => editM484ManagedAssignment(clean, 121, action), /reserved/);
  assert.deepEqual(editM484ManagedAssignment(draft, 46, "factory"), clean);
});

test("recovery removes unsupported RS while preserving verified base and Fn assignments", () => {
  const clean = image();
  const macro = { kind: "macro", events: [{ usage: 4, pressed: true, delayMs: 20 }, { usage: 4, pressed: false, delayMs: 0 }] } as const;
  let verified = editM484ManagedAssignment(clean, 69, macro);
  verified = editM484ManagedFn(verified, 46, { kind: "keyboard", usage: 0x68 }, []);
  verified = editM484ManagedFn(verified, 68, macro, []);
  verified = editM484ManagedFn(verified, 70, { kind: "tgl", usage: 4 }, []);
  verified = editM484ManagedFn(verified, 69, { kind: "mt", tapUsage: 13, holdUsage: 14, holdMs: 150 }, []);
  verified = editM484ManagedFn(verified, 91, { kind: "dks", thresholdsMm: [0.2, 3.6, 3.6, 0.2],
    actions: [{ usage: 13, steps: [1, 0, 0, 0] }, null, null, null] }, []);
  assert.doesNotThrow(() => validateM484ManagedInstallation(verified));
  const pair = addM484ManagedRapidSwitch(verified, 68, 70);
  assert.throws(() => validateM484ManagedInstallation(pair), /Rapid Switch/);
  const recovered = removeM484UnverifiedAssignments(pair);
  assert.deepEqual(recovered, verified);
  assert.doesNotThrow(() => validateM484ManagedInstallation(recovered));
  assert.equal(hasM484ManagedRapidSwitch(pair), true);
  assert.deepEqual(removeM484UnverifiedAssignments(verified), verified);
});
