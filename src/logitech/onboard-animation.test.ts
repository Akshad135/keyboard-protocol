import assert from "node:assert/strict";
import test from "node:test";
import { encodeLogitechAnimation, uploadLogitechAnimation } from "./onboard-animation.ts";

test("onboard animation creates a complete RGB-only transfer and verifies each acknowledgement", async () => {
  const colors = [{ zone: 1, red: 255, green: 0, blue: 0 }];
  const data = encodeLogitechAnimation({ name: "Aurora", frameMs: 120, frames: [{ colors }] }, new Uint8Array(16));
  assert.deepEqual([...data.slice(0x4b, 0x50)], [0x1b, 1, 255, 0, 0]);
  assert.deepEqual([...data.slice(-16)], [3, ...new Uint8Array(15)]);
  let count = 0;
  await uploadLogitechAnimation(async (fn, bytes) => {
    if (fn === 4) {
      assert.deepEqual(bytes.slice(0, 2), [4, 1]);
      assert.equal(new TextDecoder().decode(Uint8Array.from(bytes.slice(2))), "RGB_V0000");
      return Uint8Array.of(0, 0, 0, 0, 1);
    }
    count++;
    assert.equal(fn, count % 4);
    assert.equal(bytes.length, 16);
    return Uint8Array.of(0, 0, count >> 8, count & 255, count === data.length / 16 ? 2 : 1);
  }, 1, data, async () => {});
  assert.equal(count, data.length / 16);
});

test("onboard animation frames must all hold the same keys", () => {
  const key = (zone: number) => ({ zone, red: 255, green: 0, blue: 0 });
  assert.throws(() => encodeLogitechAnimation({ name: "Grow", frameMs: 120, frames: [{ colors: [key(1)] }, { colors: [key(1), key(2)] }] }, new Uint8Array(16)), RangeError);
});
