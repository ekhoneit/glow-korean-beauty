"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Plus, Search, Trash2, ShoppingBag, Loader2, Truck } from "lucide-react";
import { apiClient } from "@/lib/apiClient";

// Statuses where products can still be added (before the courier) — same list as the server
export const UPSELL_ALLOWED_STATUSES = ["Pending", "Confirmed", "Processing", "ReadyToShip", "Hold", "ShipLater", "PreOrder"];

const normalize = (s) => {
  const k = String(s || "").toLowerCase().replace(/[\s\-_]/g, "");
  const map = {
    pending: "Pending", confirmed: "Confirmed", processing: "Processing", readytoship: "ReadyToShip",
    hold: "Hold", onhold: "Hold", shiplater: "ShipLater", preorder: "PreOrder",
  };
  return map[k] || s;
};

/** True when items can still be added to this order. */
export const canUpsellOrder = (order) => {
  if (!order) return false;
  const shipmentActive = order.shipment && !["Cancelled", "Returned"].includes(order.shipment.status);
  return !shipmentActive && UPSELL_ALLOWED_STATUSES.includes(normalize(order.status));
};

const money = (n) => `৳${Number(n || 0).toLocaleString("en-BD", { maximumFractionDigits: 2 })}`;

const variantName = (v) => {
  if (!v) return "";
  const attrs = v.attributes || v.variantAttributes;
  if (attrs && typeof attrs === "object") {
    const label = Object.values(attrs).filter(Boolean).join(" / ");
    if (label) return label;
  }
  return [v.color, v.size].filter(Boolean).join(" / ") || v.title || v.name || v.sku || `Variant #${v.id}`;
};

const stockOf = (product, variant) => Number((variant ? variant.quantity : product?.quantity) ?? 0);

/**
 * Upsell: add more products to an existing order during a telesales / follow-up call.
 * Pass `order` when you already have it, or just `orderId` and it is fetched.
 */
