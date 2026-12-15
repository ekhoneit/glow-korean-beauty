"use client";

import { useState } from "react";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import Link from "next/link";
import { useParams } from "next/navigation";
import toast from "react-hot-toast";
import { Truck, ArrowLeft, Wallet, ShoppingBag, Undo2, Scale, Layers, Phone, Mail, MapPin, Trash2, Pencil } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { apiClient } from "@/lib/apiClient";
import ExportButtons from "@/components/accounting/ExportButtons";
import { useSupplierStatement, money, fmtDate, rangeLabel } from "@/lib/inventory";
import { InventoryNavTabs, PageHeader, StatCard, Card, DateRangePicker, initialRange, LoadingBlock, EmptyState, Pill, btn, th, td } from "@/components/inventory/InventoryUI";
import { SupplierFormModal, SupplierPaymentModal } from "@/components/inventory/SupplierModals";
import { confirmAction } from "@/lib/confirm";

const KIND = {
    purchase: { label: "Purchase", cls: "bg-blue-50 text-blue-700", icon: ShoppingBag },
    payment: { label: "Payment", cls: "bg-emerald-50 text-emerald-700", icon: Wallet },
    return: { label: "Return", cls: "bg-orange-50 text-orange-700", icon: Undo2 },
};

const balanceText = (v) => (v > 0 ? `${money(v)} payable` : v < 0 ? `${money(-v)} advance` : money(0));

