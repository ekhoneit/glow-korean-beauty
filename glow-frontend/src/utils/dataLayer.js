/**
 * Centralized Reusable E-Commerce Data Layer Utility
 * Supports Google Analytics 4 (GA4) / Google Tag Manager (GTM) / Meta Pixel & Custom Analytics
 * Default Currency: BDT
 */

const DEFAULT_CURRENCY = 'BDT';

// In-memory set to prevent duplicate purchases within the same session/page lifecycle
const trackedPurchases = new Set();

// ---------------------------------------------------------------- Meta Pixel + Conversions API

const readCookie = (name) => {
  try {
    const m = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[.$?*|{}()[\]\\/+^]/g, '\\$&') + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  } catch (e) {
    return '';
  }
};

const safeStorage = {
  get(key) {
    try { return window.localStorage.getItem(key) || ''; } catch (e) { return ''; }
  },
  set(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) { /* private mode */ }
  },
};

const newId = () => {
  try {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  } catch (e) { /* older browsers */ }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
};

// Ad click id: the Pixel keeps it in the _fbc cookie; when the Pixel is blocked we keep it ourselves
const rememberFbclid = () => {
  try {
    const fbclid = new URLSearchParams(window.location.search).get('fbclid');
    if (!fbclid) return;
    const saved = safeStorage.get('meta_fbc');
    if (saved && saved.endsWith(`.${fbclid}`)) return;
    safeStorage.set('meta_fbc', `fb.1.${Date.now()}.${fbclid}`);
  } catch (e) { /* ignore */ }
};

// ---------------------------------------------------------------- order origin
// The last ad click (Meta / Google / TikTok) is kept for 7 days and sent with the order, so the admin
// can see which platform each order came from. A visit with no ad click does not wipe it out.
const ORIGIN_KEY = "glow_origin";
const ORIGIN_DAYS = 7;
export const rememberOrigin = () => {
  try {
    const p = new URLSearchParams(window.location.search);
    const utm = (p.get("utm_source") || "").toLowerCase();
    let source = null;
    if (p.get("fbclid") || /^(facebook|fb|instagram|ig|meta|messenger)/.test(utm)) source = "META";
    else if (p.get("gclid") || p.get("gbraid") || p.get("wbraid") || /^(google|youtube|adwords)/.test(utm)) source = "GOOGLE";
    else if (p.get("ttclid") || /^tiktok/.test(utm)) source = "TIKTOK";
    if (!source) return;
    safeStorage.set(ORIGIN_KEY, JSON.stringify({ source, at: Date.now(), campaign: (p.get("utm_campaign") || "").slice(0, 120) }));
  } catch (e) { /* ignore */ }
};
const readOrigin = () => {
  rememberOrigin();
  try {
    const o = JSON.parse(safeStorage.get(ORIGIN_KEY) || "null");
    if (o && o.source && Date.now() - Number(o.at || 0) < ORIGIN_DAYS * 86400000) return o;
  } catch (e) { /* ignore */ }
  return { source: "ORGANIC" };
};

/**
 * What the server needs to match an event to a Meta account: the Pixel cookies, the page,
 * an anonymous browser id. Sent with every order (metaTracking) and every relayed event.
 */
export const getMetaTracking = () => {
  if (typeof window === 'undefined') return null;
  rememberFbclid();
  let browserId = safeStorage.get('meta_xid');
  if (!browserId) {
    browserId = newId();
    safeStorage.set('meta_xid', browserId);
  }
  return {
    fbp: readCookie('_fbp') || '',
    fbc: readCookie('_fbc') || safeStorage.get('meta_fbc') || '',
    eventSourceUrl: window.location.href,
    browserId,
    userAgent: window.navigator?.userAgent || '',
    origin: readOrigin(),
  };
};

const capiEnabled = () => typeof window !== 'undefined' && window.__META_CAPI__ === true;

