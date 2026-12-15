"use client";

import { useMemo, useState } from "react";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import Link from "next/link";
import toast from "react-hot-toast";
import { Truck, Plus, Search, Phone, MessageCircle, Copy, Wallet, FileText, Pencil, Trash2, Users, ShoppingBag, CheckCircle2, AlertCircle } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { apiClient } from "@/lib/apiClient";
import ExportButtons from "@/components/accounting/ExportButtons";
import { useSuppliers, money, qty } from "@/lib/inventory";
import { InventoryNavTabs, PageHeader, StatCard, Card, LoadingBlock, EmptyState, Pill, btn, input, th, td } from "@/components/inventory/InventoryUI";
import { SupplierFormModal, SupplierPaymentModal } from "@/components/inventory/SupplierModals";
import { confirmAction } from "@/lib/confirm";

const waNumber = (p) => {
    const d = String(p || "").replace(/\D/g, "");
    return d.startsWith("880") ? d : d.startsWith("0") ? `88${d}` : d;
};

function BalanceCell({ value }) {
    if (value > 0) return <span className="font-semibold text-rose-600 tabular-nums">{money(value)}</span>;
    if (value < 0) return <span className="font-semibold text-emerald-600 tabular-nums">{money(-value)} <span className="text-[10px] font-medium">adv.</span></span>;
    return <span className="text-gray-400 tabular-nums">{money(0)}</span>;
}

