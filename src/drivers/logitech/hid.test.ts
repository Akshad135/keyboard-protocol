import assert from "node:assert/strict";
import test from "node:test";

import { LogitechKeyboardHidClient } from "./hid.ts";
import { LOGITECH_LONG_REPORT_ID, LOGITECH_SHORT_REPORT_ID, LOGITECH_SOFTWARE_ID, LOGITECH_VENDOR_ID } from "@openmouse/keyboard-protocol/logitech";

const text = (value: string): number[] => [...Buffer.from(value, "ascii")];

function response(featureIndex: number, functionId: number, params: readonly number[], deviceIndex = 0xff): DataView {
  const data = new Uint8Array(19);
  data[0] = deviceIndex;
  data[1] = featureIndex;
  data[2] = (functionId << 4) | LOGITECH_SOFTWARE_ID;
  data.set(params, 3);
  return new DataView(data.buffer);
}

class FakeLogitechKeyboard {
  vendorId = LOGITECH_VENDOR_ID;
  productId = 0xc352;
  productName = "Logitech PRO X TKL";
  deviceIndex = 0xff;
  modelIds = [0xc352];
  opened = false;
  collections = [{ usagePage: 0xff00, usage: 2, inputReports: [], outputReports: [], featureReports: [], children: [] }];
  pollingCode = 3;
  rapidTrigger = false;
  keyPriority = true;
  brightness = 500;
  illuminationEnabled = true;
  supportsIllumination = true;
  controlIds = [0x00e4, 0x00e5];
  gameControls: number[] | null = null;
  controlMap = new Map([[0x00e4, 0x00e4], [0x00e5, 0x00e5]]);
  brightnessMax = 1000;
  supportsLegacyLighting = true;
  supportsRgbEffects = true;
  supportsPerKeyLighting = true;
  batteryVoltageMv: number | null = null;
  legacyReadback = true;
  legacyReadbackMatches = true;
  legacyParams = new Array(10).fill(0);
  legacyOrdinal = 0;
  rgbControl = 0;
  rgbEvents = 0;
  rgbTimers: number[] | null = null;
  rgbBoot: number[] | null = null;
  shortRgbConfigFails = false;
  onShortRgbConfigFailure: (() => void) | null = null;
  reachable = true;
  profileMode: number | null = null;
  rgbPower = 1;
  rgbEffectIds = [0, 1];
  perKeyMask = 0b00001110;
  writes: { reportId: number; featureIndex: number; functionId: number; params: number[] }[] = [];
  private listeners = new Set<(event: HIDInputReportEvent) => void>();

  async open(): Promise<void> { this.opened = true; }
  async close(): Promise<void> { this.opened = false; }
  activity(active: boolean): void {
    const data = response(8, 1, [Number(active)], this.deviceIndex);
    data.setUint8(2, 0x10);
    for (const listener of this.listeners) listener({ reportId: LOGITECH_LONG_REPORT_ID, data, device: this } as unknown as HIDInputReportEvent);
  }
  addEventListener(_type: "inputreport", listener: (event: HIDInputReportEvent) => void): void { this.listeners.add(listener); }
  removeEventListener(_type: "inputreport", listener: (event: HIDInputReportEvent) => void): void { this.listeners.delete(listener); }

  async sendFeatureReport(): Promise<void> { throw new Error("Logitech test device does not take feature reports."); }
  async receiveFeatureReport(): Promise<DataView> { throw new Error("Logitech test device does not take feature reports."); }

  async sendReport(reportId: number, source: BufferSource): Promise<void> {
    if (!this.reachable) throw new Error("Keyboard is out of radio range");
    const data = source instanceof ArrayBuffer
      ? new Uint8Array(source)
      : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    const featureIndex = data[1] ?? 0;
    const functionId = ((data[2] ?? 0) >> 4) & 0x0f;
    const params = [...data.slice(3)];
    this.writes.push({ reportId, featureIndex, functionId, params });
    if (this.shortRgbConfigFails && reportId === LOGITECH_SHORT_REPORT_ID && featureIndex === 8 && (functionId === 3 || functionId === 7)) {
      this.onShortRgbConfigFailure?.();
      throw new Error("Short report timed out");
    }
    const reply = this.reply(featureIndex, functionId, params);
    const event = { reportId: LOGITECH_LONG_REPORT_ID, data: reply, device: this } as unknown as HIDInputReportEvent;
    for (const listener of this.listeners) listener(event);
  }

