"use client";

// What the courier actually paid for a finished parcel.
// Filled automatically from Steadfast / Pathao; an admin can correct it here
// (e.g. polling gave no amount, or the courier bill differs). Used by Profit & Loss.
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { apiClient } from "@/lib/apiClient";

const FINAL_SHIPMENT_STATUSES = ["Delivered", "PartialDelivered", "Returned", "Cancelled"];

export const SETTLEMENT_LABELS = {
    DELIVERED: "Delivered: full payment",
    PARTIAL: "Partial delivery: some items kept",
    PAID_RETURN: "Returned: customer paid delivery fee",
    UNPAID_RETURN: "Returned: customer paid nothing",
};

export const getSettlement = (shipment) =>
    shipment && shipment.metadata && typeof shipment.metadata === "object" ? shipment.metadata.settlement || null : null;

const outcomesFor = (status) =>
    ["Returned", "Cancelled"].includes(status)
        ? ["PAID_RETURN", "UNPAID_RETURN"]
        : status === "Delivered"
            ? ["DELIVERED", "PARTIAL"]
            : ["PARTIAL", "PAID_RETURN", "DELIVERED"];

const CourierSettlementPanel = ({ order, onSaved }) => {
    const shipment = order?.shipment;
    const settlement = getSettlement(shipment);
    const allowed = outcomesFor(shipment?.status);
    const [outcome, setOutcome] = useState("");
    const [collected, setCollected] = useState("");
    const [charge, setCharge] = useState("");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const s = getSettlement(order?.shipment);
        setOutcome(s?.outcome && outcomesFor(order?.shipment?.status).includes(s.outcome) ? s.outcome : outcomesFor(order?.shipment?.status)[0]);
        setCollected(s?.collectedAmount ?? "");
        const c = s?.courierCharge ?? order?.shipment?.courierCharge;
        setCharge(c && parseFloat(c) > 0 ? c : "");
    }, [order]);

    if (!shipment || !FINAL_SHIPMENT_STATUSES.includes(shipment.status)) return null;

    const shipFee = parseFloat(order.shippingCost || 0);
    const grand = parseFloat(order.grandTotal || 0);
    const placeholder = outcome === "PAID_RETURN" ? shipFee : outcome === "UNPAID_RETURN" ? 0 : grand;
    // the courier's own charge (Steadfast webhook / Pathao booking) can not be overwritten here
    const chargeSource = shipment.metadata?.chargeInfo?.source;
    const chargeFromCourier = chargeSource === "courier" || chargeSource === "booking";

    const save = async () => {
        try {
            setSaving(true);
            await apiClient(`/api/shipments/settlement/${shipment.id}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    outcome,
                    collectedAmount: collected === "" ? null : Number(collected),
                    courierCharge: chargeFromCourier || charge === "" ? null : Number(charge),
                }),
            });
            toast.success("Courier settlement saved");
            onSaved?.();
        } catch (e) {
            toast.error(e.message || "Could not save settlement");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
                <div>
                    <h3 className="font-semibold text-slate-900 text-sm">Courier settlement</h3>
                    <p className="text-xs text-slate-500">The money the courier actually returned. Used in Profit &amp; Loss.</p>
                </div>
                {settlement?.needsReview ? (
                    <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-amber-50 text-amber-700 border-amber-200">Check amount</span>
                ) : settlement ? (
                    <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-slate-50 text-slate-600 border-slate-200">
                        {settlement.source === "manual" ? "Set by admin" : "From courier"}
                    </span>
                ) : null}
            </div>

            <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Result</label>
                <select
                    value={outcome}
                    onChange={(e) => setOutcome(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
                >
                    {allowed.map((o) => (
                        <option key={o} value={o}>{SETTLEMENT_LABELS[o]}</option>
                    ))}
                </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Cash collected by courier (৳)</label>
                    <input
                        type="number" min="0" step="0.01" inputMode="decimal"
                        value={collected}
                        onChange={(e) => setCollected(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                        placeholder={String(placeholder)}
                        className="w-full px-3 py-2 border border-gray-300 rounded text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
                    />
                </div>
                <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Courier charge (৳)</label>
                    <input
                        type="number" min="0" step="0.01" inputMode="decimal"
                        value={charge}
                        disabled={chargeFromCourier}
                        onChange={(e) => setCharge(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                        placeholder="Waiting for the courier"
                        className="w-full px-3 py-2 border border-gray-300 rounded text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25 disabled:bg-slate-50 disabled:text-slate-600"
                    />
                    <p className="text-[11px] text-slate-400 mt-1">
                        {chargeFromCourier ? "Sent by the courier — updates automatically." : "Filled automatically when the courier sends it. Type only if it never does."}
                    </p>
                </div>
            </div>

            {outcome === "PARTIAL" && (
                <p className="text-xs text-slate-500">Items the customer sent back are not added to stock automatically. Adjust them in Inventory.</p>
            )}

            <div className="flex justify-end">
                <button
                    type="button"
                    onClick={save}
                    disabled={saving}
                    className="px-4 py-2 rounded bg-primary hover:bg-primary-hover text-white text-sm font-medium disabled:opacity-60 disabled:cursor-not-allowed"
                >
                    {saving ? "Saving..." : "Save settlement"}
                </button>
            </div>
        </div>
    );
};

export default CourierSettlementPanel;
