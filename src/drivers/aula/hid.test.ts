import assert from "node:assert/strict";
import test from "node:test";
import {
  AULA_COMMAND,
  AULA_CONFIG_USAGE,
  AULA_CONFIG_USAGE_PAGE,
  AULA_HERO_68_XS_RECEIVER_PID,
  AULA_INFO_PARAM,
  AULA_PARAM,
  AULA_REPORT_ID,
  AULA_VENDOR_ID,
  aulaV3Checksum,
  decodeAulaReport09,
  encodeAulaAck,
  fragmentAulaPacket,
  type AulaV3Event,
} from "@openmouse/keyboard-protocol/aula";
import { AulaKeyboardHidClient } from "./hid.ts";

function buildReplyBody(options: {
  cmd: number;
  param?: number;
  aux?: number;
  pages?: number;
  page?: number;
  len?: number;
  data?: readonly number[];
}): Uint8Array {
  const body = new Uint8Array(63);
  body[0] = options.cmd & 0xff;
  body[1] = (options.param ?? 0) & 0xff;
  body[2] = (options.aux ?? 0) & 0xff;
  body[3] = (options.pages ?? 1) & 0xff;
  body[4] = (options.page ?? 0) & 0xff;
  const data = options.data ?? [];
  body[5] = (options.len ?? data.length) & 0xff;
  for (let i = 0; i < data.length; i += 1) body[6 + i] = data[i]! & 0xff;
  body[62] = aulaV3Checksum(body);
  return body;
}