  reply(featureIndex: number, functionId: number, params: number[]): DataView {
    if (featureIndex === 0 && functionId === 0) {
      const featureId = ((params[0] ?? 0) << 8) | (params[1] ?? 0);
      const unifiedBattery = this.batteryVoltageMv === null ? 2 : 0;
      const voltageBattery = this.batteryVoltageMv === null ? 0 : 2;
      const index = new Map([[0x0003, 1], [0x1004, unifiedBattery], [0x1001, voltageBattery], [0x8061, 3], [0x8040, 4], [0x1b08, 5], [0x1b04, 7], [0x8071, this.supportsRgbEffects ? 8 : 0],
        [0x1b10, this.gameControls ? 11 : 0], [0x4523, this.gameControls ? 12 : 0], [0x4540, this.gameControls ? 13 : 0]]).get(featureId)
        ?? (this.profileMode !== null && featureId === 0x8101 ? 10 : this.supportsPerKeyLighting && featureId === 0x8081 ? 6 : this.supportsLegacyLighting && featureId === 0x8070 ? 9 : 0);
      return response(0x00, 0, [index, 0x00, 0x01], this.deviceIndex);
    }
    if (featureIndex === 1) {
      if (functionId === 0) {
        const models = [...this.modelIds, 0, 0, 0].slice(0, 3).flatMap((id) => [(id >> 8) & 0xff, id & 0xff]).slice(0, 6);
        return response(1, 0, [0x02, 0x01, 0x02, 0x03, 0x04, 0x00, 0x08, ...models, 0x00, 0x01, 0x00], this.deviceIndex);
      }
      if (functionId === 1) {
        return response(1, 1, [0x00, 0x4b, 0x42, 0x44, 0x01, 0x23, 0x04, 0x56, 0x01], this.deviceIndex);
      }
      if (functionId === 2) {
        return response(1, 2, [...text("LT-0001"), 0], this.deviceIndex);
      }
    }
    if (featureIndex === 11 && this.gameControls) {
      if (functionId === 0) return response(11, 0, [this.gameControls.length], this.deviceIndex);
      const start = params[0] ?? 0;
      return response(11, 1, this.gameControls.slice(start, start + 8).flatMap(id => [id >> 8, id & 0xff]), this.deviceIndex);
    }
    if (featureIndex === 12) return response(12, functionId, functionId === 1 ? [5] : [], this.deviceIndex);
    if (featureIndex === 13) return response(13, 0, [15], this.deviceIndex);
    if (featureIndex === 2) {
      if (functionId === 0) {
        if (this.batteryVoltageMv !== null) {
          return response(2, 0, [(this.batteryVoltageMv >> 8) & 0xff, this.batteryVoltageMv & 0xff, 0x00], this.deviceIndex);
        }
        return response(2, 0, [0x0f, 0x03], this.deviceIndex);
      }
      if (functionId === 1) return response(2, 1, [78, 4, 1], this.deviceIndex);
    }
    if (featureIndex === 3) {
      if (functionId === 1) return response(3, 1, [0x00, 0b01001111], this.deviceIndex);
      if (functionId === 2) return response(3, 2, [this.pollingCode], this.deviceIndex);
      if (functionId === 3) {
        this.pollingCode = params[0] ?? 0;
        return response(3, 3, [], this.deviceIndex);
      }
    }
    if (featureIndex === 5) {
      if (functionId === 0) return response(5, 0, [1, 2, 3], this.deviceIndex);
      if (functionId === 1) return response(5, 1, [this.rapidTrigger ? 1 : 0], this.deviceIndex);
      if (functionId === 2) {
        this.rapidTrigger = (params[0] ?? 0) !== 0;
        return response(5, 2, [], this.deviceIndex);
      }
      if (functionId === 4) return response(5, 4, [this.keyPriority ? 1 : 0], this.deviceIndex);
      if (functionId === 5) {
        this.keyPriority = (params[0] ?? 0) !== 0;
        return response(5, 5, [], this.deviceIndex);
      }
    }
    if (featureIndex === 10 && functionId === 6) {
      if (params[0] === 5) this.profileMode = 0;
      if (params[0] === 3) this.profileMode = 1;
      if (params[0] === 15) this.profileMode = 3;
      return response(10, 6, [this.profileMode ?? 0, 0, 1], this.deviceIndex);
    }
    if (featureIndex === 8) {
      if (functionId === 0) {
        if ((params[0] ?? 0) === 0xff) return response(8, 0, [0, 0, 1, 0, this.rgbBoot ? 1 : 0], this.deviceIndex);
        if ((params[1] ?? 0) === 0xff) return response(8, 0, [0, 0, 0, 1, this.rgbEffectIds.length, 0, 0, 0], this.deviceIndex);
        const effect = params[1] ?? 0;
        const id = this.rgbEffectIds[effect] ?? 0;
        return response(8, 0, [0, effect, 0, id, ...(id === 0x16 ? [0xdc, 0xe1] : [0, 0]), 0, 30], this.deviceIndex);
      }
      if (functionId === 3 && this.rgbBoot) {
        const mode = params[0] ?? 0;
        if (mode === 1) this.rgbBoot = params.slice(3, 10);
        return response(8, 3, [mode, 0, 1, ...this.rgbBoot], this.deviceIndex);
      }
      if (functionId === 8) {
        const mode = params[0] ?? 0;
        if (mode === 1) this.rgbPower = params[1] ?? 0;
        return response(8, 8, [mode, this.rgbPower], this.deviceIndex);
      }
      if (functionId === 5) {
        const mode = params[0] ?? 0;
        if (mode === 1) {
          this.rgbControl = params[1] ?? 0;
          this.rgbEvents = params[2] ?? 0;
        }
        return response(8, 5, [mode, this.rgbControl, this.rgbEvents], this.deviceIndex);
      }
      if (functionId === 7 && this.rgbTimers) {
        const mode = params[0] ?? 0;
        if (mode === 1) this.rgbTimers = params.slice(1, 7);
        return response(8, 7, [mode, ...this.rgbTimers], this.deviceIndex);
      }
      if (functionId === 1) return response(8, 1, [...params], this.deviceIndex);
    }
    if (featureIndex === 9) {
      if (functionId === 0) return response(9, 0, [2, 0, 0, 0, this.legacyReadback ? 1 : 0], this.deviceIndex);
      if (functionId === 1) return response(9, 1, [params[0] ?? 0, 0, (params[0] ?? 0) + 1, 3, 0], this.deviceIndex);
      if (functionId === 2) {
        const zone = params[0] ?? 0;
        const ordinal = params[1] ?? 0;
        return response(9, 2, [zone, ordinal, 0, zone === 1 && ordinal === 2 ? 1 : 3, 0, 0, 0, 0], this.deviceIndex);
      }
      if (functionId === 3) {
        this.legacyOrdinal = params[1] ?? 0;
        this.legacyParams = params.slice(2, 12);
        return response(9, 3, [], this.deviceIndex);
      }
      if (functionId === 14) {
        return response(9, 14, [params[0] ?? 0, this.legacyOrdinal, ...(this.legacyReadbackMatches ? this.legacyParams : new Array(10).fill(0))], this.deviceIndex);
      }
    }
    if (featureIndex === 7) {
      if (functionId === 0) return response(7, 0, [this.controlIds.length], this.deviceIndex);
      if (functionId === 1) {
        const position = params[0] ?? 0;
        const id = this.controlIds[position] ?? 0;
        return response(7, 1, [(id >> 8) & 0xff, id & 0xff, 0, 0, 0x10, 0, 4, 0x08], this.deviceIndex);
      }
      if (functionId === 2) {
        const id = ((params[0] ?? 0) << 8) | (params[1] ?? 0);
        const target = this.controlMap.get(id) ?? id;
        return response(7, 2, [(id >> 8) & 0xff, id & 0xff, 0, (target >> 8) & 0xff, target & 0xff, 0], this.deviceIndex);
      }
      if (functionId === 3) {
        const id = ((params[0] ?? 0) << 8) | (params[1] ?? 0);
        const target = ((params[3] ?? 0) << 8) | (params[4] ?? 0);
        this.controlMap.set(id, target);
        return response(7, 3, [], this.deviceIndex);
      }
    }
    if (featureIndex === 6) {
      if (functionId === 0) {
        const page = params[1] ?? 0;
        return response(6, 0, [0, 0, page === 0 ? this.perKeyMask : 0, ...new Array(11).fill(0)], this.deviceIndex);
      }
      if (functionId === 6) return response(6, 6, [...params], this.deviceIndex);
      // fn 1 only acknowledges the setter: no zone echo in the reply.
      if (functionId === 1) return response(6, 1, [], this.deviceIndex);
      if (functionId === 7) return response(6, 7, [], this.deviceIndex);
    }
    if (featureIndex === 4) {
      if (functionId === 0) return response(4, 0, [(this.brightnessMax >> 8) & 0xff, this.brightnessMax & 0xff, 0x64, this.supportsIllumination ? 0x04 : 0x00, 0x00, 0x00, 0x00], this.deviceIndex);
      if (functionId === 1) return response(4, 1, [(this.brightness >> 8) & 0xff, this.brightness & 0xff], this.deviceIndex);
      if (functionId === 2) {
        this.brightness = ((params[0] ?? 0) << 8) | (params[1] ?? 0);
        return response(4, 2, [], this.deviceIndex);
      }
      if (functionId === 3) return response(4, 3, [this.illuminationEnabled ? 1 : 0], this.deviceIndex);
      if (functionId === 4) {
        this.illuminationEnabled = (params[0] ?? 0) !== 0;
        return response(4, 4, [], this.deviceIndex);
      }
    }
    // HID++ 2.0 error frame echoes the failing request: [devIx, 0xff, reqFeatIx, reqFn|swId, errCode].
    const data = new Uint8Array(19);
    data[0] = this.deviceIndex;
    data[1] = 0xff;
    data[2] = featureIndex;
    data[3] = (functionId << 4) | LOGITECH_SOFTWARE_ID;
    data[4] = 0x07;
    return new DataView(data.buffer);
  }
}

class FakeMxKeys extends FakeLogitechKeyboard {
  override productId = 0xb35b;
  override productName = "MX Keys";
  override collections = [{ usagePage: 0xff43, usage: 1, inputReports: [], outputReports: [], featureReports: [], children: [] }];
  fnInverted = false;
  ignoreFnWrite = false;

  override reply(featureIndex: number, functionId: number, params: number[]): DataView {
    if (featureIndex === 0 && functionId === 0) {
      const featureId = ((params[0] ?? 0) << 8) | (params[1] ?? 0);
      const index = new Map([[0x0003, 1], [0x1000, 2], [0x40a3, 3]]).get(featureId) ?? 0;
      return response(0, 0, [index, 0, 0], this.deviceIndex);
    }
    if (featureIndex === 1 && functionId === 0) {
      // Synthetic identity, with the original MX Keys' Bluetooth and Unifying IDs.
      return response(1, 0, [1, 0, 0, 0, 0, 0, 0x06, 0xb3, 0x5b, 0x40, 0x8a, 0, 0, 0, 0], this.deviceIndex);
    }
    if (featureIndex === 2 && functionId === 0) return response(2, 0, [50, 20, 0], this.deviceIndex);
    if (featureIndex === 3) {
      assert.equal(params[0], 0xff, "request must address the current host");
      if (functionId === 1 && !this.ignoreFnWrite) this.fnInverted = params[1] === 1;
      return response(3, functionId, [1, Number(this.fnInverted), 1, 1], this.deviceIndex);
    }
    return super.reply(featureIndex, functionId, params);
  }
}

test("MX Keys is detected directly over Bluetooth and reads battery and host Fn state", async () => {
  const device = new FakeMxKeys() as unknown as HIDDevice;
  assert.equal(LogitechKeyboardHidClient.isSupported(device), true);
  const client = new LogitechKeyboardHidClient(device);
  const status = await client.readStatus();
  assert.equal(status.name, "MX Keys");
  assert.equal(status.connectionType, "Wireless");
  assert.equal(status.logitech?.productId, 0xb35b);
  assert.equal(status.logitech?.battery?.percent, 50);
  assert.equal(status.logitech?.fnInversion, false);
  await client.close();
});

test("MX Keys is detected behind a Unifying receiver and changes Fn state for the current host", async () => {
  const device = new FakeMxKeys();
  device.productId = 0xc52b;
  device.deviceIndex = 2;
  device.collections = [{ ...device.collections[0]!, usagePage: 0xff00, usage: 2 }];
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const status = await client.readStatus();
  assert.equal(status.name, "MX Keys");
  assert.equal(status.connectionDetail, "Unifying receiver");
  assert.deepEqual(status.logitech?.modelIds, [0xb35b, 0x408a]);
  assert.equal(await client.setFnInversion(true), true);
  assert.equal(await client.setFnInversion(false), false);
  const writes = device.writes.filter(packet => packet.featureIndex === 3 && packet.functionId === 1);
  assert.deepEqual(writes.map(packet => packet.params.slice(0, 3)), [[0xff, 1, 0], [0xff, 0, 0]]);
  await client.close();
});

test("MX Keys reports a multi-host Fn write that did not take effect", async () => {
  const device = new FakeMxKeys();
  device.ignoreFnWrite = true;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await assert.rejects(client.setFnInversion(true), /did not confirm/);
  await client.close();
});

