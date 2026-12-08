import { M484_VENDOR_ID, M484_USB_PRODUCT_ID, M484_USAGE_PAGE, M484_USAGE } from "../redragon/packets.ts";
import {
  ARBITER_CONFIG_USAGE,
  ARBITER_PRODUCTS,
  ARBITER_VENDOR_ID,
  ARBITER_VENDOR_ID_ALT,
} from "@openmouse/keyboard-protocol/arbiter";
import { GLORIOUS_MODELS, GLORIOUS_TRANSPORTS } from "@openmouse/keyboard-protocol/glorious";
import { KOCHI_VENDOR_ID, KOCHI_HB68_PRODUCT_ID, KOCHI_CONFIG_USAGE_PAGE, KOCHI_CONFIG_USAGE } from "@openmouse/keyboard-protocol/kochi";
import {
  WOOTING_CONFIG_USAGE,
  WOOTING_CONFIG_USAGE_PAGE,
  WOOTING_CONFIG_USAGE_PAGE_STANDARD,
  WOOTING_VENDOR_ID,
} from "@openmouse/keyboard-protocol/wooting";
import {
  WUQUE_CONFIG_USAGE,
  WUQUE_CONFIG_USAGE_PAGE,
  WUQUE_PRODUCTS,
  WUQUE_PRODUCT_IDS,
  WUQUE_VENDOR_ID,
  WUQUE_VENDOR_ID_ALT,
} from "@openmouse/keyboard-protocol/wuque";
import {
  RAZER_KEYBOARD_PRODUCT_IDS,
  RAZER_VENDOR_ID,
} from "@openmouse/keyboard-protocol/razer";
import {
  LOGITECH_HIDPP_BLUETOOTH_USAGE_PAGE,
  LOGITECH_HIDPP_USAGE_PAGE,
  LOGITECH_KEYBOARD_PRODUCT_IDS,
  LOGITECH_RECEIVER_PRODUCT_IDS,
  LOGITECH_VENDOR_ID,
} from "@openmouse/keyboard-protocol/logitech";
import {
  KEYCHRON_CONFIG_USAGE,
  KEYCHRON_CONFIG_USAGE_PAGE,
  KEYCHRON_HE_PRODUCT_IDS,
  KEYCHRON_VENDOR_ID,
} from "@openmouse/keyboard-protocol/keychron";
import {
  STEELSERIES_CONFIG_USAGE,
  STEELSERIES_CONFIG_USAGE_PAGE,
  STEELSERIES_KEYBOARD_PRODUCT_IDS,
  STEELSERIES_VENDOR_ID,
} from "@openmouse/keyboard-protocol/steelseries";
import { ATK_CONFIG_USAGE, ATK_CONFIG_USAGE_PAGE, ATK_KEYBOARD_PRODUCT_IDS, ATK_VENDOR_ID } from "@openmouse/keyboard-protocol/atk";
import { VIA_USAGE, VIA_USAGE_PAGE } from "@openmouse/keyboard-protocol/via";
import {
  MCHOSE_CONFIG_USAGE,
  MCHOSE_CONFIG_USAGE_PAGE,
  MCHOSE_KEYBOARD_VENDOR_ID,
  MCHOSE_PRODUCTS,
} from "@openmouse/keyboard-protocol/mchose";
import {
  ATTACK_SHARK_K85_PRODUCT_ID,
  ATTACK_SHARK_R82_HE_CONFIG_USAGE,
  ATTACK_SHARK_R82_HE_CONFIG_USAGE_PAGE,
  ATTACK_SHARK_R82_HE_PRODUCT_ID,
  ATTACK_SHARK_VENDOR_ID,
  ATTACK_SHARK_YC_CONFIG_USAGE,
  ATTACK_SHARK_YC_CONFIG_USAGE_PAGE,
} from "../attackshark/index.ts";
import {
  AULA_CONFIG_USAGE,
  AULA_CONFIG_USAGE_PAGE,
  AULA_PRODUCTS,
  AULA_VENDOR_ID,
} from "@openmouse/keyboard-protocol/aula";
import {
  HOLTEK_CONFIG_USAGE,
  HOLTEK_CONFIG_USAGE_PAGE,
  HOLTEK_PRODUCTS,
  HOLTEK_VENDOR_ID,
} from "@openmouse/keyboard-protocol/holtek";

