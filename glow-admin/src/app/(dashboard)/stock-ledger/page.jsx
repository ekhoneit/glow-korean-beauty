"use client";

import { Suspense, useMemo, useState } from "react";
import { fetchAllPages } from "@/lib/fetchAllPages";
import { ServerPagination, DEFAULT_PAGE_SIZE } from "@/components/shared/pagination";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BookOpenText, ArrowDownRight, ArrowUpRight, Scale, Layers, ChevronLeft, ChevronRight, ShieldCheck, ShieldAlert } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import ExportButtons from "@/components/accounting/ExportButtons";
import { useLedger, MOVE_TYPES, qty, fmtDateTime, rangeLabel } from "@/lib/inventory";
import {
    InventoryNavTabs, PageHeader, StatCard, Card, DateRangePicker, initialRange, LoadingBlock, EmptyState,
    ProductUnitPicker, UnitThumb, Pill, input, label, th, td,
} from "@/components/inventory/InventoryUI";

const TYPE_OPTIONS = [["all", "All transactions"], ...Object.entries(MOVE_TYPES).map(([k, v]) => [k, v.label])];

const refLink = (m) => {
    if (m.refType === "purchase") return `/purchases?open=${m.refId}`;
    if (m.refType === "purchase_return") return "/purchase-returns";
    if (m.refType === "adjustment") return "/stock-adjustment";
    if (m.refType === "employee_sale") return "/employee-sales";
    return null;
};

function TypePill({ type }) {
    const t = MOVE_TYPES[type] || { label: type, cls: "bg-gray-100 text-gray-600" };
    return <Pill className={t.cls}>{t.label}</Pill>;
}

function Reference({ m }) {
    const href = refLink(m);
    const text = m.refLabel || (m.orderNumber ? `Order #${m.orderNumber}` : "—");
    return (
        <div className="min-w-0">
            {href ? <Link href={href} className="text-secound hover:underline font-medium">{text}</Link> : <span className="text-gray-800">{text}</span>}
            {m.orderStatus && <span className="ml-2 text-[11px] text-gray-500">· now {m.orderStatus}</span>}
            {m.note && <p className="text-[11px] text-gray-400 truncate">{m.note}</p>}
        </div>
    );
}

