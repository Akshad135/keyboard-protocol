/**
 * Shared keyboard status shape. Deliberately NOT MouseStatus: keyboards have
 * no DPI, polling rate, lift-off distance or battery-vs-wired mouse fields,
 * and stuffing them into the mouse grid is what made the old shim drivers
 * report `dpi: 0` / `pollingRateHz: 0` placeholder noise.
 */

import type {
  WootingActuationProfile,
  WootingAkcProfile,
  WootingCapabilities,
  WootingDksProfile,
  WootingFlashStats,
  WootingFullRapidTriggerProfile,
  WootingGamepadMapping,
  WootingGamepadProfile,
  WootingGlobalSettings,
  WootingMappingProfile,
  WootingProfileField,
  WootingRapidTriggerProfile,
  WootingRgbBlock,
  WootingRgbProfileColors,
} from "@openmouse/keyboard-protocol/wooting";
import type {
  WuqueDeviceFeature,
  WuqueDeviceInfo,
  WuqueDeviceProtocolVersion,
  WuqueEffectArea,
  WuqueLightingBase,
  WuqueLightingLed,
  WuqueLightingPaletteColor,
  WuqueMacroMode,
  WuqueMacroSpaceInfo,
  WuqueUsbModeStatus,
} from "@openmouse/keyboard-protocol/wuque";
import type { RazerKeyboardState } from "@openmouse/keyboard-protocol/razer";
import type { LogitechKeyboardState } from "@openmouse/keyboard-protocol/logitech";
import type { SteelSeriesApexProfile } from "@openmouse/keyboard-protocol/steelseries";
import type { KeychronHeFeatures } from "@openmouse/keyboard-protocol/keychron";
import type { ArbiterKeyboardState } from "@openmouse/keyboard-protocol/arbiter";
import type { AtkKeyboardState } from "./atk/hid.ts";
import type { MchoseKeyboardState } from "@openmouse/keyboard-protocol/mchose";
import type { GloriousModel } from "@openmouse/keyboard-protocol/glorious";
import type { AulaKeyboardState } from "@openmouse/keyboard-protocol/aula";

import type { M484Configuration, M484Identification } from "../redragon/index.ts";

export interface KeyboardUiHints {
  /** Stable driver id, e.g. "wooting". */
  family?: string;
  /**
   * When false, the host's mouse settings grid stays hidden. Keyboards set
   * this until the host ships a keyboard surface (actuation / rapid trigger).
   */
  settingsReady?: boolean;
  /** Sidebar name before the first status read. */
  defaultDisplayName?: string;
  /**
   * Extra sentence for the connected status line, for states that need
   * explaining (e.g. why live config is unavailable).
   */
  statusNote?: string;
}

export type KeyboardConnectionType = "Wired" | "Wireless" | "Unknown";

export interface KeyboardBrightness {
  value: number;
  min: number;
  max: number;
}

export interface KeyboardLightingEffect {
  id: string;
  label: string;
}

export interface KeyboardCommonControls {
  setPollingRate?(hz: number): Promise<number>;
  setBrightness?(value: number): Promise<number>;
  setLightingEffect?(id: string): Promise<void>;
  setActiveProfile?(slot: number): Promise<unknown>;
}

/** Decoded actuation for the active profile (0x27) plus global settings (0x33). */
export interface WootingAnalogProfileFull {
  /** Raw actuation from the 0x27 nested field 1 (`16384 + mm * 4096`). */
  actuationRaw: number | null;
  /** Actuation point in millimetres, when the board reports it. */
  actuationMm: number | null;
  /** Every nested varint field of the 0x27 reply, so unknown fields survive. */
  profileFields: readonly WootingProfileField[];
  /** Global settings from 0x33 (actuation, Tachyon, polling, lock + raw). */
  global: WootingGlobalSettings | null;
}

/** Key remaps for one slot: generic blob (0x30) plus Fn layers (0x11/0x12). */
export interface WootingMappings {
  slot: number;
  mapping: WootingMappingProfile | null;
  main: WootingMappingProfile | null;
  function: WootingMappingProfile | null;
}

/** Gamepad layer for one slot (binds 0x28 + mode 0x29). */
export interface WootingGamepad {
  slot: number;
  mapping: WootingGamepadMapping | null;
  profile: WootingGamepadProfile | null;
}