const apiBase = () => (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000').replace(/\/+$/, '');

// text/plain keeps it a "simple" request (no CORS preflight); keepalive lets it finish on page change
const relayToServer = (eventName, eventId, customData) => {
  if (!capiEnabled()) return;
  try {
    const tracking = getMetaTracking();
    const body = JSON.stringify({
      eventName,
      eventId,
      eventTime: Math.floor(Date.now() / 1000),
      eventSourceUrl: tracking.eventSourceUrl,
      customData,
      tracking,
    });
    fetch(`${apiBase()}/api/capi/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body,
      keepalive: true,
      credentials: 'omit',
    }).catch(() => {});
  } catch (e) { /* tracking never breaks the page */ }
};

// GA4 dataLayer event -> Meta event name + parameters
const metaEventFor = (payload) => {
  const ev = payload.event;
  const ecommerce = payload.ecommerce || {};
  const items = Array.isArray(ecommerce.items) ? ecommerce.items : [];
  const ids = items.map((i) => String(i.item_id || i.id || '')).filter(Boolean);
  const currency = String(ecommerce.currency || DEFAULT_CURRENCY);
  const value = Number(ecommerce.value || 0);

  if (ev === 'page_view') return { name: 'PageView', params: {} };
  if (ev === 'view_item') {
    const item = items[0] || {};
    return {
      name: 'ViewContent',
      params: {
        content_type: 'product',
        content_ids: [String(item.item_id || item.id || '')],
        content_name: String(item.item_name || item.name || ''),
        content_category: String(item.item_category || 'Korean Beauty & Skincare'),
        value: Number(ecommerce.value || item.price || 0),
        currency,
      },
    };
  }
  if (ev === 'add_to_cart') return { name: 'AddToCart', params: { content_type: 'product', content_ids: ids, value, currency } };
  if (ev === 'begin_checkout') {
    return { name: 'InitiateCheckout', params: { content_type: 'product', content_ids: ids, value, currency, num_items: items.length } };
  }
  if (ev === 'purchase') {
    return {
      name: 'Purchase',
      params: { content_type: 'product', content_ids: ids, value, currency, num_items: items.length },
      // the server sends this Purchase with the same id when the order is created
      eventId: ecommerce.transaction_id ? `purchase_${ecommerce.transaction_id}` : undefined,
    };
  }
  if (ev === 'search' && payload.search_term) return { name: 'Search', params: { search_string: String(payload.search_term) } };
  return null;
};

const sendToMeta = (payload) => {
  if (typeof window === 'undefined') return;
  try {
    const meta = metaEventFor(payload);
    if (!meta) return;
    window.fbq = window.fbq || function () {
      (window.fbq.q = window.fbq.q || []).push(arguments);
    };
    const eventId = meta.eventId || `${meta.name.toLowerCase()}_${newId()}`;
    window.fbq('track', meta.name, meta.params, { eventID: eventId });
    // Purchase goes to Meta from the server with the order, not from here
    if (meta.name !== 'Purchase') relayToServer(meta.name, eventId, meta.params);
  } catch (e) {
    // silent fail
  }
};

// GA4 dataLayer event -> TikTok Pixel event (ttq). Only runs when the TikTok Pixel is loaded
// (a TikTok Pixel ID is saved on the admin Pixel, GTM & GA page).
const tiktokPhone = (phone) => {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('880')) d = d.slice(3);
  else if (d.startsWith('0')) d = d.slice(1);
  return /^1[3-9]\d{8}$/.test(d) ? `+880${d}` : '';
};

const sendToTikTok = (payload) => {
  if (typeof window === 'undefined' || !window.ttq || typeof window.ttq.track !== 'function') return;
  try {
    const ev = payload.event;
    if (ev === 'page_view') { window.ttq.page(); return; }

    const ecommerce = payload.ecommerce || {};
    const items = Array.isArray(ecommerce.items) ? ecommerce.items : [];
    const contents = items.map((i) => ({
      content_id: String(i.item_id || i.id || ''),
      content_type: 'product',
      content_name: String(i.item_name || i.name || ''),
      quantity: Number(i.quantity || 1),
      price: Number(i.price || 0),
    })).filter((c) => c.content_id);
    const base = { contents, content_type: 'product', value: Number(ecommerce.value || 0), currency: String(ecommerce.currency || DEFAULT_CURRENCY) };

    let name = null;
    let params = base;
    let eventId;
    if (ev === 'view_item') name = 'ViewContent';
    else if (ev === 'add_to_cart') name = 'AddToCart';
    else if (ev === 'begin_checkout') name = 'InitiateCheckout';
    else if (ev === 'purchase') {
      name = 'CompletePayment';
      eventId = ecommerce.transaction_id ? `purchase_${ecommerce.transaction_id}` : undefined;
      // advanced matching: TikTok hashes these itself before they leave the browser
      const u = payload.user_data || {};
      const ident = {};
      const ph = tiktokPhone(u.phone);
      if (ph) ident.phone_number = ph;
      if (u.email) ident.email = String(u.email).trim().toLowerCase();
      if (Object.keys(ident).length) window.ttq.identify(ident);
    } else if (ev === 'search' && payload.search_term) {
      name = 'Search';
      params = { query: String(payload.search_term) };
    }
    if (!name) return;
    window.ttq.track(name, params, { event_id: eventId || `${name.toLowerCase()}_${newId()}` });
  } catch (e) {
    // tracking never breaks the page
  }
};

/**
 * Safely push an event to window.dataLayer with try/catch protection.
 * Analytics failures will never throw or disrupt application functionality.
 *
 * @param {Object} payload - The event payload to push
 * @param {boolean} isEcommerce - Whether this is a GA4 ecommerce event requiring ecommerce reset
 */
export const pushToDataLayer = (payload, isEcommerce = false) => {
  if (typeof window === 'undefined') return;
  // the admin's landing page editor is not a real visit: send nothing to GA / Meta / TikTok
  if (window.location.pathname.startsWith('/landing-editor')) return;

  try {
    window.dataLayer = window.dataLayer || [];

    if (isEcommerce) {
      // Clear previous ecommerce object to prevent parameter bleeding across events (GA4 best practice)
      window.dataLayer.push({ ecommerce: null });
    }

    window.dataLayer.push(payload);

    // Direct Meta Pixel (fbq) bridge, plus the same event to our server for the Conversions API.
    // Both carry one event_id, so Meta counts the event once.
    sendToMeta(payload);
    sendToTikTok(payload);

    if (process.env.NODE_ENV === 'development') {
      console.log('[DataLayer Event]', payload.event, payload);
    }
  } catch (error) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('[DataLayer Warning]', error);
    }
  }
};

/**
 * Normalize and format an item into standard GA4 ecommerce item structure.
 * Only includes fields that actually exist and are non-empty.
 * Never includes sensitive data.
 *
 * @param {Object} rawItem - Raw product / cart / order item
 * @param {number} [overrideQuantity] - Optional quantity override
 * @param {number} [index] - Optional item position in a list
 * @returns {Object} Standard GA4 Item
 */
export const formatEcommerceItem = (rawItem, overrideQuantity = null, index = null) => {
  if (!rawItem) return null;

  const id =
    rawItem.productId ||
    rawItem.product?.id ||
    rawItem.product?._id ||
    rawItem.id ||
    rawItem._id ||
    rawItem.sku ||
    '';

  const name =
    rawItem.productName ||
    rawItem.product?.productName ||
    rawItem.name ||
    rawItem.product?.name ||
    rawItem.title ||
    rawItem.product?.title ||
    rawItem.bundleName ||
    rawItem.bundle?.name ||
    '';

  // Extract brand if available
  const brand =
    rawItem.brand?.name ||
    rawItem.product?.brand?.name ||
    rawItem.brandName ||
    rawItem.product?.brandName ||
    (typeof rawItem.brand === 'string' ? rawItem.brand : undefined);

  // Extract category if available
  const category =
    rawItem.subCategory?.category?.name ||
    rawItem.product?.subCategory?.category?.name ||
    rawItem.category?.name ||
    rawItem.product?.category?.name ||
    (typeof rawItem.category === 'string' ? rawItem.category : undefined) ||
    rawItem.subCategory?.name ||
    rawItem.mainCategory?.name;

  // Extract variant if available
  let variant = rawItem.variantType || rawItem.variantTitle || rawItem.productVariant?.variantName;
  if (!variant && rawItem.variantAttributes && typeof rawItem.variantAttributes === 'object') {
    variant = Object.entries(rawItem.variantAttributes)
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ');
  }

  // Calculate clean numeric price
  const priceVal =
    rawItem.unitPrice !== undefined && rawItem.unitPrice !== null
      ? parseFloat(rawItem.unitPrice)
      : rawItem.price !== undefined && rawItem.price !== null
      ? parseFloat(rawItem.price)
      : rawItem.product?.price !== undefined && rawItem.product?.price !== null
      ? parseFloat(rawItem.product.price)
      : rawItem.discountedPrice !== undefined && rawItem.discountedPrice !== null
      ? parseFloat(rawItem.discountedPrice)
      : rawItem.discountPrice !== undefined && rawItem.discountPrice !== null
      ? parseFloat(rawItem.discountPrice)
      : rawItem.originalPrice !== undefined && rawItem.originalPrice !== null
      ? parseFloat(rawItem.originalPrice)
      : 0;

  const quantityVal =
    overrideQuantity !== null && overrideQuantity !== undefined
      ? parseInt(overrideQuantity, 10)
      : rawItem.quantity !== undefined && rawItem.quantity !== null
      ? parseInt(rawItem.quantity, 10)
      : 1;

  const formattedItem = {
    item_id: String(id),
    item_name: String(name),
    price: isNaN(priceVal) ? 0 : Number(priceVal.toFixed(2)),
    quantity: isNaN(quantityVal) || quantityVal < 1 ? 1 : quantityVal,
  };

  if (brand && String(brand).trim() !== '') {
    formattedItem.item_brand = String(brand).trim();
  }

  if (category && String(category).trim() !== '') {
    formattedItem.item_category = String(category).trim();
  }

  if (variant && String(variant).trim() !== '') {
    formattedItem.item_variant = String(variant).trim();
  }

  if (rawItem.couponCode || rawItem.coupon) {
    formattedItem.coupon = String(rawItem.couponCode || rawItem.coupon);
  }

  if (rawItem.discountAmount || rawItem.discount) {
    const discountVal = parseFloat(rawItem.discountAmount || rawItem.discount || 0);
    if (!isNaN(discountVal) && discountVal > 0) {
      formattedItem.discount = Number(discountVal.toFixed(2));
    }
  }

  if (index !== null && index !== undefined) {
    formattedItem.index = index;
  }

  return formattedItem;
};

/**
 * 0. page_view
 * Triggered on initial page load and every client-side route navigation
 */
export const trackPageView = (url = null, title = null, customParams = {}) => {
  if (typeof window === 'undefined') return;

  const pageLocation = url || window.location.href;
  const pagePath = window.location.pathname + window.location.search;
  const pageTitle = title || document.title || 'Glow Korean Beauty';

  pushToDataLayer({
    event: 'page_view',
    page_location: pageLocation,
    page_path: pagePath,
    page_title: pageTitle,
    ...customParams,
  });
};

/**
 * 1. view_item_list
 * Triggered when a list of products is rendered (catalog, category, related products, etc.)
 */
export const trackViewItemList = (items = [], listName = 'Product List', listId = 'product_list') => {
  if (!items || !Array.isArray(items) || items.length === 0) return;

  const formattedItems = items
    .slice(0, 50)
    .map((item, idx) => {
      const formatted = formatEcommerceItem(item, null, idx + 1);
      if (formatted) {
        if (listName) formatted.item_list_name = listName;
        if (listId) formatted.item_list_id = listId;
      }
      return formatted;
    })
    .filter(Boolean);

  if (formattedItems.length === 0) return;

  pushToDataLayer(
    {
      event: 'view_item_list',
      ecommerce: {
        item_list_id: listId,
        item_list_name: listName,
        items: formattedItems,
      },
    },
    true
  );
};

/**
 * 2. select_item
 * Triggered when a user clicks on a product from a list/grid
 */
export const trackSelectItem = (item, listName = 'Product List', listId = 'product_list', index = 1) => {
  const formattedItem = formatEcommerceItem(item, 1, index);
  if (!formattedItem) return;

  if (listName) formattedItem.item_list_name = listName;
  if (listId) formattedItem.item_list_id = listId;

  pushToDataLayer(
    {
      event: 'select_item',
      ecommerce: {
        item_list_id: listId,
        item_list_name: listName,
        items: [formattedItem],
      },
    },
    true
  );
};

/**
 * 3. view_item
 * Triggered when a product details page loads
 */
export const trackViewItem = (item, currency = DEFAULT_CURRENCY) => {
  const formattedItem = formatEcommerceItem(item, 1);
  if (!formattedItem) return;

  const value = formattedItem.price || 0;

  pushToDataLayer(
    {
      event: 'view_item',
      ecommerce: {
        currency: currency || DEFAULT_CURRENCY,
        value: Number(value.toFixed(2)),
        items: [formattedItem],
      },
    },
    true
  );
};

/**
 * 4. add_to_cart
 * Triggered when an item is added to the cart
 */
export const trackAddToCart = (itemOrItems, quantity = 1, currency = DEFAULT_CURRENCY) => {
  const rawList = Array.isArray(itemOrItems) ? itemOrItems : [itemOrItems];
  const items = rawList
    .map((item) => formatEcommerceItem(item, Array.isArray(itemOrItems) ? null : quantity))
    .filter(Boolean);

  if (items.length === 0) return;

  const value = items.reduce((acc, it) => acc + (it.price || 0) * (it.quantity || 1), 0);

  pushToDataLayer(
    {
      event: 'add_to_cart',
      ecommerce: {
        currency: currency || DEFAULT_CURRENCY,
        value: Number(value.toFixed(2)),
        items,
      },
    },
    true
  );
};

/**
 * 5. remove_from_cart
 * Triggered when an item is removed from the cart
 */
export const trackRemoveFromCart = (itemOrItems, quantity = null, currency = DEFAULT_CURRENCY) => {
  const rawList = Array.isArray(itemOrItems) ? itemOrItems : [itemOrItems];
  const items = rawList
    .map((item) => formatEcommerceItem(item, quantity))
    .filter(Boolean);

  if (items.length === 0) return;

  const value = items.reduce((acc, it) => acc + (it.price || 0) * (it.quantity || 1), 0);

  pushToDataLayer(
    {
      event: 'remove_from_cart',
      ecommerce: {
        currency: currency || DEFAULT_CURRENCY,
        value: Number(value.toFixed(2)),
        items,
      },
    },
    true
  );
};

/**
 * 6. view_cart
 * Triggered when the user views their cart page or opens the cart drawer
 */
export const trackViewCart = (cartItems = [], totalValue = null, currency = DEFAULT_CURRENCY) => {
  if (!Array.isArray(cartItems)) return;

  const items = cartItems.map((item) => formatEcommerceItem(item)).filter(Boolean);
  const calculatedValue =
    totalValue !== null && totalValue !== undefined
      ? parseFloat(totalValue)
      : items.reduce((acc, it) => acc + (it.price || 0) * (it.quantity || 1), 0);

  pushToDataLayer(
    {
      event: 'view_cart',
      ecommerce: {
        currency: currency || DEFAULT_CURRENCY,
        value: Number(calculatedValue.toFixed(2)),
        items,
      },
    },
    true
  );
};

/**
 * 7. begin_checkout
 * Triggered when the user initiates the checkout process
 */
export const trackBeginCheckout = (items = [], totalValue = null, coupon = null, currency = DEFAULT_CURRENCY) => {
  const rawList = Array.isArray(items) ? items : [items];
  const formattedItems = rawList.map((item) => formatEcommerceItem(item)).filter(Boolean);

  if (formattedItems.length === 0) return;

  const calculatedValue =
    totalValue !== null && totalValue !== undefined
      ? parseFloat(totalValue)
      : formattedItems.reduce((acc, it) => acc + (it.price || 0) * (it.quantity || 1), 0);

  const ecommercePayload = {
    currency: currency || DEFAULT_CURRENCY,
    value: Number(calculatedValue.toFixed(2)),
    items: formattedItems,
  };

  if (coupon) {
    ecommercePayload.coupon = String(coupon);
  }

  pushToDataLayer(
    {
      event: 'begin_checkout',
      ecommerce: ecommercePayload,
    },
    true
  );
};

/**
 * 8. add_shipping_info
 * Triggered when the user selects or updates shipping information
 */
export const trackAddShippingInfo = (
  items = [],
  totalValue = null,
  shippingTier = 'Standard Delivery',
  coupon = null,
  currency = DEFAULT_CURRENCY
) => {
  const rawList = Array.isArray(items) ? items : [items];
  const formattedItems = rawList.map((item) => formatEcommerceItem(item)).filter(Boolean);

  const calculatedValue =
    totalValue !== null && totalValue !== undefined
      ? parseFloat(totalValue)
      : formattedItems.reduce((acc, it) => acc + (it.price || 0) * (it.quantity || 1), 0);

  const ecommercePayload = {
    currency: currency || DEFAULT_CURRENCY,
    value: Number(calculatedValue.toFixed(2)),
    shipping_tier: String(shippingTier || 'Standard Delivery'),
    items: formattedItems,
  };

  if (coupon) {
    ecommercePayload.coupon = String(coupon);
  }

  pushToDataLayer(
    {
      event: 'add_shipping_info',
      ecommerce: ecommercePayload,
    },
    true
  );
};

/**
 * 9. add_payment_info
 * Triggered when the user selects or confirms payment information
 */
export const trackAddPaymentInfo = (
  items = [],
  totalValue = null,
  paymentType = 'COD',
  coupon = null,
  currency = DEFAULT_CURRENCY
) => {
  const rawList = Array.isArray(items) ? items : [items];
  const formattedItems = rawList.map((item) => formatEcommerceItem(item)).filter(Boolean);

  const calculatedValue =
    totalValue !== null && totalValue !== undefined
      ? parseFloat(totalValue)
      : formattedItems.reduce((acc, it) => acc + (it.price || 0) * (it.quantity || 1), 0);

  const ecommercePayload = {
    currency: currency || DEFAULT_CURRENCY,
    value: Number(calculatedValue.toFixed(2)),
    payment_type: String(paymentType || 'COD'),
    items: formattedItems,
  };

  if (coupon) {
    ecommercePayload.coupon = String(coupon);
  }

  pushToDataLayer(
    {
      event: 'add_payment_info',
      ecommerce: ecommercePayload,
    },
    true
  );
};

/**
 * 10. purchase
 * Triggered strictly upon a real successful purchase/order creation.
 * Implements strict deduplication against order/transaction IDs.
 *
 * @param {Object} orderData - The real completed order returned from the server
 * @param {Array} [fallbackItems] - Fallback items list if orderData.items is not populated
 * @param {string} [currency] - Currency code (defaults to BDT)
 */
export const trackPurchase = (orderData, fallbackItems = [], currency = DEFAULT_CURRENCY) => {
  if (!orderData) return false;

  const transactionId = String(
    orderData.orderNumber || orderData.id || orderData.transactionId || orderData._id || ''
  ).trim();

  if (!transactionId) {
    console.warn('[DataLayer] Cannot track purchase: Missing transaction_id');
    return false;
  }

  // Deduplication check: in-memory Set & sessionStorage
  if (trackedPurchases.has(transactionId)) {
    return false;
  }

  if (typeof window !== 'undefined') {
    try {
      const storageKey = `dl_purchased_${transactionId}`;
      if (sessionStorage.getItem(storageKey)) {
        trackedPurchases.add(transactionId);
        return false;
      }
      sessionStorage.setItem(storageKey, 'true');
    } catch (e) {}
  }

  trackedPurchases.add(transactionId);

  // Extract items from orderData or fallbackItems, with fallback item merging for missing names
  let rawItems = [];
  const sourceItems = (orderData.orderItems && Array.isArray(orderData.orderItems) && orderData.orderItems.length > 0)
    ? orderData.orderItems
    : (orderData.items && Array.isArray(orderData.items) && orderData.items.length > 0)
    ? orderData.items
    : (fallbackItems && Array.isArray(fallbackItems) && fallbackItems.length > 0)
    ? fallbackItems
    : [];

  const fallbackMap = new Map();
  if (Array.isArray(fallbackItems)) {
    fallbackItems.forEach((fb) => {
      const fbId = String(fb.productId || fb.id || fb._id || '');
      if (fbId) fallbackMap.set(fbId, fb);
    });
  }

  rawItems = sourceItems.map((item) => {
    const itemId = String(item.productId || item.product?.id || item.id || item._id || '');
    const fallback = fallbackMap.get(itemId);
    if (fallback) {
      return {
        ...fallback,
        ...item,
        productName: item.productName || item.product?.productName || item.name || fallback.productName || fallback.name || fallback.title || '',
        name: item.productName || item.product?.productName || item.name || fallback.productName || fallback.name || fallback.title || '',
        price: item.unitPrice || item.price || fallback.price || fallback.unitPrice || 0,
        unitPrice: item.unitPrice || item.price || fallback.price || fallback.unitPrice || 0,
      };
    }
    return item;
  });

  // Also include bundle items if present
  if (orderData.bundleItems && Array.isArray(orderData.bundleItems)) {
    rawItems = [...rawItems, ...orderData.bundleItems];
  }

  const formattedItems = rawItems.map((item) => formatEcommerceItem(item)).filter(Boolean);

  const value =
    orderData.grandTotal !== undefined && orderData.grandTotal !== null
      ? parseFloat(orderData.grandTotal)
      : orderData.totalAmount !== undefined && orderData.totalAmount !== null
      ? parseFloat(orderData.totalAmount)
      : formattedItems.reduce((acc, it) => acc + (it.price || 0) * (it.quantity || 1), 0);

  const tax =
    orderData.tax !== undefined && orderData.tax !== null
      ? parseFloat(orderData.tax)
      : 0;

  const shipping =
    orderData.shippingCost !== undefined && orderData.shippingCost !== null
      ? parseFloat(orderData.shippingCost)
      : 0;

  const ecommercePayload = {
    transaction_id: transactionId,
    value: Number(value.toFixed(2)),
    tax: Number(tax.toFixed(2)),
    shipping: Number(shipping.toFixed(2)),
    currency: currency || DEFAULT_CURRENCY,
    items: formattedItems,
  };

  if (orderData.couponCode || orderData.voucher_promo || orderData.coupon) {
    ecommercePayload.coupon = String(
      orderData.couponCode || orderData.coupon || (orderData.voucher_promo ? 'COUPON' : '')
    );
  }

  // Extract Customer Data for Meta Pixel / GTM Advanced Matching
  const customerPhone = orderData.phoneNumber || orderData.phone || orderData.customer?.phone || orderData.customerPhone || '';
  const customerName = orderData.recipientName || orderData.fullName || orderData.customer?.fullName || orderData.name || '';
  const customerEmail = orderData.customerEmail || orderData.email || orderData.customer?.email || '';
  const customerAddress = orderData.address || orderData.shippingAddress || '';
  const customerCity = orderData.city || orderData.district || 'Dhaka';

  const customerData = {};
  if (customerName) customerData.name = customerName;
  if (customerPhone) customerData.phone = customerPhone;
  if (customerEmail && !customerEmail.includes('guest_')) customerData.email = customerEmail;
  if (customerAddress) customerData.address = customerAddress;
  if (customerCity) customerData.city = customerCity;

  pushToDataLayer(
    {
      event: 'purchase',
      ecommerce: ecommercePayload,
      ...(Object.keys(customerData).length > 0 && {
        customer_data: customerData,
        user_data: customerData,
      }),
    },
    true
  );

  return true;
};

/**
 * 11. search
 * Triggered when a user performs a search
 */
export const trackSearch = (searchTerm) => {
  const query = String(searchTerm || '').trim();
  if (!query) return;

  pushToDataLayer({
    event: 'search',
    search_term: query,
  });
};

/**
 * 12. login
 * Triggered on successful user authentication
 */
export const trackLogin = (method = 'email') => {
  pushToDataLayer({
    event: 'login',
    method: String(method || 'email'),
  });
};

/**
 * 13. sign_up
 * Triggered on successful new user account registration
 */
export const trackSignUp = (method = 'email') => {
  pushToDataLayer({
    event: 'sign_up',
    method: String(method || 'email'),
  });
};