export const VENDOR_ID = {
  kochi: KOCHI_VENDOR_ID,
  wooting: WOOTING_VENDOR_ID,
  wuque: WUQUE_VENDOR_ID,
  wuqueAlt: WUQUE_VENDOR_ID_ALT,
  razer: RAZER_VENDOR_ID,
  logitech: LOGITECH_VENDOR_ID,
  steelseries: STEELSERIES_VENDOR_ID,
  keychron: KEYCHRON_VENDOR_ID,
  arbiter: ARBITER_VENDOR_ID,
  arbiterAlt: ARBITER_VENDOR_ID_ALT,
  mchose: MCHOSE_KEYBOARD_VENDOR_ID,
  aula: AULA_VENDOR_ID,
  holtek: HOLTEK_VENDOR_ID,
} as const;

// Match the two command-capable collections rather than enumerating every
// product and variant PID. The driver checks the PID family after selection.
export const WOOTING_HID_FILTERS: HIDDeviceFilter[] = [
  { vendorId: WOOTING_VENDOR_ID, usagePage: WOOTING_CONFIG_USAGE_PAGE, usage: WOOTING_CONFIG_USAGE },
  { vendorId: WOOTING_VENDOR_ID, usagePage: WOOTING_CONFIG_USAGE_PAGE_STANDARD, usage: WOOTING_CONFIG_USAGE },
];

// Wuque Studio boards expose their command interface on usage page 0xFFB0,
// usage 0x01. As with Wooting, offer only that collection: the same physical
// keyboard also presents a boot-keyboard, a consumer-control and a mouse
// collection on the same interface, and matching those would list it several
// times in the picker. Product ids are paired with their own vendor id — the
// 80 HE ids are enumerated under 0x36B5, not 0x1CA6.
export const WUQUE_HID_FILTERS: HIDDeviceFilter[] = WUQUE_PRODUCT_IDS.map((productId) => (
  {
    vendorId: WUQUE_PRODUCTS[productId]!.vendorId,
    productId,
    usagePage: WUQUE_CONFIG_USAGE_PAGE,
    usage: WUQUE_CONFIG_USAGE,
  }
));

/** Only the HB68 config collection; never its keyboard or streaming usages. */
export const KOCHI_HID_FILTERS: HIDDeviceFilter[] = [{
  vendorId: KOCHI_VENDOR_ID, productId: KOCHI_HB68_PRODUCT_ID,
  usagePage: KOCHI_CONFIG_USAGE_PAGE, usage: KOCHI_CONFIG_USAGE,
}];

/**
 * Razer keyboards put the 90-byte control channel on the Generic Desktop /
 * Mouse collection. Each catalogued keyboard id is filtered explicitly so a
 * Razer mouse with the same collection never appears in the keyboard picker.
 */
export const RAZER_HID_FILTERS: HIDDeviceFilter[] = RAZER_KEYBOARD_PRODUCT_IDS.map((productId) => ({
  vendorId: RAZER_VENDOR_ID,
  productId,
  usagePage: 0x0001,
  usage: 0x0002,
}));

/**
 * Logitech HID++ keyboards answer on the 0xFF00 pair over USB and on 0xFF43
 * over Bluetooth. Both pages and every catalogued keyboard product id are
 * offered; the driver rejects a collection without a HID++ page.
 */
