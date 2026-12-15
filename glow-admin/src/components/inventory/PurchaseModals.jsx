"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { ShoppingBag, Undo2, Loader2, PackageCheck, Ban, Wallet, Trash2, Printer } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { money, qty, fmtDate, fmtDateTime, todayBD, PURCHASE_STATUS } from "@/lib/inventory";
import { Modal, Pill, LoadingBlock, btn, input, label, th, td } from "./InventoryUI";
import { confirmAction } from "@/lib/confirm";

export const RETURN_REASONS = ["Damaged / Defective", "Expired / Short Expiry", "Wrong Item", "Excess Quantity", "Quality Issue", "Other"];

export function StatusPill({ status }) {
    const s = PURCHASE_STATUS[status] || { label: status, cls: "bg-gray-100 text-gray-600" };
    return <Pill className={`border ${s.cls}`}>{s.label}</Pill>;
}

/** Full view of one purchase with its actions. */
export function PurchaseDetailModal({ purchaseId, onClose, onChanged, onPay, onReturn, canManage }) {
    const [p, setP] = useState(null);
    const [busy, setBusy] = useState(null);

    const load = async () => {
        try {
            const res = await apiClient(`/api/inventory/purchases/${purchaseId}`);
            setP(res.data);
        } catch (e) {
            toast.error(e.message);
            onClose();
        }
    };
    useEffect(() => {
        setP(null);
        if (purchaseId) load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [purchaseId]);

    const act = async (kind) => {
        const msg = {
            receive: "Receive this purchase? The items will be added to stock now.",
            cancel: p.status === "RECEIVED" ? "Cancel this purchase? Its items will be taken back out of stock, and any payment stays as an advance with the supplier." : "Cancel this purchase order?",
            delete: "Delete this purchase permanently?",
        }[kind];
        const titles = { receive: "Receive purchase?", cancel: "Cancel purchase?", delete: "Delete purchase?" };
        const buttons = { receive: "Receive", cancel: "Cancel purchase", delete: "Delete" };
        if (!(await confirmAction({ title: titles[kind], text: msg, confirmText: buttons[kind], cancelText: "Go back", danger: kind !== "receive", icon: kind === "receive" ? "question" : "warning" }))) return;
        setBusy(kind);
        try {
            const res = await apiClient(kind === "delete" ? `/api/inventory/purchases/${p.id}` : `/api/inventory/purchases/${p.id}/${kind}`, { method: kind === "delete" ? "DELETE" : "POST" });
            toast.success(res.message);
            onChanged?.();
            if (kind === "delete") onClose();
            else setP(res.data);
        } catch (e) {
            toast.error(e.message);
        } finally {
            setBusy(null);
        }
    };

    const deletePayment = async (pay) => {
        if (!(await confirmAction({ title: "Delete payment?", text: `Payment ${pay.paymentNo} of ${money(pay.amount)} will be deleted.`, confirmText: "Delete" }))) return;
        try {
            await apiClient(`/api/inventory/supplier-payments/${pay.id}`, { method: "DELETE" });
            toast.success("Payment deleted");
            onChanged?.();
            load();
        } catch (e) {
            toast.error(e.message);
        }
    };

    return (
        <Modal
            open={Boolean(purchaseId)}
            onClose={onClose}
            icon={ShoppingBag}
            size="xl"
            title={p ? `Purchase ${p.purchaseNo}` : "Purchase"}
            subtitle={p ? `${p.supplier?.name} · ${fmtDate(p.date)}${p.invoiceNo ? ` · Bill ${p.invoiceNo}` : ""}` : ""}
            footer={p && (
                <>
                    <button type="button" onClick={() => window.print()} className={`${btn.ghost} mr-auto`}><Printer size={14} /> Print</button>
                    {canManage && p.status === "ORDERED" && <button type="button" onClick={() => act("delete")} disabled={busy || p.payments.length > 0} className={btn.ghost} title={p.payments.length ? "Delete its payments first" : ""}><Trash2 size={14} /> Delete</button>}
                    {canManage && p.status !== "CANCELLED" && <button type="button" onClick={() => act("cancel")} disabled={busy} className={btn.ghost}>{busy === "cancel" ? <Loader2 size={14} className="animate-spin" /> : <Ban size={14} />} Cancel Purchase</button>}
                    {canManage && p.status === "RECEIVED" && <button type="button" onClick={() => onReturn?.(p)} className={btn.outline}><Undo2 size={14} /> Return Items</button>}
                    {canManage && p.status !== "CANCELLED" && p.due > 0 && <button type="button" onClick={() => onPay?.(p)} className={btn.outline}><Wallet size={14} /> Pay {money(p.due)}</button>}
                    {canManage && p.status === "ORDERED" && <button type="button" onClick={() => act("receive")} disabled={busy} className={btn.success}>{busy === "receive" ? <Loader2 size={14} className="animate-spin" /> : <PackageCheck size={14} />} Receive Stock</button>}
                </>
            )}
        >
            {!p ? (
                <LoadingBlock />
            ) : (
                <div className="p-6 space-y-6">
                    <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
                        <StatusPill status={p.status} />
                        {p.receivedAt && <span>Received {fmtDateTime(p.receivedAt)}</span>}
                        {p.createdBy && <span>· Added by {p.createdBy}</span>}
                        {p.updateCost && p.status !== "ORDERED" && <span>· Cost prices updated (weighted average)</span>}
                    </div>

                    <div className="border border-gray-200 rounded-lg overflow-hidden">
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className={th}>Product</th>
                                    <th className={`${th} text-right`}>Qty</th>
                                    <th className={`${th} text-right`}>Returned</th>
                                    <th className={`${th} text-right`}>Unit Cost</th>
                                    <th className={`${th} text-right`}>Total</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {p.items.map((i) => (
                                    <tr key={i.id}>
                                        <td className={td}>
                                            <p className="font-medium text-gray-900">{i.productName}</p>
                                            <p className="text-[11px] text-gray-500">{i.variantLabel && <span className="text-violet-600 font-medium mr-1.5">{i.variantLabel}</span>}{i.sku && <span className="font-mono">{i.sku}</span>}</p>
                                        </td>
                                        <td className={`${td} text-right tabular-nums`}>{qty(i.quantity)}</td>
                                        <td className={`${td} text-right tabular-nums ${i.returnedQty ? "text-orange-600 font-semibold" : "text-gray-300"}`}>{i.returnedQty ? qty(i.returnedQty) : "—"}</td>
                                        <td className={`${td} text-right tabular-nums`}>{money(i.unitCost)}</td>
                                        <td className={`${td} text-right tabular-nums font-medium`}>{money(i.lineTotal)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-4">
                            {p.note && <div><p className={label}>Note</p><p className="text-sm text-gray-600">{p.note}</p></div>}
                            <div>
                                <p className={label}>Payments</p>
                                {p.payments.length === 0 ? <p className="text-xs text-gray-400">No payment yet</p> : (
                                    <ul className="divide-y divide-gray-100 border border-gray-100 rounded">
                                        {p.payments.map((pay) => (
                                            <li key={pay.id} className="flex items-center justify-between px-3 py-2 text-sm">
                                                <span className="text-gray-600">{fmtDate(pay.date)} · {pay.method}{pay.reference ? ` · ${pay.reference}` : ""}</span>
                                                <span className="flex items-center gap-2">
                                                    <span className="font-semibold tabular-nums text-emerald-700">{money(pay.amount)}</span>
                                                    {canManage && <button type="button" onClick={() => deletePayment(pay)} className="p-1 text-rose-400 hover:text-rose-600 cursor-pointer" title="Delete payment"><Trash2 size={13} /></button>}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                            {p.returns.length > 0 && (
                                <div>
                                    <p className={label}>Returns</p>
                                    <ul className="divide-y divide-gray-100 border border-gray-100 rounded">
                                        {p.returns.map((r) => (
                                            <li key={r.id} className="flex items-center justify-between px-3 py-2 text-sm">
                                                <Link href="/purchase-returns" className="text-secound hover:underline font-mono text-xs">{r.returnNo}</Link>
                                                <span className="text-gray-500">{fmtDate(r.date)}</span>
                                                <span className="font-semibold tabular-nums text-orange-600">{money(r.totalAmount)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </div>
                        <div className="bg-gray-50 border border-gray-100 rounded-lg p-4 space-y-2 text-sm h-fit">
                            <Row k="Subtotal" v={money(p.subtotal)} />
                            <Row k="Other cost (supplier)" v={`+ ${money(p.otherCost)}`} />
                            <Row k="Discount" v={`− ${money(p.discount)}`} />
                            <Row k="Grand Total" v={money(p.grandTotal)} bold border />
                            <Row k="Paid" v={`− ${money(p.paid)}`} cls="text-emerald-700" />
                            <Row k="Returned (credit)" v={`− ${money(p.returned)}`} cls="text-orange-600" />
                            <Row k={p.status === "CANCELLED" ? "Due (cancelled)" : "Due"} v={money(p.due)} bold border cls={p.due > 0 ? "text-rose-600" : "text-emerald-700"} />
                        </div>
                    </div>
                </div>
            )}
        </Modal>
    );
}

function Row({ k, v, bold, border, cls = "" }) {
    return (
        <div className={`flex items-center justify-between ${border ? "border-t border-gray-200 pt-2" : ""}`}>
            <span className={bold ? "font-semibold text-gray-900" : "text-gray-600"}>{k}</span>
            <span className={`tabular-nums ${bold ? "font-bold text-gray-900" : ""} ${cls}`}>{v}</span>
        </div>
    );
}

/** Return items of a received purchase to its supplier. */
export function PurchaseReturnModal({ purchase, onClose, onSaved }) {
    const [p, setP] = useState(null);
    const [lines, setLines] = useState({});
    const [form, setForm] = useState({ date: todayBD(), reason: RETURN_REASONS[0], note: "" });
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        setP(null);
        setLines({});
        setForm({ date: todayBD(), reason: RETURN_REASONS[0], note: "" });
        if (!purchase?.id) return;
        apiClient(`/api/inventory/purchases/${purchase.id}`).then((r) => setP(r.data)).catch((e) => { toast.error(e.message); onClose(); });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [purchase?.id]);

    const items = p?.items || [];
    const total = useMemo(() => items.reduce((s, i) => {
        const l = lines[i.id] || {};
        const q = parseInt(l.quantity || 0, 10) || 0;
        const c = l.unitCost === undefined || l.unitCost === "" ? i.unitCost : Number(l.unitCost);
        return s + q * c;
    }, 0), [items, lines]);
    const anyOver = items.some((i) => (parseInt(lines[i.id]?.quantity || 0, 10) || 0) > i.quantity - i.returnedQty);

    const setLine = (id, k, v) => setLines((ls) => ({ ...ls, [id]: { ...ls[id], [k]: v } }));

    const submit = async () => {
        const chosen = items.filter((i) => (parseInt(lines[i.id]?.quantity || 0, 10) || 0) > 0);
        if (!chosen.length) return toast.error("Enter a return quantity");
        if (anyOver) return toast.error("A quantity is more than what can be returned");
        setSaving(true);
        try {
            const res = await apiClient("/api/inventory/purchase-returns", {
                method: "POST",
                body: JSON.stringify({
                    purchaseId: p.id, ...form,
                    items: chosen.map((i) => ({ purchaseItemId: i.id, quantity: parseInt(lines[i.id].quantity, 10), unitCost: lines[i.id].unitCost })),
                }),
            });
            toast.success(res.message);
            onSaved?.(res.data);
            onClose();
        } catch (e) {
            toast.error(e.message);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            open={Boolean(purchase)}
            onClose={onClose}
            icon={Undo2}
            size="xl"
            title="Return to Supplier"
            subtitle={p ? `${p.purchaseNo} · ${p.supplier?.name} — stock goes out and the supplier owes you the amount` : ""}
            footer={
                <>
                    <span className="mr-auto text-sm text-gray-600">Credit from supplier: <strong className="text-gray-900 tabular-nums">{money(total)}</strong></span>
                    <button type="button" onClick={onClose} className={btn.ghost}>Cancel</button>
                    <button type="button" onClick={submit} disabled={saving || !p || anyOver} className={btn.primary}>
                        {saving && <Loader2 size={14} className="animate-spin" />} Save Return
                    </button>
                </>
            }
        >
            {!p ? <LoadingBlock /> : (
                <div className="p-6 space-y-5">
                    <div className="border border-gray-200 rounded-lg overflow-hidden">
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className={th}>Product</th>
                                    <th className={`${th} text-right`}>Bought</th>
                                    <th className={`${th} text-right`}>Can Return</th>
                                    <th className={`${th} text-right w-28`}>Return Qty</th>
                                    <th className={`${th} text-right w-32`}>Unit Cost</th>
                                    <th className={`${th} text-right`}>Credit</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {items.map((i) => {
                                    const left = i.quantity - i.returnedQty;
                                    const l = lines[i.id] || {};
                                    const q = parseInt(l.quantity || 0, 10) || 0;
                                    const c = l.unitCost === undefined || l.unitCost === "" ? i.unitCost : Number(l.unitCost);
                                    return (
                                        <tr key={i.id} className={left === 0 ? "opacity-50" : ""}>
                                            <td className={td}>
                                                <p className="font-medium text-gray-900">{i.productName}</p>
                                                {i.variantLabel && <p className="text-[11px] text-violet-600 font-medium">{i.variantLabel}</p>}
                                            </td>
                                            <td className={`${td} text-right tabular-nums`}>{qty(i.quantity)}</td>
                                            <td className={`${td} text-right tabular-nums font-semibold`}>{qty(left)}</td>
                                            <td className={`${td} text-right`}>
                                                <input type="number" min="0" max={left} disabled={left === 0} value={l.quantity ?? ""} onChange={(e) => setLine(i.id, "quantity", e.target.value)} className={`${input} py-1.5 text-right ${q > left ? "border-rose-400 bg-rose-50" : ""}`} placeholder="0" />
                                            </td>
                                            <td className={`${td} text-right`}>
                                                <input type="number" min="0" step="0.01" disabled={left === 0} value={l.unitCost ?? i.unitCost} onChange={(e) => setLine(i.id, "unitCost", e.target.value)} className={`${input} py-1.5 text-right`} />
                                            </td>
                                            <td className={`${td} text-right tabular-nums font-medium`}>{q ? money(q * c) : "—"}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                            <label className={label}>Return Date</label>
                            <input type="date" value={form.date} max={todayBD()} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} className={input} />
                        </div>
                        <div>
                            <label className={label}>Reason</label>
                            <select value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} className={`${input} cursor-pointer`}>
                                {RETURN_REASONS.map((r) => <option key={r}>{r}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className={label}>Note</label>
                            <input value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} className={input} placeholder="optional" />
                        </div>
                    </div>
                </div>
            )}
        </Modal>
    );
}