test("MX Keys is identified by its wireless product id on a shared Unifying receiver", async () => {
  const device = new FakeMxKeys();
  device.productId = 0xc52b;
  device.deviceIndex = 2;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice, {
    slot: 2,
    productId: 0x408a,
    longReports: true,
    open: () => device.open(),
    async request(_reportId, body) {
      assert.equal(body[0], 2);
      return new Uint8Array(device.reply(body[1]!, body[2]! >> 4, [...body.subarray(3)]).buffer);
    },
  });
  const status = await client.readStatus();
  assert.equal(status.name, "MX Keys");
  assert.equal(status.logitech?.productId, 0x408a);
  await client.close();
});

test("the Logitech client reads identity, battery, report rate and brightness over HID++", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const status = await client.readStatus();
  assert.equal(status.brand, "Logitech");
  assert.equal(status.name, "PRO X TKL");
  assert.equal(status.firmwareVersion, "1.23");
  assert.equal(status.serial, "LT-0001");
  assert.equal(status.logitech?.unitId, "01020304");
  assert.equal(status.logitech?.battery?.percent, 78);
  assert.equal(status.logitech?.pollingRateHz, 1000);
  assert.deepEqual(status.logitech?.supportedPollingRates, [125, 250, 500, 1000, 8000]);
  assert.equal(status.logitech?.brightness?.value, 500);
  assert.deepEqual(status.logitech?.analog?.capabilities?.slice(0, 3), Uint8Array.from([1, 2, 3]));
  assert.equal(status.logitech?.analog?.rapidTrigger, false);
  assert.equal(status.logitech?.analog?.keyPriority, true);
  assert.deepEqual(status.logitech?.lighting?.zones, [1, 2, 3]);
  assert.equal(status.logitech?.controls, null);
  assert.equal(status.logitech?.lighting?.rgbZones.length, 1);
  assert.equal(status.logitech?.lighting?.rgbZones[0]?.effects.length, 2);
  assert.equal((await client.readControls())?.length, 2);
  assert.equal(status.logitech?.brightness?.max, 1000);
  assert.equal(status.pollingRateHz, 1000);
  assert.deepEqual(status.supportedPollingRates, [125, 250, 500, 1000, 8000]);
  assert.deepEqual(status.brightness, { value: 500, min: status.logitech?.brightness?.min, max: 1000 });
  await client.close();
});

test("G915 X TKL Game Mode writes a long bitmap in reported control order and preserves factory blocks", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc547;
  device.deviceIndex = 2;
  device.modelIds = [0x40b6];
  device.gameControls = new Array(128).fill(0);
  for (const [position, id] of [[58, 0x010d], [98, 0x004f], [102, 0x018c], [115, 0x0159], [116, 0x0184], [123, 0x018a]] as const) {
    device.gameControls[position] = id;
  }
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const status = await client.readStatus();
  assert.deepEqual(status.logitech?.gameMode, { active: true, controls: device.gameControls, layoutCode: 15 });
  const gameWrites = () => device.writes.filter(packet => packet.featureIndex === 12 && packet.functionId === 0);
  assert.equal(gameWrites().length, 0);
  await assert.rejects(client.setGameModeDisabledKeys([0x0187]), /not available/);
  assert.equal(gameWrites().length, 0);
  await client.setGameModeDisabledKeys([0x010d]);
  await client.setGameModeDisabledKeys([]);
  const [withCaps, factory] = gameWrites();
  assert.equal(withCaps?.reportId, LOGITECH_LONG_REPORT_ID);
  assert.deepEqual(withCaps?.params, [0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0x44, 0, 0x18, 8]);
  assert.deepEqual(factory?.params, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x44, 0, 0x18, 8]);
  await client.close();
});

test("An explicit status refresh retries RGB discovery after an incomplete read", async () => {
  const device = new FakeLogitechKeyboard();
  device.supportsPerKeyLighting = false;
  device.supportsLegacyLighting = false;
  device.supportsRgbEffects = false;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  assert.equal((await client.readStatus()).logitech?.lighting, null);
  device.supportsRgbEffects = true;
  assert.equal((await client.readStatus()).logitech?.lighting, null);
  assert.equal((await client.readStatus({ refreshFeatures: true })).logitech?.lighting?.rgbZones.length, 1);
  await client.close();
});

test("RGB effects remain discoverable without per-key or legacy lighting", async () => {
  const device = new FakeLogitechKeyboard();
  device.supportsPerKeyLighting = false;
  device.supportsLegacyLighting = false;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const status = await client.readStatus();
  assert.deepEqual(status.logitech?.lighting?.zones, []);
  assert.equal(status.logitech?.lighting?.rgbZones[0]?.effects.length, 2);
  await client.setRgbEffect("Static", { red: 8, green: 16, blue: 32 });
  assert.ok(device.writes.some(write => write.featureIndex === 8 && write.functionId === 1));
  await client.close();
});

test("setPollingRate writes the discriminant and verifies the read-back", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  assert.equal(await client.setPollingRate(500), 500);
  const write = device.writes.find((entry) => entry.featureIndex === 3 && entry.functionId === 3);
  assert.deepEqual(write?.params.slice(0, 1), [2]);
  await client.close();
});

test("setBrightness writes big-endian and verifies the read-back", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  assert.equal(await client.setBrightness(750), 750);
  const write = device.writes.find((entry) => entry.featureIndex === 4 && entry.functionId === 2);
  assert.deepEqual(write?.params.slice(0, 2), [0x02, 0xee]);
  await client.close();
});

test("illumination toggles independently of brightness when advertised", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  assert.equal(await client.setIllumination(false), false);
  assert.equal(device.brightness, 500);
  assert.equal(device.illuminationEnabled, false);
  assert.deepEqual(device.writes.find((entry) => entry.featureIndex === 4 && entry.functionId === 4)?.params.slice(0, 3), [0, 0, 0]);
  assert.equal((await client.readStatus()).logitech?.brightness?.illuminationEnabled, false);
  await client.close();
});

test("illumination writes require the advertised capability", async () => {
  const device = new FakeLogitechKeyboard();
  device.supportsIllumination = false;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await assert.rejects(client.setIllumination(false), /does not advertise illumination control/);
  assert.equal(device.writes.some((entry) => entry.featureIndex === 4 && entry.functionId === 4), false);
  await client.close();
});

test("0x8081 stages separate advertised zone colours and commits once with a payload-free ack", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await client.setZoneColors([{ zone: 1, red: 255, green: 0, blue: 0 }, { zone: 2, red: 0, green: 0, blue: 255 }]);
  const stage = device.writes.find((entry) => entry.featureIndex === 6 && entry.functionId === 1);
  assert.deepEqual(stage?.params.slice(0, 8), [1, 255, 0, 0, 2, 0, 0, 255]);
  assert.equal(device.writes.filter((entry) => entry.featureIndex === 6 && entry.functionId === 7).length, 1);
  await assert.rejects(client.setZoneColors([{ zone: 9, red: 1, green: 2, blue: 3 }]), /does not advertise/);
  await client.close();
});

test("1B04 remaps a control only when the device allows the target", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const controls = await client.remapControl(0x00e4, 0x00e5);
  assert.equal(controls.find((control) => control.controlId === 0x00e4)?.mappedTo, 0x00e5);
  await assert.rejects(client.remapControl(0x00e4, 0x00ff), /cannot be remapped/);
  await client.close();
});

test("0x8071 applies a static effect to every cluster that advertises it", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await client.setRgbEffect("Static", { red: 1, green: 2, blue: 3 }, 1000);
  const write = device.writes.find((entry) => entry.featureIndex === 8 && entry.functionId === 1);
  assert.deepEqual(write?.params.slice(0, 6), [0, 1, 1, 2, 3, 2]);
  await client.close();
});

test("0x8071 rejects an effect no cluster advertises without writing", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await assert.rejects(client.setRgbEffect("Wave"), /No Logitech RGB cluster advertises the Wave effect/);
  assert.equal(device.writes.filter((entry) => entry.featureIndex === 8 && entry.functionId === 1).length, 0);
  assert.equal(device.rgbControl, 0);
  await client.close();
});

test("0x8071 preserves timer flags and verifies an updated inactivity timeout", async () => {
  const device = new FakeLogitechKeyboard();
  device.rgbTimers = [0x12, 0x34, 0, 60, 1, 0x2c];
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  assert.deepEqual((await client.readStatus()).logitech?.lighting?.timers, { dimAfterSeconds: 60, offAfterDimSeconds: 300 });
  const requested = { dimAfterSeconds: 90, offAfterDimSeconds: null };
  assert.deepEqual(await client.setRgbTimers(requested), requested);
  assert.deepEqual(device.rgbTimers, [0x12, 0x34, 0, 90, 0xff, 0xff]);
  assert.deepEqual((await client.readStatus()).logitech?.lighting?.timers, requested);
  await assert.rejects(client.setRgbTimers({ ...requested, dimAfterSeconds: 65535 }), RangeError);
  assert.equal(device.writes.filter(write => write.featureIndex === 8 && write.functionId === 7 && write.params[0] === 1).length, 1);
  await client.close();
});

