import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeM484AdvancedRecord, encodeM484AdvancedRecord, type M484AdvancedAssignment } from "./advanced-record.ts";

const mt = { kind: "mt", tapUsage: 5, holdUsage: 4, holdMs: 150 } as const;
const tgl = { kind: "tgl", usage: 6 } as const;
const dks = {
  kind: "dks", thresholdsMm: [1.5, 3.6, 3.6, 1.5], actions: [
    { usage: 5, steps: [1, 0, 0, 1] }, null, { usage: 4, steps: [0, 2, 2, 0] }, { usage: 6, steps: [2, 3, 0, 0] },
  ],
} as const satisfies M484AdvancedAssignment;

test("MT record encodes hold before tap and uses 10 ms ticks", () => {
  const record = encodeM484AdvancedRecord(mt);
  assert.equal(record.length, 50);
  assert.deepEqual([...record.subarray(0, 10)], [2, 0, 4, 0, 0, 0, 5, 0, 0, 15]);
  assert.ok(record.subarray(10).every(byte => byte === 0));
  assert.deepEqual(decodeM484AdvancedRecord(record), mt);
  assert.throws(() => encodeM484AdvancedRecord({ ...mt, holdMs: 151 }), /duration/);
  assert.throws(() => encodeM484AdvancedRecord({ ...mt, tapUsage: 0 }), /usage/);
});

test("DKS record keeps four threshold positions and four rows with sparse actions", () => {
  const record = encodeM484AdvancedRecord(dks);
  assert.deepEqual([...record.subarray(0, 5)], [1, 15, 36, 36, 15]);
  assert.deepEqual([...record.subarray(5, 13)], [0, 5, 0, 0, 1, 0, 0, 1]);
  assert.ok(record.subarray(13, 21).every(byte => byte === 0));
  assert.deepEqual([...record.subarray(21, 29)], [0, 4, 0, 0, 0, 2, 2, 0]);
  assert.deepEqual([...record.subarray(29, 37)], [0, 6, 0, 0, 2, 3, 0, 0]);
  assert.ok(record.subarray(37).every(byte => byte === 0));
  assert.deepEqual(decodeM484AdvancedRecord(record), dks);
  assert.throws(() => encodeM484AdvancedRecord({ ...dks, thresholdsMm: [3.6, 1.5, 3.6, 1.5] }), /thresholds/);
  assert.throws(() => encodeM484AdvancedRecord({ ...dks, thresholdsMm: [1.5, 3.6, 1.5, 3.6] }), /thresholds/);
  assert.throws(() => encodeM484AdvancedRecord({ ...dks, thresholdsMm: [1.55, 3.6, 3.6, 1.5] }), /thresholds/);
  assert.throws(() => encodeM484AdvancedRecord({ ...dks, actions: [] }), /actions/);
  assert.throws(() => encodeM484AdvancedRecord({ ...dks, actions: [{ usage: 5, steps: [0, 3, 0, 0] }] }), /steps/);
});

test("TGL stores one toggle action and leaves unknown record types alone", () => {
  const record = encodeM484AdvancedRecord(tgl);
  assert.deepEqual([...record.subarray(0, 5)], [3, 0, 6, 0, 0]);
  assert.ok(record.subarray(5).every(byte => byte === 0));
  assert.deepEqual(decodeM484AdvancedRecord(record), tgl);
  assert.equal(decodeM484AdvancedRecord(record.subarray(0, 49)), undefined);
  record[1] = 0x12;
  assert.equal(decodeM484AdvancedRecord(record), undefined);
  record[0] = 0xff;
  assert.equal(decodeM484AdvancedRecord(record), undefined);
});

test("RS stores two physical key descriptors and uses sparse matrix coordinates", () => {
  const rs = { kind: "rs", keys: [{ index: 68, usage: 4 }, { index: 70, usage: 7 }] } as const;
  const record = encodeM484AdvancedRecord(rs);
  assert.deepEqual([...record.subarray(0, 13)], [4, 0, 4, 0, 0, 3, 2, 0, 7, 0, 0, 3, 4]);
  assert.deepEqual(decodeM484AdvancedRecord(record), rs);
  record[12] = 22;
  assert.equal(decodeM484AdvancedRecord(record), undefined);
  assert.throws(() => encodeM484AdvancedRecord({ ...rs, keys: [rs.keys[0], rs.keys[0]] }), /different keys/);
});

test("RKRT keeps press and release actions in their separate four-byte records", () => {
  const rkrt = { kind: "rkrt", pressUsage: 0x68, releaseUsage: 0x69 } as const;
  const record = encodeM484AdvancedRecord(rkrt);
  assert.deepEqual([...record.subarray(0, 11)], [5, 0, 0x68, 0, 0, 0, 0, 0, 0x69, 0, 0]);
  assert.deepEqual(decodeM484AdvancedRecord(record), rkrt);
  assert.throws(() => encodeM484AdvancedRecord({ ...rkrt, releaseUsage: 0 }), /usage/);
});