/** RGB blocks for one slot. Sizes/fields only — no effect writes. */
export interface WootingRgb {
  slot: number;
  core: WootingRgbBlock | null;
  colors1: WootingRgbProfileColors | null;
  colors2: WootingRgbProfileColors | null;
  layer: WootingRgbBlock | null;
}

/** Counts + flash health (0x10 / 0x04 / 0x0A / 0x38 / 0x3A). */
export interface WootingDiagnostics {
  keyCount: number | null;
  rgbProfileCount: number | null;
  analogProfileCount: number | null;
  flashConnected: boolean | null;
  flashStats: WootingFlashStats | null;
}

export interface WootingAnalogSnapshotKey {
  usage: number;
  value: number;
  /** Millimetres of travel for `value` (0–255 maps onto 0–4mm). */
  mm: number;
}

/** One-shot analog snapshot (0x14); `available` false means the board stayed silent. */
export interface WootingAnalogSnapshot {
  available: boolean;
  keys: readonly WootingAnalogSnapshotKey[];
}

/** Identity + capability block of a Wuque board (groups 1/2, `[1,1]`/`[1,2]`/`[1,3]`). */
export interface WuqueDeviceState {
  protocol: WuqueDeviceProtocolVersion | null;
  info: WuqueDeviceInfo | null;
  feature: WuqueDeviceFeature | null;
}

/** Global settings + diagnostics the 60 HE answers (group 2, group 10, group 18). */
export interface WuqueGlobalState {
  systemType: number | null;
  configSwitch: number | null;
  reportRates: readonly (string | null)[];
  sleepTime: number | null;
  shakeOptimization: boolean | null;
  rtPrecision: number | null;
  macroSpace: WuqueMacroSpaceInfo | null;
  effectAreas: WuqueEffectArea | null;
  doubleLighting: number | null;
  specialLighting: number | null;
  blackout: boolean | null;
  /** `null` on firmware that does not implement the USB-mode group (60 HE 1.2.x). */
  usbMode: WuqueUsbModeStatus | null;
}

/** Keycode layers read from the board: `rows[row][col]`, 6×21 slots. */
export interface WuqueKeyState {
  layer: number;
  rows: readonly (readonly number[])[];
}

/** Lighting blocks for one area, in the order the board reports them. */
export interface WuqueLightingState {
  area: number;
  base: WuqueLightingBase | null;
  palette: readonly WuqueLightingPaletteColor[] | null;
  colorCorrection: { r: number; g: number; b: number } | null;
  /** First custom page only (15 LEDs); `readLightingCustom` walks all pages. */
  custom: readonly WuqueLightingLed[] | null;
}

/** Macro slots: mode headers plus the packed events of each valid slot. */
export interface WuqueMacroState {
  space: WuqueMacroSpaceInfo | null;
  slots: readonly WuqueMacroMode[];
}

/** Everything the Wuque driver decodes for one connection. */
export interface WuqueStatus {
  device: WuqueDeviceState;
  global: WuqueGlobalState;
  keys?: WuqueKeyState | null;
  lighting?: WuqueLightingState | null;
  macros?: WuqueMacroState | null;
}

/** Keychron Hall-effect board identity and the layout the profile buffer follows. */
export interface KeychronState {
  productId: number;
  /** Hall-effect command version the board reports (1-5). */
  heVersion: number;
  features: KeychronHeFeatures;
  /** Millimetres per travel step in profile values. */
  unit: number;
  profileSize: number;
  dksCount: number | null;
  snapTapCount: number | null;
  rows: number;
  cols: number;
  /** Travel range from Launcher's board definition, when it declares one. */
  travel: { min?: number; max?: number; deadzone?: number } | null;
}

/** Identity read from a VIA board; `null` where the firmware lacks that command. */
export interface ViaStatus {
  protocolVersion: number;
  layerCount: number | null;
  firmwareVersion: number | null;
  keycodesVersion: number | null;
  /** Layout-option bitfield, the choice per definition `labels` group. */
  layoutOptions: number | null;
  uptimeMs: number | null;
  macroCount: number | null;
  macroBufferSize: number | null;
}