export default function SupplierStatementPage() {
    const { id } = useParams();
    const [range, setRange] = useState(initialRange("all"));
    const [payOpen, setPayOpen] = useState(false);
    const [editOpen, setEditOpen] = useState(false);
    const { hasPermission } = usePermission();
    const canManage = hasPermission(["supplier.manage", "manage_stock.update"]);
    const { data, isLoading, mutate, error } = useSupplierStatement(id, { start: range.start, end: range.end });
    const s = data?.supplier;

    const deletePayment = async (e) => {
        if (!(await confirmAction({ title: "Delete payment?", text: `Payment ${e.no} of ${money(e.debit)} will be deleted.`, confirmText: "Delete" }))) return;
        try {
            const res = await apiClient(`/api/inventory/supplier-payments/${e.id}`, { method: "DELETE" });
            toast.success(res.message);
            mutate();
        } catch (err) {
            toast.error(err.message);
        }
    };

    const exportRows = (data?.entries || []).map((e) => ({
        Date: fmtDate(e.date), No: e.no, Type: KIND[e.kind].label, Description: e.description,
        "Purchase (+)": e.credit || "", "Paid / Returned (-)": e.debit || "", Balance: e.balance,
    }));

    const tablePg = usePagination(data?.entries || []);
    return (
        <ProtectedRoute requiredPermission={["supplier.view", "manage_stock.view"]}>
            <div className="pb-12 text-gray-800">
                <InventoryNavTabs />
                {error ? (
                    <Card><EmptyState title="Supplier not found" action={<Link href="/suppliers" className={btn.ghost}><ArrowLeft size={14} /> Back to suppliers</Link>} /></Card>
                ) : isLoading || !data ? (
                    <Card><LoadingBlock text="Building statement…" /></Card>
                ) : (
                    <>
                        <PageHeader icon={Truck} title={s.name} subtitle={`Supplier statement · ${rangeLabel(range)}`}>
                            <Link href="/suppliers" className={btn.ghost}><ArrowLeft size={14} /> Suppliers</Link>
                            <ExportButtons data={exportRows} fileName={`supplier-statement-${s.name}`} sheetName="Statement" />
                            {canManage && <button type="button" onClick={() => setEditOpen(true)} className={btn.ghost}><Pencil size={14} /> Edit</button>}
                            {canManage && <button type="button" onClick={() => setPayOpen(true)} className={btn.primary}><Wallet size={15} /> Pay Supplier</button>}
                        </PageHeader>

                        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 mb-6">
                            <Card bodyClass="p-5 space-y-2 text-sm">
                                <div className="flex items-center justify-between">
                                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Contact</p>
                                    <Pill className={s.status ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-500"}>{s.status ? "Active" : "Inactive"}</Pill>
                                </div>
                                {s.company && <p className="font-medium text-gray-900">{s.company}</p>}
                                {s.phone && <p className="flex items-center gap-2 text-gray-600"><Phone size={14} className="text-gray-400" /><a href={`tel:${s.phone}`} className="hover:text-secound">{s.phone}</a></p>}
                                {s.email && <p className="flex items-center gap-2 text-gray-600"><Mail size={14} className="text-gray-400" />{s.email}</p>}
                                {s.address && <p className="flex items-start gap-2 text-gray-600"><MapPin size={14} className="text-gray-400 mt-0.5" />{s.address}</p>}
                                {s.note && <p className="text-xs text-gray-500 border-t border-gray-100 pt-2">{s.note}</p>}
                            </Card>
                            <StatCard title="Total Purchase" value={money(s.totalPurchase)} hint={`${s.purchaseCount} received purchase(s) · previous due ${money(s.openingDue)}`} icon={ShoppingBag} tone="blue" />
                            <StatCard title="Paid + Returned" value={money(s.totalPaid + s.totalReturn)} hint={`Paid ${money(s.totalPaid)} · returns ${money(s.totalReturn)}`} icon={Wallet} tone="green" />
                            <StatCard title={s.balance < 0 ? "Advance with Supplier" : "You Owe"} value={money(Math.abs(s.balance))} hint="As of today" icon={Scale} tone={s.balance > 0 ? "red" : s.balance < 0 ? "violet" : "slate"} />
                        </div>

                        <Card
                            title="Statement"
                            subtitle="Purchases add to what you owe; payments and returns reduce it"
                            actions={<DateRangePicker value={range} onChange={setRange} className="w-64" />}
                        >
                            <Pagination placement="top" currentPage={tablePg.currentPage} totalPages={tablePg.totalPages} onPageChange={tablePg.setCurrentPage} totalRecords={tablePg.totalRecords} indexOfFirstRecord={tablePg.indexOfFirstRecord} indexOfLastRecord={tablePg.indexOfLastRecord} pageSize={tablePg.pageSize} onPageSizeChange={tablePg.setPageSize} label="entries" className="border-b border-gray-100" />
                            <div className="overflow-x-auto">
                                <table className="w-full">
                                    <thead className="bg-gray-50 border-b border-gray-100">
                                        <tr>
                                            <th className={th}>Date</th>
                                            <th className={th}>No.</th>
                                            <th className={th}>Type</th>
                                            <th className={th}>Description</th>
                                            <th className={`${th} text-right`}>Purchase (+)</th>
                                            <th className={`${th} text-right`}>Paid / Returned (−)</th>
                                            <th className={`${th} text-right`}>Balance</th>
                                            {canManage && <th className={th} />}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        <tr className="bg-slate-50/70">
                                            <td className={td} colSpan={4}><span className="font-semibold text-gray-900 inline-flex items-center gap-2"><Layers size={14} className="text-gray-400" /> Opening balance</span></td>
                                            <td className={td} colSpan={2} />
                                            <td className={`${td} text-right font-bold tabular-nums`}>{balanceText(data.opening)}</td>
                                            {canManage && <td className={td} />}
                                        </tr>
                                        {data.entries.length === 0 && (
                                            <tr><td colSpan={8}><EmptyState title="No purchases or payments in this period" /></td></tr>
                                        )}
                                        {tablePg.currentRecords.map((e) => {
                                            const k = KIND[e.kind];
                                            return (
                                                <tr key={`${e.kind}-${e.id}`} className="hover:bg-gray-50/70">
                                                    <td className={`${td} whitespace-nowrap`}>{fmtDate(e.date)}</td>
                                                    <td className={`${td} font-mono text-xs`}>
                                                        {e.kind === "purchase" ? <Link href={`/purchases?open=${e.id}`} className="text-secound hover:underline">{e.no}</Link> : e.no}
                                                    </td>
                                                    <td className={td}><Pill className={k.cls}>{k.label}</Pill></td>
                                                    <td className={`${td} text-gray-600`}>{e.description}</td>
                                                    <td className={`${td} text-right tabular-nums`}>{e.credit ? money(e.credit) : ""}</td>
                                                    <td className={`${td} text-right tabular-nums text-emerald-700`}>{e.debit ? money(e.debit) : ""}</td>
                                                    <td className={`${td} text-right font-semibold tabular-nums ${e.balance > 0 ? "text-rose-600" : e.balance < 0 ? "text-emerald-600" : ""}`}>{balanceText(e.balance)}</td>
                                                    {canManage && (
                                                        <td className={`${td} text-right`}>
                                                            {e.kind === "payment" && <button type="button" onClick={() => deletePayment(e)} className="p-1.5 rounded text-rose-500 hover:bg-rose-50 cursor-pointer" title="Delete payment"><Trash2 size={14} /></button>}
                                                        </td>
                                                    )}
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                    <tfoot className="bg-gray-50 border-t-2 border-gray-200 font-bold text-sm">
                                        <tr>
                                            <td className={td} colSpan={4}>Closing balance</td>
                                            <td className={`${td} text-right tabular-nums`}>{money(data.totalCredit)}</td>
                                            <td className={`${td} text-right tabular-nums text-emerald-700`}>{money(data.totalDebit)}</td>
                                            <td className={`${td} text-right tabular-nums`}>{balanceText(data.closing)}</td>
                                            {canManage && <td className={td} />}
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
                                label="entries"
                                className="border-t border-gray-100 px-4 py-3"
                                hideSize
                            />
                        </Card>

                        <SupplierPaymentModal open={payOpen} onClose={() => setPayOpen(false)} suppliers={[s]} supplierId={s.id} onSaved={() => mutate()} />
                        <SupplierFormModal open={editOpen} onClose={() => setEditOpen(false)} supplier={s} onSaved={() => mutate()} />
                    </>
                )}
            </div>
        </ProtectedRoute>
    );
}
