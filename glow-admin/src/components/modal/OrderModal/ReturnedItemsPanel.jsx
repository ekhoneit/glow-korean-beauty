"use client";

// Partial delivery: the team enters which units the customer sent back.
// They stop counting as sold (cost of goods, product sales). Stock is not changed here.
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { PackageX } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { getSettlement } from "./CourierSettlementPanel";

export const isPartialShipment = (shipment) =>
    Boolean(shipment) && (shipment.status === "PartialDelivered" || getSettlement(shipment)?.outcome === "PARTIAL");

export default function ReturnedItemsPanel({ order, onSaved }) {
    const shipment = order?.shipment;
    const items = Array.isArray(order?.orderItems) ? order.orderItems : [];
    const [qty, setQty] = useState({});
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        setQty(Object.fromEntries((order?.orderItems || []).map((i) => [i.id, String(i.returnedQty || 0)])));
    }, [order]);

    if (!isPartialShipment(shipment) || !items.length) return null;
    const saved = shipment.metadata?.returnedItems;

    const save = async () => {
        const rows = items.map((i) => ({ orderItemId: i.id, returnedQty: parseInt(qty[i.id] || "0", 10) }));
        const bad = rows.find((r, idx) => !Number.isFinite(r.returnedQty) || r.returnedQty < 0 || r.returnedQty > items[idx].quantity);
        if (bad) return toast.error("Returned quantity must be between 0 and the ordered quantity");
        setSaving(true);
        try {
            await apiClient(`/api/shipments/settlement/${shipment.id}/returned-items`, { method: "POST", body: JSON.stringify({ items: rows }) });
            toast.success("Returned items saved");
            onSaved?.();
        } catch (e) {
            toast.error(e.message || "Could not save returned items");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className={`border rounded-lg p-4 space-y-3 ${saved ? "border-slate-200" : "border-amber-300 bg-amber-50/40"}`}>
            <div className="flex items-start justify-between gap-2">
                <div>
                    <h3 className="font-semibold text-slate-900 text-sm inline-flex items-center gap-1.5">
                        <PackageX size={15} className="text-amber-600" /> Items sent back (partial delivery)
                    </h3>
                    <p className="text-xs text-slate-500">
                        Enter how many of each item the customer returned. They are left out of cost of goods and product sales.
                    </p>
                </div>
                <span
                    className={`shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                        saved ? "bg-slate-50 text-slate-600 border-slate-200" : "bg-amber-100 text-amber-800 border-amber-200"
                    }`}
                >
                    {saved ? `Saved${saved.by ? ` by ${saved.by}` : ""}` : "Not entered yet"}
                </span>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded bg-white">
                {items.map((i) => (
                    <div key={i.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                        <div className="min-w-0">
                            <p className="font-medium text-slate-900 truncate">{i.product?.productName || i.productName || `Item #${i.id}`}</p>
                            <p className="text-[11px] text-slate-500">
                                Ordered {i.quantity}
                                {i.productVariant?.sku ? ` · ${i.productVariant.sku}` : ""}
                            </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] text-slate-500">Returned</span>
                            <input
                                type="number"
                                min="0"
                                max={i.quantity}
                                value={qty[i.id] ?? "0"}
                                onChange={(e) => setQty((q) => ({ ...q, [i.id]: e.target.value }))}
                                onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                                className="w-20 px-2 py-1.5 border border-gray-300 rounded text-sm text-right focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
                            />
                        </div>
                    </div>
                ))}
            </div>

            <p className="text-[11px] text-slate-500">Stock does not change here. Put the returned units back in Inventory when the parcel arrives.</p>

            <div className="flex justify-end">
                <button
                    type="button"
                    onClick={save}
                    disabled={saving}
                    className="px-4 py-2 rounded bg-primary hover:bg-primary-hover text-white text-sm font-medium cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                    {saving ? "Saving..." : "Save returned items"}
                </button>
            </div>
        </div>
    );
}
