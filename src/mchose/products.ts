/** MCHOSE magnetic keyboards this package knows, and the collection their configuration uses. */
export const MCHOSE_KEYBOARD_VENDOR_ID = 0x41e4;
/** The M HUB boards that enumerate under MCHOSE's other USB vendor id (Mix 87 III, Ace 68 V2 III). */
export const MCHOSE_MIX87_VENDOR_ID = 0x3837;
export const MCHOSE_CONFIG_USAGE_PAGE = 0x0001;
export const MCHOSE_CONFIG_USAGE = 0x0000;

export interface MchoseProduct {
  vendorId: number;
  name: string;
  productId: number;
  /** Polling rates the vendor app offers on this model. */
  pollingRatesHz: readonly number[];
  /** False until the model is exercised through this package on hardware. */
  verified: boolean;

}

export const MCHOSE_PRODUCTS: readonly MchoseProduct[] = [
  { vendorId: MCHOSE_KEYBOARD_VENDOR_ID, name: "Ace 68 Air III", productId: 0x2132, pollingRatesHz: [1000, 2000, 4000, 8000], verified: true },
  // Same layout, keymap and "glw" command set in the vendor bundle; not tested.
  { vendorId: MCHOSE_KEYBOARD_VENDOR_ID, name: "Ace 68 Air II", productId: 0x2120, pollingRatesHz: [1000, 2000, 4000, 8000], verified: false },
  // M HUB ARM board on the same 55/AA command set (command 0x03 answers
  // firmware 1.22 on hardware); the vendor bundle calls it Mix 87 III.
  { vendorId: MCHOSE_MIX87_VENDOR_ID, name: "Mix 87 III", productId: 0x300d, pollingRatesHz: [1000, 2000, 4000, 8000], verified: false },
  // Same 55/AA command set, layout and lighting bytes as the Ace 68 Air, with
  // no light box; the vendor bundle calls it Ace 68 V2 (usage-0001:0000 collection).
  { vendorId: MCHOSE_MIX87_VENDOR_ID, name: "Ace 68 V2 III", productId: 0x3024, pollingRatesHz: [1000, 2000, 4000, 8000], verified: false },
];
export const MCHOSE_PRODUCT_IDS: readonly number[] = /* @__PURE__ */ MCHOSE_PRODUCTS.map((entry) => entry.productId);

export function mchoseProduct(vendorId: number, productId: number): MchoseProduct | undefined {
  return MCHOSE_PRODUCTS.find((entry) => entry.vendorId === vendorId && entry.productId === productId);
}