export default function OrderUpsellPanel({ order: orderProp, orderId, onAdded, compact = false }) {
  const [order, setOrder] = useState(orderProp || null);
  const [loadingOrder, setLoadingOrder] = useState(!orderProp && Boolean(orderId));
  const [open, setOpen] = useState(false);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [lines, setLines] = useState([]);
  const [shipping, setShipping] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const latestSearch = useRef(0);

  useEffect(() => {
    if (orderProp) {
      setOrder(orderProp);
      setLoadingOrder(false);
      return;
    }
    if (!orderId) return;
    let alive = true;
    setLoadingOrder(true);
    apiClient(`/api/order/${orderId}`)
      .then((res) => alive && setOrder(res?.data || res))
      .catch(() => alive && setOrder(null))
      .finally(() => alive && setLoadingOrder(false));
    return () => {
      alive = false;
    };
  }, [orderProp, orderId]);

  useEffect(() => {
    setShipping(order ? String(parseFloat(order.shippingCost || 0)) : "");
  }, [order]);

  // product search (debounced; only the latest response is used)
  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) {
      setResults([]);
      return;
    }
    const ticket = ++latestSearch.current;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const res = await apiClient(`/api/products?search=${encodeURIComponent(q)}&limit=10`);
        if (ticket !== latestSearch.current) return;
        setResults(res?.products || res?.data?.products || res?.data || []);
      } catch {
        if (ticket === latestSearch.current) setResults([]);
      } finally {
        if (ticket === latestSearch.current) setSearching(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [query, open]);

  const addLine = (product, variant = null) => {
    const key = `${product.id}-${variant?.id || 0}`;
    setLines((prev) => {
      const found = prev.find((l) => l.key === key);
      if (found) return prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
      return [
        ...prev,
        {
          key,
          productId: product.id,
          productVariantId: variant?.id || null,
          name: product.productName,
          variant: variant ? variantName(variant) : "",
          stock: stockOf(product, variant),
          quantity: 1,
          unitPrice: String(parseFloat(variant?.price ?? product.price ?? 0) || 0),
        },
      ];
    });
    setQuery("");
    setResults([]);
  };

  const updateLine = (key, field, value) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, [field]: value } : l)));
  const removeLine = (key) => setLines((prev) => prev.filter((l) => l.key !== key));

  const addedTotal = useMemo(
    () => lines.reduce((sum, l) => sum + (parseFloat(l.unitPrice) || 0) * (parseInt(l.quantity) || 0), 0),
    [lines]
  );
  const oldShipping = parseFloat(order?.shippingCost || 0);
  const newShipping = shipping === "" ? oldShipping : parseFloat(shipping) || 0;
  const newGrandTotal = parseFloat(order?.grandTotal || 0) + addedTotal + (newShipping - oldShipping);

  const handleSave = async () => {
    if (!order || lines.length === 0) return;
    const bad = lines.find((l) => !(parseInt(l.quantity) >= 1) || !(parseFloat(l.unitPrice) >= 0));
    if (bad) {
      toast.error(`Check quantity and price for ${bad.name}`);
      return;
    }
    setSaving(true);

    // optimistic: show the new items and totals right away, roll back if the server refuses
    const before = order;
    const savedLines = lines;
    const savedNote = note;
    const optimisticItems = lines.map((l, i) => ({
      id: `pending-${i}`,
      productId: l.productId,
      productVariantId: l.productVariantId,
      quantity: parseInt(l.quantity),
      unitPrice: parseFloat(l.unitPrice),
      lineTotal: (parseFloat(l.unitPrice) || 0) * (parseInt(l.quantity) || 0),
      product: { id: l.productId, productName: l.name },
      productVariant: l.variant ? { attributes: { label: l.variant } } : null,
    }));
    setOrder({
      ...order,
      orderItems: [...(order.orderItems || []), ...optimisticItems],
      totalAmount: parseFloat(order.totalAmount || 0) + addedTotal,
      shippingCost: newShipping,
      grandTotal: newGrandTotal,
    });
    setLines([]);
    setNote("");
    setOpen(false);
    const toastId = toast.loading("Adding products to the order…");

    try {
      const res = await apiClient(`/api/order/${order.id}/add-items`, {
        method: "POST",
        body: JSON.stringify({
          items: lines.map((l) => ({
            productId: l.productId,
            productVariantId: l.productVariantId,
            quantity: parseInt(l.quantity),
            unitPrice: parseFloat(l.unitPrice),
          })),
          shippingCost: newShipping,
          note: note.trim() || undefined,
        }),
      });
      const updated = res?.data || res;
      toast.success(res?.message || "Products added to the order", { id: toastId });
      if (updated?.id) setOrder({ ...before, ...updated });
      onAdded?.(updated);
    } catch (err) {
      // roll back and give the agent their lines back to retry
      setOrder(before);
      setLines(savedLines);
      setNote(savedNote);
      setOpen(true);
      toast.error(err.message || "Failed to add products", { id: toastId });
    } finally {
      setSaving(false);
    }
  };

  if (loadingOrder) {
    return (
      <div className="p-3 rounded-lg border border-slate-200 text-xs text-slate-500 flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading order…
      </div>
    );
  }
  if (!order) return null;

  const allowed = canUpsellOrder(order);
  const items = order.orderItems || [];

  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50/40">
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
            <ShoppingBag className="w-4 h-4" /> Upsell: add more products
          </p>
          <p className="text-[11px] text-emerald-900/70 mt-0.5">
            #{order.orderNumber} · {items.length} item{items.length === 1 ? "" : "s"} · Total {money(order.grandTotal)}
          </p>
        </div>
        {allowed ? (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="shrink-0 inline-flex items-center gap-1.5 h-8 px-3 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> {open ? "Close" : "Add product"}
          </button>
        ) : (
          <span className="shrink-0 text-[11px] text-slate-500 text-right max-w-[160px]">
            Locked: already with the courier
          </span>
        )}
      </div>

      {!compact && items.length > 0 && (
        <ul className="px-4 pb-3 space-y-1">
          {items.map((it) => (
            <li key={it.id} className="flex justify-between gap-3 text-xs text-slate-700">
              <span className="truncate">
                {it.product?.productName || `Product #${it.productId}`}
                {it.productVariant ? ` (${variantName(it.productVariant)})` : ""} × {it.quantity}
              </span>
              <span className="font-semibold shrink-0">{money(it.lineTotal)}</span>
            </li>
          ))}
        </ul>
      )}

      {open && allowed && (
        <div className="border-t border-emerald-200 p-4 space-y-3 bg-white rounded-b-lg">
          {/* search */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              placeholder="Search product by name or SKU…"
              className="w-full pl-9 pr-9 py-2 text-xs rounded border border-slate-300 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
            />
            {searching && <Loader2 className="w-4 h-4 animate-spin text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />}
            {results.length > 0 && (
              <div className="absolute z-20 left-0 right-0 mt-1 max-h-64 overflow-y-auto bg-white border border-slate-200 rounded shadow-lg">
                {results.map((p) => {
                  const variants = Array.isArray(p.productVariants) ? p.productVariants : [];
                  if (variants.length > 0) {
                    return variants.map((v) => (
                      <button
                        key={`${p.id}-${v.id}`}
                        type="button"
                        onClick={() => addLine(p, v)}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 flex justify-between gap-3 border-b border-slate-100 last:border-0 cursor-pointer"
                      >
                        <span className="truncate">
                          {p.productName} <span className="text-slate-500">({variantName(v)})</span>
                        </span>
                        <span className="shrink-0 text-slate-600">
                          {money(v.price ?? p.price)} · <span className={stockOf(p, v) > 0 ? "text-emerald-600" : "text-rose-500"}>{stockOf(p, v)} in stock</span>
                        </span>
                      </button>
                    ));
                  }
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addLine(p)}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 flex justify-between gap-3 border-b border-slate-100 last:border-0 cursor-pointer"
                    >
                      <span className="truncate">{p.productName}</span>
                      <span className="shrink-0 text-slate-600">
                        {money(p.price)} · <span className={stockOf(p) > 0 ? "text-emerald-600" : "text-rose-500"}>{stockOf(p)} in stock</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* lines */}
          {lines.length === 0 ? (
            <p className="text-[11px] text-slate-500">Search and pick the products the customer agreed to add.</p>
          ) : (
            <div className="space-y-2">
              {lines.map((l) => (
                <div key={l.key} className="p-2.5 rounded border border-slate-200 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 truncate">{l.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {l.variant ? `${l.variant} · ` : ""}
                        <span className={l.stock > 0 ? "" : "text-rose-500"}>{l.stock} in stock</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeLine(l.key)}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      aria-label={`Remove ${l.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="text-[10px] font-semibold text-slate-500">
                      Qty
                      <input
                        type="number"
                        min={1}
                        value={l.quantity}
                        onChange={(e) => updateLine(l.key, "quantity", e.target.value)}
                        className="mt-0.5 w-full px-2 py-1.5 text-xs rounded border border-slate-300"
                      />
                    </label>
                    <label className="text-[10px] font-semibold text-slate-500">
                      Unit price (৳)
                      <input
                        type="number"
                        min={0}
                        value={l.unitPrice}
                        onChange={(e) => updateLine(l.key, "unitPrice", e.target.value)}
                        className="mt-0.5 w-full px-2 py-1.5 text-xs rounded border border-slate-300"
                      />
                    </label>
                    <div className="text-[10px] font-semibold text-slate-500">
                      Line total
                      <p className="mt-0.5 py-1.5 text-xs font-bold text-slate-800">
                        {money((parseFloat(l.unitPrice) || 0) * (parseInt(l.quantity) || 0))}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-[11px] font-semibold text-slate-600">
              <span className="flex items-center gap-1"><Truck className="w-3.5 h-3.5" /> Delivery charge (৳)</span>
              <input
                type="number"
                min={0}
                value={shipping}
                onChange={(e) => setShipping(e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 text-xs rounded border border-slate-300"
              />
            </label>
            <label className="text-[11px] font-semibold text-slate-600">
              Note (optional)
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                placeholder="e.g. customer agreed on call"
                className="mt-1 w-full px-2.5 py-1.5 text-xs rounded border border-slate-300"
              />
            </label>
          </div>

          <div className="rounded bg-slate-50 border border-slate-200 p-2.5 text-xs space-y-1">
            <div className="flex justify-between"><span className="text-slate-500">Current total</span><span>{money(order.grandTotal)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Added products</span><span>+ {money(addedTotal)}</span></div>
            {newShipping !== oldShipping && (
              <div className="flex justify-between"><span className="text-slate-500">Delivery change</span><span>{newShipping > oldShipping ? "+" : "−"} {money(Math.abs(newShipping - oldShipping))}</span></div>
            )}
            <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-slate-200"><span>New total</span><span>{money(newGrandTotal)}</span></div>
          </div>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving || lines.length === 0}
            className="w-full py-2.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {saving ? "Adding…" : `Add ${lines.length || ""} product${lines.length === 1 ? "" : "s"} to order`}
          </button>
        </div>
      )}
    </div>
  );
}