function createFakeAulaDevice(options: {
  modelBytes?: readonly number[];
  dropFirstAck?: boolean;
} = {}) {
  const listeners = new Set<(event: HIDInputReportEvent) => void>();
  let rxChunks: Uint8Array[] = [];
  let devSeq = 1;
  let droppedOnce = false;
  let currentModelBytes: readonly number[] = options.modelBytes ?? [0x12, 0x00, 0x00, 0x00, 0x00, 0x10];
  const seenCommands: Array<{ cmd: number; param: number }> = [];

  // Mutable device state mirroring HERO 68 XS firmware 0x0117
  let pollingCode = 0x00; // 1000 Hz
  let activeProfile = 0;
  let systemMode = 0;
  let mainLight = [0x11, 0x07, 0xff, 0x00, 0x00, 0x0c, 0x02];
  let sideLight = [0x01, 0x07, 0x00, 0x00, 0x00, 0x02, 0x01];
  const keymap = new Map<number, number>([[0x0001, 0x00000029], [0x0067, 0x0000004e]]);
  const travel = new Map<number, number>([[0x0001, 200], [0x0067, 200]]);
  const rt = new Map<number, [number, number, number]>([[0x0001, [0, 0, 0]], [0x0067, [0, 0, 0]]]);
  const dz = new Map<number, [number, number, number]>([[0x0001, [26, 25, 0]], [0x0067, [26, 25, 0]]]);
  const keyRgb = new Map<number, [number, number, number]>([[0x0001, [0, 0, 0]], [0x0067, [0, 0, 0]]]);
  const advKey = new Map<number, { aux: number; data: number[] }>();

  const emitRaw = (frame: Uint8Array) => {
    const event = {
      reportId: AULA_REPORT_ID,
      data: new DataView(frame.buffer, frame.byteOffset, frame.byteLength),
    } as unknown as HIDInputReportEvent;
    for (const listener of listeners) listener(event);
  };

  const sendBody = (body: Uint8Array) => {
    const { fragments, nextSeq } = fragmentAulaPacket(body, devSeq);
    devSeq = nextSeq;
    for (const fragment of fragments) {
      queueMicrotask(() => emitRaw(fragment.frame));
    }
  };

  const handleRequestBody = (body: Uint8Array) => {
    const cmd = body[0]!;
    const param = body[1]!;
    seenCommands.push({ cmd, param });
    const aux = body[2]!;
    const pages = body[3]!;
    const page = body[4]!;
    const len = body[5]!;
    const payload = body.subarray(6, 6 + len);

    if (cmd === AULA_COMMAND.readInfo) {
      switch (param) {
        case AULA_INFO_PARAM.modelId:
          return sendBody(buildReplyBody({ cmd, param, data: currentModelBytes }));
        case AULA_INFO_PARAM.firmwareVersion:
          return sendBody(buildReplyBody({ cmd, param, data: [0x17, 0x01] }));
        case AULA_INFO_PARAM.macroCapacity:
          return sendBody(buildReplyBody({ cmd, param, len: 0, data: [0x00, 0x00, 0x10, 0x00] }));
        case AULA_INFO_PARAM.advancedKeyCaps:
          return sendBody(buildReplyBody({ cmd, param, len: 0, data: [0x01, 0x7f] }));
        case AULA_INFO_PARAM.minRtUm:
        case AULA_INFO_PARAM.travelStepUm:
          return sendBody(buildReplyBody({ cmd, param, len: 0, data: [5] }));
        case AULA_INFO_PARAM.extendedCaps:
          return sendBody(buildReplyBody({ cmd, param, len: 0, data: [] }));
        default:
          return sendBody(buildReplyBody({ cmd, param, len: 0, data: [1] }));
      }
    }

    if (cmd === AULA_COMMAND.readBattery) {
      return sendBody(buildReplyBody({ cmd, param, data: [0x2b, 0x00] }));
    }

    if (cmd === AULA_COMMAND.readProfile) {
      return sendBody(buildReplyBody({ cmd, param, len: 0, data: [activeProfile] }));
    }
    if (cmd === AULA_COMMAND.writeProfile) {
      activeProfile = payload[0]!;
      return sendBody(buildReplyBody({ cmd, param, data: [activeProfile] }));
    }

    if (cmd === AULA_COMMAND.readParam) {
      switch (param) {
        case AULA_PARAM.mainLighting:
          return sendBody(buildReplyBody({ cmd, param, data: mainLight }));
        case AULA_PARAM.sideLighting:
          return sendBody(buildReplyBody({ cmd, param, data: sideLight }));
        case AULA_PARAM.systemMode:
          return sendBody(buildReplyBody({ cmd, param, data: [systemMode] }));
        case AULA_PARAM.pollingRate:
          return sendBody(buildReplyBody({ cmd, param, data: [pollingCode] }));
        case AULA_PARAM.sleepTimeout:
          return sendBody(buildReplyBody({ cmd, param, data: [0x00, 0x78] }));
        case AULA_PARAM.winLock:
          return sendBody(buildReplyBody({ cmd, param, data: [0x00] }));
        case AULA_PARAM.comboOptimization:
        case AULA_PARAM.autoCalibration:
        case AULA_PARAM.lowPower:
          return sendBody(buildReplyBody({ cmd, param, data: [0x01] }));
        default:
          return sendBody(buildReplyBody({ cmd, param, data: [] }));
      }
    }

    if (cmd === AULA_COMMAND.writeParam) {
      if (param === AULA_PARAM.pollingRate) pollingCode = payload[0]!;
      if (param === AULA_PARAM.systemMode) systemMode = payload[0]!;
      if (param === AULA_PARAM.mainLighting) {
        const echoed = [...payload];
        mainLight = [...payload];
        // Simulate firmware 0x0117 normalizing speed to 0 on Custom mode (0x13) read-back.
        if (mainLight[0] === 0x13) mainLight[6] = 0x00;
        return sendBody(buildReplyBody({ cmd, param, data: echoed }));
      }
      if (param === AULA_PARAM.sideLighting) sideLight = [...payload];
      return sendBody(buildReplyBody({ cmd, param, data: [...payload] }));
    }

    if (cmd === AULA_COMMAND.readKeymap) {
      const out: number[] = [];
      for (let i = 0; i + 2 <= payload.length; i += 2) {
        const id = (payload[i]! << 8) | payload[i + 1]!;
        const kc = keymap.get(id) ?? 0;
        out.push(payload[i]!, payload[i + 1]!, (kc >>> 24) & 0xff, (kc >>> 16) & 0xff, (kc >>> 8) & 0xff, kc & 0xff);
      }
      return sendBody(buildReplyBody({ cmd, param, pages, page, data: out }));
    }
    if (cmd === AULA_COMMAND.writeKeymap) {
      for (let i = 0; i + 6 <= payload.length; i += 6) {
        const id = (payload[i]! << 8) | payload[i + 1]!;
        const kc = ((payload[i + 2]! << 24) | (payload[i + 3]! << 16) | (payload[i + 4]! << 8) | payload[i + 5]!) >>> 0;
        keymap.set(id, kc);
      }
      return sendBody(buildReplyBody({ cmd, param, pages, page, data: [...payload] }));
    }

    if (cmd === AULA_COMMAND.readTravel) {
      const out: number[] = [];
      for (let i = 0; i + 2 <= payload.length; i += 2) {
        const id = (payload[i]! << 8) | payload[i + 1]!;
        const um = travel.get(id) ?? 200;
        out.push(payload[i]!, payload[i + 1]!, (um >> 8) & 0xff, um & 0xff, 0);
      }
      return sendBody(buildReplyBody({ cmd, param, pages, page, data: out }));
    }
    if (cmd === AULA_COMMAND.writeTravel) {
      for (let i = 0; i + 5 <= payload.length; i += 5) {
        const id = (payload[i]! << 8) | payload[i + 1]!;
        travel.set(id, (payload[i + 2]! << 8) | payload[i + 3]!);
      }
      return sendBody(buildReplyBody({ cmd, param, pages, page, data: [...payload] }));
    }

    if (cmd === AULA_COMMAND.readRapidTrigger) {
      const out: number[] = [];
      for (let i = 0; i + 2 <= payload.length; i += 2) {
        const id = (payload[i]! << 8) | payload[i + 1]!;
        const [en, press, rel] = rt.get(id) ?? [0, 0, 0];
        out.push(payload[i]!, payload[i + 1]!, en, (press >> 8) & 0xff, press & 0xff, (rel >> 8) & 0xff, rel & 0xff, 0);
      }
      return sendBody(buildReplyBody({ cmd, param, pages, page, data: out }));
    }
    if (cmd === AULA_COMMAND.writeRapidTrigger) {
      for (let i = 0; i + 8 <= payload.length; i += 8) {
        const id = (payload[i]! << 8) | payload[i + 1]!;
        rt.set(id, [payload[i + 2]!, (payload[i + 3]! << 8) | payload[i + 4]!, (payload[i + 5]! << 8) | payload[i + 6]!]);
      }
      return sendBody(buildReplyBody({ cmd, param, pages, page, data: [...payload] }));
    }

    if (cmd === AULA_COMMAND.readDeadzone) {
      const out: number[] = [];
      for (let i = 0; i + 2 <= payload.length; i += 2) {
        const id = (payload[i]! << 8) | payload[i + 1]!;
        const [top, bot, en] = dz.get(id) ?? [26, 25, 0];
        out.push(payload[i]!, payload[i + 1]!, (top >> 8) & 0xff, top & 0xff, (bot >> 8) & 0xff, bot & 0xff, 0, en);
      }
      return sendBody(buildReplyBody({ cmd, param, pages, page, data: out }));
    }
    if (cmd === AULA_COMMAND.writeDeadzone) {
      for (let i = 0; i + 8 <= payload.length; i += 8) {
        const id = (payload[i]! << 8) | payload[i + 1]!;
        dz.set(id, [(payload[i + 2]! << 8) | payload[i + 3]!, (payload[i + 4]! << 8) | payload[i + 5]!, payload[i + 7]!]);
      }
      return sendBody(buildReplyBody({ cmd, param, pages, page, data: [...payload] }));
    }

    if (cmd === AULA_COMMAND.readKeyRgb) {
      const out: number[] = [];
      for (let i = 0; i + 2 <= payload.length; i += 2) {
        const id = (payload[i]! << 8) | payload[i + 1]!;
        const [r, g, b] = keyRgb.get(id) ?? [0, 0, 0];
        out.push(payload[i]!, payload[i + 1]!, r, g, b);
      }
      return sendBody(buildReplyBody({ cmd, param, pages, page, data: out }));
    }
    if (cmd === AULA_COMMAND.writeKeyRgb) {
      for (let i = 0; i + 5 <= payload.length; i += 5) {
        const id = (payload[i]! << 8) | payload[i + 1]!;
        keyRgb.set(id, [payload[i + 2]!, payload[i + 3]!, payload[i + 4]!]);
      }
      return sendBody(buildReplyBody({ cmd, param, pages, page, data: [...payload] }));
    }

    if (cmd === AULA_COMMAND.writeAdvancedKey) {
      const id = (payload[0]! << 8) | payload[1]!;
      advKey.set(id, { aux, data: [...payload] });
      return sendBody(buildReplyBody({ cmd, param, aux, data: [...payload] }));
    }
    if (cmd === AULA_COMMAND.readAdvancedKey) {
      const id = (payload[0]! << 8) | payload[1]!;
      const stored = advKey.get(id);
      return sendBody(buildReplyBody({
        cmd,
        param,
        aux: stored?.aux ?? 0,
        data: stored?.data ?? [payload[0]!, payload[1]!],
      }));
    }
  };

  const hid = {
    vendorId: AULA_VENDOR_ID,
    productId: AULA_HERO_68_XS_RECEIVER_PID,
    productName: "Beiying Tech 8K Wireless Receiver",
    opened: false,
    collections: [{
      usagePage: AULA_CONFIG_USAGE_PAGE,
      usage: AULA_CONFIG_USAGE,
      inputReports: [],
      outputReports: [],
      featureReports: [],
      children: [],
    }],
    async open() { this.opened = true; },
    async close() { this.opened = false; },
    addEventListener(type: string, listener: (event: HIDInputReportEvent) => void) {
      if (type === "inputreport") listeners.add(listener);
    },
    removeEventListener(type: string, listener: (event: HIDInputReportEvent) => void) {
      if (type === "inputreport") listeners.delete(listener);
    },
    async sendReport(reportId: number, data: BufferSource) {
      assert.equal(reportId, AULA_REPORT_ID);
      const raw = new Uint8Array(data as ArrayBuffer);
      const frame = decodeAulaReport09(raw);
      assert.ok(frame, "host must only send valid Report 0x09 frames");
      if (frame.kind !== "data") return;

      if (options.dropFirstAck && !droppedOnce) {
        droppedOnce = true;
        return;
      }

      // Immediately ACK valid fragment
      const ack = encodeAulaAck(frame.seq, frame.total, frame.index);
      queueMicrotask(() => emitRaw(ack));

      if (frame.index === 1) rxChunks = [frame.data];
      else rxChunks.push(frame.data);

      if (frame.index === frame.total) {
        const totalLen = rxChunks.reduce((sum, chunk) => sum + chunk.length, 0);
        const full = new Uint8Array(totalLen);
        let offset = 0;
        for (const chunk of rxChunks) {
          full.set(chunk, offset);
          offset += chunk.length;
        }
        rxChunks = [];
        // Host sends 0x09 || B[0..62]
        assert.equal(full[0], AULA_REPORT_ID);
        queueMicrotask(() => handleRequestBody(full.subarray(1)));
      }
    },
  } as unknown as HIDDevice;

  return {
    hid,
    emitRaw,
    sendBody,
    seenCommands,
    setModelBytes(bytes: readonly number[]) { currentModelBytes = bytes; },
  };
}