test("0x8071 sends idle effects to the selected cluster without changing other control flags", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await assert.rejects(client.setRgbEffect("Off", undefined, undefined, { cluster: 0, target: "idle" }));
  device.rgbTimers = [0, 0, 0, 60, 1, 0x2c];
  device.rgbControl = 4;
  device.rgbEvents = 2;
  await client.setRgbEffect("Off", undefined, undefined, { cluster: 0, target: "idle" });
  assert.equal(device.rgbControl, 5);
  assert.equal(device.rgbEvents, 2);
  const effects = device.writes.filter(write => write.featureIndex === 8 && write.functionId === 1);
  assert.equal(effects.length, 1);
  assert.equal(effects[0]?.params[0], 0);
  assert.equal(effects[0]?.params[12], 5);
  await client.close();
});

test("G915 X TKL preserves and verifies both nonvolatile startup colors", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc357;
  device.modelIds = [0xc357];
  device.rgbBoot = [1, 255, 0, 129, 128, 170, 255];
  device.rgbTimers = [0, 0, 0, 60, 1, 44];
  device.shortRgbConfigFails = true;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const lighting = (await client.readStatus()).logitech?.lighting;
  const old = lighting?.startup;
  assert.ok(old?.enabled);
  assert.deepEqual(lighting?.timers, { dimAfterSeconds: 60, offAfterDimSeconds: 300 });
  const next = { ...old, primary: { red: 0, green: 255, blue: 255 } };
  assert.deepEqual(await client.setStartupLighting(next), next);
  assert.deepEqual(device.rgbBoot, [1, 0, 255, 255, 128, 170, 255]);
  await client.setStartupLighting(next);
  assert.equal(device.writes.filter(write => write.featureIndex === 8 && write.functionId === 3 && write.params[0] === 1).length, 1);
  await client.close();
});

test("G915 X TKL claims host mode, encodes new effects, dims, turns off and replays on wake", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc357;
  device.modelIds = [0xc357];
  device.profileMode = 1;
  device.rgbTimers = [0, 0, 0, 10, 0, 1];
  device.rgbEffectIds = [0, 1, 0x15, 0x16];
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await client.setRgbEffect("Wave", undefined, 3011, { direction: 3 });
  assert.equal(device.profileMode, 0);
  assert.equal(device.rgbControl, 3);
  assert.equal(device.rgbEvents, 6);
  assert.equal(device.rgbPower, 1);
  const original = device.writes.find(write => write.featureIndex === 8 && write.functionId === 1);
  assert.deepEqual(original?.params.slice(0, 13), [0, 3, 0, 255, 0, 0, 0, 0, 11, 195, 100, 3, 1]);
  await client.setRgbEffect("Static", { red: 0, green: 255, blue: 255 }, undefined, { target: "idle", intensity: 30 });
  const idle = device.writes.find(write => write.featureIndex === 8 && write.functionId === 1 && write.params[12] === 5);
  assert.deepEqual(idle?.params.slice(0, 6), [0, 1, 0, 77, 77, 2]);
  assert.equal((await client.readStatus()).logitech?.lighting?.idleBrightness, 30);
  device.activity(false);
  await client.readStatus();
  assert.equal(device.rgbPower, 1);
  await new Promise(resolve => setTimeout(resolve, 20));
  await client.readStatus();
  assert.equal(device.rgbPower, 2);
  await new Promise(resolve => setTimeout(resolve, 20));
  await client.readStatus();
  assert.equal(device.rgbPower, 3);
  device.activity(true);
  await client.readStatus();
  assert.equal(device.rgbPower, 1);
  assert.equal(device.writes.filter(write => write.featureIndex === 8 && write.functionId === 1 && write.params[12] === 1).length, 2);
  const key = { zone: 1, red: 255, green: 0, blue: 0 };
  await client.setZoneColors([key]);
  key.green = 255;
  await client.updateZoneColors([{ zone: 1, red: 0, green: 0, blue: 255 }]);
  await assert.rejects(client.updateZoneColors([{ zone: 1, red: 255, green: 0, blue: 0 }, { zone: 1, red: 0, green: 0, blue: 255 }]), /Duplicate lighting zone 1/);
  const painted = device.writes.filter(write => write.featureIndex === 6 && write.functionId === 1).at(-1);
  assert.deepEqual(painted?.params.slice(0, 4), [1, 0, 0, 255]);
  await client.setRgbEffect("Static", { red: 0, green: 255, blue: 0 });
  assert.deepEqual(device.writes.filter(write => write.featureIndex === 10 && write.params[0] !== 0).map(write => write.params[0]), [5, 3, 5]);
  await client.close();
  assert.equal(device.rgbControl, 0);
  assert.equal(device.profileMode, 1);
});

test("G915 X TKL restores LIGHTSYNC ownership after an interrupted release", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc357;
  device.modelIds = [0xc357];
  device.profileMode = 1;
  device.rgbControl = 1;
  device.rgbTimers = [0, 0, 0, 60, 1, 44];
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await client.setRgbEffect("Static", { red: 0, green: 255, blue: 255 });
  assert.equal(device.rgbControl, 3);

  device.reachable = false;
  await client.close();
  assert.equal(device.opened, false);
  assert.equal(device.rgbControl, 3);

  device.reachable = true;
  await client.readStatus();
  assert.equal(device.rgbControl, 1);
  assert.equal(device.rgbEvents, 0);
  assert.equal(device.profileMode, 1);
  await client.close();
});

test("closing a LIGHTSYNC session cancels queued edits before releasing RGB ownership", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc357;
  device.modelIds = [0xc357];
  device.profileMode = 1;
  device.rgbTimers = [0, 0, 0, 60, 1, 44];
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await client.setRgbEffect("Static", { red: 0, green: 255, blue: 255 });

  const queued = client.setRgbEffect("Static", { red: 255, green: 0, blue: 0 });
  const closing = client.close();
  await assert.rejects(queued, /keyboard disconnected/);
  await closing;
  assert.equal(device.rgbControl, 0);
  assert.equal(device.writes.filter(write => write.featureIndex === 8 && write.functionId === 1).length, 1);
});

test("closing during a failed short LIGHTSYNC read does not retry on the closed device", async () => {
  const device = new FakeLogitechKeyboard();
  device.rgbTimers = [0, 0, 0, 60, 1, 44];
  device.shortRgbConfigFails = true;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  let closing: Promise<void> | undefined;
  device.onShortRgbConfigFailure = () => { closing ??= client.close(); };
  await assert.rejects(client.setRgbTimers({ dimAfterSeconds: 30, offAfterDimSeconds: 300 }), /keyboard disconnected/);
  await closing;
  assert.equal(device.opened, false);
  assert.equal(device.writes.filter(write => write.reportId === LOGITECH_LONG_REPORT_ID && write.featureIndex === 8 && write.functionId === 7).length, 0);
});

test("G915 X TKL leaves a previously active host profile in host mode on close", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc357;
  device.modelIds = [0xc357];
  device.profileMode = 0;
  device.rgbTimers = [0, 0, 0, 60, 1, 44];
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await client.setRgbEffect("Static", { red: 255, green: 0, blue: 0 });
  await client.close();
  assert.equal(device.rgbControl, 0);
  assert.equal(device.profileMode, 0);
  assert.ok(device.writes.every(write => write.featureIndex !== 10 || write.params[0] !== 3));
});

test("activating a G915 X TKL onboard profile returns LIGHTSYNC to the keyboard", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc547;
  device.deviceIndex = 2;
  device.opened = true;
  device.profileMode = 0;
  device.rgbControl = 3;
  device.rgbEvents = 5;
  const directory = Buffer.from("b83806b203018101406331dc3109080281014063f502350e090381014063006734cc0aff", "hex");
  const profile = Buffer.from("0101003c012cffffffffffffffffffffffffffffffffffffffffffffffff18ff008180aaff00006400000000000000000000000019ff008180aaff0000640000000000000000000000000300000000000000000000000044001808ffffffffffffffff", "hex");
  let file = directory;
  let reclaimOnSelect = false;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice, {
    slot: 2,
    productId: 0x40b6,
    longReports: true,
    async request(_reportId, body) {
      const feature = body[1];
      const fn = body[2] >> 4;
      const params = [...body.subarray(3)];
      const reply = (data: readonly number[]) => response(feature, fn, data, device.deviceIndex);
      if (feature === 10 && fn === 8) {
        file = params[1] === 0 ? directory : profile;
        return new Uint8Array(reply([]).buffer);
      }
      if (feature === 10 && fn === 12) {
        const offset = (params[0] << 8) | params[1];
        return new Uint8Array(reply([...file.subarray(offset, offset + 16)]).buffer);
      }
      if (feature === 10 && fn === 9) {
        assert.equal(device.rgbControl, 0, "LIGHTSYNC must be handed back before selecting the stored profile");
        if (reclaimOnSelect) device.rgbControl = 3;
        return new Uint8Array(reply([]).buffer);
      }
      return new Uint8Array(device.reply(feature, fn, params).buffer);
    },
  });
  await assert.rejects(client.activateOnboardProfile(4), RangeError);
  assert.equal(device.rgbControl, 3);
  assert.deepEqual(await client.activateOnboardProfile(1), { enabled: true, activeSlot: 1 });
  assert.equal(device.profileMode, 3);
  assert.equal(device.rgbControl, 0);
  assert.equal(device.rgbEvents, 0);

  reclaimOnSelect = true;
  await assert.rejects(client.activateOnboardProfile(1), /Software still controls the keyboard lighting/);
  await client.close();
});

