import assert from "node:assert/strict";
import { test } from "node:test";
import { REDRAGON_K721WRB_LAYOUT } from "./layout.ts";
import {
  encodeM484KeymapPage, encodeM484OrdinaryBinding, m484FactoryKeymap, m484KeymapBinding,
  M484_KEYMAP_PLANE_SIZE, withM484KeymapBinding,
} from "./keymap-pages.ts";

const identity = {
  board: "M484", hardwareCode: "22", deviceClass: "KB", makerCode: "FR", product: "7272USZAXNHJHERGB",
  firmware: "V1_13_00", build: "Aug 19 2024 13:42:28",
};
const factory = m484FactoryKeymap(identity)!;
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

test("the factory base plane covers every populated position and exactly reproduces the tested page", () => {
  assert.equal(factory.source, "factory");
  assert.equal(m484FactoryKeymap({ ...identity, build: "Aug 20 2024 13:42:28" }), undefined);
  assert.equal(m484FactoryKeymap({ ...identity, product: "7272USXYXNHJHERGB" }), undefined);
  for (const key of REDRAGON_K721WRB_LAYOUT.keys) {
    const binding = m484KeymapBinding(factory.base, key.index);
    if (key.factoryUsage !== null) assert.deepEqual(binding, Uint8Array.of(0, key.factoryUsage, 0, 0), key.code);
    else assert.deepEqual(binding, Uint8Array.of(key.code === "KeyFn" ? 1 : 0, 0, 0, 0), key.code);
  }
  assert.equal(hex(encodeM484KeymapPage("base", 1, factory.base)),
    "1800000138004500000000000007120000071100000710000002020000030100000300000000350000001e0000001f00000020000000210000002200000000");
  const f13 = withM484KeymapBinding(factory.base, 16, encodeM484OrdinaryBinding({ kind: "keyboard", usage: 0x68 }));
  assert.equal(hex(encodeM484KeymapPage("base", 1, f13)),
    "1800000138004500000000000000680000071100000710000002020000030100000300000000350000001e0000001f00000020000000210000002200000000");
});

test("rejects vendor Default zero records on any populated base page", () => {
  const vendorDefault = factory.base.slice();
  for (const key of REDRAGON_K721WRB_LAYOUT.keys) {
    if (key.factoryUsage !== null) vendorDefault.fill(0, key.index * 4, key.index * 4 + 4);
  }
  assert.throws(() => encodeM484KeymapPage("base", 1, vendorDefault), /slot 14/);
  assert.throws(() => encodeM484KeymapPage("base", 6, vendorDefault), /slot 88/);
  assert.equal(hex(m484KeymapBinding(factory.base, 91)), "001b0000");
  assert.equal(hex(m484KeymapBinding(vendorDefault, 91)), "00000000");
});

test("page encoding preserves opaque neighbouring bytes and uses the correct bank", () => {
  const raw = Uint8Array.of(0x7f, 0xaa, 0xbb, 0xcc);
  const base = withM484KeymapBinding(factory.base, 15, raw);
  const fn = withM484KeymapBinding(new Uint8Array(M484_KEYMAP_PLANE_SIZE), 131, raw);
  const edited = withM484KeymapBinding(base, 18, encodeM484OrdinaryBinding({ kind: "media", code: 0x13 }));
  const basePage = encodeM484KeymapPage("base", 1, edited);
  const fnPage = encodeM484KeymapPage("fn", 9, fn);
  assert.equal(hex(basePage.subarray(0, 5)), "1800000138");
  assert.equal(hex(basePage.subarray(9, 13)), "7faabbcc");
  assert.equal(hex(fnPage.subarray(0, 5)), "1802000918");
  assert.equal(hex(fnPage.subarray(25, 29)), "7faabbcc");
});

test("explicit disabled base binding is allowed without accepting sparse vendor defaults", () => {
  const disabled = withM484KeymapBinding(factory.base, 46, encodeM484OrdinaryBinding({ kind: "disabled" }));
  assert.throws(() => encodeM484KeymapPage("base", 3, disabled), /slot 46/);
  const frame = encodeM484KeymapPage("base", 3, disabled, [46]);
  assert.equal(hex(frame.subarray(21, 25)), "00000000");
  assert.throws(() => encodeM484KeymapPage("base", 3, factory.base, [46]), /disabled/);
  const bad = withM484KeymapBinding(disabled, 121, new Uint8Array(4));
  assert.throws(() => encodeM484KeymapPage("base", 8, bad, [46, 121]), /disabled/);
});