test("AulaKeyboardHidClient reads full HERO 68 XS status and recovers from a dropped fragment ACK", async () => {
  const { hid } = createFakeAulaDevice({ dropFirstAck: true });
  assert.equal(AulaKeyboardHidClient.isSupported(hid), true);

  const client = new AulaKeyboardHidClient(hid);
  const status = await client.readStatus();
  assert.equal(status.brand, "AULA");
  assert.equal(status.name, "AULA HERO 68 XS");
  assert.equal(status.firmwareVersion, "V1.170");
  assert.equal(status.activeProfile, 0);
  assert.equal(status.profileCount, 3);
  assert.equal(status.aula?.modelId, "120000000010");
  assert.equal(status.aula?.battery?.percent, 43);
  assert.equal(status.aula?.pollingRateHz, 1000);
  assert.equal(status.aula?.macroCapacityBytes, 4096);
  assert.equal(status.aula?.minRtUm, 5);
  assert.equal(status.aula?.travelStepUm, 5);
  assert.equal(status.aula?.mainLighting?.mode, 17);
  assert.equal(status.aula?.sideLighting?.mode, 1);
  assert.equal(status.aula?.verified, true);
  assert.equal(status.pollingRateHz, 1000);
  assert.deepEqual(status.supportedPollingRates, [125, 250, 500, 1000, 2000, 4000, 8000]);
  assert.equal(status.brightness?.max, 20);
  assert.equal(status.brightness?.value, status.aula?.mainLighting?.brightness);
  assert.equal(status.lightingEffect, "17");
  assert.equal(status.lightingEffects?.some((effect) => effect.label === "Custom"), false);
  await client.close();
});