test("G915 X TKL groups matching live colors into one volatile lighting frame", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc357;
  device.modelIds = [0xc357];
  device.profileMode = 1;
  device.rgbTimers = [0, 0, 0, 60, 1, 44];
  device.perKeyMask = 0b01111110;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const zones = [1, 2, 3, 4, 5, 6];
  await client.setZoneColors(zones.map(zone => ({ zone, red: 0, green: 0, blue: 0 })));
  const before = device.writes.length;
  await client.updateZoneColors(zones.map(zone => ({ zone, red: 0, green: 255, blue: 40 })), false);
  const writes = device.writes.slice(before);
  assert.deepEqual(writes.map(({ featureIndex, functionId }) => [featureIndex, functionId]), [[6, 6], [6, 7]]);
  assert.deepEqual(writes[0]?.params.slice(0, 9), [0, 255, 40, ...zones]);
  assert.equal(writes[1]?.params[0], 0);
  await client.close();
});

test("G915 X TKL encodes reactive ripple with its advertised effect and explicit period", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc357;
  device.modelIds = [0xc357];
  device.profileMode = 1;
  device.rgbTimers = [0, 0, 0, 60, 1, 44];
  device.rgbEffectIds = [0, 1, 0x17];
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const color = { red: 10, green: 40, blue: 225 };
  await assert.rejects(client.setRgbEffect("Ripple", color, 201), /2 to 200 ms/);
  assert.equal(device.rgbControl, 0);
  await client.setRgbEffect("Ripple", color, 85);
  const write = device.writes.find(entry => entry.featureIndex === 8 && entry.functionId === 1);
  assert.deepEqual(write?.params.slice(0, 13), [0, 2, 10, 40, 225, 255, 0, 0, 0, 85, 0, 0, 1]);
  await client.close();
});

test("0x8070 discovers zone-local fixed-colour ordinal, writes volatile long frame and reads RAM back", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const zones = await client.readLegacyZones();
  assert.equal(zones?.canReadEffect, true);
  assert.equal(zones?.zones[1]?.location, 2);
  assert.deepEqual(zones?.zones[1]?.effects.map((effect) => effect.id), [3, 3, 1]);
  assert.ok(device.writes.some((entry) => entry.featureIndex === 0 && entry.functionId === 0
    && entry.params[0] === 0x80 && entry.params[1] === 0x70));
  await client.setLegacyZoneColor(1, 0x12, 0x34, 0x56);
  const write = device.writes.find((entry) => entry.featureIndex === 9 && entry.functionId === 3);
  assert.equal(write?.reportId, LOGITECH_LONG_REPORT_ID);
  assert.deepEqual(write?.params, [1, 2, 0x12, 0x34, 0x56, ...new Array(11).fill(0)]);
  assert.ok(device.writes.some((entry) => entry.featureIndex === 9 && entry.functionId === 14 && entry.params[0] === 1 && entry.params[1] === 0));
  assert.deepEqual((await client.readStatus()).logitech?.lighting?.legacyZones.map((zone) => zone.index), [0, 1]);
  await client.close();
});

test("0x8070 legacy lighting is visible in status without a 0x8081 per-key feature", async () => {
  const device = new FakeLogitechKeyboard();
  device.supportsPerKeyLighting = false;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const lighting = (await client.readStatus()).logitech?.lighting;
  assert.deepEqual(lighting?.zones, []);
  assert.deepEqual(lighting?.legacyZones.map((zone) => zone.location), [1, 2]);
  assert.equal(lighting?.legacyEffectReadback, true);
  await client.close();
});

test("0x8070 refuses absent feature, absent read-back and unadvertised effects without writing", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  device.supportsLegacyLighting = false;
  await assert.rejects(client.setLegacyZoneColor(1, 1, 2, 3), /does not expose 0x8070/);
  await client.close();
  const unreadable = new FakeLogitechKeyboard();
  unreadable.legacyReadback = false;
  const unreadableClient = new LogitechKeyboardHidClient(unreadable as unknown as HIDDevice);
  await assert.rejects(unreadableClient.setLegacyZoneColor(1, 1, 2, 3), /does not advertise 0x8070 effect read-back/);
  await assert.rejects(unreadableClient.setLegacyZoneColor(0, 1, 2, 3), /does not advertise 0x8070 effect read-back/);
  assert.equal(unreadable.writes.filter((entry) => entry.featureIndex === 9 && entry.functionId === 3).length, 0);
  await unreadableClient.close();
  const noFixedColor = new FakeLogitechKeyboard();
  const noFixedClient = new LogitechKeyboardHidClient(noFixedColor as unknown as HIDDevice);
  await assert.rejects(noFixedClient.setLegacyZoneColor(0, 1, 2, 3), /does not advertise a fixed-colour effect/);
  await assert.rejects(noFixedClient.setLegacyZoneColor(2, 1, 2, 3), /does not advertise LED zone 2/);
  assert.equal(noFixedColor.writes.filter((entry) => entry.featureIndex === 9 && entry.functionId === 3).length, 0);
  await noFixedClient.close();
});

test("0x8070 reports a mismatched RAM read-back instead of claiming success", async () => {
  const device = new FakeLogitechKeyboard();
  device.legacyReadbackMatches = false;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await assert.rejects(client.setLegacyZoneColor(1, 1, 2, 3), /did not confirm the 0x8070 RAM effect/);
  await client.close();
});

test("0x8070 applies a discovered non-fixed effect with ten opaque bytes and verifies every byte", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const params = [0x12, 0x34, 0x13, 0x88, 1, 2, 3, 4, 5, 6];
  await client.setLegacyZoneEffect(1, 3, params);
  const write = device.writes.find((entry) => entry.featureIndex === 9 && entry.functionId === 3);
  assert.deepEqual(write?.params, [1, 0, ...params, 0, 0, 0, 0]);
  assert.equal(write?.reportId, LOGITECH_LONG_REPORT_ID);
  const active = await client.readLegacyZoneEffect(1);
  assert.equal(active.effectId, 3);
  assert.equal(active.effectOrdinal, 0);
  assert.deepEqual([...active.params], params);
  await assert.rejects(client.setLegacyZoneEffect(1, 3, [1, 2]), /exactly ten/);
  await assert.rejects(client.setLegacyZoneEffect(1, 3, [...params.slice(0, 9), 256]), /8-bit/);
  await client.close();
});

test("0x8081 paints a solid colour and commits the frame", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const lighting = await client.setSolidColor(255, 0, 0);
  assert.deepEqual(lighting.zones, [1, 2, 3]);
  const paint = device.writes.find((entry) => entry.featureIndex === 6 && entry.functionId === 6);
  assert.deepEqual(paint?.params.slice(0, 6), [255, 0, 0, 1, 2, 3]);
  assert.ok(device.writes.some((entry) => entry.featureIndex === 6 && entry.functionId === 7));
  await client.close();
});

test("1B08 rapid trigger and key priority are written and read back", async () => {
  const device = new FakeLogitechKeyboard();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  assert.equal(await client.setAnalogRapidTrigger(true), true);
  assert.equal(await client.setAnalogKeyPriority(false), false);
  assert.equal(device.rapidTrigger, true);
  assert.equal(device.keyPriority, false);
  await client.close();
});

test("a receiver is probed for a paired keyboard and reports its model", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc547;
  device.productName = "LIGHTSPEED receiver";
  device.deviceIndex = 1;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const status = await client.readStatus();
  assert.equal(status.name, "PRO X TKL");
  assert.equal(status.logitech?.productId, 0xc352);
  assert.equal(status.logitech?.receiverProductId, 0xc547);
  assert.equal(status.connectionType, "Wireless");
  await client.close();
});

test("0x1001 battery voltage is used when unifiedBattery is absent", async () => {
  const device = new FakeLogitechKeyboard();
  device.batteryVoltageMv = 4117;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const status = await client.readStatus();
  assert.equal(status.logitech?.battery?.voltageMv, 4117);
  assert.equal(status.logitech?.battery?.percent, 94);
  assert.equal(status.logitech?.battery?.status, "discharging");
  await client.close();
});

