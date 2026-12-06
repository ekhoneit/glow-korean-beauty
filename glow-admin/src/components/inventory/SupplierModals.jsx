"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Truck, Wallet, Loader2 } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { PAYMENT_METHODS, money, todayBD } from "@/lib/inventory";
import { Modal, btn, input, label } from "./InventoryUI";

const EMPTY_SUPPLIER = { name: "", phone: "", email: "", company: "", address: "", openingDue: "", note: "", status: true };

export function SupplierFormModal({ open, onClose, supplier, onSaved }) {
    const [form, setForm] = useState(EMPTY_SUPPLIER);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!open) return;
        setForm(supplier ? {
            name: supplier.name || "", phone: supplier.phone || "", email: supplier.email || "", company: supplier.company || "",
            address: supplier.address || "", openingDue: supplier.openingDue ? String(supplier.openingDue) : "", note: supplier.note || "", status: supplier.status !== false,
        } : EMPTY_SUPPLIER);
    }, [open, supplier]);

    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

    const submit = async (e) => {
        e.preventDefault();
        if (!form.name.trim()) return toast.error("Supplier name is required");
        setSaving(true);
        try {
            const res = await apiClient(supplier ? `/api/inventory/suppliers/${supplier.id}` : "/api/inventory/suppliers", {
                method: supplier ? "PUT" : "POST",
                body: JSON.stringify({ ...form, openingDue: form.openingDue === "" ? 0 : Number(form.openingDue) }),
            });
            toast.success(res.message || "Saved");
            onSaved?.(res.data);
            onClose();
        } catch (err) {
            toast.error(err.message);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            open={open}
            onClose={onClose}
            icon={Truck}
            size="md"
            title={supplier ? "Edit Supplier" : "Add Supplier"}
            subtitle="The people and companies you buy stock from"
            footer={
                <>
                    <button type="button" onClick={onClose} className={btn.ghost}>Cancel</button>
                    <button type="submit" form="supplier-form" disabled={saving} className={btn.primary}>
                        {saving && <Loader2 size={14} className="animate-spin" />} {supplier ? "Save Changes" : "Add Supplier"}
                    </button>
                </>
            }
        >
            <form id="supplier-form" onSubmit={submit} className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                    <label className={label}>Supplier Name <span className="text-rose-500">*</span></label>
                    <input value={form.name} onChange={set("name")} className={input} placeholder="e.g. Seoul Beauty Wholesale" autoFocus />
                </div>
                <div>
                    <label className={label}>Mobile Number</label>
                    <input value={form.phone} onChange={set("phone")} className={input} placeholder="01XXXXXXXXX" />
                </div>
                <div>
                    <label className={label}>Email</label>
                    <input type="email" value={form.email} onChange={set("email")} className={input} placeholder="optional" />
                </div>
                <div>
                    <label className={label}>Company</label>
                    <input value={form.company} onChange={set("company")} className={input} placeholder="optional" />
                </div>
                <div>
                    <label className={label}>Previous Due (৳)</label>
                    <input type="number" step="0.01" value={form.openingDue} onChange={set("openingDue")} className={input} placeholder="0.00" />
                    <p className="text-[11px] text-gray-400 mt-1">Amount you already owed before using this system. Use a minus amount for an advance.</p>
                </div>
                <div className="sm:col-span-2">
                    <label className={label}>Address</label>
                    <input value={form.address} onChange={set("address")} className={input} placeholder="optional" />
                </div>
                <div className="sm:col-span-2">
                    <label className={label}>Note</label>
                    <textarea rows={2} value={form.note} onChange={set("note")} className={input} placeholder="optional" />
                </div>
                {supplier && (
                    <label className="sm:col-span-2 inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                        <input type="checkbox" checked={form.status} onChange={set("status")} className="accent-[var(--secound)]" /> Active supplier
                    </label>
                )}
            </form>
        </Modal>
    );
}

/**
 * Record a payment to a supplier, optionally against one purchase.
 * purchase: { id, purchaseNo, due } locks the payment to that bill and caps the amount.
 */
