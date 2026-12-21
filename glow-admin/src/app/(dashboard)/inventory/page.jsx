"use client";

import { useMemo, useState } from "react";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import Link from "next/link";
import toast from "react-hot-toast";
import {
    Boxes, CheckCircle2, AlertTriangle, XCircle, MinusCircle, ArrowDownRight, ArrowUpRight, RotateCcw,
    Undo2, SlidersHorizontal, TrendingUp, Wallet, Tag, ShoppingBag, ShieldCheck, ShieldAlert,
    BookOpenText, PackagePlus, Search, Loader2, Truck,
} from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import ComboStockCard from "@/components/inventory/ComboStockCard";
import { apiClient } from "@/lib/apiClient";
import { useInventoryDashboard, useLedgerHealth, money, qty, rangeLabel } from "@/lib/inventory";
import {
    InventoryNavTabs, PageHeader, StatCard, Card, DateRangePicker, initialRange, LoadingBlock, EmptyState,
    UnitThumb, StockStatusPill, btn, input, th, td,
} from "@/components/inventory/InventoryUI";

// Colour-blind-safe pair (validated): teal = in, orange = out
const IN_COLOR = "#0d9488";
const OUT_COLOR = "#ea580c";

const STATUS_CARDS = [
    { key: "all", title: "Total Products", icon: Boxes, tone: "blue", hint: "Stock-holding items" },
    { key: "healthy", title: "Healthy Stock", icon: CheckCircle2, tone: "green", hint: "Above alert quantity" },
    { key: "low", title: "Low Stock", icon: AlertTriangle, tone: "amber", hint: "At or below alert quantity" },
    { key: "out", title: "Out of Stock", icon: XCircle, tone: "red", hint: "Zero on hand" },
    { key: "negative", title: "Negative Stock", icon: MinusCircle, tone: "violet", hint: "Sold more than recorded" },
];

