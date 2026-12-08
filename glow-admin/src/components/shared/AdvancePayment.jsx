"use client";

import { useState } from "react";
import { useSWRConfig } from "swr";
import toast from "react-hot-toast";
import { BadgeCheck, Pencil, Wallet } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { ADVANCE_METHODS, advanceSummary, emptyAdvance, orderPaymentOf, round2, taka } from "@/lib/advance";

const input =
    "w-full px-3 py-2 text-xs rounded border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary";

/**
 * Advance payment inputs with a live total / advance / COD summary.
 * value: { amount, method, reference }   total: order total after discounts and delivery
 */
export function AdvancePaymentFields({ value, onChange, total, otherPaid = 0, disabled = false }) {
    const s = advanceSummary(total, value.amount, otherPaid);
    const set = (patch) => onChange({ ...value, ...patch });
    const hasAdvance = s.advance > 0;

    return (
        <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-3">
                <div>
                    <label className="block text-[11px] font-semibold text-gray-700 mb-1">Advance Paid (৳)</label>
                    <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        value={value.amount}
                        disabled={disabled}
                        placeholder="0"
                        onChange={(e) => set({ amount: e.target.value })}
                        className={`${input} ${s.tooMuch ? "border-rose-400 focus:ring-rose-200 focus:border-rose-500" : ""}`}
                    />
                </div>
                <div className="flex items-end pb-2">
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-800 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={s.fullPaid}
                            disabled={disabled || s.maxAdvance <= 0}
                            onChange={(e) => set({ amount: e.target.checked ? String(s.maxAdvance) : "" })}
                            className="rounded border-slate-300"
                        />
                        <span>Full Paid</span>
                    </label>
                </div>
            </div>

            {hasAdvance && (
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="block text-[11px] font-semibold text-gray-700 mb-1">Paid Via</label>
                        <select
                            value={value.method}
                            disabled={disabled}
                            onChange={(e) => set({ method: e.target.value })}
                            className={`${input} cursor-pointer`}
                        >
                            {ADVANCE_METHODS.map((m) => (
                                <option key={m} value={m}>{m}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-[11px] font-semibold text-gray-700 mb-1">Trx ID / Ref (optional)</label>
                        <input
                            type="text"
                            maxLength={120}
                            value={value.reference}
                            disabled={disabled}
                            placeholder="e.g. 9AB3XK21"
                            onChange={(e) => set({ reference: e.target.value })}
                            className={input}
                        />
                    </div>
                </div>
            )}

            <div className="rounded border border-slate-200 bg-white divide-y divide-slate-100 text-xs">
                <Row label="Order Total" value={taka(s.total)} />
                {otherPaid > 0 && <Row label="Already Paid" value={`− ${taka(otherPaid)}`} tone="text-emerald-700" />}
                <Row label="Advance Paid" value={hasAdvance ? `− ${taka(s.advance)}` : taka(0)} tone={hasAdvance ? "text-emerald-700" : "text-slate-500"} />
                <div className="flex items-center justify-between px-3 py-2 bg-slate-50">
                    <span className="font-bold text-slate-800">{s.fullPaid ? "Courier Collects" : "Due (COD)"}</span>
                    {s.fullPaid ? (
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                            <BadgeCheck className="w-3.5 h-3.5" /> ৳0 · Full Paid
                        </span>
                    ) : (
                        <span className="font-bold text-rose-600">{taka(s.due)}</span>
                    )}
                </div>
            </div>
            {s.tooMuch && (
                <p className="text-[11px] font-semibold text-rose-600">
                    Advance can not be more than {taka(s.maxAdvance)}.
                </p>
            )}
        </div>
    );
}

function Row({ label, value, tone = "text-slate-800" }) {
    return (
        <div className="flex items-center justify-between px-3 py-1.5">
            <span className="text-slate-500">{label}</span>
            <span className={`font-semibold ${tone}`}>{value}</span>
        </div>
    );
}

/** Small badge for lists: "Full Paid" or "Adv ৳300". Nothing when no advance. */
export function AdvanceBadge({ order, className = "" }) {
    const p = orderPaymentOf(order);
    if (p.advance <= 0) return null;
    if (p.fullPaid && p.advance >= p.grand) {
        return (
            <span
                title={[order.advanceMethod, order.advanceReference].filter(Boolean).join(" · ") || "Paid before delivery"}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-700 border border-emerald-200 ${className}`}
            >
                <BadgeCheck className="w-3 h-3" /> Full Paid
            </span>
        );
    }
    return (
        <span
            title={[order.advanceMethod, order.advanceReference].filter(Boolean).join(" · ") || "Paid before delivery"}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-50 text-sky-700 border border-sky-200 ${className}`}
        >
            <Wallet className="w-3 h-3" /> Adv {taka(p.advance)}
        </span>
    );
}

const LOCKED_STATUSES = ["Delivered", "Returned", "Cancelled"];

/**
 * Advance shown on an order, with an editor while the order is still with us.
 * After dispatch the courier already has the COD amount, so it is read-only.
 */
export function OrderAdvanceEditor({ order, hasShipment = false, onSaved }) {
    const { mutate } = useSWRConfig();
    const [editing, setEditing] = useState(false);
    const [value, setValue] = useState(() => emptyAdvance(order));
    const [saving, setSaving] = useState(false);
    if (!order?.id) return null;

    const p = orderPaymentOf(order);
    const otherPaid = Math.max(0, round2(p.paid - p.advance));
    const lockReason = LOCKED_STATUSES.includes(order.status)
        ? `Order is ${order.status}`
        : hasShipment
            ? "Already sent to the courier"
            : null;

    const save = async () => {
        const s = advanceSummary(p.grand, value.amount, otherPaid);
        if (s.tooMuch) return toast.error(`Advance can not be more than ${taka(s.maxAdvance)}`);
        setSaving(true);
        try {
            const res = await apiClient(`/api/order/${order.id}/advance`, {
                method: "PATCH",
                body: JSON.stringify({
                    advanceAmount: s.advance,
                    advanceMethod: s.advance > 0 ? value.method : null,
                    advanceReference: s.advance > 0 ? value.reference.trim() : null,
                }),
            });
            toast.success(s.advance > 0 ? (s.fullPaid ? "Saved — order is Full Paid" : "Advance saved") : "Advance removed");
            setEditing(false);
            onSaved?.(res.data);
            mutate((k) => typeof k === "string" && (k.includes("/api/order") || k.includes("/api/follow-ups") || k.includes("/api/accounting")));
        } catch (err) {
            toast.error(err.message || "Could not save the advance");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="rounded border border-sky-100 bg-sky-50/50 p-3 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    <Wallet className="w-3.5 h-3.5 text-sky-600" /> Advance Payment
                </span>
                {!editing && (
                    <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">
                            {p.advance > 0 ? taka(p.advance) : "None"}
                        </span>
                        {lockReason ? (
                            <span className="text-[10px] text-slate-400" title="The advance can only change before the parcel goes to the courier">
                                {lockReason}
                            </span>
                        ) : (
                            <button
                                type="button"
                                onClick={() => {
                                    setValue(emptyAdvance(order));
                                    setEditing(true);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-sky-200 bg-white text-sky-700 font-semibold hover:bg-sky-50 cursor-pointer"
                            >
                                <Pencil className="w-3 h-3" /> {p.advance > 0 ? "Edit" : "Add"}
                            </button>
                        )}
                    </div>
                )}
            </div>
            {!editing && p.advance > 0 && (order.advanceMethod || order.advanceReference) && (
                <p className="text-[11px] text-slate-500">
                    {[order.advanceMethod, order.advanceReference && `Trx ${order.advanceReference}`, order.advanceBy && `by ${order.advanceBy}`]
                        .filter(Boolean)
                        .join(" · ")}
                </p>
            )}
            {editing && (
                <>
                    <AdvancePaymentFields value={value} onChange={setValue} total={p.grand} otherPaid={otherPaid} disabled={saving} />
                    <div className="flex justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => setEditing(false)}
                            disabled={saving}
                            className="px-3 py-1.5 rounded border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer disabled:opacity-60"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={save}
                            disabled={saving}
                            className="px-3 py-1.5 rounded bg-primary hover:bg-primary-hover text-white font-semibold cursor-pointer disabled:opacity-60"
                        >
                            {saving ? "Saving..." : "Save Advance"}
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}