test("C547 discovery uses the G915 LIGHTSPEED identity when Bluetooth is listed first", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc547;
  device.deviceIndex = 1;
  device.modelIds = [0xb38b, 0x40b6, 0xc357];
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  assert.equal((await client.readStatus()).logitech?.productId, 0x40b6);
  await client.close();
});

test("identify names the receiver's keyboard from its identity block alone", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc547;
  device.deviceIndex = 1;
  device.modelIds = [0xb38b, 0x40b6, 0xc357];
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  assert.deepEqual(await client.identify(), { productId: 0x40b6, name: "G915 X LIGHTSPEED TKL" });
  assert.equal(device.writes.length, 2);
  await client.close();
});

test("a Logitech mouse product id is rejected", () => {
  const device = { ...new FakeLogitechKeyboard(), productId: 0xc094 };
  assert.equal(LogitechKeyboardHidClient.isSupported(device as unknown as HIDDevice), false);
});

test("a G915 receiver slot resolves to the catalogued G915 model ids", async () => {
  const device = new FakeLogitechKeyboard();
  device.productId = 0xc541;
  device.productName = "USB Receiver";
  device.deviceIndex = 1;
  device.modelIds = [0xb354, 0x407c, 0xc33e];
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const status = await client.readStatus();
  assert.equal(status.name, "G915");
  assert.equal(status.logitech?.productId, 0xb354);
  assert.deepEqual(status.logitech?.modelIds, [0xb354, 0x407c, 0xc33e]);
  await client.close();
});

for (const failingRead of ["lookup", "value"]) {
  test(`shared receiver retries a timed-out identity ${failingRead} once and leaves setters alone`, async () => {
    const device = new FakeLogitechKeyboard();
    device.productId = 0xc547;
    device.deviceIndex = 2;
    device.modelIds = [0x40b6, 0xc357];
    device.opened = true;
    let identityReads = 0;
    let brightnessWrites = 0;
    let persistentFailure = false;
    const timeout = () => Object.assign(new Error("radio timeout"), { name: "TimeoutError" });
    const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice, {
      slot: 2,
      productId: 0x40b6,
      longReports: true,
      async request(_reportId, body) {
        assert.equal(body[0], 2);
        const feature = body[1];
        const fn = body[2] >> 4;
        const identityLookup = feature === 0 && fn === 0 && body[3] === 0 && body[4] === 3;
        const identityValue = feature === 1 && fn === 0;
        if (failingRead === "lookup" ? identityLookup : identityValue) {
          identityReads += 1;
          if (identityReads === 1 || persistentFailure) throw timeout();
        }
        if (feature === 4 && fn === 2) {
          brightnessWrites += 1;
          throw timeout();
        }
        return new Uint8Array(device.reply(feature, fn, [...body.subarray(3)]).buffer);
      },
    });
    assert.equal((await client.readStatus()).name, "G915 X LIGHTSPEED TKL");
    assert.equal(identityReads, 2);
    await assert.rejects(client.setBrightness(300), { name: "TimeoutError" });
    assert.equal(brightnessWrites, 1);
    await client.close();
    assert.equal(device.opened, true);
    persistentFailure = true;
    await assert.rejects(client.readStatus(), { name: "TimeoutError" });
    assert.equal(identityReads, 4);
    await client.close();
  });
}

test("the first setter initializes the receiver slot without taking ownership of the physical handle", async () => {
  const receiver = new FakeLogitechKeyboard();
  receiver.productId = 0xc547;
  receiver.deviceIndex = 2;
  receiver.opened = true;
  const requests: number[] = [];
  let rejectTravel = false;
  const client = new LogitechKeyboardHidClient(receiver as unknown as HIDDevice, {
    slot: 2, productId: 0xc352, longReports: true,
    async request(reportId, body) {
      assert.equal(body[0], 2);
      requests.push(reportId);
      if (rejectTravel && body[1] === 5 && body[2] >> 4 === 3) {
        return Uint8Array.of(2, 0xff, body[1], body[2], 5, 0);
      }
      return new Uint8Array(receiver.reply(body[1], body[2] >> 4, Array.from(body.subarray(3))).buffer);
    },
  });
  await client.setBrightness(300);
  assert.equal(requests[0], LOGITECH_LONG_REPORT_ID);
  rejectTravel = true;
  await assert.rejects(client.setKeyTravelEvents(true), /keyboard rejected that request/);
  await client.close();
  assert.equal(receiver.opened, true);
});

test("closing a receiver endpoint discards a late feature lookup before it can send a setter", async () => {
  const receiver = new FakeLogitechKeyboard();
  receiver.productId = 0xc547;
  receiver.deviceIndex = 2;
  receiver.opened = true;
  let markStarted!: () => void;
  const started = new Promise<void>(resolve => { markStarted = resolve; });
  let allowReply!: () => void;
  const reply = new Promise<void>(resolve => { allowReply = resolve; });
  const requests: number[] = [];
  const client = new LogitechKeyboardHidClient(receiver as unknown as HIDDevice, {
    slot: 2, productId: 0xc352, longReports: true,
    async request(_reportId, body) {
      requests.push(body[1]);
      if (body[1] === 0) {
        markStarted();
        await reply;
      }
      return new Uint8Array(receiver.reply(body[1], body[2] >> 4, Array.from(body.subarray(3))).buffer);
    },
  });
  const result = assert.rejects(client.setBrightness(300), /disconnected/);
  await started;
  await client.close();
  allowReply();
  await result;
  assert.deepEqual(requests, [0]);
});

/**
 * A Unifying receiver with one K400-family keyboard that, like the older
 * firmware, does not implement 0x0003 deviceInformation. Only the receiver's
 * HID++ 1.0 pairing register can name it.
 */
class FakeUnifyingK400 {
  vendorId = LOGITECH_VENDOR_ID;
  productId = 0xc52b;
  productName = "USB Receiver";
  opened = false;
  slot = 2;
  wpid = 0x404d;
  fnFeature: 0x40a0 | 0x40a2 | null = 0x40a0;
  fnInverted = false;
  ignoreFnWrite = false;
  battery = [70, 50, 0];
  supportsSettings = true;
  disableCapabilities = 0x1d;
  disabledMask = 0x00;
  // 0x6501 fn 0 fields as read from a K400 Plus (firmware on wpid 0x404d).
  gestureFields: [number, number][] = [
    [0x42, 3], [0x41, 1], [0x41, 2], [0x04, 0], [0x22, 4], [0x80, 20], [0x8c, 33], [0xa3, 1],
    [0xa3, 2], [0xa1, 30], [0xa3, 10], [0x41, 5], [0x82, 44], [0x85, 45], [0xad, 42], [0xad, 43],
    [0x8f, 64], [0x8f, 65], [0x8f, 67], [0x42, 4], [0xaf, 84], [0x91, 34], [0x82, 85], [0x82, 100],
    [0x01, 0],
  ];
  gestureBitmap = [0x6f, 0x00];
  pointerScale = 256;
  /** Keyboard requests to ignore after the slot is named, as a dozing keyboard does. */
  dropAfterPairing = 0;
  /** Receiver register 0x00; 0x000800 is "software present", left as found. */
  notificationFlags = 0x000800;
  private paired = false;
  collections = [
    { usagePage: 0xff00, usage: 1, inputReports: [], outputReports: [], featureReports: [], children: [] },
    { usagePage: 0xff00, usage: 2, inputReports: [], outputReports: [], featureReports: [], children: [] },
  ];
  writes: { deviceIndex: number; featureIndex: number; functionByte: number; params: number[] }[] = [];
  private listeners = new Set<(event: HIDInputReportEvent) => void>();

  async open(): Promise<void> { this.opened = true; }
  async close(): Promise<void> { this.opened = false; }
  addEventListener(_type: "inputreport", listener: (event: HIDInputReportEvent) => void): void { this.listeners.add(listener); }
  removeEventListener(_type: "inputreport", listener: (event: HIDInputReportEvent) => void): void { this.listeners.delete(listener); }

  private emit(bytes: readonly number[], reportId = LOGITECH_LONG_REPORT_ID): void {
    const data = new Uint8Array(reportId === LOGITECH_LONG_REPORT_ID ? 19 : 6);
    data.set(bytes);
    const event = { reportId, data: new DataView(data.buffer), device: this } as unknown as HIDInputReportEvent;
    for (const listener of [...this.listeners]) listener(event);
  }

  /** An unsolicited report, as the receiver or keyboard sends it. */
  notify(bytes: readonly number[], reportId = LOGITECH_LONG_REPORT_ID): void { this.emit(bytes, reportId); }