export function SupplierPaymentModal({ open, onClose, suppliers = [], supplierId, purchase, onSaved }) {
    const [form, setForm] = useState({ supplierId: "", amount: "", date: todayBD(), method: "Cash", reference: "", note: "" });
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!open) return;
        setForm({ supplierId: supplierId ? String(supplierId) : "", amount: purchase?.due ? String(purchase.due) : "", date: todayBD(), method: "Cash", reference: "", note: "" });
    }, [open, supplierId, purchase]);

    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
    const supplier = suppliers.find((s) => String(s.id) === String(form.supplierId));
    const amount = Number(form.amount || 0);
    const overDue = purchase && amount > purchase.due + 0.001;

    const submit = async (e) => {
        e.preventDefault();
        if (!form.supplierId) return toast.error("Choose a supplier");
        if (!(amount > 0)) return toast.error("Enter an amount");
        if (overDue) return toast.error(`More than the due (${money(purchase.due)})`);
        setSaving(true);
        try {
            const res = await apiClient("/api/inventory/supplier-payments", {
                method: "POST",
                body: JSON.stringify({ ...form, supplierId: Number(form.supplierId), purchaseId: purchase?.id, amount }),
            });
            toast.success(res.message || "Payment recorded");
            onSaved?.(res.data);
            onClose();
        } catch (err) {
            toast.error(err.message);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            open={open}
            onClose={onClose}
            icon={Wallet}
            size="md"
            title="Pay Supplier"
            subtitle={purchase ? `Against ${purchase.purchaseNo}` : "Reduces what you owe the supplier"}
            footer={
                <>
                    <button type="button" onClick={onClose} className={btn.ghost}>Cancel</button>
                    <button type="submit" form="payment-form" disabled={saving || overDue} className={btn.primary}>
                        {saving && <Loader2 size={14} className="animate-spin" />} Record Payment
                    </button>
                </>
            }
        >
            <form id="payment-form" onSubmit={submit} className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                    <label className={label}>Supplier <span className="text-rose-500">*</span></label>
                    <select value={form.supplierId} onChange={set("supplierId")} disabled={Boolean(supplierId)} className={`${input} cursor-pointer disabled:bg-gray-50`}>
                        <option value="">Select supplier</option>
                        {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.phone ? ` (${s.phone})` : ""}</option>)}
                    </select>
                    {supplier && (
                        <p className={`text-xs mt-1.5 font-medium ${supplier.balance > 0 ? "text-rose-600" : supplier.balance < 0 ? "text-emerald-600" : "text-gray-500"}`}>
                            {supplier.balance > 0 ? `You owe ${money(supplier.balance)}` : supplier.balance < 0 ? `Advance with supplier ${money(-supplier.balance)}` : "Nothing owed"}
                        </p>
                    )}
                </div>
                <div>
                    <label className={label}>Amount (৳) <span className="text-rose-500">*</span></label>
                    <input type="number" step="0.01" min="0" value={form.amount} onChange={set("amount")} className={`${input} ${overDue ? "border-rose-400" : ""}`} placeholder="0.00" autoFocus />
                    {purchase && <p className={`text-[11px] mt-1 ${overDue ? "text-rose-600" : "text-gray-400"}`}>Due on this bill: {money(purchase.due)}</p>}
                </div>
                <div>
                    <label className={label}>Date</label>
                    <input type="date" value={form.date} max={todayBD()} onChange={set("date")} className={input} />
                </div>
                <div>
                    <label className={label}>Method</label>
                    <select value={form.method} onChange={set("method")} className={`${input} cursor-pointer`}>
                        {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
                    </select>
                </div>
                <div>
                    <label className={label}>Reference / Trx ID</label>
                    <input value={form.reference} onChange={set("reference")} className={input} placeholder="optional" />
                </div>
                <div className="sm:col-span-2">
                    <label className={label}>Note</label>
                    <input value={form.note} onChange={set("note")} className={input} placeholder="optional" />
                </div>
            </form>
        </Modal>
    );
}
