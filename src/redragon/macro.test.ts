import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeM484MacroSlot } from "./macro.ts";

test("macro slot serialization preserves the complete record and exact page framing", () => {
  const record = Uint8Array.from({ length: 256 }, (_, i) => i);
  const frames = encodeM484MacroSlot(2, record);
  assert.equal(frames.length, 5);
  for (const [page, frame] of frames.entries()) {
    const length = page === 4 ? 24 : 58;
    assert.equal(frame.length, 63);
    assert.deepEqual([...frame.subarray(0, 5)], [0x19, 2, 0, page, length]);
    assert.deepEqual(frame.subarray(5, 5 + length), record.subarray(page * 58, page * 58 + length));
    assert.ok(frame.subarray(5 + length).every(byte => byte === 0));
  }
  assert.throws(() => encodeM484MacroSlot(10, record), /slot/);
  assert.throws(() => encodeM484MacroSlot(0, new Uint8Array(255)), /record/);
});