export const LOGITECH_HID_FILTERS: HIDDeviceFilter[] = [
  ...LOGITECH_KEYBOARD_PRODUCT_IDS.flatMap((productId) => [
    { vendorId: LOGITECH_VENDOR_ID, productId, usagePage: LOGITECH_HIDPP_USAGE_PAGE, usage: 0x0002 },
    { vendorId: LOGITECH_VENDOR_ID, productId, usagePage: LOGITECH_HIDPP_BLUETOOTH_USAGE_PAGE },
  ]),
  ...LOGITECH_RECEIVER_PRODUCT_IDS.flatMap((productId) => [
    { vendorId: LOGITECH_VENDOR_ID, productId, usagePage: LOGITECH_HIDPP_USAGE_PAGE, usage: 0x0002 },
    { vendorId: LOGITECH_VENDOR_ID, productId, usagePage: LOGITECH_HIDPP_BLUETOOTH_USAGE_PAGE },
  ]),
];

/** SteelSeries Apex Pro command collection (0xFFC0:1). */
export const STEELSERIES_HID_FILTERS: HIDDeviceFilter[] = STEELSERIES_KEYBOARD_PRODUCT_IDS.map((productId) => ({
  vendorId: STEELSERIES_VENDOR_ID,
  productId,
  usagePage: STEELSERIES_CONFIG_USAGE_PAGE,
  usage: STEELSERIES_CONFIG_USAGE,
}));

/**
 * Keychron Hall-effect boards expose the HE command group on the VIA raw-HID
 * collection (0xFF60:0x61). Each catalogued HE product id is filtered
 * explicitly so a non-HE Keychron keyboard never reaches the picker.
 */
export const KEYCHRON_HID_FILTERS: HIDDeviceFilter[] = KEYCHRON_HE_PRODUCT_IDS.map((productId) => ({
  vendorId: KEYCHRON_VENDOR_ID,
  productId,
  usagePage: KEYCHRON_CONFIG_USAGE_PAGE,
  usage: KEYCHRON_CONFIG_USAGE,
}));

/**
 * Arbiter Studio keyboards expose one configuration collection per catalog
 * entry. Each product id is paired with its own vendor id and usage page
 * (0xFF01 or 0xFF02), because the same keyboard also presents boot-keyboard and
 * consumer collections that would list it several times in the picker.
 */
export const ARBITER_HID_FILTERS: HIDDeviceFilter[] = ARBITER_PRODUCTS.map((entry) => ({
  vendorId: entry.vendorId,
  productId: entry.productId,
  usagePage: entry.usagePage,
  usage: ARBITER_CONFIG_USAGE,
}));

/**
 * ATK keyboards answer the VIA-framed raw-HID collection (0xFF60:0x61) with
 * their own custom commands. Each catalogued product id is filtered
 * explicitly so no other vendor's VIA board is claimed as an ATK keyboard.
 */
export const ATK_HID_FILTERS: HIDDeviceFilter[] = ATK_KEYBOARD_PRODUCT_IDS.map((productId) => ({
  vendorId: ATK_VENDOR_ID,
  productId,
  usagePage: ATK_CONFIG_USAGE_PAGE,
  usage: ATK_CONFIG_USAGE,
}));

/**
 * MCHOSE magnetic keyboards answer on a top-level Generic Desktop collection
 * with usage 0 (USB interface 1). Each catalogued product id is filtered
 * explicitly; the keyboard's boot-keyboard, mouse and consumer collections
 * use other usages and stay out of the picker.
 */
export const MCHOSE_HID_FILTERS: HIDDeviceFilter[] = MCHOSE_PRODUCTS.map(({ vendorId, productId }) => ({
  vendorId,
  productId,
  usagePage: MCHOSE_CONFIG_USAGE_PAGE,
  usage: MCHOSE_CONFIG_USAGE,
}));