export default function InventoryDashboardPage() {
    const [groupBy, setGroupBy] = useState("product");
    const [range, setRange] = useState(initialRange("last_7"));
    const [statusFilter, setStatusFilter] = useState("attention");
    const [search, setSearch] = useState("");
    const [reconciling, setReconciling] = useState(false);

    const { data, isLoading, mutate } = useInventoryDashboard({ groupBy, start: range.start, end: range.end });
    const { health, mutate: mutateHealth } = useLedgerHealth();

    const list = useMemo(() => {
        if (!data) return [];
        const term = search.trim().toLowerCase();
        return data.rows
            .filter((r) => (statusFilter === "attention" ? r.status !== "healthy" : statusFilter === "all" ? true : r.status === statusFilter))
            .filter((r) => !term || [r.productName, r.variantLabel, r.sku].some((x) => x?.toLowerCase().includes(term)))
            .sort((a, b) => a.quantity - b.quantity);
    }, [data, statusFilter, search]);

    const reconcile = async () => {
        setReconciling(true);
        try {
            const res = await apiClient("/api/inventory/ledger-reconcile", { method: "POST" });
            toast.success(res.message);
            mutateHealth();
            mutate();
        } catch (e) {
            toast.error(e.message);
        } finally {
            setReconciling(false);
        }
    };

    const mv = data?.movements;
    const val = data?.value;
    const listTitle = statusFilter === "attention" ? "Products Needing Attention" : `${STATUS_CARDS.find((c) => c.key === statusFilter)?.title || ""} — List`;

    const tablePg = usePagination(list);
    return (
        <ProtectedRoute requiredPermission={["inventory.view", "manage_stock.view"]}>
            <div className="pb-12 text-gray-800">
                <InventoryNavTabs />
                <PageHeader icon={Boxes} title="Inventory Dashboard" subtitle="Stock health, stock value and every movement across your store">
                    <Link href="/stock-adjustment" className={btn.ghost}><SlidersHorizontal size={15} /> Stock Adjustment</Link>
                    <Link href="/purchases/create" className={btn.primary}><PackagePlus size={15} /> New Purchase</Link>
                </PageHeader>

                {/* Ledger integrity */}
                {health && (
                    <div className={`mb-6 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg border text-sm ${health.inSync && health.triggerActive ? "bg-emerald-50/60 border-emerald-200 text-emerald-800" : "bg-amber-50 border-amber-200 text-amber-800"}`}>
                        <div className="flex items-center gap-2">
                            {health.inSync && health.triggerActive ? <ShieldCheck size={18} /> : <ShieldAlert size={18} />}
                            {health.inSync && health.triggerActive ? (
                                <span><strong>Stock ledger is in sync.</strong> Every stock change is recorded automatically and adds up exactly to live stock.</span>
                            ) : !health.triggerActive ? (
                                <span><strong>Stock tracking is starting up.</strong> Restart the server once to switch on automatic stock recording.</span>
                            ) : (
                                <span><strong>{health.driftCount} stock line(s) differ from the ledger.</strong> Reconcile to record the difference.</span>
                            )}
                        </div>
                        {!health.inSync && health.triggerActive && (
                            <button type="button" onClick={reconcile} disabled={reconciling} className={btn.primary}>
                                {reconciling ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} Reconcile now
                            </button>
                        )}
                    </div>
                )}

                {isLoading || !data ? (
                    <Card><LoadingBlock text="Calculating stock health…" /></Card>
                ) : (
                    <div className="space-y-8">
                        {/* Stock health */}
                        <section>
                            <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
                                <div>
                                    <h2 className="text-lg font-bold font-philosopher text-gray-900">Stock Health Overview</h2>
                                    <p className="text-xs text-gray-500">Click a card to list those products</p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-xs text-gray-500 font-medium">Group by</span>
                                    <select value={groupBy} onChange={(e) => setGroupBy(e.target.value)} className={`${input} w-auto py-1.5 cursor-pointer`}>
                                        <option value="product">Product</option>
                                        <option value="variant">Variant</option>
                                    </select>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-5 gap-4">
                                {STATUS_CARDS.map((c) => (
                                    <StatCard
                                        key={c.key}
                                        title={c.title}
                                        value={qty(c.key === "all" ? data.health.total : data.health[c.key])}
                                        hint={c.hint}
                                        icon={c.icon}
                                        tone={c.tone}
                                        active={statusFilter === c.key}
                                        onClick={() => setStatusFilter((s) => (s === c.key ? "attention" : c.key))}
                                    />
                                ))}
                            </div>
                        </section>

                        {/* Stock value */}
                        <section>
                            <div className="mb-3">
                                <h2 className="text-lg font-bold font-philosopher text-gray-900">Stock Value</h2>
                                <p className="text-xs text-gray-500">Units on hand × cost price (negative stock is not counted as an asset)</p>
                            </div>
                            <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-5 gap-4">
                                <StatCard title="Stock Value (Cost)" value={money(val.stockValue)} hint="What your stock cost you" icon={Wallet} tone="brand" />
                                <StatCard title="Retail Value" value={money(val.retailValue)} hint="At current selling price" icon={Tag} tone="blue" />
                                <StatCard title="Potential Profit" value={money(val.potentialProfit)} hint="Retail value − cost" icon={TrendingUp} tone="green" />
                                <StatCard title="Units on Hand" value={qty(val.unitsOnHand)} hint="Total sellable units" icon={Boxes} tone="slate" />
                                <StatCard title="Supplier Payable" value={money(data.purchases.supplierPayable)} hint="Owed to suppliers today" icon={Truck} tone="red" footer={<Link href="/suppliers" className="text-secound font-semibold hover:underline">View suppliers →</Link>} />
                            </div>
                        </section>

                        {/* Combos: stock comes from the single products inside them */}
                        <ComboStockCard />

                        {/* Movement summary */}
                        <section>
                            <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
                                <div>
                                    <h2 className="text-lg font-bold font-philosopher text-gray-900">Stock Movement Summary</h2>
                                    <p className="text-xs text-gray-500">From the stock ledger · {rangeLabel(range)}</p>
                                </div>
                                <DateRangePicker value={range} onChange={setRange} className="w-full sm:w-64" />
                            </div>
                            <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-4">
                                <StatCard title="Units Sold" value={qty(-mv.sold)} hint="Left stock with orders" icon={ArrowDownRight} tone="red" />
                                <StatCard title="Orders Restored" value={qty(mv.restored, { sign: true })} hint="Cancelled / returned orders" icon={RotateCcw} tone="blue" />
                                <StatCard title="Units Purchased" value={qty(mv.purchased, { sign: true })} hint={`${data.purchases.count} purchase(s) · ${money(data.purchases.amount)}`} icon={ArrowUpRight} tone="green" />
                                <StatCard title="Returned to Supplier" value={qty(-mv.purchaseReturned)} hint="Purchase returns" icon={Undo2} tone="amber" />
                                <StatCard title="Adjustments & Edits" value={qty(mv.adjustments + mv.manualEdits, { sign: true })} hint={`Adjust ${qty(mv.adjustments, { sign: true })} · edits ${qty(mv.manualEdits, { sign: true })}`} icon={SlidersHorizontal} tone="violet" />
                                <StatCard title="Net Change" value={qty(mv.netChange, { sign: true })} hint={`${qty(mv.count)} total movements`} icon={TrendingUp} tone={mv.netChange < 0 ? "red" : "green"} />
                            </div>

                            <Card className="mt-4" title="Daily Stock In / Out" subtitle="Units added to and taken out of stock each day" actions={<Link href="/stock-ledger" className={btn.ghost}><BookOpenText size={14} /> Open ledger</Link>}>
                                {data.trend.length === 0 ? (
                                    <EmptyState title="No stock movement in this period" text="Sales, purchases and adjustments will show up here." />
                                ) : (
                                    <div className="h-72 px-2 py-4">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <BarChart data={data.trend} barGap={2} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef0f3" />
                                                <XAxis dataKey="day" tickFormatter={(d) => d.slice(8, 10) + "/" + d.slice(5, 7)} tick={{ fontSize: 11, fill: "#6b7280" }} axisLine={false} tickLine={false} />
                                                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#6b7280" }} axisLine={false} tickLine={false} width={40} />
                                                <Tooltip cursor={{ fill: "rgba(148,163,184,0.12)" }} contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e5e7eb" }} labelFormatter={(d) => d.split("-").reverse().join("-")} formatter={(v, n) => [`${qty(v)} units`, n]} />
                                                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                                                <Bar dataKey="in" name="Stock In" fill={IN_COLOR} radius={[4, 4, 0, 0]} maxBarSize={22} />
                                                <Bar dataKey="out" name="Stock Out" fill={OUT_COLOR} radius={[4, 4, 0, 0]} maxBarSize={22} />
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>
                                )}
                            </Card>
                        </section>

                        {/* Attention list */}
                        <section>
                            <Card
                                title={listTitle}
                                subtitle={`${list.length} ${groupBy === "variant" ? "stock line(s)" : "product(s)"} · lowest stock first`}
                                actions={
                                    <div className="relative">
                                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or SKU" className={`${input} pl-8 py-1.5 w-56`} />
                                    </div>
                                }
                            >
                                {list.length === 0 ? (
                                    <EmptyState icon={CheckCircle2} title={statusFilter === "attention" ? "All stock is healthy" : "No products in this list"} text="Nothing needs restocking right now." />
                                ) : (
                                    <div className="overflow-x-auto">
                                        <Pagination placement="top" currentPage={tablePg.currentPage} totalPages={tablePg.totalPages} onPageChange={tablePg.setCurrentPage} totalRecords={tablePg.totalRecords} indexOfFirstRecord={tablePg.indexOfFirstRecord} indexOfLastRecord={tablePg.indexOfLastRecord} pageSize={tablePg.pageSize} onPageSizeChange={tablePg.setPageSize} label="products" className="border-b border-gray-100 sticky left-0" />
                                        <table className="w-full">
                                            <thead className="bg-gray-50 border-b border-gray-100">
                                                <tr>
                                                    <th className={th}>Product</th>
                                                    <th className={`${th} text-right`}>Current Stock</th>
                                                    <th className={`${th} text-right`}>Alert Qty</th>
                                                    <th className={`${th} text-right`}>Cost Price</th>
                                                    <th className={th}>Status</th>
                                                    <th className={`${th} text-right`}>Action</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-gray-100">
                                                {tablePg.currentRecords.map((r) => (
                                                    <tr key={`${r.productId}-${r.productVariantId || 0}`} className="hover:bg-gray-50/70">
                                                        <td className={td}>
                                                            <div className="flex items-center gap-3">
                                                                <UnitThumb src={r.image} />
                                                                <div className="min-w-0">
                                                                    <p className="font-medium text-gray-900 truncate max-w-md">{r.productName}</p>
                                                                    <p className="text-[11px] text-gray-500">
                                                                        {r.variantLabel && <span className="text-violet-600 font-medium mr-1.5">{r.variantLabel}</span>}
                                                                        {r.variants ? <span className="mr-1.5">{r.variants} variants</span> : null}
                                                                        {r.sku && <span className="font-mono">{r.sku}</span>}
                                                                    </p>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td className={`${td} text-right font-bold tabular-nums ${r.quantity < 0 ? "text-violet-700" : r.quantity === 0 ? "text-rose-600" : "text-gray-900"}`}>{qty(r.quantity)}</td>
                                                        <td className={`${td} text-right tabular-nums text-gray-500`}>{qty(r.alertQty)}</td>
                                                        <td className={`${td} text-right tabular-nums`}>{money(r.costPrice)}</td>
                                                        <td className={td}><StockStatusPill quantity={r.quantity} alertQty={r.alertQty} /></td>
                                                        <td className={`${td} text-right`}>
                                                            <div className="inline-flex gap-1.5">
                                                                <Link href={`/stock-ledger?productId=${r.productId}${r.productVariantId ? `&variantId=${r.productVariantId}` : ""}`} className="px-2.5 py-1.5 text-xs border border-gray-200 rounded hover:bg-gray-50 text-gray-700 inline-flex items-center gap-1"><BookOpenText size={13} /> Ledger</Link>
                                                                <Link href="/purchases/create" className="px-2.5 py-1.5 text-xs rounded bg-secound/10 text-secound hover:bg-secound hover:text-white inline-flex items-center gap-1 transition-colors"><ShoppingBag size={13} /> Restock</Link>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                        <Pagination
                                            currentPage={tablePg.currentPage}
                                            totalPages={tablePg.totalPages}
                                            onPageChange={tablePg.setCurrentPage}
                                            totalRecords={tablePg.totalRecords}
                                            indexOfFirstRecord={tablePg.indexOfFirstRecord}
                                            indexOfLastRecord={tablePg.indexOfLastRecord}
                                            pageSize={tablePg.pageSize}
                                            onPageSizeChange={tablePg.setPageSize}
                                            label="products"
                                            className="border-t border-gray-100 px-4 py-3"
                                            hideSize
                                        />
                                    </div>
                                )}
                            </Card>
                        </section>
                    </div>
                )}
            </div>
        </ProtectedRoute>
    );
}
