// src/lib/deliveryCharge.js

/**
 * Last-resort delivery charges in BDT, used only until the store settings load.
 * The real defaults are set by the admin on the "Delivery Charge" page
 * (StoreSetting.insideDhakaDeliveryCharge / outsideDhakaDeliveryCharge).
 */
export const DEFAULT_DELIVERY_CHARGES = {
  insideDhaka: 80,
  outsideDhaka: 150,
};

const toCharge = (value) => {
  if (value === undefined || value === null || value === "") return null;
  const n = parseFloat(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * Store-wide delivery charges from the store settings (admin "Delivery Charge" page).
 * Falls back to DEFAULT_DELIVERY_CHARGES for any value that is missing.
 */
export function getStoreDeliveryCharges(storeSettings) {
  return {
    insideDhaka: toCharge(storeSettings?.insideDhakaDeliveryCharge) ?? DEFAULT_DELIVERY_CHARGES.insideDhaka,
    outsideDhaka: toCharge(storeSettings?.outsideDhakaDeliveryCharge) ?? DEFAULT_DELIVERY_CHARGES.outsideDhaka,
  };
}

/**
 * Delivery charges for the checkout:
 * - exactly one product in the checkout, and that product has its own delivery
 *   charge -> the product's charge (per side; a side left empty uses the store charge)
 * - several products, a bundle, or a product without its own charge
 *   -> the store-wide charge from the admin "Delivery Charge" page
 *
 * @param {Array} items - cart / checkout items (an order bump counts as an item)
 * @param {{ insideDhaka: number, outsideDhaka: number }} [storeCharges]
 * @returns {{ insideDhaka: number, outsideDhaka: number }}
 */
export function calculateDeliveryCharges(items = [], storeCharges = DEFAULT_DELIVERY_CHARGES) {
  const base = {
    insideDhaka: toCharge(storeCharges?.insideDhaka) ?? DEFAULT_DELIVERY_CHARGES.insideDhaka,
    outsideDhaka: toCharge(storeCharges?.outsideDhaka) ?? DEFAULT_DELIVERY_CHARGES.outsideDhaka,
  };

  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  if (list.length !== 1) return base;

  const item = list[0];
  // a bundle is several products -> store charge
  if (item.isBundle) return base;

  const inside = toCharge(item.insideDhakaDeliveryCharge) ?? toCharge(item.product?.insideDhakaDeliveryCharge);
  const outside = toCharge(item.outsideDhakaDeliveryCharge) ?? toCharge(item.product?.outsideDhakaDeliveryCharge);

  return {
    insideDhaka: inside ?? base.insideDhaka,
    outsideDhaka: outside ?? base.outsideDhaka,
  };
}

/**
 * Returns shipping cost based on selected shipping method ('dhaka-city' or 'outside')
 *
 * @param {Array} items - Checkout items
 * @param {string} shippingMethod - 'dhaka-city' | 'outside'
 * @param {{ insideDhaka: number, outsideDhaka: number }} [storeCharges]
 * @returns {number}
 */
export function getShippingCost(items = [], shippingMethod = "dhaka-city", storeCharges) {
  const charges = calculateDeliveryCharges(items, storeCharges);
  return shippingMethod === "outside" ? charges.outsideDhaka : charges.insideDhaka;
}