export interface KeyboardStatus {
  holtek?: import("../holtek/index.js").HoltekKeyboardState;
  m484?: M484Identification & { configuration: M484Configuration; writable: boolean };
  /** HB68 Windows/Mac mode, verified through both mode queries. */
  kochi?: { systemMode: import("../kochi/index.js").KochiSystemMode };
  brand: string;
  name: string;
  ui?: KeyboardUiHints;
  connectionType: KeyboardConnectionType;
  connectionDetail: string;
  /** Human-readable identity lines (firmware, layout, serial). */
  firmware: string[];
  firmwareVersion: string | null;
  layout: string | null;
  serial: string | null;
  /** Runtime-active onboard profile slot (0-based), when the board reports it. */
  activeProfile: number | null;
  /** Onboard profile count, when the board reports it. */
  profileCount: number | null;
  /** Profile names by slot; null entries are slots the board would not name. */
  profileNames: readonly (string | null)[];
  pollingRateHz?: number | null;
  supportedPollingRates?: readonly number[];
  brightness?: KeyboardBrightness | null;
  lightingEffects?: readonly KeyboardLightingEffect[];
  lightingEffect?: string | null;
  /** Actuation + global settings (0x27 + 0x33), when the board answers. */
  analogProfile?: WootingAnalogProfileFull | null;
  /** Per-key actuation overrides for one slot (0x31). */
  perKeyActuation?: WootingActuationProfile | null;
  /** Legacy rapid-trigger profile for one slot (0x36; empty on ARM). */
  rapidTrigger?: WootingRapidTriggerProfile | null;
  /** Per-key rapid-trigger groups for one slot (full 0x3D or partial 0x36). */
  perKeyRapidTrigger?: WootingFullRapidTriggerProfile | null;
  /** Model/firmware gates used to choose the command paths. */
  capabilities?: WootingCapabilities | null;
  /** Key mappings for one slot (0x30 / 0x11 / 0x12). */
  mappings?: WootingMappings | null;
  /** Dynamic-keystroke profile for one slot (0x18). */
  dks?: WootingDksProfile | null;
  /** Advanced-keys-combo profile for one slot (0x34). */
  akc?: WootingAkcProfile | null;
  /** Gamepad layer for one slot (0x28 / 0x29). */
  gamepad?: WootingGamepad | null;
  /** RGB blocks for one slot (0x32 / 0x23 / 0x24 / 0x39). Read-only. */
  rgb?: WootingRgb | null;
  /** Counts + flash health (0x10 / 0x04 / 0x0A / 0x38 / 0x3A). */
  diagnostics?: WootingDiagnostics | null;
  /** One-shot analog snapshot (0x14) versus the streaming interface. */
  analogSnapshot?: WootingAnalogSnapshot | null;
  /** Wuque Studio board state (identity, global settings, keys, lighting, macros). */
  wuque?: WuqueStatus | null;
  /** Razer keyboard state decoded from the 90-byte control channel. */
  razer?: RazerKeyboardState | null;
  /** Logitech HID++ keyboard state. */
  logitech?: LogitechKeyboardState | null;
  /** Keychron Hall-effect board state (command version, units, profile layout). */
  keychron?: KeychronState | null;
  /** SteelSeries Apex Pro on-board analog profile (persisted snapshot). */
  steelseries?: { productId: number; profile: SteelSeriesApexProfile | null; verified: boolean } | null;
  /** Arbiter Studio keyboard state (travel, light effect, SuperTap). */
  arbiter?: ArbiterKeyboardState | null;
  /** ATK keyboard settings read over the 0xFF60:0x61 channel with the ATK custom commands. */
  atk?: AtkKeyboardState | null;
  /** MCHOSE magnetic keyboard state (identity, profile, performance, key travel). */
  mchose?: MchoseKeyboardState | null;
  /** Glorious board identity; its settings can't be read, only sent. */
  glorious?: { model: GloriousModel } | null;
  /** VIA/QMK board identity; keymap, macros and lighting are read on demand. */
  via?: ViaStatus | null;
  /** AULA Bytech V3 / Wireless8K magnetic keyboard state (HERO 68 XS). */
  aula?: AulaKeyboardState | null;
}