/** Attack Shark configuration collection: the R82 HE and the K85. */
export const ATTACK_SHARK_HID_FILTERS: HIDDeviceFilter[] = [{
  vendorId: ATTACK_SHARK_VENDOR_ID,
  productId: ATTACK_SHARK_R82_HE_PRODUCT_ID,
  usagePage: ATTACK_SHARK_R82_HE_CONFIG_USAGE_PAGE,
  usage: ATTACK_SHARK_R82_HE_CONFIG_USAGE,
}, {
  vendorId: ATTACK_SHARK_VENDOR_ID,
  productId: ATTACK_SHARK_K85_PRODUCT_ID,
  usagePage: ATTACK_SHARK_YC_CONFIG_USAGE_PAGE,
  usage: ATTACK_SHARK_YC_CONFIG_USAGE,
}];
/** @deprecated Use ATTACK_SHARK_HID_FILTERS. */
export const RY5088_HID_FILTERS = ATTACK_SHARK_HID_FILTERS;

/**
 * AULA Bytech V3 / Wireless8K keyboards expose their primary configuration
 * channel on usage page 0xFF60, usage 0x61 (report ID 0x09). Filtering by
 * catalogued vendor/product IDs prevents claiming other VIA/QMK boards.
 */
export const AULA_HID_FILTERS: HIDDeviceFilter[] = AULA_PRODUCTS.map(({ vendorId, productId }) => ({
  vendorId,
  productId,
  usagePage: AULA_CONFIG_USAGE_PAGE,
  usage: AULA_CONFIG_USAGE,
}));

/**
 * Glorious boards on stock firmware, by their own ids and settings collection
 * (the Eternal's is QMK's 0xFF60:0x61 page, so it must be matched by id).
 */
export const GLORIOUS_HID_FILTERS: HIDDeviceFilter[] = GLORIOUS_MODELS.map((model) => ({
  vendorId: model.vendorId,
  productId: model.productId,
  usagePage: GLORIOUS_TRANSPORTS[model.protocol].usagePage,
  usage: GLORIOUS_TRANSPORTS[model.protocol].usage,
}));

/**
 * VIA/QMK raw HID (0xFF60:0x61). Any vendor can ship VIA firmware, so this
 * filter has no vendor or product id; it matches the collection only.
 */
export const VIA_HID_FILTERS: HIDDeviceFilter[] = [{ usagePage: VIA_USAGE_PAGE, usage: VIA_USAGE }];

/** Holtek HT keyboards (e.g. Cosmic Byte CB-GK-31 Artemis) on usage page 0xFF01, usage 0x01. */
export const HOLTEK_HID_FILTERS: HIDDeviceFilter[] = HOLTEK_PRODUCTS.map(({ vendorId, productId }) => ({
  vendorId,
  productId,
  usagePage: HOLTEK_CONFIG_USAGE_PAGE,
  usage: HOLTEK_CONFIG_USAGE,
}));

/** Redragon M484 candidate interface. The open handshake selects the supported product. */
export const REDRAGON_HID_FILTERS: HIDDeviceFilter[] = [{
  vendorId: M484_VENDOR_ID, productId: M484_USB_PRODUCT_ID, usagePage: M484_USAGE_PAGE, usage: M484_USAGE,
}];

export const SUPPORTED_HID_FILTERS: HIDDeviceFilter[] = [
  ...KOCHI_HID_FILTERS,
  ...WOOTING_HID_FILTERS,
  ...WUQUE_HID_FILTERS,
  ...RAZER_HID_FILTERS,
  ...LOGITECH_HID_FILTERS,
  ...STEELSERIES_HID_FILTERS,
  ...KEYCHRON_HID_FILTERS,
  ...ARBITER_HID_FILTERS,
  ...ATK_HID_FILTERS,
  ...MCHOSE_HID_FILTERS,
  ...ATTACK_SHARK_HID_FILTERS,
  ...AULA_HID_FILTERS,
  ...GLORIOUS_HID_FILTERS,
  ...HOLTEK_HID_FILTERS,
  ...REDRAGON_HID_FILTERS,
  ...VIA_HID_FILTERS,
];
