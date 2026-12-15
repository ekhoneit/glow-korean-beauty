"use client";

import { Fragment, useState } from "react";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import Link from "next/link";
import toast from "react-hot-toast";
import { Undo2, Plus, Trash2, Boxes, Receipt, ChevronDown, ChevronRight } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { apiClient } from "@/lib/apiClient";
import ExportButtons from "@/components/accounting/ExportButtons";
import { usePurchaseReturns, usePurchases, useSuppliers, money, qty, fmtDate, rangeLabel } from "@/lib/inventory";
import { InventoryNavTabs, PageHeader, StatCard, Card, DateRangePicker, initialRange, LoadingBlock, EmptyState, Modal, btn, input, label, th, td } from "@/components/inventory/InventoryUI";
import { PurchaseReturnModal } from "@/components/inventory/PurchaseModals";
import { confirmAction } from "@/lib/confirm";

function ChoosePurchaseModal({ open, onClose, onChoose, suppliers }) {
    const [supplierId, setSupplierId] = useState("all");
    const { purchases, isLoading } = usePurchases({ status: "RECEIVED", supplierId, limit: 50 });
    return (
        <Modal open={open} onClose={onClose} icon={Undo2} size="lg" title="New Purchase Return" subtitle="Choose the purchase the items came from">
            <div className="p-6 space-y-4">
                <div>
                    <label className={label}>Supplier</label>
                    <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={`${input} cursor-pointer`}>
                        <option value="all">All suppliers</option>
                        {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                </div>
                {isLoading ? <LoadingBlock /> : purchases.length === 0 ? <EmptyState title="No received purchases" text="Only received purchases can be returned." /> : (
                    <ul className="divide-y divide-gray-100 border border-gray-200 rounded-lg max-h-96 overflow-y-auto">
                        {purchases.map((p) => {
                            const left = p.items.reduce((s, i) => s + i.quantity - i.returnedQty, 0);
                            return (
                                <li key={p.id}>
                                    <button type="button" disabled={left === 0} onClick={() => onChoose(p)} className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-secound/5 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer">
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold text-gray-900"><span className="font-mono text-secound">{p.purchaseNo}</span> · {p.supplier?.name}</p>
                                            <p className="text-[11px] text-gray-500 truncate">{fmtDate(p.date)} · {p.items.map((i) => `${i.quantity}× ${i.productName}`).join(", ")}</p>
                                        </div>
                                        <div className="text-right shrink-0">
                                            <p className="text-sm font-semibold tabular-nums">{money(p.grandTotal)}</p>
                                            <p className="text-[11px] text-gray-500">{left ? `${qty(left)} returnable` : "fully returned"}</p>
                                        </div>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </Modal>
    );
}

export default function PurchaseReturnsPage() {
    const [range, setRange] = useState(initialRange("last_30"));
    const [supplierId, setSupplierId] = useState("all");
    const [choosing, setChoosing] = useState(false);
    const [returning, setReturning] = useState(null);
    const [expanded, setExpanded] = useState({});
    const { hasPermission } = usePermission();
    const canManage = hasPermission(["purchase.manage", "manage_stock.update"]);
    const { suppliers } = useSuppliers();
    const { returns, totals, isLoading, mutate } = usePurchaseReturns({ start: range.start, end: range.end, supplierId });

    const remove = async (r) => {
        if (!(await confirmAction({ title: `Delete return ${r.returnNo}?`, text: `${qty(r.quantity)} unit(s) will be put back into stock and ${money(r.totalAmount)} added back to what you owe ${r.supplier?.name}.`, confirmText: "Delete" }))) return;
        try {
            const res = await apiClient(`/api/inventory/purchase-returns/${r.id}`, { method: "DELETE" });
            toast.success(res.message);
            mutate();
        } catch (e) {
            toast.error(e.message);
        }
    };

    const exportRows = returns.flatMap((r) => r.items.map((i) => ({
        "Return No": r.returnNo, Date: fmtDate(r.date), Supplier: r.supplier?.name, Purchase: r.purchase?.purchaseNo || "", Reason: r.reason || "",
        Product: `${i.productName}${i.variantLabel ? ` (${i.variantLabel})` : ""}`, Qty: i.quantity, "Unit Cost": i.unitCost, Amount: i.lineTotal,
    })));

    const tablePg = usePagination(returns || []);
    return (
        <ProtectedRoute requiredPermission={["purchase.view", "manage_stock.view"]}>
            <div className="pb-12 text-gray-800">
                <InventoryNavTabs />
                <PageHeader icon={Undo2} title="Purchase Returns" subtitle="Items sent back to suppliers — stock goes out and the supplier owes you the amount">
                    <ExportButtons data={exportRows} fileName="purchase-returns" sheetName="Returns" showPrint={false} />
                    {canManage && <button type="button" onClick={() => setChoosing(true)} className={btn.primary}><Plus size={15} /> New Return</button>}
                </PageHeader>

                <Card className="mb-6" bodyClass="p-5">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                            <label className={label}>Date Range</label>
                            <DateRangePicker value={range} onChange={setRange} />
                        </div>
                        <div>
                            <label className={label}>Supplier</label>
                            <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={`${input} cursor-pointer`}>
                                <option value="all">All suppliers</option>
                                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        </div>
                    </div>
                </Card>

                {totals && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                        <StatCard title="Returns" value={qty(returns.length)} hint={rangeLabel(range)} icon={Undo2} tone="amber" />
                        <StatCard title="Units Returned" value={qty(totals.quantity)} hint="Taken out of stock" icon={Boxes} tone="red" />
                        <StatCard title="Credit from Suppliers" value={money(totals.amount)} hint="Reduced what you owe" icon={Receipt} tone="green" />
                    </div>
                )}

                <Card title="Return List">
                    {isLoading ? <LoadingBlock /> : returns.length === 0 ? (
                        <EmptyState icon={Undo2} title="No purchase returns" text="Return damaged, expired or wrong items to the supplier from a received purchase." />
                    ) : (
                        <>
                        <Pagination placement="top" currentPage={tablePg.currentPage} totalPages={tablePg.totalPages} onPageChange={tablePg.setCurrentPage} totalRecords={tablePg.totalRecords} indexOfFirstRecord={tablePg.indexOfFirstRecord} indexOfLastRecord={tablePg.indexOfLastRecord} pageSize={tablePg.pageSize} onPageSizeChange={tablePg.setPageSize} label="returns" className="border-b border-gray-100" />
                        <div className="overflow-x-auto">
                            <table className="w-full">
                                <thead className="bg-gray-50 border-b border-gray-100">
                                    <tr>
                                        <th className={th} />
                                        <th className={th}>Return</th>
                                        <th className={th}>Supplier</th>
                                        <th className={th}>Purchase</th>
                                        <th className={th}>Reason</th>
                                        <th className={th}>Added By</th>
                                        <th className={`${th} text-right`}>Qty</th>
                                        <th className={`${th} text-right`}>Amount</th>
                                        {canManage && <th className={th} />}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {tablePg.currentRecords.map((r) => (
                                        <Fragment key={r.id}>
                                            <tr className="hover:bg-gray-50/70 cursor-pointer" onClick={() => setExpanded((e) => ({ ...e, [r.id]: !e[r.id] }))}>
                                                <td className={`${td} w-8 text-gray-400`}>{expanded[r.id] ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                                                <td className={td}>
                                                    <p className="font-mono text-xs font-semibold text-gray-900">{r.returnNo}</p>
                                                    <p className="text-[11px] text-gray-500">{fmtDate(r.date)}</p>
                                                </td>
                                                <td className={`${td} font-medium`}><Link href={`/suppliers/${r.supplier.id}`} onClick={(e) => e.stopPropagation()} className="hover:text-secound">{r.supplier?.name}</Link></td>
                                                <td className={`${td} font-mono text-xs`}>{r.purchase ? <Link href={`/purchases?open=${r.purchase.id}`} onClick={(e) => e.stopPropagation()} className="text-secound hover:underline">{r.purchase.purchaseNo}</Link> : "—"}</td>
                                                <td className={`${td} text-xs`}>{r.reason || "—"}{r.note ? <p className="text-gray-400">{r.note}</p> : null}</td>
                                                <td className={`${td} text-xs text-gray-500`}>{r.createdBy || "—"}</td>
                                                <td className={`${td} text-right tabular-nums font-semibold text-orange-600`}>{qty(r.quantity)}</td>
                                                <td className={`${td} text-right tabular-nums font-semibold`}>{money(r.totalAmount)}</td>
                                                {canManage && (
                                                    <td className={`${td} text-right`} onClick={(e) => e.stopPropagation()}>
                                                        <button type="button" onClick={() => remove(r)} className="p-1.5 rounded text-rose-500 hover:bg-rose-50 cursor-pointer" title="Delete return"><Trash2 size={14} /></button>
                                                    </td>
                                                )}
                                            </tr>
                                            {expanded[r.id] && r.items.map((i) => (
                                                <tr key={`i${i.id}`} className="bg-gray-50/60 text-xs">
                                                    <td className={td} />
                                                    <td className={`${td} text-xs`} colSpan={5}>
                                                        <span className="text-gray-400 mr-2">↳</span>{i.productName}
                                                        {i.variantLabel && <span className="ml-1.5 text-violet-600 font-medium">{i.variantLabel}</span>}
                                                        <span className="ml-2 text-gray-400">@ {money(i.unitCost)}</span>
                                                    </td>
                                                    <td className={`${td} text-right tabular-nums text-xs`}>{qty(i.quantity)}</td>
                                                    <td className={`${td} text-right tabular-nums text-xs`}>{money(i.lineTotal)}</td>
                                                    {canManage && <td className={td} />}
                                                </tr>
                                            ))}
                                        </Fragment>
                                    ))}
                                </tbody>
                                <tfoot className="bg-gray-50 border-t-2 border-gray-200 font-bold text-sm">
                                    <tr>
                                        <td className={td} colSpan={6}>Total</td>
                                        <td className={`${td} text-right tabular-nums`}>{qty(totals?.quantity)}</td>
                                        <td className={`${td} text-right tabular-nums`}>{money(totals?.amount)}</td>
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
                            label="returns"
                            className="border-t border-gray-100 px-4 py-3"
                            hideSize
                        />
                        </>
                    )}
                </Card>

                {choosing && <ChoosePurchaseModal open={choosing} onClose={() => setChoosing(false)} suppliers={suppliers} onChoose={(p) => { setChoosing(false); setReturning(p); }} />}
                <PurchaseReturnModal purchase={returning} onClose={() => setReturning(null)} onSaved={() => mutate()} />
            </div>
        </ProtectedRoute>
    );
}
