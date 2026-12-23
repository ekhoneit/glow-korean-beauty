"use client";

// Inventory -> Stores / Warehouses: where products are kept.
// "Online" is the built-in default; deleting a location moves its products back to Online.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { Store, Warehouse, Plus, Pencil, Trash2, Package, Boxes, MapPin, Search, Globe, ExternalLink } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { apiClient } from "@/lib/apiClient";
import { confirmAction } from "@/lib/confirm";
import { qty } from "@/lib/inventory";
import { useStockLocations, LOCATION_TYPES } from "@/lib/stockLocations";
import { InventoryNavTabs, PageHeader, StatCard, Card, LoadingBlock, EmptyState, Pill, Modal, btn, input, label, th, td } from "@/components/inventory/InventoryUI";

const EMPTY_FORM = { name: "", address: "", phone: "", note: "", isActive: true };

function LocationFormModal({ open, onClose, type, editing, onSaved }) {
    const meta = LOCATION_TYPES[type];
    const [form, setForm] = useState(EMPTY_FORM);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!open) return;
        setForm(editing ? {
            name: editing.name || "",
            address: editing.address || "",
            phone: editing.phone || "",
            note: editing.note || "",
            isActive: editing.isActive !== false,
        } : EMPTY_FORM);
    }, [open, editing]);

    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
    const isEdit = Boolean(editing?.id);

    const save = async (e) => {
        e?.preventDefault();
        if (!form.name.trim()) return toast.error(`${meta.label} name is required`);
        setSaving(true);
        try {
            const res = await apiClient(isEdit ? `/api/stock-locations/${editing.id}` : "/api/stock-locations", {
                method: isEdit ? "PATCH" : "POST",
                body: JSON.stringify({ ...form, type }),
            });
            const moved = res?.data?.productsMoved;
            toast.success(isEdit ? `${meta.label} updated${moved ? ` · ${moved} product(s) moved to the new name` : ""}` : `${meta.label} added`);
            onSaved();
            onClose();
        } catch (err) {
            toast.error(err.message || `Could not save the ${meta.label.toLowerCase()}`);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            open={open}
            onClose={onClose}
            size="md"
            icon={type === "STORE" ? Store : Warehouse}
            title={isEdit ? `Edit ${meta.label}` : `Add ${meta.label}`}
            subtitle={isEdit ? editing.name : `Products can then be placed in this ${meta.label.toLowerCase()}`}
            footer={
                <>
                    <button type="button" onClick={onClose} className={btn.ghost}>Cancel</button>
                    <button type="submit" form="location-form" disabled={saving} className={btn.primary}>{saving ? "Saving…" : isEdit ? "Save Changes" : `Add ${meta.label}`}</button>
                </>
            }
        >
            <form id="location-form" onSubmit={save} className="space-y-4">
                <div>
                    <label className={label}>{meta.label} Name <span className="text-rose-500">*</span></label>
                    <input value={form.name} onChange={set("name")} className={input} placeholder={type === "STORE" ? "e.g. Jigatola Outlet" : "e.g. Mirpur Warehouse"} maxLength={80} autoFocus />
                </div>
                <div>
                    <label className={label}>Address</label>
                    <textarea value={form.address} onChange={set("address")} rows={2} className={input} placeholder="Full address" />
                </div>
                <div>
                    <label className={label}>Phone</label>
                    <input value={form.phone} onChange={set("phone")} className={input} placeholder="01XXXXXXXXX" />
                </div>
                <div>
                    <label className={label}>Note</label>
                    <input value={form.note} onChange={set("note")} className={input} placeholder="Manager, opening hours, anything useful" />
                </div>
                <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer select-none">
                    <input type="checkbox" checked={form.isActive} onChange={set("isActive")} className="h-4 w-4 accent-[#B88348]" />
                    Active (shown when adding or editing a product)
                </label>
            </form>
        </Modal>
    );
}