export default function SuppliersPage() {
    const [search, setSearch] = useState("");
    const [status, setStatus] = useState("all");
    const [editing, setEditing] = useState(null);
    const [formOpen, setFormOpen] = useState(false);
    const [paying, setPaying] = useState(null);
    const { hasPermission } = usePermission();
    const canManage = hasPermission(["supplier.manage", "manage_stock.update"]);

    const { suppliers, totals, isLoading, mutate } = useSuppliers({ status });

    const list = useMemo(() => {
        const t = search.trim().toLowerCase();
        return t ? suppliers.filter((s) => [s.name, s.phone, s.company].some((x) => x?.toLowerCase().includes(t))) : suppliers;
    }, [suppliers, search]);

    const remove = async (s) => {
        if (!(await confirmAction({ title: "Delete supplier?", text: `"${s.name}" will be deleted.`, confirmText: "Delete" }))) return;
        try {
            const res = await apiClient(`/api/inventory/suppliers/${s.id}`, { method: "DELETE" });
            toast.success(res.message);
            mutate();
        } catch (e) {
            toast.error(e.message);
        }
    };

    const exportRows = list.map((s, i) => ({
        SL: i + 1, Name: s.name, Mobile: s.phone || "", Company: s.company || "", "Previous Due": s.openingDue, "Total Purchase": s.totalPurchase,
        "Total Paid": s.totalPaid, "Total Return": s.totalReturn, "Payable (+) / Advance (-)": s.balance, Status: s.status ? "Active" : "Inactive",
    }));

    const tablePg = usePagination(list);
    return (
        <ProtectedRoute requiredPermission={["supplier.view", "manage_stock.view"]}>
            <div className="pb-12 text-gray-800">
                <InventoryNavTabs />
                <PageHeader icon={Truck} title="Suppliers" subtitle="Who you buy from, what you bought, and what you still owe">
                    <ExportButtons data={exportRows} fileName="suppliers" sheetName="Suppliers" showPrint={false} />
                    {canManage && <button type="button" onClick={() => setPaying({})} className={btn.outline}><Wallet size={15} /> Pay Supplier</button>}
                    {canManage && <button type="button" onClick={() => { setEditing(null); setFormOpen(true); }} className={btn.primary}><Plus size={15} /> Add Supplier</button>}
                </PageHeader>

                {totals && (
                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
                        <StatCard title="Suppliers" value={qty(suppliers.length)} hint={`${suppliers.filter((s) => s.status).length} active`} icon={Users} tone="slate" />
                        <StatCard title="Total Purchase" value={money(totals.totalPurchase)} hint="Received purchases" icon={ShoppingBag} tone="blue" />
                        <StatCard title="Total Paid" value={money(totals.totalPaid)} hint={`Returns credited ${money(totals.totalReturn)}`} icon={CheckCircle2} tone="green" />
                        <StatCard title="You Owe" value={money(totals.payable)} hint="Total payable to suppliers" icon={AlertCircle} tone="red" />
                        <StatCard title="Advance Paid" value={money(totals.advance)} hint="Paid ahead to suppliers" icon={Wallet} tone="violet" />
                    </div>
                )}

                <Card
                    title="Supplier List"
                    subtitle="Payable = previous due + purchases − payments − returns"
                    actions={
                        <>
                            <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${input} w-auto py-1.5 cursor-pointer`}>
                                <option value="all">All suppliers</option>
                                <option value="active">Active</option>
                                <option value="inactive">Inactive</option>
                            </select>
                            <div className="relative">
                                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, mobile, company" className={`${input} pl-8 py-1.5 w-56`} />
                            </div>
                        </>
                    }
                >
                    {isLoading ? (
                        <LoadingBlock />
                    ) : list.length === 0 ? (
                        <EmptyState icon={Truck} title={suppliers.length ? "No supplier matches" : "No suppliers yet"} text="Add the suppliers you buy products from to track purchases and dues." action={canManage && !suppliers.length && <button type="button" onClick={() => { setEditing(null); setFormOpen(true); }} className={btn.primary}><Plus size={15} /> Add Supplier</button>} />
                    ) : (
                        <>
                        <Pagination placement="top" currentPage={tablePg.currentPage} totalPages={tablePg.totalPages} onPageChange={tablePg.setCurrentPage} totalRecords={tablePg.totalRecords} indexOfFirstRecord={tablePg.indexOfFirstRecord} indexOfLastRecord={tablePg.indexOfLastRecord} pageSize={tablePg.pageSize} onPageSizeChange={tablePg.setPageSize} label="suppliers" className="border-b border-gray-100" />
                        <div className="overflow-x-auto">
                            <table className="w-full">
                                <thead className="bg-gray-50 border-b border-gray-100">
                                    <tr>
                                        <th className={th}>SL</th>
                                        <th className={th}>Name</th>
                                        <th className={th}>Mobile</th>
                                        <th className={`${th} text-right`}>Previous Due</th>
                                        <th className={`${th} text-right`}>Total Purchase</th>
                                        <th className={`${th} text-right`}>Total Paid</th>
                                        <th className={`${th} text-right`}>Total Return</th>
                                        <th className={`${th} text-right`}>Payable / Advance</th>
                                        <th className={`${th} text-right`}>Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {tablePg.currentRecords.map((s, i) => (
                                        <tr key={s.id} className="hover:bg-gray-50/70">
                                            <td className={`${td} text-gray-400`}>{tablePg.indexOfFirstRecord + i}</td>
                                            <td className={td}>
                                                <Link href={`/suppliers/${s.id}`} className="font-semibold text-secound hover:underline">{s.name}</Link>
                                                <div className="flex items-center gap-1.5 mt-0.5">
                                                    {s.company && <span className="text-[11px] text-gray-500">{s.company}</span>}
                                                    {!s.status && <Pill className="bg-gray-100 text-gray-500">Inactive</Pill>}
                                                    <span className="text-[11px] text-gray-400">{s.purchaseCount} purchase(s)</span>
                                                </div>
                                            </td>
                                            <td className={td}>
                                                {s.phone ? (
                                                    <div className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-50 pl-2.5 pr-1 py-1">
                                                        <span className="text-xs font-mono text-gray-700 mr-1">{s.phone}</span>
                                                        <a href={`https://wa.me/${waNumber(s.phone)}`} target="_blank" rel="noreferrer" className="p-1 rounded bg-emerald-500 text-white hover:bg-emerald-600" title="WhatsApp"><MessageCircle size={12} /></a>
                                                        <a href={`tel:${s.phone}`} className="p-1 rounded bg-secound text-white hover:bg-secound-hover" title="Call"><Phone size={12} /></a>
                                                        <button type="button" onClick={() => { navigator.clipboard?.writeText(s.phone); toast.success("Number copied"); }} className="p-1 rounded bg-gray-500 text-white hover:bg-gray-600 cursor-pointer" title="Copy"><Copy size={12} /></button>
                                                    </div>
                                                ) : <span className="text-gray-300">—</span>}
                                            </td>
                                            <td className={`${td} text-right tabular-nums`}>{money(s.openingDue)}</td>
                                            <td className={`${td} text-right tabular-nums`}>{money(s.totalPurchase)}</td>
                                            <td className={`${td} text-right tabular-nums`}>{money(s.totalPaid)}</td>
                                            <td className={`${td} text-right tabular-nums`}>{money(s.totalReturn)}</td>
                                            <td className={`${td} text-right`}><BalanceCell value={s.balance} /></td>
                                            <td className={`${td} text-right`}>
                                                <div className="inline-flex items-center gap-1">
                                                    {canManage && <button type="button" onClick={() => setPaying({ supplierId: s.id })} className="px-2.5 py-1.5 text-xs rounded bg-secound text-white hover:bg-secound-hover inline-flex items-center gap-1 cursor-pointer"><Wallet size={13} /> Pay</button>}
                                                    <Link href={`/suppliers/${s.id}`} className="p-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50" title="Statement"><FileText size={14} /></Link>
                                                    {canManage && <button type="button" onClick={() => { setEditing(s); setFormOpen(true); }} className="p-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer" title="Edit"><Pencil size={14} /></button>}
                                                    {canManage && <button type="button" onClick={() => remove(s)} className="p-1.5 rounded border border-gray-200 text-rose-500 hover:bg-rose-50 cursor-pointer" title="Delete"><Trash2 size={14} /></button>}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot className="bg-gray-50 border-t-2 border-gray-200 font-bold text-sm">
                                    <tr>
                                        <td className={td} colSpan={3}>Total ({list.length})</td>
                                        <td className={`${td} text-right tabular-nums`}>{money(list.reduce((a, s) => a + s.openingDue, 0))}</td>
                                        <td className={`${td} text-right tabular-nums`}>{money(list.reduce((a, s) => a + s.totalPurchase, 0))}</td>
                                        <td className={`${td} text-right tabular-nums`}>{money(list.reduce((a, s) => a + s.totalPaid, 0))}</td>
                                        <td className={`${td} text-right tabular-nums`}>{money(list.reduce((a, s) => a + s.totalReturn, 0))}</td>
                                        <td className={`${td} text-right`}><BalanceCell value={Math.round(list.reduce((a, s) => a + s.balance, 0) * 100) / 100} /></td>
                                        <td className={td} />
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                        <Pagination
                            currentPage={tablePg.currentPage}
                            totalPages={tablePg.totalPages}
                            onPageChange={tablePg.setCurrentPage}
                            totalRecords={tablePg.totalRecords}
                            indexOfFirstRecord={tablePg.indexOfFirstRecord}
                            indexOfLastRecord={tablePg.indexOfLastRecord}
                            pageSize={tablePg.pageSize}
                            onPageSizeChange={tablePg.setPageSize}
                            label="suppliers"
                            className="border-t border-gray-100 px-4 py-3"
                            hideSize
                        />
                        </>
                    )}
                </Card>

                <SupplierFormModal open={formOpen} onClose={() => setFormOpen(false)} supplier={editing} onSaved={() => mutate()} />
                <SupplierPaymentModal open={Boolean(paying)} onClose={() => setPaying(null)} suppliers={suppliers} supplierId={paying?.supplierId} onSaved={() => mutate()} />
            </div>
        </ProtectedRoute>
    );
}
