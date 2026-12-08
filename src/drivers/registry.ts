import { WootingHidClient } from "./wooting/hid.ts";
import { WuqueHidClient } from "./wuque/hid.ts";
import { KochiHidClient } from "./kochi/hid.ts";
import { RazerKeyboardHidClient } from "./razer/hid.ts";
import { LogitechKeyboardHidClient } from "./logitech/hid.ts";
import { SteelSeriesKeyboardHidClient } from "./steelseries/hid.ts";
import { KeychronHidClient } from "./keychron/hid.ts";
import { ArbiterKeyboardHidClient } from "./arbiter/hid.ts";
import { AtkKeyboardHidClient } from "./atk/hid.ts";
import { GloriousKeyboardHidClient } from "./glorious/hid.ts";
import { ViaHidClient } from "./via/hid.ts";
import { MchoseKeyboardHidClient } from "./mchose/hid.ts";
import { AttackSharkR82HEKeyboardHidClient } from "./attackshark/hid.ts";
import { AttackSharkK85KeyboardHidClient } from "./attackshark/k85-hid.ts";
import { AulaKeyboardHidClient } from "./aula/hid.ts";
import { HoltekKeyboardHidClient } from "./holtek/hid.ts";

import { RedragonM484HidClient } from "./redragon/hid.ts";

export type SupportedClient =
  | WootingHidClient
  | WuqueHidClient
  | KochiHidClient
  | RazerKeyboardHidClient
  | LogitechKeyboardHidClient
  | SteelSeriesKeyboardHidClient
  | KeychronHidClient
  | ArbiterKeyboardHidClient
  | AtkKeyboardHidClient
  | MchoseKeyboardHidClient
  | RedragonM484HidClient
  | AttackSharkR82HEKeyboardHidClient
  | AttackSharkK85KeyboardHidClient
  | AulaKeyboardHidClient
  | GloriousKeyboardHidClient
  | HoltekKeyboardHidClient
  | ViaHidClient;

export interface DeviceDriver {
  brand: string;
  supports(device: HIDDevice): boolean;
  create(device: HIDDevice): SupportedClient | null;
  score(device: HIDDevice): number;
}

export const DEVICE_DRIVERS: readonly DeviceDriver[] = [
  { brand: "Kochi", supports: (device) => KochiHidClient.isSupported(device), create: (device) => new KochiHidClient(device), score: () => 6 },
  { brand: "Wooting", supports: (device) => WootingHidClient.isSupported(device), create: (device) => new WootingHidClient(device), score: () => 6 },
  { brand: "Wuque Studio", supports: (device) => WuqueHidClient.isSupported(device), create: (device) => new WuqueHidClient(device), score: () => 6 },
  { brand: "Razer", supports: (device) => RazerKeyboardHidClient.isSupported(device), create: (device) => new RazerKeyboardHidClient(device), score: () => 6 },
  { brand: "Logitech", supports: (device) => LogitechKeyboardHidClient.isSupported(device), create: (device) => new LogitechKeyboardHidClient(device), score: () => 6 },
  { brand: "SteelSeries", supports: (device) => SteelSeriesKeyboardHidClient.isSupported(device), create: (device) => new SteelSeriesKeyboardHidClient(device), score: () => 6 },
  { brand: "Keychron", supports: (device) => KeychronHidClient.isSupported(device), create: (device) => new KeychronHidClient(device), score: () => 6 },
  { brand: "Arbiter Studio", supports: (device) => ArbiterKeyboardHidClient.isSupported(device), create: (device) => new ArbiterKeyboardHidClient(device), score: () => 6 },
  { brand: "ATK", supports: (device) => AtkKeyboardHidClient.isSupported(device), create: (device) => new AtkKeyboardHidClient(device), score: () => 6 },
  { brand: "MCHOSE", supports: (device) => MchoseKeyboardHidClient.isSupported(device), create: (device) => new MchoseKeyboardHidClient(device), score: () => 6 },
  { brand: "Redragon", supports: (device) => RedragonM484HidClient.isCandidate(device), create: (device) => new RedragonM484HidClient(device), score: () => 6 },
  {
    brand: "Attack Shark",
    supports: (device) => AttackSharkR82HEKeyboardHidClient.isSupported(device) || AttackSharkK85KeyboardHidClient.isSupported(device),
    create: (device) => AttackSharkR82HEKeyboardHidClient.isSupported(device)
      ? new AttackSharkR82HEKeyboardHidClient(device)
      : AttackSharkK85KeyboardHidClient.isSupported(device) ? new AttackSharkK85KeyboardHidClient(device) : null,
    score: () => 6,
  },
  { brand: "AULA", supports: (device) => AulaKeyboardHidClient.isSupported(device), create: (device) => new AulaKeyboardHidClient(device), score: () => 6 },
  { brand: "Cosmic Byte", supports: (device) => HoltekKeyboardHidClient.isSupported(device), create: (device) => new HoltekKeyboardHidClient(device), score: () => 6 },
  // Ahead of VIA: the GMMK Eternal's stock firmware uses QMK's raw HID page.
  { brand: "Glorious", supports: (device) => GloriousKeyboardHidClient.isSupported(device), create: (device) => new GloriousKeyboardHidClient(device), score: () => 6 },
  // Last: VIA matches any board with a raw-HID collection, so brand drivers win.
  { brand: "VIA", supports: (device) => ViaHidClient.isSupported(device), create: (device) => new ViaHidClient(device), score: () => 5 },
];

function driverFor(device: HIDDevice): DeviceDriver | undefined {
  return DEVICE_DRIVERS.find((driver) => driver.supports(device));
}

export function createSupportedClient(device: HIDDevice): SupportedClient | null {
  return driverFor(device)?.create(device) ?? null;
}

export function clientSupportScore(device: HIDDevice): number {
  return driverFor(device)?.score(device) ?? 0;
}

export function deviceBrand(client: SupportedClient): string {
  return driverFor(client.device)?.brand ?? "Unknown";
}