function LedgerInner() {
    const sp = useSearchParams();
    const [unit, setUnit] = useState(() => {
        const productId = parseInt(sp.get("productId") || "", 10);
        if (!productId) return null;
        const v = parseInt(sp.get("variantId") || "", 10);
        return { productId, productVariantId: v || null, fromUrl: true };
    });
    const [combine, setCombine] = useState(false);
    const [range, setRange] = useState(initialRange(sp.get("productId") ? "all" : "last_30"));
    const [type, setType] = useState("all");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

    const params = {
        productId: unit?.productId,
        variantId: unit && !combine ? unit.productVariantId : undefined,
        start: range.start,
        end: range.end,
        type,
        page: unit ? undefined : page,
        limit: unit ? undefined : pageSize,
    };
    const { data, isLoading, error, mutate } = useLedger(params);
    const isProduct = data?.mode === "product";
    const hasVarCol = isProduct && (combine || data.product.productType === "variant") && !data.product.variantLabel;

    const selected = useMemo(() => {
        if (!unit) return null;
        if (!unit.fromUrl) return combine ? { ...unit, variantLabel: unit.productVariantId ? "All variants" : null } : unit;
        if (!isProduct) return { productName: "Loading…", ...unit };
        return { productName: data.product.productName, variantLabel: combine ? "All variants" : data.product.variantLabel, sku: data.product.sku, image: data.product.image };
    }, [unit, combine, data, isProduct]);

    const toExportRows = (movements) => movements.map((m, i) => ({
            SL: i + 1, Date: fmtDateTime(m.createdAt), Product: `${m.productName}${m.variantLabel ? ` — ${m.variantLabel}` : ""}`,
            Transaction: MOVE_TYPES[m.type]?.label || m.type, Reference: m.refLabel || "", By: m.createdBy || "",
            In: m.quantity > 0 ? m.quantity : "", Out: m.quantity < 0 ? -m.quantity : "", Balance: isProduct ? m.balance : m.balanceAfter,
        }));
    const exportRows = data ? toExportRows(data.movements) : [];
    // the movements journal is paged: the download fetches every page for the chosen filters
    const getAllRows = isProduct
        ? undefined
        : async () => toExportRows(await fetchAllPages("/api/inventory/ledger", { start: range.start, end: range.end, type }, (j) => ({ items: j?.data?.movements, pages: j?.data?.pagination?.pages })));

    const setRangeAndReset = (r) => { setRange(r); setPage(1); };

    return (
        <div className="pb-12 text-gray-800">
            <InventoryNavTabs />
            <PageHeader icon={BookOpenText} title="Stock Ledger" subtitle="Every in / out movement of a product with a running balance">
                {data && <ExportButtons data={exportRows} getData={getAllRows} fileName={isProduct ? `stock-ledger-${data.product.productName}` : "stock-movements"} sheetName="Ledger" showPrint />}
            </PageHeader>

            <Card className="mb-6" bodyClass="p-5">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-5">
                        <label className={label}>Product</label>
                        <ProductUnitPicker
                            selected={selected}
                            onSelect={(u) => { setUnit(u); setCombine(false); setPage(1); }}
                            onClear={() => { setUnit(null); setCombine(false); setPage(1); }}
                            placeholder="All products — search to see one product's ledger"
                        />
                        {unit?.productVariantId && (
                            <label className="mt-2 inline-flex items-center gap-2 text-xs text-gray-600 cursor-pointer">
                                <input type="checkbox" checked={combine} onChange={(e) => setCombine(e.target.checked)} className="accent-[var(--secound)]" />
                                Combine all variants of this product
                            </label>
                        )}
                    </div>
                    <div className="lg:col-span-4">
                        <label className={label}>Date Range</label>
                        <DateRangePicker value={range} onChange={setRangeAndReset} />
                    </div>
                    <div className="lg:col-span-3">
                        <label className={label}>Transaction</label>
                        <select value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} className={`${input} cursor-pointer`}>
                            {TYPE_OPTIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                    </div>
                </div>
            </Card>

            {error && !data ? (
                <Card>
                    <EmptyState
                        icon={ShieldAlert}
                        title="Could not load the ledger"
                        text={error?.message || "The server did not answer. Try again in a moment."}
                        action={<button type="button" onClick={() => mutate()} className="px-4 py-2 rounded-md bg-secound text-white text-xs font-semibold hover:bg-secound-hover cursor-pointer">Try again</button>}
                    />
                </Card>
            ) : isLoading || !data ? (
                <Card><LoadingBlock text="Loading ledger…" /></Card>
            ) : isProduct ? (
                <>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                        <StatCard title="Opening Balance" value={qty(data.opening)} hint={range.start ? `Before ${rangeLabel({ start: range.start, end: range.start })}` : "Start of records"} icon={Layers} tone="slate" />
                        <StatCard title="Total In" value={qty(data.totalIn, { sign: true })} hint="Purchases, restores, additions" icon={ArrowUpRight} tone="green" />
                        <StatCard title="Total Out" value={qty(-data.totalOut)} hint="Sales, returns, subtractions" icon={ArrowDownRight} tone="red" />
                        <StatCard
                            title="Closing Balance" value={qty(data.closing)} icon={Scale} tone="blue"
                            hint={range.end && range.end < new Date().toISOString().slice(0, 10) ? `Live stock now: ${qty(data.currentStock)}` : `Live stock: ${qty(data.currentStock)}`}
                            footer={
                                <span className={`inline-flex items-center gap-1 ${data.inSync ? "text-emerald-700" : "text-amber-700"}`}>
                                    {data.inSync ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
                                    {data.inSync ? "Ledger matches live stock" : "Ledger differs — reconcile from the dashboard"}
                                </span>
                            }
                        />
                    </div>

                    <Card
                        title={<span className="flex items-center gap-2"><UnitThumb src={data.product.image} size={28} />{data.product.productName}{(combine ? "All variants" : data.product.variantLabel) && <span className="text-violet-600 text-sm font-sans font-semibold">· {combine ? "All variants" : data.product.variantLabel}</span>}</span>}
                        subtitle={`Movement history · ${rangeLabel(range)}`}
                    >
                        <div className="overflow-x-auto">
                            <table className="w-full">
                                <thead className="bg-gray-50 border-b border-gray-100">
                                    <tr>
                                        <th className={th}>SL</th>
                                        <th className={th}>Date & Time</th>
                                        <th className={th}>Transaction</th>
                                        <th className={th}>Reference</th>
                                        {hasVarCol && <th className={th}>Variant</th>}
                                        <th className={th}>By</th>
                                        <th className={`${th} text-right`}>In</th>
                                        <th className={`${th} text-right`}>Out</th>
                                        <th className={`${th} text-right`}>Balance</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    <tr className="bg-slate-50/70">
                                        <td className={td} />
                                        <td className={`${td} font-semibold text-gray-900`} colSpan={hasVarCol ? 5 : 4}>Opening Balance</td>
                                        <td className={`${td} text-right font-bold tabular-nums`} colSpan={3}>{qty(data.opening)}</td>
                                    </tr>
                                    {data.movements.length === 0 && (
                                        <tr><td colSpan={9}><EmptyState title="No movement in this period" text="Pick a wider date range to see older entries." /></td></tr>
                                    )}
                                    {data.movements.map((m, i) => (
                                        <tr key={m.id} className="hover:bg-gray-50/70">
                                            <td className={`${td} text-gray-400`}>{i + 1}</td>
                                            <td className={`${td} whitespace-nowrap`}>{fmtDateTime(m.createdAt)}</td>
                                            <td className={td}><TypePill type={m.type} /></td>
                                            <td className={td}><Reference m={m} /></td>
                                            {hasVarCol && <td className={`${td} text-violet-600 text-xs font-medium`}>{m.variantLabel || "—"}</td>}
                                            <td className={`${td} text-xs text-gray-500`}>{m.createdBy || "—"}</td>
                                            <td className={`${td} text-right font-semibold tabular-nums text-teal-700`}>{m.quantity > 0 ? `+${qty(m.quantity)}` : ""}</td>
                                            <td className={`${td} text-right font-semibold tabular-nums text-orange-700`}>{m.quantity < 0 ? `-${qty(-m.quantity)}` : ""}</td>
                                            <td className={`${td} text-right font-bold tabular-nums ${m.balance < 0 ? "text-violet-700" : "text-gray-900"}`}>{qty(m.balance)}</td>
                                        </tr>
                                    ))}
                                    <tr className="bg-slate-50/70 border-t-2 border-gray-200">
                                        <td className={td} />
                                        <td className={`${td} font-semibold text-gray-900`} colSpan={hasVarCol ? 5 : 4}>Closing Balance</td>
                                        <td className={`${td} text-right font-bold tabular-nums text-teal-700`}>+{qty(data.totalIn)}</td>
                                        <td className={`${td} text-right font-bold tabular-nums text-orange-700`}>-{qty(data.totalOut)}</td>
                                        <td className={`${td} text-right font-bold tabular-nums text-gray-900`}>{qty(data.closing)}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </Card>
                </>
            ) : (
                <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                        <StatCard title="Movements" value={qty(data.pagination.total)} hint={rangeLabel(range)} icon={BookOpenText} tone="slate" />
                        <StatCard title="Units In" value={qty(data.totals.in, { sign: true })} hint="All products" icon={ArrowUpRight} tone="green" />
                        <StatCard title="Units Out" value={qty(-data.totals.out)} hint="All products" icon={ArrowDownRight} tone="red" />
                    </div>
                    <Card title="All Stock Movements" subtitle="Newest first · pick a product above for its running balance">
                        {data.movements.length === 0 ? (
                            <EmptyState title="No stock movement in this period" />
                        ) : (
                            <div className="overflow-x-auto">
                                <ServerPagination placement="top" page={page} pageSize={pageSize} total={data.pagination.total} label="movements" onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }} className="border-b border-gray-100 sticky left-0" />
                                <table className="w-full">
                                    <thead className="bg-gray-50 border-b border-gray-100">
                                        <tr>
                                            <th className={th}>Date & Time</th>
                                            <th className={th}>Product</th>
                                            <th className={th}>Transaction</th>
                                            <th className={th}>Reference</th>
                                            <th className={th}>By</th>
                                            <th className={`${th} text-right`}>Qty</th>
                                            <th className={`${th} text-right`}>Stock After</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {data.movements.map((m) => (
                                            <tr key={m.id} className="hover:bg-gray-50/70">
                                                <td className={`${td} whitespace-nowrap text-xs`}>{fmtDateTime(m.createdAt)}</td>
                                                <td className={td}>
                                                    <button type="button" onClick={() => setUnit({ productId: m.productId, productVariantId: m.productVariantId, productName: m.productName, variantLabel: m.variantLabel, sku: m.sku })} className="text-left hover:text-secound cursor-pointer">
                                                        <p className="font-medium text-gray-900 truncate max-w-xs">{m.productName}</p>
                                                        {m.variantLabel && <p className="text-[11px] text-violet-600 font-medium">{m.variantLabel}</p>}
                                                    </button>
                                                </td>
                                                <td className={td}><TypePill type={m.type} /></td>
                                                <td className={td}><Reference m={m} /></td>
                                                <td className={`${td} text-xs text-gray-500`}>{m.createdBy || "—"}</td>
                                                <td className={`${td} text-right font-semibold tabular-nums ${m.quantity > 0 ? "text-teal-700" : "text-orange-700"}`}>{qty(m.quantity, { sign: true })}</td>
                                                <td className={`${td} text-right font-bold tabular-nums`}>{qty(m.balanceAfter)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                        {data.pagination?.total > 0 && (
                            <ServerPagination page={page} pageSize={pageSize} total={data.pagination.total} label="movements" onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }} className="border-t border-gray-100 px-5 py-3" hideSize />
                        )}
                    </Card>
                </>
            )}
        </div>
    );
}

export default function StockLedgerPage() {
    return (
        <ProtectedRoute requiredPermission={["inventory.view", "manage_stock.view"]}>
            <Suspense fallback={<LoadingBlock />}>
                <LedgerInner />
            </Suspense>
        </ProtectedRoute>
    );
}