test("AulaKeyboardHidClient sets brightness and effect while keeping the other lighting values", async () => {
  const { hid } = createFakeAulaDevice();
  const before = (await new AulaKeyboardHidClient(hid).readStatus()).aula?.mainLighting;
  const client = new AulaKeyboardHidClient(hid);
  const [brightness] = await Promise.all([client.setBrightness(7), client.setLightingEffect("2")]);
  assert.equal(brightness, 7);
  const after = (await client.readStatus()).aula?.mainLighting;
  assert.equal(after?.brightness, 7);
  assert.equal(after?.mode, 2);
  assert.equal(after?.speed, before?.speed);
  await assert.rejects(() => client.setBrightness(21), RangeError);
  await assert.rejects(() => client.setLightingEffect("19"), RangeError);
  await client.close();
});

test("AulaKeyboardHidClient rejects an unrecognised model ID on the shared 8K receiver", async () => {
  const { hid, seenCommands } = createFakeAulaDevice({ modelBytes: [0x99, 0x00, 0x00, 0x00, 0x00, 0x01] });
  const client = new AulaKeyboardHidClient(hid);
  await assert.rejects(() => client.readStatus(), /Unsupported AULA model ID/);
  // Direct writes without a successful readStatus() must also verify model ID and send no writes.
  await assert.rejects(() => client.setPollingRate(8000), /Unsupported AULA model ID/);
  await assert.rejects(() => client.setActiveProfile(1), /Unsupported AULA model ID/);
  assert.equal(
    seenCommands.some(({ cmd }) => cmd === AULA_COMMAND.writeParam || cmd === AULA_COMMAND.writeProfile),
    false,
    "no write command may be sent to an unverified model on the shared 8K receiver",
  );
  await client.close();
});

