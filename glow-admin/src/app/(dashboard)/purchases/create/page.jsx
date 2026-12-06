"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { PackagePlus, ArrowLeft, Trash2, Plus, Loader2, PackageCheck, ClipboardList, Info } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { apiClient } from "@/lib/apiClient";
import { useSuppliers, money, qty, todayBD, PAYMENT_METHODS } from "@/lib/inventory";
import { InventoryNavTabs, PageHeader, Card, ProductUnitPicker, UnitThumb, EmptyState, btn, input, label, th, td } from "@/components/inventory/InventoryUI";
import { SupplierFormModal } from "@/components/inventory/SupplierModals";

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export default function CreatePurchasePage() {
    const router = useRouter();
    const { suppliers, mutate: mutateSuppliers } = useSuppliers({ status: "active" });
    const [supplierOpen, setSupplierOpen] = useState(false);
    const [form, setForm] = useState({
        supplierId: "", date: todayBD(), invoiceNo: "", status: "RECEIVED", otherCost: "", discount: "", paidAmount: "", paymentMethod: "Cash", note: "", updateCost: true,
    });
    const [lines, setLines] = useState([]);
    const [saving, setSaving] = useState(false);

    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

    const addLine = (u) => {
        setLines((ls) => {
            const found = ls.find((l) => l.key === u.key);
            if (found) return ls.map((l) => (l.key === u.key ? { ...l, quantity: String((parseInt(l.quantity, 10) || 0) + 1) } : l));
            return [...ls, { ...u, stock: u.quantity, quantity: "1", unitCost: u.costPrice ? String(u.costPrice) : "" }];
        });
    };
    const updateLine = (key, k, v) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, [k]: v } : l)));
    const removeLine = (key) => setLines((ls) => ls.filter((l) => l.key !== key));

    const calc = useMemo(() => {
        const subtotal = r2(lines.reduce((s, l) => s + r2((parseInt(l.quantity, 10) || 0) * (Number(l.unitCost) || 0)), 0));
        const otherCost = r2(Number(form.otherCost) || 0);
        const discount = r2(Number(form.discount) || 0);
        const grandTotal = r2(subtotal + otherCost - discount);
        const paid = r2(Number(form.paidAmount) || 0);
        const units = lines.reduce((s, l) => s + (parseInt(l.quantity, 10) || 0), 0);
        return { subtotal, otherCost, discount, grandTotal, paid, due: r2(grandTotal - paid), units, factor: subtotal > 0 ? grandTotal / subtotal : 1 };
    }, [lines, form.otherCost, form.discount, form.paidAmount]);

    const supplier = suppliers.find((s) => String(s.id) === String(form.supplierId));

    const save = async () => {
        if (!form.supplierId) return toast.error("Choose a supplier");
        if (!lines.length) return toast.error("Add at least one product");
        const bad = lines.find((l) => !(parseInt(l.quantity, 10) >= 1) || !(Number(l.unitCost) >= 0) || l.unitCost === "");
        if (bad) return toast.error(`Check quantity and unit cost of ${bad.productName}`);
        if (calc.grandTotal < 0) return toast.error("Discount is more than the bill");
        if (calc.paid > calc.grandTotal) return toast.error("Paid amount is more than the bill");
        setSaving(true);
        try {
            const res = await apiClient("/api/inventory/purchases", {
                method: "POST",
                body: JSON.stringify({
                    ...form,
                    supplierId: Number(form.supplierId),
                    otherCost: calc.otherCost, discount: calc.discount, paidAmount: calc.paid,
                    items: lines.map((l) => ({ productId: l.productId, productVariantId: l.productVariantId, quantity: parseInt(l.quantity, 10), unitCost: Number(l.unitCost) })),
                }),
            });
            toast.success(res.message);
            router.push(`/purchases?open=${res.data.id}`);
        } catch (e) {
            toast.error(e.message);
            setSaving(false);
        }
    };

    return (
        <ProtectedRoute requiredPermission={["purchase.manage", "manage_stock.update"]}>
            <div className="pb-12 text-gray-800">
                <InventoryNavTabs />
                <PageHeader icon={PackagePlus} title="New Purchase" subtitle="Record stock bought from a supplier">
                    <Link href="/purchases" className={btn.ghost}><ArrowLeft size={14} /> Purchases</Link>
                </PageHeader>

                <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                    <div className="xl:col-span-2 space-y-6">
                        <Card title="Bill Details" bodyClass="p-5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="sm:col-span-2">
                                    <label className={label}>Supplier <span className="text-rose-500">*</span></label>
                                    <div className="flex gap-2">
                                        <select value={form.supplierId} onChange={set("supplierId")} className={`${input} cursor-pointer`}>
                                            <option value="">Select supplier</option>
                                            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.phone ? ` (${s.phone})` : ""}</option>)}
                                        </select>
                                        <button type="button" onClick={() => setSupplierOpen(true)} className={`${btn.ghost} shrink-0`}><Plus size={14} /> New</button>
                                    </div>
                                    {supplier && (
                                        <p className={`text-xs mt-1.5 font-medium ${supplier.balance > 0 ? "text-rose-600" : supplier.balance < 0 ? "text-emerald-600" : "text-gray-500"}`}>
                                            {supplier.balance > 0 ? `Already owed to this supplier: ${money(supplier.balance)}` : supplier.balance < 0 ? `Advance with this supplier: ${money(-supplier.balance)}` : "Nothing owed to this supplier"}
                                        </p>
                                    )}
                                </div>
                                <div>
                                    <label className={label}>Purchase Date</label>
                                    <input type="date" value={form.date} max={todayBD()} onChange={set("date")} className={input} />
                                </div>
                                <div>
                                    <label className={label}>Supplier Bill / Invoice No</label>
                                    <input value={form.invoiceNo} onChange={set("invoiceNo")} className={input} placeholder="optional" />
                                </div>
                                <div className="sm:col-span-2">
                                    <label className={label}>Stock</label>
                                    <div className="grid grid-cols-2 gap-2">
                                        {[
                                            { v: "RECEIVED", icon: PackageCheck, t: "Received now", d: "Add the items to stock immediately" },
                                            { v: "ORDERED", icon: ClipboardList, t: "Ordered only", d: "Add to stock later with “Receive”" },
                                        ].map((o) => (
                                            <button key={o.v} type="button" onClick={() => setForm((f) => ({ ...f, status: o.v }))} className={`flex items-start gap-3 p-3 rounded-lg border text-left cursor-pointer transition-all ${form.status === o.v ? "border-secound bg-secound/5 ring-1 ring-secound" : "border-gray-200 hover:bg-gray-50"}`}>
                                                <o.icon size={18} className={form.status === o.v ? "text-secound" : "text-gray-400"} />
                                                <span>
                                                    <span className="block text-sm font-semibold text-gray-900">{o.t}</span>
                                                    <span className="block text-[11px] text-gray-500">{o.d}</span>
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </Card>

                        <Card title="Products" subtitle={`${lines.length} line(s) · ${qty(calc.units)} unit(s)`} bodyClass="p-5 space-y-4">
                            <ProductUnitPicker onSelect={addLine} placeholder="Search a product or variant to add…" />
                            {lines.length === 0 ? (
                                <EmptyState icon={PackagePlus} title="No products added" text="Search above and pick each product (or variant) you bought." />
                            ) : (
                                <div className="overflow-x-auto border border-gray-200 rounded-lg">
                                    <table className="w-full">
                                        <thead className="bg-gray-50 border-b border-gray-100">
                                            <tr>
                                                <th className={th}>Product</th>
                                                <th className={`${th} text-right`}>In Stock</th>
                                                <th className={`${th} text-right w-28`}>Qty</th>
                                                <th className={`${th} text-right w-36`}>Unit Cost (৳)</th>
                                                <th className={`${th} text-right`}>Total</th>
                                                <th className={th} />
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100">
                                            {lines.map((l) => {
                                                const total = r2((parseInt(l.quantity, 10) || 0) * (Number(l.unitCost) || 0));
                                                return (
                                                    <tr key={l.key}>
                                                        <td className={td}>
                                                            <div className="flex items-center gap-3">
                                                                <UnitThumb src={l.image} size={34} />
                                                                <div className="min-w-0">
                                                                    <p className="font-medium text-gray-900 truncate max-w-[240px]">{l.productName}</p>
                                                                    <p className="text-[11px] text-gray-500">{l.variantLabel && <span className="text-violet-600 font-medium mr-1.5">{l.variantLabel}</span>}{l.sku && <span className="font-mono">{l.sku}</span>}</p>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td className={`${td} text-right tabular-nums text-gray-500`}>{qty(l.stock)}</td>
                                                        <td className={`${td} text-right`}>
                                                            <input type="number" min="1" value={l.quantity} onChange={(e) => updateLine(l.key, "quantity", e.target.value)} className={`${input} py-1.5 text-right`} />
                                                        </td>
                                                        <td className={`${td} text-right`}>
                                                            <input type="number" min="0" step="0.01" value={l.unitCost} onChange={(e) => updateLine(l.key, "unitCost", e.target.value)} className={`${input} py-1.5 text-right`} placeholder="0.00" />
                                                            {Number(l.costPrice) > 0 && <p className="text-[10px] text-gray-400 mt-0.5">Current cost {money(l.costPrice)}</p>}
                                                        </td>
                                                        <td className={`${td} text-right tabular-nums font-semibold`}>{money(total)}</td>
                                                        <td className={`${td} text-right`}>
                                                            <button type="button" onClick={() => removeLine(l.key)} className="p-1.5 text-gray-400 hover:text-rose-600 cursor-pointer" aria-label="Remove line"><Trash2 size={15} /></button>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </Card>
                    </div>

                    <div className="space-y-6">
                        <Card title="Bill Summary" bodyClass="p-5 space-y-3">
                            <SumRow k="Subtotal" v={money(calc.subtotal)} />
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={label}>Other Cost (৳)</label>
                                    <input type="number" min="0" step="0.01" value={form.otherCost} onChange={set("otherCost")} className={input} placeholder="0.00" />
                                </div>
                                <div>
                                    <label className={label}>Discount (৳)</label>
                                    <input type="number" min="0" step="0.01" value={form.discount} onChange={set("discount")} className={input} placeholder="0.00" />
                                </div>
                            </div>
                            <p className="text-[11px] text-gray-400 -mt-1">Other cost = carrying / packing charged by the supplier on this bill.</p>
                            <SumRow k="Grand Total" v={money(calc.grandTotal)} big />
                            <div className="grid grid-cols-2 gap-3 pt-1">
                                <div>
                                    <label className={label}>Paid Now (৳)</label>
                                    <input type="number" min="0" step="0.01" value={form.paidAmount} onChange={set("paidAmount")} className={`${input} ${calc.paid > calc.grandTotal ? "border-rose-400" : ""}`} placeholder="0.00" />
                                </div>
                                <div>
                                    <label className={label}>Method</label>
                                    <select value={form.paymentMethod} onChange={set("paymentMethod")} disabled={!calc.paid} className={`${input} cursor-pointer disabled:bg-gray-50`}>
                                        {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
                                    </select>
                                </div>
                            </div>
                            <button type="button" onClick={() => setForm((f) => ({ ...f, paidAmount: String(calc.grandTotal) }))} className="text-xs text-secound font-semibold hover:underline cursor-pointer">Pay full amount</button>
                            <SumRow k="Due to Supplier" v={money(calc.due)} big cls={calc.due > 0 ? "text-rose-600" : "text-emerald-700"} />
                        </Card>

                        <Card bodyClass="p-5 space-y-4">
                            <label className="flex items-start gap-2.5 cursor-pointer">
                                <input type="checkbox" checked={form.updateCost} onChange={set("updateCost")} className="mt-0.5 accent-[var(--secound)]" />
                                <span>
                                    <span className="block text-sm font-semibold text-gray-900">Update product cost price</span>
                                    <span className="block text-[11px] text-gray-500 leading-relaxed">
                                        New cost = (stock on hand × old cost + received × landed cost) ÷ total. Landed cost spreads other cost and discount over the items
                                        {calc.subtotal > 0 && calc.factor !== 1 ? ` (× ${calc.factor.toFixed(4)} on this bill)` : ""}. Profit reports use this cost.
                                    </span>
                                </span>
                            </label>
                            <div>
                                <label className={label}>Note</label>
                                <textarea rows={2} value={form.note} onChange={set("note")} className={input} placeholder="optional" />
                            </div>
                            {form.status === "ORDERED" && (
                                <p className="flex items-start gap-2 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded p-2.5">
                                    <Info size={14} className="shrink-0 mt-px" /> Stock will not change until you open this purchase and press “Receive Stock”.
                                </p>
                            )}
                            <button type="button" onClick={save} disabled={saving} className={`${btn.primary} w-full justify-center py-2.5 text-sm`}>
                                {saving ? <Loader2 size={16} className="animate-spin" /> : <PackageCheck size={16} />}
                                {form.status === "RECEIVED" ? "Save & Receive Stock" : "Save Purchase Order"}
                            </button>
                        </Card>
                    </div>
                </div>

                <SupplierFormModal open={supplierOpen} onClose={() => setSupplierOpen(false)} onSaved={(s) => { mutateSuppliers(); if (s?.id) setForm((f) => ({ ...f, supplierId: String(s.id) })); }} />
            </div>
        </ProtectedRoute>
    );
}

function SumRow({ k, v, big, cls = "" }) {
    return (
        <div className={`flex items-center justify-between ${big ? "border-t border-gray-200 pt-3" : ""}`}>
            <span className={big ? "font-semibold text-gray-900" : "text-sm text-gray-600"}>{k}</span>
            <span className={`tabular-nums ${big ? "text-lg font-bold text-gray-900" : "text-sm font-medium"} ${cls}`}>{v}</span>
        </div>
    );
}
