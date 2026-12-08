"use client";

import { Suspense, useState } from "react";
import { fetchAllPages } from "@/lib/fetchAllPages";
import { ServerPagination, DEFAULT_PAGE_SIZE } from "@/components/shared/pagination";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { ShoppingBag, Plus, ChevronDown, Eye, Wallet, Undo2, Search, ChevronLeft, ChevronRight, Receipt, AlertCircle, CheckCircle2, Boxes } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import ExportButtons from "@/components/accounting/ExportButtons";
import { usePurchases, useSuppliers, useSupplierPayments, money, qty, fmtDate, rangeLabel } from "@/lib/inventory";
import {
    InventoryNavTabs, PageHeader, StatCard, Card, DateRangePicker, initialRange, LoadingBlock, EmptyState, ProductUnitPicker,
    btn, input, label, th, td,
} from "@/components/inventory/InventoryUI";
import { SupplierPaymentModal } from "@/components/inventory/SupplierModals";
import { PurchaseDetailModal, PurchaseReturnModal, StatusPill } from "@/components/inventory/PurchaseModals";

function PurchasesInner() {
    const sp = useSearchParams();
    const router = useRouter();
    const openId = sp.get("open");
    const [range, setRange] = useState(initialRange(openId ? "all" : "last_30"));
    const [supplierId, setSupplierId] = useState("all");
    const [status, setStatus] = useState("all");
    const [product, setProduct] = useState(null);
    const [search, setSearch] = useState("");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
    const [summaryOpen, setSummaryOpen] = useState(false);
    const [detailId, setDetailId] = useState(openId ? Number(openId) : null);
    const [paying, setPaying] = useState(null);
    const [returning, setReturning] = useState(null);
    const { hasPermission } = usePermission();
    const canManage = hasPermission(["purchase.manage", "manage_stock.update"]);

    const filters = { start: range.start, end: range.end, supplierId, status, productId: product?.productId, search: search.trim() };
    const { purchases, totals, itemSummary, pagination, isLoading, mutate } = usePurchases({ ...filters, page, limit: pageSize });
    const { suppliers, mutate: mutateSuppliers } = useSuppliers();
    const { payments, total: paymentTotal, mutate: mutatePayments } = useSupplierPayments({ start: range.start, end: range.end, supplierId });

    const refreshAll = () => { mutate(); mutateSuppliers(); mutatePayments(); };
    const setF = (fn) => (v) => { fn(v); setPage(1); };
    const closeDetail = () => {
        setDetailId(null);
        if (openId) router.replace("/purchases");
    };

    const toExportRow = (p) => ({
        "Purchase No": p.purchaseNo, Date: fmtDate(p.date), Supplier: p.supplier?.name, "Bill No": p.invoiceNo || "", Status: p.status,
        Items: p.items.map((i) => `${i.quantity} x ${i.productName}${i.variantLabel ? ` (${i.variantLabel})` : ""} @ ${i.unitCost}`).join("; "),
        Quantity: p.quantity, Subtotal: p.subtotal, "Other Cost": p.otherCost, Discount: p.discount, "Grand Total": p.grandTotal, Paid: p.paid, Returned: p.returned, Due: p.due,
    });
    const exportRows = purchases.map(toExportRow);
    const getAllRows = async () =>
        (await fetchAllPages("/api/inventory/purchases", filters, (j) => ({ items: j?.data, pages: j?.pagination?.pages }))).map(toExportRow);

    return (
        <div className="pb-12 text-gray-800">
            <InventoryNavTabs />
            <PageHeader icon={ShoppingBag} title="Purchases" subtitle="Stock you buy from suppliers — received items go straight into stock">
                <ExportButtons data={exportRows} getData={getAllRows} fileName="purchases" sheetName="Purchases" showPrint={false} />
                {canManage && <button type="button" onClick={() => setPaying({})} className={btn.outline}><Wallet size={15} /> Add Payment</button>}
                {canManage && <Link href="/purchases/create" className={btn.primary}><Plus size={15} /> New Purchase</Link>}
            </PageHeader>

            <Card className="mb-6" bodyClass="p-5">
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
                    <div>
                        <label className={label}>Date Range</label>
                        <DateRangePicker value={range} onChange={setF(setRange)} />
                    </div>
                    <div>
                        <label className={label}>Supplier</label>
                        <select value={supplierId} onChange={(e) => setF(setSupplierId)(e.target.value)} className={`${input} cursor-pointer`}>
                            <option value="all">All suppliers</option>
                            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className={label}>Status</label>
                        <select value={status} onChange={(e) => setF(setStatus)(e.target.value)} className={`${input} cursor-pointer`}>
                            <option value="all">All</option>
                            <option value="RECEIVED">Received</option>
                            <option value="ORDERED">Ordered (not received)</option>
                            <option value="CANCELLED">Cancelled</option>
                        </select>
                    </div>
                    <div>
                        <label className={label}>Product</label>
                        <ProductUnitPicker selected={product} onSelect={setF(setProduct)} onClear={() => setF(setProduct)(null)} placeholder="Any product" showCost={false} />
                    </div>
                    <div>
                        <label className={label}>Search</label>
                        <div className="relative">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                            <input value={search} onChange={(e) => setF(setSearch)(e.target.value)} placeholder="Purchase no, bill no, supplier" className={`${input} pl-8`} />
                        </div>
                    </div>
                </div>
            </Card>

            {totals && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                    <StatCard title="Purchased" value={money(totals.grandTotal)} hint={`${pagination?.total || 0} bill(s) · ${rangeLabel(range)}`} icon={Receipt} tone="blue" />
                    <StatCard title="Units Bought" value={qty(totals.quantity)} hint={`Subtotal ${money(totals.subtotal)}`} icon={Boxes} tone="slate" />
                    <StatCard title="Paid" value={money(totals.paid)} hint={`Returned ${money(totals.returned)}`} icon={CheckCircle2} tone="green" />
                    <StatCard title="Due on These Bills" value={money(totals.due)} hint="Cancelled bills excluded" icon={AlertCircle} tone="red" />
                </div>
            )}

            {/* Item summary */}
            <Card className="mb-6">
                <button type="button" onClick={() => setSummaryOpen((o) => !o)} className="w-full flex items-center justify-between px-5 py-4 cursor-pointer text-left">
                    <div>
                        <h3 className="text-base font-bold font-philosopher text-gray-900">Item Summary</h3>
                        <p className="text-xs text-gray-500">How much of each item the purchases below bought, across all pages</p>
                    </div>
                    <ChevronDown size={18} className={`text-gray-400 transition-transform ${summaryOpen ? "rotate-180" : ""}`} />
                </button>
                {summaryOpen && (
                    itemSummary.length === 0 ? <EmptyState title="No items" /> : (
                        <div className="overflow-x-auto border-t border-gray-100">
                            <table className="w-full">
                                <thead className="bg-gray-50 border-b border-gray-100">
                                    <tr>
                                        <th className={th}>Product</th>
                                        <th className={`${th} text-right`}>Qty Bought</th>
                                        <th className={`${th} text-right`}>Returned</th>
                                        <th className={`${th} text-right`}>Avg. Unit Cost</th>
                                        <th className={`${th} text-right`}>Amount</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {itemSummary.map((s) => (
                                        <tr key={`${s.productId}-${s.productVariantId || 0}`}>
                                            <td className={td}>
                                                <span className="font-medium text-gray-900">{s.productName}</span>
                                                {s.variantLabel && <span className="ml-2 text-xs text-violet-600 font-medium">{s.variantLabel}</span>}
                                            </td>
                                            <td className={`${td} text-right tabular-nums font-semibold`}>{qty(s.quantity)}</td>
                                            <td className={`${td} text-right tabular-nums text-orange-600`}>{s.returnedQty ? qty(s.returnedQty) : "—"}</td>
                                            <td className={`${td} text-right tabular-nums`}>{money(s.avgCost)}</td>
                                            <td className={`${td} text-right tabular-nums`}>{money(s.amount)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )
                )}
            </Card>

            {/* Purchase list */}
            <Card title="Purchase List" subtitle="Click a row to see the full bill" className="mb-6">
                {isLoading ? <LoadingBlock /> : purchases.length === 0 ? (
                    <EmptyState icon={ShoppingBag} title="No purchases found" text="Record what you buy from suppliers to add stock and track dues." action={canManage && <Link href="/purchases/create" className={btn.primary}><Plus size={15} /> New Purchase</Link>} />
                ) : (
                    <div className="overflow-x-auto">
                        <ServerPagination placement="top" page={page} pageSize={pageSize} total={pagination.total} label="purchases" onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }} className="border-b border-gray-100 sticky left-0" />
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className={th}>Purchase</th>
                                    <th className={th}>Supplier</th>
                                    <th className={th}>Items</th>
                                    <th className={th}>Status</th>
                                    <th className={`${th} text-right`}>Qty</th>
                                    <th className={`${th} text-right`}>Grand Total</th>
                                    <th className={`${th} text-right`}>Paid</th>
                                    <th className={`${th} text-right`}>Due</th>
                                    <th className={`${th} text-right`}>Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {purchases.map((p) => (
                                    <tr key={p.id} className={`hover:bg-gray-50/70 cursor-pointer ${p.status === "CANCELLED" ? "opacity-60" : ""}`} onClick={() => setDetailId(p.id)}>
                                        <td className={td}>
                                            <p className="font-mono text-xs font-semibold text-secound">{p.purchaseNo}</p>
                                            <p className="text-[11px] text-gray-500">{fmtDate(p.date)}{p.invoiceNo ? ` · Bill ${p.invoiceNo}` : ""}</p>
                                        </td>
                                        <td className={`${td} font-medium`}>{p.supplier?.name}</td>
                                        <td className={`${td} text-xs text-gray-600 max-w-xs`}>
                                            {p.items.slice(0, 2).map((i) => (
                                                <p key={i.id} className="truncate">{qty(i.quantity)} × {i.productName}{i.variantLabel ? ` (${i.variantLabel})` : ""}</p>
                                            ))}
                                            {p.items.length > 2 && <p className="text-gray-400">+{p.items.length - 2} more</p>}
                                        </td>
                                        <td className={td}><StatusPill status={p.status} /></td>
                                        <td className={`${td} text-right tabular-nums`}>{qty(p.quantity)}</td>
                                        <td className={`${td} text-right tabular-nums font-semibold`}>{money(p.grandTotal)}</td>
                                        <td className={`${td} text-right tabular-nums text-emerald-700`}>{money(p.paid)}</td>
                                        <td className={`${td} text-right tabular-nums font-semibold ${p.due > 0 ? "text-rose-600" : "text-gray-400"}`}>{money(p.due)}</td>
                                        <td className={`${td} text-right`} onClick={(e) => e.stopPropagation()}>
                                            <div className="inline-flex gap-1">
                                                <button type="button" onClick={() => setDetailId(p.id)} className="p-1.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer" title="View"><Eye size={14} /></button>
                                                {canManage && p.status !== "CANCELLED" && p.due > 0 && <button type="button" onClick={() => setPaying({ purchase: p })} className="p-1.5 rounded border border-gray-200 text-emerald-600 hover:bg-emerald-50 cursor-pointer" title="Pay"><Wallet size={14} /></button>}
                                                {canManage && p.status === "RECEIVED" && <button type="button" onClick={() => setReturning(p)} className="p-1.5 rounded border border-gray-200 text-orange-600 hover:bg-orange-50 cursor-pointer" title="Return items"><Undo2 size={14} /></button>}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                            {totals && (
                                <tfoot className="bg-gray-50 border-t-2 border-gray-200 font-bold text-sm">
                                    <tr>
                                        <td className={td} colSpan={4}>Total (all pages, excluding cancelled)</td>
                                        <td className={`${td} text-right tabular-nums`}>{qty(totals.quantity)}</td>
                                        <td className={`${td} text-right tabular-nums`}>{money(totals.grandTotal)}</td>
                                        <td className={`${td} text-right tabular-nums text-emerald-700`}>{money(totals.paid)}</td>
                                        <td className={`${td} text-right tabular-nums text-rose-600`}>{money(totals.due)}</td>
                                        <td className={td} />
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    </div>
                )}
                {pagination?.total > 0 && (
                    <ServerPagination page={page} pageSize={pageSize} total={pagination.total} label="purchases" onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }} className="border-t border-gray-100 px-5 py-3" hideSize />
                )}
            </Card>

            {/* Payment histories */}
            <Card title="Payment History" subtitle={`Supplier payments · ${rangeLabel(range)} · total ${money(paymentTotal)}`}>
                {payments.length === 0 ? <EmptyState icon={Wallet} title="No payments in this period" /> : (
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className={th}>Date</th>
                                    <th className={th}>Payment No</th>
                                    <th className={th}>Supplier</th>
                                    <th className={th}>Against</th>
                                    <th className={th}>Method</th>
                                    <th className={th}>Added By</th>
                                    <th className={th}>Note</th>
                                    <th className={`${th} text-right`}>Amount</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {payments.map((p) => (
                                    <tr key={p.id} className="hover:bg-gray-50/70">
                                        <td className={`${td} whitespace-nowrap`}>{fmtDate(p.date)}</td>
                                        <td className={`${td} font-mono text-xs`}>{p.paymentNo}</td>
                                        <td className={`${td} font-medium`}><Link href={`/suppliers/${p.supplier.id}`} className="hover:text-secound">{p.supplier.name}</Link></td>
                                        <td className={`${td} font-mono text-xs`}>{p.purchase ? <button type="button" onClick={() => setDetailId(p.purchase.id)} className="text-secound hover:underline cursor-pointer">{p.purchase.purchaseNo}</button> : <span className="text-gray-400">General</span>}</td>
                                        <td className={td}>{p.method}{p.reference ? <span className="text-[11px] text-gray-400"> · {p.reference}</span> : ""}</td>
                                        <td className={`${td} text-xs text-gray-500`}>{p.createdBy || "—"}</td>
                                        <td className={`${td} text-xs text-gray-500 max-w-xs truncate`}>{p.note || "—"}</td>
                                        <td className={`${td} text-right tabular-nums font-semibold text-emerald-700`}>{money(p.amount)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            <PurchaseDetailModal
                purchaseId={detailId}
                onClose={closeDetail}
                onChanged={refreshAll}
                canManage={canManage}
                onPay={(p) => setPaying({ purchase: p })}
                onReturn={(p) => { setDetailId(null); setReturning(p); }}
            />
            <PurchaseReturnModal purchase={returning} onClose={() => setReturning(null)} onSaved={refreshAll} />
            <SupplierPaymentModal
                open={Boolean(paying)}
                onClose={() => setPaying(null)}
                suppliers={suppliers}
                supplierId={paying?.purchase?.supplierId}
                purchase={paying?.purchase}
                onSaved={() => { refreshAll(); if (detailId) { const id = detailId; setDetailId(null); setTimeout(() => setDetailId(id), 0); } }}
            />
        </div>
    );
}

export default function PurchasesPage() {
    return (
        <ProtectedRoute requiredPermission={["purchase.view", "manage_stock.view"]}>
            <Suspense fallback={<LoadingBlock />}>
                <PurchasesInner />
            </Suspense>
        </ProtectedRoute>
    );
}