test("AulaKeyboardHidClient re-verifies model ID after a receiver link change", async () => {
  const { hid, emitRaw, seenCommands, setModelBytes } = createFakeAulaDevice();
  const client = new AulaKeyboardHidClient(hid);
  await client.readStatus();
  assert.equal(await client.setPollingRate(8000), 8000);

  // Simulate another keyboard pairing to the same 8K receiver after a link drop/reconnect.
  setModelBytes([0x99, 0x00, 0x00, 0x00, 0x00, 0x02]);
  emitRaw(Uint8Array.from([0x0a, 0x01, 0x00, 0x04, 0x02, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x1a]));
  emitRaw(Uint8Array.from([0x0a, 0x01, 0x00, 0x04, 0x02, 0x01, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x1b]));

  const writesBefore = seenCommands.filter(({ cmd }) => cmd === AULA_COMMAND.writeParam).length;
  await assert.rejects(() => client.setPollingRate(1000), /Unsupported AULA model ID/);
  const writesAfter = seenCommands.filter(({ cmd }) => cmd === AULA_COMMAND.writeParam).length;
  assert.equal(writesAfter, writesBefore, "no write command may be sent after link change to another model");
  await client.close();
});

test("AulaKeyboardHidClient verifies writes via independent read-back", async () => {
  const { hid } = createFakeAulaDevice();
  const client = new AulaKeyboardHidClient(hid);
  await client.readStatus();

  // Polling rate & profile & system
  assert.equal(await client.setPollingRate(8000), 8000);
  assert.equal(await client.setActiveProfile(1), 1);
  assert.equal(await client.setSystemMode("macOS"), "macOS");

  // Main lighting Custom mode (0x13) normalizes speed to 0 on independent read-back
  const customLight = await client.setLighting("main", {
    mode: 0x13,
    colorful: false,
    r: 255,
    g: 0,
    b: 0,
    brightness: 12,
    speed: 2,
  });
  assert.equal(customLight.mode, 0x13);
  assert.equal(customLight.speed, 0);

  // Per-key travel, RT, deadzone, keymap, RGB, and advanced key
  assert.deepEqual(await client.setKeyTravel(0, 0, [{ keyId: 0x0067, travelUm: 205 }]), [
    { keyId: 0x0067, travelUm: 205 },
  ]);
  assert.deepEqual(
    await client.setRapidTrigger(0, 0, [{ keyId: 0x0067, enabled: true, pressUm: 100, releaseUm: 100 }]),
    [{ keyId: 0x0067, enabled: true, pressUm: 100, releaseUm: 100 }],
  );
  assert.deepEqual(
    await client.setDeadzone([{ keyId: 0x0067, topUm: 31, bottomUm: 25, enabled: false }]),
    [{ keyId: 0x0067, topUm: 31, bottomUm: 25, enabled: false }],
  );
  assert.deepEqual(await client.setKeymap(0, 0, [{ keyId: 0x0067, keycode: 0x0000004b }]), [
    { keyId: 0x0067, keycode: 0x0000004b },
  ]);
  assert.deepEqual(await client.setPerKeyRgb([{ keyId: 0x0067, r: 1, g: 0, b: 0 }]), [
    { keyId: 0x0067, r: 1, g: 0, b: 0 },
  ]);
  await client.setAdvancedKey(0, 0, { type: "tgl", keyId: 0x0067, keycode: 0x0000004e, delayMs: 50 });
  assert.deepEqual(await client.readAdvancedKey(0, 0, 0x0067), {
    type: "tgl",
    keyId: 0x0067,
    keycode: 0x0000004e,
    delayMs: 50,
  });

  await client.close();
});

