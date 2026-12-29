"use client";

// Customer name / mobile / delivery address with an edit (pencil) button. Used for
// - an order (Manage Order on Online Orders): saving changes the order's delivery address
//   (what the courier receives) and the customer's name;
// - a follow-up task (Manage drawer on Follow-up): a task with an order changes that order the
//   same way; a task without one (failed checkout) changes the task's own name / mobile / address.
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { User, Phone, MapPin, Pencil, X, Check, Loader2, AlertTriangle } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { usePermission } from "@/context/PermissionProvider";
import { isOrderWithCourier } from "@/app/(dashboard)/online-order/page";

const inputCls = "w-full px-3 py-2 border border-gray-300 rounded text-sm bg-white text-gray-800 focus:outline-none focus:ring-1 focus:ring-secound focus:border-secound";
const labelCls = "block text-[11px] font-semibold text-gray-600 mb-1";

// "Address: House 5, Dhanmondi" (failed-checkout task notes) -> "House 5, Dhanmondi"
const addressFromNotes = (notes) => {
    const m = /^Address:\s*([\s\S]*)$/i.exec(String(notes || "").trim());
    return m ? m[1].trim() : "";
};

const fromTask = (task) => {
    const a = task?.orderPayment?.address;
    if (a) {
        return { name: a.recipientName || task.customerName || "", phone: a.phoneNumber || task.customerPhone || "", address: a.address || "", upazila: a.upazila || "", district: a.district || "" };
    }
    return { name: task?.customerName || "", phone: task?.customerPhone || "", address: addressFromNotes(task?.notes), upazila: "", district: "" };
};

const fromOrder = (order) => {
    const a = order?.shippingAddress || {};
    return {
        name: a.recipientName || order?.customer?.fullName || "",
        phone: a.phoneNumber || order?.customer?.phone || "",
        address: a.address || "",
        upazila: a.upazila || "",
        district: a.district || "",
    };
};