  async sendReport(_reportId: number, source: BufferSource): Promise<void> {
    const data = source instanceof ArrayBuffer
      ? new Uint8Array(source)
      : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    const [deviceIndex = 0, featureIndex = 0, functionByte = 0] = data;
    const params = [...data.slice(3)];
    this.writes.push({ deviceIndex, featureIndex, functionByte, params });
    if (deviceIndex === 0xff && (featureIndex === 0x80 || featureIndex === 0x81) && functionByte === 0x00) {
      if (featureIndex === 0x80) this.notificationFlags = ((params[0] ?? 0) << 16) | ((params[1] ?? 0) << 8) | (params[2] ?? 0);
      const flags = featureIndex === 0x81 ? this.notificationFlags : 0;
      this.emit([0xff, featureIndex, 0x00, flags >> 16 & 0xff, flags >> 8 & 0xff, flags & 0xff], LOGITECH_SHORT_REPORT_ID);
      return;
    }
    if (deviceIndex === 0xff && featureIndex === 0x83 && functionByte === 0xb5) {
      const sub = params[0] ?? 0;
      if (this.wpid !== null && sub === 0x20 + this.slot - 1) {
        this.emit([0xff, 0x83, 0xb5, sub, 0x11, 0x08, this.wpid >> 8, this.wpid & 0xff, 0x00, 0x00, 0x01]);
        this.paired = true;
      } else {
        this.emit([0xff, 0x8f, 0x83, 0xb5, 0x02]);
      }
      return;
    }
    if (deviceIndex !== this.slot) {
      // HID++ 1.0 "unknown device" from the receiver.
      this.emit([deviceIndex, 0x8f, featureIndex, functionByte, 0x08]);
      return;
    }
    if (this.paired && this.dropAfterPairing > 0) {
      this.dropAfterPairing -= 1;
      return;
    }
    const functionId = functionByte >> 4;
    const reply = (index: number, values: readonly number[]) => this.emit([this.slot, index, functionByte, ...values]);
    if (featureIndex === 0 && functionId === 0) {
      const featureId = ((params[0] ?? 0) << 8) | (params[1] ?? 0);
      const index = featureId === 0x1000 ? 2 : featureId === this.fnFeature ? 3
        : this.supportsSettings && featureId === 0x4521 ? 4 : this.supportsSettings && featureId === 0x6501 ? 5
        : featureId === 0x1d4b ? 6 : 0;
      reply(0, [index, 0x00, 0x00]);
      return;
    }
    if (featureIndex === 4) {
      if (functionId === 0) { reply(4, [this.disableCapabilities]); return; }
      if (functionId === 1) { reply(4, [this.disabledMask]); return; }
      if (functionId === 2) { this.disabledMask = (params[0] ?? 0) & this.disableCapabilities; reply(4, []); return; }
    }
    if (featureIndex === 5) {
      if (functionId === 0) {
        const start = ((params[0] ?? 0) << 8) | (params[1] ?? 0);
        const page = this.gestureFields.slice(start, start + 8);
        while (page.length < 8) page.push([0x01, 0x00]);
        reply(5, page.flat());
        return;
      }
      if (functionId === 1) { reply(5, [this.gestureBitmap[params[0] ?? 0] ?? 0]); return; }
      if (functionId === 2) {
        const [offset = 0, , mask = 0, value = 0] = params;
        this.gestureBitmap[offset] = ((this.gestureBitmap[offset] ?? 0) & ~mask) | (value & mask);
        reply(5, []);
        return;
      }
      if (functionId === 6) { reply(5, [0x01, 0x00]); return; }
      if (functionId === 7) { reply(5, [this.pointerScale >> 8, this.pointerScale & 0xff]); return; }
      if (functionId === 8) {
        if ((params[3] ?? 0) === 0xff) this.pointerScale = ((params[1] ?? 0) << 8) | (params[2] ?? 0);
        reply(5, []);
        return;
      }
    }
    if (featureIndex === 2 && functionId === 0) { reply(2, this.battery); return; }
    if (featureIndex === 3 && functionId === 0) { reply(3, [Number(this.fnInverted)]); return; }
    if (featureIndex === 3 && functionId === 1) {
      if (!this.ignoreFnWrite) this.fnInverted = ((params[0] ?? 0) & 1) === 1;
      reply(3, []);
      return;
    }
    // HID++ 2.0 "invalid function" for anything else.
    this.emit([this.slot, 0xff, featureIndex, functionByte, 0x07]);
  }

  async sendFeatureReport(): Promise<void> { throw new Error("not used"); }
  async receiveFeatureReport(): Promise<DataView> { throw new Error("not used"); }
}