test("AulaKeyboardHidClient dispatches unsolicited receiver-link and FE 05 battery events", async () => {
  const { hid, emitRaw, sendBody } = createFakeAulaDevice();
  const client = new AulaKeyboardHidClient(hid);
  const events: AulaV3Event[] = [];
  client.onEvent((event) => events.push(event));
  await client.open();

  // §2.2 receiver disconnect event
  emitRaw(Uint8Array.from([0x0a, 0x01, 0x00, 0x04, 0x02, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x1a]));
  // Appendix B FE 05 battery event
  const fe05 = new Uint8Array(63);
  fe05[0] = 0xfe;
  fe05[1] = 0x05;
  fe05[2] = 0x2b;
  fe05[3] = 0x00;
  fe05[62] = aulaV3Checksum(fe05);
  sendBody(fe05);
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.deepEqual(events[0], { kind: "link", connected: false });
  assert.deepEqual(events[1], { kind: "battery", percent: 43, charging: false, full: false, statusByte: 0 });
  await client.close();
});

test("AulaKeyboardHidClient does not cache a model ID read across a receiver link change", async () => {
  const { hid, emitRaw, seenCommands } = createFakeAulaDevice();
  const send = hid.sendReport.bind(hid);
  let linked = false;
  hid.sendReport = async (reportId: number, data: BufferSource) => {
    await send(reportId, data);
    if (!linked) {
      linked = true;
      emitRaw(Uint8Array.from([0x0a, 0x01, 0x00, 0x04, 0x02, 0x01, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x1b]));
    }
  };
  const client = new AulaKeyboardHidClient(hid);
  await assert.rejects(() => client.setPollingRate(8000), /link changed/);
  assert.equal(seenCommands.some(({ cmd }) => cmd === AULA_COMMAND.writeParam), false);
  assert.equal(await client.setPollingRate(8000), 8000);
  await client.close();
});

test("AulaKeyboardHidClient reports a failed send once, with no unhandled rejection", async () => {
  const { hid } = createFakeAulaDevice();
  hid.sendReport = async () => { throw new Error("USB write failed"); };
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
  process.on("unhandledRejection", onUnhandled);
  try {
    await assert.rejects(() => new AulaKeyboardHidClient(hid).readStatus(), /USB write failed/);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});