export default function OrderCustomerCard({ order, task, onSaved }) {
    const { hasPermission } = usePermission();
    const canEdit = task
        ? hasPermission(["all_orders.manage", "all_orders.log", "all_orders.convert", "order.update"])
        : hasPermission("order.update");
    const read = () => (task ? fromTask(task) : fromOrder(order));
    const [info, setInfo] = useState(read);
    const [form, setForm] = useState(info);
    const [editing, setEditing] = useState(false);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const next = read();
        setInfo(next);
        setForm(next);
        setEditing(false);
    }, [order?.id, task?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
    const area = [info.upazila, info.district].filter(Boolean).join(", ");
    const withCourier = order ? isOrderWithCourier(order) : false;
    // a failed-checkout task has no area fields: the whole address is one line
    const noOrder = Boolean(task && !task.orderId);

    const save = async () => {
        if (!form.name.trim()) return toast.error("Customer name is required");
        const digits = form.phone.replace(/\D/g, "").replace(/^88(?=01)/, "");
        if (!/^01[3-9]\d{8}$/.test(digits)) {
            return toast.error("Enter a valid 11-digit mobile number (01XXXXXXXXX)");
        }
        if (form.address.trim().length < 5) return toast.error("Enter the full delivery address");
        setSaving(true);
        try {
            const url = task ? `/api/follow-up/${task.id}/customer` : `/api/order/${order.id}/customer`;
            const res = await apiClient(url, { method: "PATCH", body: JSON.stringify(noOrder ? { ...form, upazila: undefined, district: undefined } : form) });
            const next = task
                ? (res?.address
                    ? { name: res.address.recipientName || form.name, phone: res.address.phoneNumber || form.phone, address: res.address.address || "", upazila: res.address.upazila || "", district: res.address.district || "" }
                    : { name: res?.task?.customerName || form.name, phone: res?.task?.customerPhone || form.phone, address: addressFromNotes(res?.task?.notes) || form.address, upazila: "", district: "" })
                : fromOrder(res?.data);
            setInfo(next);
            setForm(next);
            setEditing(false);
            if (res?.phoneOnlyOnOrder) toast(res.message, { icon: "ℹ️", duration: 6000 });
            else toast.success(res?.message || "Customer details updated");
            onSaved?.(task ? res?.task : res?.data, next);
        } catch (e) {
            toast.error(e.message || "Could not save");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="border border-gray-200 rounded-lg bg-white">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-100 bg-gray-50 rounded-t-lg">
                <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                    <User size={15} className="text-secound" /> Customer Details
                </h3>
                {canEdit && !editing && (
                    <button
                        type="button"
                        onClick={() => { setForm(info); setEditing(true); }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded border border-gray-200 bg-white text-gray-600 hover:text-secound hover:border-secound cursor-pointer"
                        title="Edit name, mobile or address"
                    >
                        <Pencil size={13} /> Edit
                    </button>
                )}
            </div>

            {!editing ? (
                <div className="px-4 py-3 space-y-2.5 text-sm">
                    <div className="flex items-start gap-2.5">
                        <User size={15} className="mt-0.5 text-gray-400 shrink-0" />
                        <span className="font-semibold text-gray-900">{info.name || "—"}</span>
                    </div>
                    <div className="flex items-start gap-2.5">
                        <Phone size={15} className="mt-0.5 text-gray-400 shrink-0" />
                        {info.phone ? <a href={`tel:${info.phone}`} className="font-mono text-gray-800 hover:text-secound">{info.phone}</a> : <span className="text-gray-400">—</span>}
                    </div>
                    <div className="flex items-start gap-2.5">
                        <MapPin size={15} className="mt-0.5 text-gray-400 shrink-0" />
                        <span className="text-gray-700">
                            {info.address || "—"}
                            {area && <span className="text-gray-500">, {area}</span>}
                        </span>
                    </div>
                </div>
            ) : (
                <div
                    className="px-4 py-3 space-y-3"
                    onKeyDown={(e) => {
                        // Enter must not submit the Manage Order (status) form this card sits in
                        if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); save(); }
                    }}
                >
                    {withCourier && (
                        <div className="flex items-start gap-2 p-2.5 rounded bg-amber-50 border border-amber-200 text-xs text-amber-800">
                            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                            This parcel is already with the courier. Saving here does not change it at the courier: update it there too.
                        </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className={labelCls}>Name <span className="text-rose-500">*</span></label>
                            <input value={form.name} onChange={set("name")} className={inputCls} maxLength={100} autoFocus />
                        </div>
                        <div>
                            <label className={labelCls}>Mobile <span className="text-rose-500">*</span></label>
                            <input value={form.phone} onChange={set("phone")} className={`${inputCls} font-mono`} placeholder="01XXXXXXXXX" inputMode="tel" />
                        </div>
                    </div>
                    <div>
                        <label className={labelCls}>Address <span className="text-rose-500">*</span></label>
                        <textarea value={form.address} onChange={set("address")} rows={2} className={inputCls} placeholder="House, road, area" />
                    </div>
                    {!noOrder && <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={labelCls}>Thana / Upazila</label>
                            <input value={form.upazila} onChange={set("upazila")} className={inputCls} />
                        </div>
                        <div>
                            <label className={labelCls}>District</label>
                            <input value={form.district} onChange={set("district")} className={inputCls} />
                        </div>
                    </div>}
                    <div className="flex justify-end gap-2 pt-1">
                        <button type="button" onClick={() => { setForm(info); setEditing(false); }} disabled={saving} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded border border-gray-300 text-gray-700 hover:bg-gray-50 cursor-pointer disabled:opacity-50">
                            <X size={13} /> Cancel
                        </button>
                        <button type="button" onClick={save} disabled={saving} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded bg-secound hover:bg-secound-hover text-white cursor-pointer disabled:opacity-50">
                            {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