export default function StockLocationsPage({ type }) {
    const meta = LOCATION_TYPES[type];
    const Icon = type === "STORE" ? Store : Warehouse;
    const { hasPermission } = usePermission();
    const canManage = hasPermission(["stock_location.manage", "manage_stock.update"]);
    const { locations, isLoading, mutate } = useStockLocations(type, { withStock: true });
    const [search, setSearch] = useState("");
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState(null);

    const list = useMemo(() => {
        const t = search.trim().toLowerCase();
        return t ? locations.filter((l) => [l.name, l.address, l.phone].some((x) => x?.toLowerCase().includes(t))) : locations;
    }, [locations, search]);

    const totals = useMemo(() => ({
        count: locations.filter((l) => !l.isDefault && !l.unlisted).length,
        products: locations.reduce((s, l) => s + (l.products || 0), 0),
        units: locations.reduce((s, l) => s + (l.units || 0), 0),
        online: locations.find((l) => l.isDefault),
    }), [locations]);

    const openAdd = (preset = null) => { setEditing(preset); setFormOpen(true); };

    const remove = async (l) => {
        const text = l.products
            ? `${l.products} product(s) in "${l.name}" will move to Online.`
            : `"${l.name}" will be deleted.`;
        if (!(await confirmAction({ title: `Delete ${meta.label.toLowerCase()}?`, text, confirmText: "Delete" }))) return;
        try {
            await apiClient(`/api/stock-locations/${l.id}`, { method: "DELETE" });
            toast.success(`${meta.label} deleted`);
            mutate();
        } catch (e) {
            toast.error(e.message);
        }
    };

    const productsHref = (name) => `/products?${meta.key}=${encodeURIComponent(name)}`;

    return (
        <ProtectedRoute requiredPermission={["stock_location.view", "manage_stock.view"]}>
            <div className="pb-12 text-gray-800">
                <InventoryNavTabs />
                <PageHeader icon={Icon} title={meta.plural} subtitle={`Where your products are kept. Products without a ${meta.label.toLowerCase()} stay in Online.`}>
                    {canManage && <button type="button" onClick={() => openAdd()} className={btn.primary}><Plus size={15} /> Add {meta.label}</button>}
                </PageHeader>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                    <StatCard title={meta.plural} value={qty(totals.count)} hint="Besides Online" icon={Icon} tone="slate" />
                    <StatCard title="Products" value={qty(totals.products)} hint={`Across all ${meta.plural.toLowerCase()}`} icon={Package} tone="blue" />
                    <StatCard title="Units in Stock" value={qty(totals.units)} hint="Variants added up" icon={Boxes} tone="green" />
                    <StatCard title="In Online" value={qty(totals.online?.products || 0)} hint={`${qty(totals.online?.units || 0)} units`} icon={Globe} tone="violet" />
                </div>

                <Card
                    title={`${meta.label} List`}
                    subtitle="Click the product count to see which products are kept there"
                    actions={
                        <div className="relative">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, address, phone" className={`${input} pl-8 py-1.5 w-56`} />
                        </div>
                    }
                >
                    {isLoading ? (
                        <LoadingBlock />
                    ) : list.length === 0 ? (
                        <EmptyState icon={Icon} title={`No ${meta.label.toLowerCase()} matches`} text="Try another search." />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full">
                                <thead className="bg-gray-50 border-b border-gray-100">
                                    <tr>
                                        <th className={th}>SL</th>
                                        <th className={th}>Name</th>
                                        <th className={th}>Address</th>
                                        <th className={th}>Phone</th>
                                        <th className={`${th} text-right`}>Products</th>
                                        <th className={`${th} text-right`}>Units in Stock</th>
                                        <th className={th}>Status</th>
                                        <th className={`${th} text-right`}>Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {list.map((l, i) => (
                                        <tr key={`${l.id ?? "x"}-${l.name}`} className="hover:bg-gray-50/70">
                                            <td className={`${td} text-gray-400`}>{i + 1}</td>
                                            <td className={td}>
                                                <div className="flex items-center gap-2">
                                                    <span className="font-semibold text-gray-900">{l.name}</span>
                                                    {l.isDefault && <Pill className="bg-secound/10 text-secound">Default</Pill>}
                                                    {l.unlisted && <Pill className="bg-amber-50 text-amber-700">Not in list</Pill>}
                                                </div>
                                                {l.note && <div className="text-[11px] text-gray-500 mt-0.5">{l.note}</div>}
                                                {l.isDefault && <div className="text-[11px] text-gray-500 mt-0.5">Built in · products without a {meta.label.toLowerCase()}</div>}
                                            </td>
                                            <td className={td}>
                                                {l.address ? <span className="inline-flex items-start gap-1"><MapPin size={13} className="mt-0.5 text-gray-400 shrink-0" />{l.address}</span> : <span className="text-gray-300">—</span>}
                                            </td>
                                            <td className={td}>{l.phone ? <a href={`tel:${l.phone}`} className="font-mono text-xs hover:text-secound">{l.phone}</a> : <span className="text-gray-300">—</span>}</td>
                                            <td className={`${td} text-right tabular-nums`}>
                                                {l.products ? (
                                                    <Link href={productsHref(l.name)} className="inline-flex items-center gap-1 font-semibold text-secound hover:underline">
                                                        {qty(l.products)} <ExternalLink size={12} />
                                                    </Link>
                                                ) : <span className="text-gray-400">0</span>}
                                            </td>
                                            <td className={`${td} text-right tabular-nums font-medium`}>{qty(l.units || 0)}</td>
                                            <td className={td}>
                                                {l.isActive ? <Pill className="bg-emerald-50 text-emerald-700">Active</Pill> : <Pill className="bg-gray-100 text-gray-500">Inactive</Pill>}
                                            </td>
                                            <td className={`${td} text-right`}>
                                                {canManage && !l.isDefault && (
                                                    <div className="inline-flex items-center gap-1">
                                                        {l.unlisted ? (
                                                            <button type="button" onClick={() => openAdd({ name: l.name })} className="px-2.5 py-1.5 text-xs rounded border border-secound text-secound hover:bg-secound hover:text-white inline-flex items-center gap-1 cursor-pointer"><Plus size={13} /> Add to list</button>
                                                        ) : (
                                                            <>
                                                                <button type="button" onClick={() => openAdd(l)} className="p-1.5 rounded text-gray-500 hover:text-secound hover:bg-secound/10 cursor-pointer" title="Edit"><Pencil size={15} /></button>
                                                                <button type="button" onClick={() => remove(l)} className="p-1.5 rounded text-gray-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer" title="Delete"><Trash2 size={15} /></button>
                                                            </>
                                                        )}
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>

                <LocationFormModal open={formOpen} onClose={() => setFormOpen(false)} type={type} editing={editing} onSaved={mutate} />
            </div>
        </ProtectedRoute>
    );
}