test("a K400 Plus without 0x0003 is found through the Unifying pairing register", async () => {
  const device = new FakeUnifyingK400();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const status = await client.readStatus();
  assert.equal(status.name, "K400 Plus");
  assert.equal(status.connectionDetail, "Unifying receiver");
  assert.equal(status.logitech?.productId, 0x404d);
  assert.equal(status.logitech?.receiverProductId, 0xc52b);
  assert.deepEqual(status.logitech?.battery, { percent: 70, level: "good", status: "discharging" });
  assert.equal(status.logitech?.fnInversion, false);
  assert.match(status.ui?.statusNote ?? "", /Solaar's device descriptors/);
  // The keyboard slot, not the receiver, answers the HID++ 2.0 requests.
  assert.ok(device.writes.some(write => write.deviceIndex === 2 && write.featureIndex === 2));
});

test("Fn inversion is written and confirmed by a read-back", async () => {
  const device = new FakeUnifyingK400();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  assert.equal(await client.setFnInversion(true), true);
  assert.equal(device.fnInverted, true);
  assert.deepEqual(device.writes.find(write => write.featureIndex === 3 && write.functionByte >> 4 === 1)?.params.slice(0, 1), [1]);
  assert.equal(await client.setFnInversion(false), false);
});

test("the newer 0x40A2 Fn inversion is used when 0x40A0 is absent", async () => {
  const device = new FakeUnifyingK400();
  device.fnFeature = 0x40a2;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  assert.equal((await client.readStatus()).logitech?.fnInversion, false);
  assert.equal(await client.setFnInversion(true), true);
});

test("an Fn inversion the keyboard does not apply is reported, and a missing feature refuses to write", async () => {
  const device = new FakeUnifyingK400();
  device.ignoreFnWrite = true;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await assert.rejects(client.setFnInversion(true), /did not confirm/);

  const bare = new FakeUnifyingK400();
  bare.fnFeature = null;
  const bareClient = new LogitechKeyboardHidClient(bare as unknown as HIDDevice);
  assert.equal((await bareClient.readStatus()).logitech?.fnInversion, null);
  await assert.rejects(bareClient.setFnInversion(true), /does not expose an Fn-inversion feature/);
  assert.ok(!bare.writes.some(write => write.featureIndex === 3));
});

test("a Unifying receiver with only an unknown wpid paired has no supported keyboard", async () => {
  const device = new FakeUnifyingK400();
  device.wpid = 0x4051; // Not a catalogued keyboard.
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  await assert.rejects(client.readStatus(), /no supported keyboard paired/);
});

test("K400 Plus status lists disableable keys and the switchable touchpad gestures", async () => {
  const device = new FakeUnifyingK400();
  device.disabledMask = 0x10;
  const status = await new LogitechKeyboardHidClient(device as unknown as HIDDevice).readStatus();
  assert.deepEqual(status.logitech?.disabledKeys, { supported: ["capsLock", "scrollLock", "insert", "windows"], disabled: ["windows"] });
  const gestures = status.logitech?.touchpad?.gestures ?? [];
  // Twelve gestures can be switched; fixed ones (tracking, tap group, raw data) are left out.
  assert.deepEqual(gestures.map(gesture => gesture.id), [1, 2, 30, 10, 45, 42, 43, 64, 65, 67, 84, 34]);
  const enabled = Object.fromEntries(gestures.map(gesture => [gesture.id, gesture.enabled]));
  // Bitmap 0x6f: taps, drag, double tap and both two-finger scrolls on; natural scrolling off.
  assert.equal(enabled[1], true);
  assert.equal(enabled[45], false);
  assert.equal(enabled[43], true);
  assert.equal(enabled[84], false);
  assert.equal(gestures.find(gesture => gesture.id === 34)?.persistent, true);
  // The firmware flags scrolling, edge swipes and zoom for a settings UI, but not the taps.
  assert.deepEqual(gestures.filter(gesture => gesture.showInUi).map(gesture => gesture.id), [45, 42, 43, 64, 65, 67, 84]);
  assert.deepEqual(status.logitech?.touchpad?.pointerSpeed, { value: 256, defaultValue: 256, min: 0x1a, max: 0x1ff });
});

test("disabled keys are written as one mask and confirmed; unsupported keys are refused", async () => {
  const device = new FakeUnifyingK400();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  assert.deepEqual((await client.setDisabledKeys(["capsLock", "windows"])).disabled, ["capsLock", "windows"]);
  assert.equal(device.disabledMask, 0x11);
  await assert.rejects(client.setDisabledKeys(["numLock"]), /cannot disable: numLock/);
  assert.equal(device.disabledMask, 0x11);
});

test("a gesture change writes [offset, 1, mask, value] in a long report and reads the bit back", async () => {
  const device = new FakeUnifyingK400();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  // Natural scrolling is enable index 4; zoom is index 10 (byte 1, bit 2).
  assert.equal(await client.setGesture(45, true), true);
  assert.equal(device.gestureBitmap[0], 0x7f);
  assert.equal(await client.setGesture(84, true), true);
  assert.equal(device.gestureBitmap[1], 0x04);
  assert.equal(await client.setGesture(1, false), false);
  assert.equal(device.gestureBitmap[0], 0x7e);
  const write = device.writes.find(entry => entry.featureIndex === 5 && entry.functionByte >> 4 === 2);
  assert.deepEqual(write?.params.slice(0, 4), [0, 1, 0x10, 0x10]);
  // A gesture the firmware does not let the host switch is refused.
  await assert.rejects(client.setGesture(20, true), /does not let gesture 20 be switched/);
});

test("pointer speed is written big-endian with the 0xFF terminator and range-checked", async () => {
  const device = new FakeUnifyingK400();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  assert.equal(await client.setPointerSpeed(384), 384);
  assert.equal(device.pointerScale, 384);
  const write = device.writes.find(entry => entry.featureIndex === 5 && entry.functionByte >> 4 === 8);
  assert.deepEqual(write?.params.slice(0, 4), [0, 0x01, 0x80, 0xff]);
  assert.equal(await client.setPointerSpeed(0x1a), 0x1a);
  await assert.rejects(client.setPointerSpeed(0x200), RangeError);
  await assert.rejects(client.setPointerSpeed(0x19), RangeError);
});

test("keyboards without 0x4521 or 0x6501 report neither setting", async () => {
  const device = new FakeUnifyingK400();
  device.supportsSettings = false;
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const status = await client.readStatus();
  assert.equal(status.logitech?.disabledKeys, null);
  assert.equal(status.logitech?.touchpad, null);
  await assert.rejects(client.setDisabledKeys([]), /does not expose a disable-keys feature/);
  await assert.rejects(client.setPointerSpeed(256), /does not expose a pointer-speed setting/);
});

test("a keyboard dozing behind a direct Unifying receiver gets one identity retry", async () => {
  const device = new FakeUnifyingK400();
  // The first keyboard request after the slot is named goes unanswered.
  device.dropAfterPairing = 1;
  const status = await new LogitechKeyboardHidClient(device as unknown as HIDDevice).readStatus();
  assert.equal(status.name, "K400 Plus");
  assert.equal(status.logitech?.fnInversion, false);

  // Two missed identity reads in a row still fail instead of retrying forever.
  const asleep = new FakeUnifyingK400();
  asleep.dropAfterPairing = 2;
  await assert.rejects(new LogitechKeyboardHidClient(asleep as unknown as HIDDevice).readStatus(), { name: "TimeoutError" });
});

/** Let the watcher's queued setup (open, feature lookup, register write) finish. */
async function settle(): Promise<void> {
  for (let i = 0; i < 50; i += 1) await new Promise(resolve => setImmediate(resolve));
}

test("watching the link turns on the receiver's wireless notifications and keeps its other flags", async () => {
  const device = new FakeUnifyingK400();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const stop = client.watchLink(() => undefined);
  await settle();
  assert.equal(device.notificationFlags, 0x000900);
  const writes = device.writes.filter(write => write.featureIndex === 0x80).length;
  stop();
  // Already on: a second watcher reads the register and leaves it alone.
  client.watchLink(() => undefined)();
  await settle();
  assert.equal(device.writes.filter(write => write.featureIndex === 0x80).length, writes);
});

test("a K400 Plus switched off and on is reported offline, then online once for its link-up and 0x1D4B pair", async (t) => {
  let now = 10_000;
  t.mock.method(Date, "now", () => now);
  const device = new FakeUnifyingK400();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const events: boolean[] = [];
  const stop = client.watchLink(online => { events.push(online); });
  await settle();
  // Captured order: link down, link up, then the keyboard's reconnection event.
  device.notify([0x02, 0x41, 0x04, 0x61, 0x4d, 0x40], LOGITECH_SHORT_REPORT_ID);
  device.notify([0x02, 0x41, 0x04, 0x61, 0x4d, 0x40], LOGITECH_SHORT_REPORT_ID);
  assert.deepEqual(events, [false]);
  // Offline: requests fail at once rather than waiting for a timeout.
  const sent = device.writes.length;
  await assert.rejects(client.readStatus(), /switched off or out of range/);
  assert.equal(device.writes.length, sent);
  device.notify([0x02, 0x41, 0x04, 0xa1, 0x4d, 0x40], LOGITECH_SHORT_REPORT_ID);
  device.notify([0x02, 0x06, 0x00, 0x01, 0x01, 0x01]);
  assert.deepEqual(events, [false, true]);
  assert.ok((await client.readStatus()).logitech);
  // Another slot's device, and later the keyboard event on its own.
  device.notify([0x03, 0x41, 0x04, 0xa1, 0x11, 0x40], LOGITECH_SHORT_REPORT_ID);
  device.notify([0x03, 0x41, 0x04, 0x61, 0x11, 0x40], LOGITECH_SHORT_REPORT_ID);
  assert.deepEqual(events, [false, true]);
  now += 5_000;
  device.notify([0x02, 0x06, 0x00, 0x01, 0x01, 0x01]);
  assert.deepEqual(events, [false, true, true]);
  // A quick off-and-on is still reported in full.
  device.notify([0x02, 0x41, 0x04, 0x61, 0x4d, 0x40], LOGITECH_SHORT_REPORT_ID);
  device.notify([0x02, 0x41, 0x04, 0xa1, 0x4d, 0x40], LOGITECH_SHORT_REPORT_ID);
  assert.deepEqual(events, [false, true, true, false, true]);
  device.notify([0x02, 0x41, 0x04, 0x61, 0x4d, 0x40], LOGITECH_SHORT_REPORT_ID);
  stop();
  // Stopping the watch also lifts the offline state.
  assert.ok((await client.readStatus()).logitech);
  now += 5_000;
  device.notify([0x02, 0x41, 0x04, 0xa1, 0x4d, 0x40], LOGITECH_SHORT_REPORT_ID);
  assert.deepEqual(events, [false, true, true, false, true, false]);
});

test("a 0x1D4B event that is not a reconnection is ignored", async () => {
  const device = new FakeUnifyingK400();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  let count = 0;
  client.watchLink(() => { count += 1; });
  await settle();
  device.notify([0x02, 0x06, 0x00, 0x00, 0x00, 0x00]);
  assert.equal(count, 0);
});

test("the keyboard's 0x1D4B reconnection is still reported after a status refresh", async () => {
  const device = new FakeUnifyingK400();
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const events: boolean[] = [];
  client.watchLink(online => { events.push(online); });
  await settle();
  await client.readStatus({ refreshFeatures: true });
  device.notify([0x02, 0x06, 0x00, 0x01, 0x01, 0x01]);
  assert.deepEqual(events, [true]);
});

test("a link-down for a slot probed before the keyboard is found does not stall discovery", async () => {
  const device = new FakeUnifyingK400();
  const send = device.sendReport.bind(device);
  let sent = false;
  device.sendReport = async (reportId: number, source: BufferSource) => {
    const data = new Uint8Array(source as ArrayBuffer);
    if (!sent && data[0] === 0x01) {
      sent = true;
      device.notify([0x01, 0x41, 0x04, 0x61, 0x11, 0x40], LOGITECH_SHORT_REPORT_ID);
    }
    return send(reportId, source);
  };
  const client = new LogitechKeyboardHidClient(device as unknown as HIDDevice);
  const events: boolean[] = [];
  client.watchLink(online => { events.push(online); });
  await settle();
  assert.ok(sent);
  assert.deepEqual(events, []);
  assert.equal((await client.readStatus()).name, "K400 Plus");
});

test("a keyboard behind a shared receiver endpoint is reported offline and fails fast", async () => {
  const receiver = new FakeLogitechKeyboard();
  receiver.productId = 0xc547;
  receiver.deviceIndex = 2;
  receiver.opened = true;
  let requests = 0;
  const client = new LogitechKeyboardHidClient(receiver as unknown as HIDDevice, {
    slot: 2, productId: 0xc352, longReports: true,
    async request(_reportId, body) {
      requests += 1;
      return new Uint8Array(receiver.reply(body[1], body[2] >> 4, Array.from(body.subarray(3))).buffer);
    },
  });
  const events: boolean[] = [];
  client.watchLink(online => { events.push(online); });
  await settle();
  const listeners = (receiver as unknown as { listeners: Set<(event: HIDInputReportEvent) => void> }).listeners;
  const data = Uint8Array.of(0x02, 0x41, 0x04, 0x61, 0x4d, 0x40);
  for (const listener of [...listeners]) listener({ reportId: LOGITECH_SHORT_REPORT_ID, data: new DataView(data.buffer) } as unknown as HIDInputReportEvent);
  assert.deepEqual(events, [false]);
  const before = requests;
  await assert.rejects(client.setBrightness(300), /switched off or out of range/);
  assert.equal(requests, before);
});
