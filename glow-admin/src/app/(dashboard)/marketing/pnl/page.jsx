"use client";

// Ads P&L: spend of the campaigns linked to each product (plus manual entries) against the store's own orders,
// cost, courier results and each product's real return ratio.
import { useMemo, useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import {
    ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
    PieChart, Pie, Cell, BarChart, Bar, ReferenceLine,
} from "recharts";
import { TrendingUp, TrendingDown, Megaphone, Users, ShoppingBag, Percent, Info, Plus, Package, FileSpreadsheet, Loader2, RefreshCw, Truck, Undo2, PackageCheck, ArrowUpRight, ArrowDownRight, AlertTriangle, Clock, Gauge, Filter, Sparkles, ChevronRight } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { fetcher } from "@/utils/authHeader";
import { query, rangeLabel } from "@/lib/inventory";
import toast from "react-hot-toast";
import { downloadAdsPnlExcel } from "@/lib/adsPnlExcel";
import { useStoreSetting } from "@/hooks/useStoreSetting";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import { PageHeader, Card, DateRangePicker, initialRange, LoadingBlock, EmptyState, btn, input, label } from "@/components/inventory/InventoryUI";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

// fixed colours per measure (never by rank)
const C = {
    sales: "#2563eb",
    ad: "#f97316",
    profit: "#059669",
    loss: "#e11d48",
    cost: "#8b5cf6",
    muted: "#cbd5e1",
    grid: "#eef2f7",
    axis: "#94a3b8",
};
const PLATFORM_COLORS = { Facebook: "#2563eb", Instagram: "#db2777", TikTok: "#0f172a", Google: "#f59e0b", YouTube: "#dc2626", Other: "#94a3b8" };

const tk = (n) => `৳${Math.round(Number(n || 0)).toLocaleString("en-US")}`;
const tkShort = (n) => {
    const v = Number(n || 0);
    const a = Math.abs(v);
    if (a >= 100000) return `${v < 0 ? "-" : ""}৳${(a / 100000).toFixed(a >= 1000000 ? 0 : 1)}L`;
    if (a >= 1000) return `${v < 0 ? "-" : ""}৳${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k`;
    return `${v < 0 ? "-" : ""}৳${Math.round(a)}`;
};
const usd = (n) => (n === null || n === undefined ? "—" : `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const fmt2 = (n) => (n === null || n === undefined ? "—" : Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const dayLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
const signCls = (n) => (Number(n) < 0 ? "text-rose-600" : Number(n) > 0 ? "text-emerald-600" : "text-gray-700");
const hourLabel = (h) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;
// what happened to every fresh lead (confirmed ones split by courier result)
const LEAD_STATUS = [
    { key: "delivered", name: "Delivered", fill: "#059669" },
    { key: "open", name: "Confirmed, not finished", fill: "#2563eb" },
    { key: "returned", name: "Returned", fill: "#e11d48" },
    { key: "lost", name: "Lost / missing", fill: "#7c2d12" },
    { key: "pending", name: "Pending", fill: "#f59e0b" },
    { key: "cancelled", name: "Cancelled", fill: "#94a3b8" },
    { key: "fake", name: "Fake", fill: "#475569" },
];

/** change vs the previous period; invert = a rise is bad (costs) */
function Delta({ cur, prev, invert = false, show = true }) {
    if (!show || prev === null || prev === undefined || cur === null || cur === undefined) return null;
    const c = Number(cur);
    const p = Number(prev);
    if (!p) return c ? <span className="text-[11px] font-semibold text-gray-400">new</span> : null;
    const pct = ((c - p) / Math.abs(p)) * 100;
    if (Math.abs(pct) < 0.05) return <span className="text-[11px] font-semibold text-gray-400">no change</span>;
    const good = invert ? pct < 0 : pct > 0;
    const Icon = pct > 0 ? ArrowUpRight : ArrowDownRight;
    return (
        <span className={`inline-flex items-center gap-0.5 text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${good ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
            <Icon size={12} />{Math.abs(pct) >= 1000 ? ">999" : Math.abs(pct).toFixed(pct > -10 && pct < 10 ? 1 : 0)}%
        </span>
    );
}

/** what to do with a product: compare its ad cost per confirmed order to what one order can carry */
function signalOf(r) {
    if (!r.confirmed) return { label: "No orders", cls: "bg-gray-100 text-gray-500", tip: "Ad money spent but no confirmed order yet" };
    if (!(r.breakEvenCpaUsd > 0)) return { label: "Loss", cls: "bg-rose-50 text-rose-700", tip: "Product cost is above the selling price: every order loses money" };
    const ratio = (r.perConfirmUsd || 0) / r.breakEvenCpaUsd;
    if (ratio <= 0.6) return { label: "Scale", cls: "bg-emerald-50 text-emerald-700", tip: `Ad cost per order is ${Math.round(ratio * 100)}% of break-even: room to spend more` };
    if (ratio <= 1) return { label: "Watch", cls: "bg-amber-50 text-amber-700", tip: `Ad cost per order is ${Math.round(ratio * 100)}% of break-even: thin margin` };
    return { label: "Cut", cls: "bg-rose-50 text-rose-700", tip: `Ad cost per order is ${Math.round(ratio * 100)}% of break-even: losing money on ads` };
}

function Kpi({ title, value, sub, icon: Icon, accent, delta, children }) {
    return (
        <div className="relative overflow-hidden bg-white rounded-xl border border-gray-200 p-5 shadow-sm">
            <div className="absolute inset-x-0 top-0 h-1" style={{ background: accent }} />
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{title}</p>
                    <div className="mt-2 flex items-center gap-2 flex-wrap">
                        <span className="text-2xl font-bold tabular-nums text-gray-900 truncate">{value}</span>
                        {delta}
                    </div>
                    {sub && <p className="mt-1 text-xs text-gray-500 truncate">{sub}</p>}
                </div>
                {Icon && (
                    <span className="p-2.5 rounded-lg shrink-0" style={{ background: `${accent}14`, color: accent }}>
                        <Icon size={18} />
                    </span>
                )}
            </div>
            {children}
        </div>
    );
}

function ChartTip({ active, payload, label: l, money = true }) {
    if (!active || !payload?.length) return null;
    return (
        <div className="bg-white/95 backdrop-blur border border-gray-200 rounded-lg shadow-lg px-3 py-2 text-xs">
            {l && <p className="font-semibold text-gray-900 mb-1">{l}</p>}
            {payload.map((p) => (
                <p key={p.dataKey || p.name} className="flex items-center justify-between gap-4 text-gray-600">
                    <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full" style={{ background: p.color || p.payload?.fill }} />
                        {p.name}
                    </span>
                    <span className="font-semibold text-gray-900 tabular-nums">{money ? tk(p.value) : p.value}</span>
                </p>
            ))}
        </div>
    );
}

export default function AdsPnlPage() {
    const { hasPermission } = usePermission();
    const { settings: storeSettings } = useStoreSetting();
    const [range, setRange] = useState(initialRange("yesterday"));
    const [productId, setProductId] = useState("");

    const key = `${API_URL}/api/marketing/pnl${query({ start: range.start, end: range.end, productId })}`;
    const { data, isLoading, mutate } = useSWR(key, fetcher, { revalidateOnFocus: false, keepPreviousData: true });
    const [refreshing, setRefreshing] = useState(false);
    const refresh = async () => {
        setRefreshing(true);
        try {
            const r = await fetcher(`${API_URL}/api/marketing/pnl${query({ start: range.start, end: range.end, productId, refresh: 1 })}`);
            await mutate(r, { revalidate: false });
            toast.success("Read again from the ad accounts");
        } catch (e) {
            toast.error(e.message || "Could not refresh");
        } finally {
            setRefreshing(false);
        }
    };
    const { data: productData } = useSWR(`${API_URL}/api/marketing/products`, fetcher, { revalidateOnFocus: false });
    const pnl = data?.data;
    const t = pnl?.totals || {};
    const products = pnl?.products || [];
    const series = useMemo(() => (pnl?.series || []).map((d) => ({ ...d, label: dayLabel(d.date) })), [pnl]);
    const pg = usePagination(products);

    const prev = pnl?.previous?.totals || {};
    const hasPrev = Boolean(prev.leads || prev.usd);
    const prevDays = pnl?.previous?.range?.days || 0;
    const leadPie = LEAD_STATUS.map((s) => ({ name: s.name, value: t[s.key] || 0, fill: s.fill })).filter((d) => d.value > 0);
    const hours = (pnl?.hours || []).map((h) => ({ ...h, label: hourLabel(h.hour) }));
    const busiest = [...(pnl?.hours || [])].sort((a, b) => b.leads - a.leads)[0];
    const bestDay = [...series].filter((d) => d.leads).sort((a, b) => b.expectedProfit - a.expectedProfit)[0];
    const byProfit = [...products].sort((a, b) => b.expectedProfit - a.expectedProfit);
    const confirmHref = (pid) => !hasPermission("marketing.agent_confirmations_view") ? null : `/marketing/pnl/confirmations${query({ productId: pid, start: range.start, end: range.end })}`;
    const platformPie = (pnl?.platforms || []).map((p) => ({ name: p.name, value: p.bdt, fill: PLATFORM_COLORS[p.name] || PLATFORM_COLORS.Other }));
    const bars = products.map((p) => ({ name: p.name.length > 26 ? `${p.name.slice(0, 25)}…` : p.name, full: p.name, profit: p.expectedProfit }));

    const [exporting, setExporting] = useState(false);
    const exportExcel = async () => {
        if (!pnl || !products.length) return toast.error("Nothing to export for this period");
        try {
            setExporting(true);
            await downloadAdsPnlExcel({ storeName: storeSettings?.siteTitle || "Glow Korean Beauty", pnl, rangeText: rangeLabel(range) });
            toast.success("Excel downloaded");
        } catch (e) {
            console.error(e);
            toast.error("Could not make the Excel file");
        } finally {
            setExporting(false);
        }
    };

    const profitUp = (t.expectedProfit || 0) >= 0;
    const syncErrors = pnl?.sync?.errors || [];
    const unlinked = pnl?.unlinked || [];
    const unlinkedUsd = unlinked.reduce((a, u) => a + u.usd, 0);

    return (
        <ProtectedRoute requiredPermission="marketing.pnl_view">
            <div className="pb-14 text-gray-800">
                <PageHeader icon={TrendingUp} title="Ads Profit & Loss" subtitle="What each taka spent on ads brought back: leads, confirmed, delivered and returned orders, and profit per product">
                    <button type="button" onClick={refresh} disabled={refreshing} className={btn.ghost} title="Read the newest spend from Meta / Google">
                        {refreshing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Refresh
                    </button>
                    {hasPermission("marketing.pnl_export") && (
                        <button type="button" onClick={exportExcel} disabled={exporting || !products.length} className={`${btn.outline} disabled:opacity-50`}>
                            {exporting ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />} Export Excel
                        </button>
                    )}
                    {hasPermission(["marketing.ad_spend_create", "marketing.ad_spend_manage"]) && (
                        <Link href="/marketing/ad-spend" className={btn.primary}><Plus size={14} /> Link campaigns</Link>
                    )}
                </PageHeader>

                {/* filters */}
                <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-6 grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                        <span className={label}>Period</span>
                        <DateRangePicker value={range} onChange={setRange} />
                    </div>
                    <div>
                        <label className={label}>Product</label>
                        <select value={productId} onChange={(e) => setProductId(e.target.value)} className={`${input} cursor-pointer`}>
                            <option value="">All advertised products</option>
                            {(productData?.data || []).map((p) => <option key={p.id} value={p.id}>{p.productName}</option>)}
                        </select>
                    </div>
                    <div className="rounded-lg bg-gray-50 border border-gray-100 px-3 py-2 text-[11px] text-gray-500 leading-relaxed self-end">
                        <b className="text-gray-700">Return ratio is automatic:</b> each product&apos;s returned ÷ finished parcels from the courier in the last {pnl?.returnWindow?.days || 90} days (ads and website orders).
                        {pnl?.storeReturnRatio != null && <> Whole store: <b className="text-gray-700">{pnl.storeReturnRatio}%</b>.</>}
                    </div>
                </div>

                {isLoading && !pnl ? (
                    <LoadingBlock text="Working out the P&L…" />
                ) : !products.length ? (
                    <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
                        <EmptyState icon={Megaphone} title="No ad spend in this period" text={`No linked campaign spent and no manual entry for ${rangeLabel(range)}. Link each product to its campaigns on the Ad Spend page.`} />
                    </div>
                ) : (
                    <>
                        {syncErrors.length > 0 && (
                            <div className="mb-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
                                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-500" />
                                <p>Could not read new spend from the ad account: {syncErrors.map((e) => e.message).join(" · ")}. Saved numbers are shown.</p>
                            </div>
                        )}
                        {unlinkedUsd > 0 && !productId && (
                            <div className="mb-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
                                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-500" />
                                <p>
                                    <b>{unlinked.length} campaign{unlinked.length === 1 ? "" : "s"} spent {usd(unlinkedUsd)} but {unlinked.length === 1 ? "is" : "are"} not linked to a product</b>, so {unlinked.length === 1 ? "it is" : "they are"} not counted here or in accounting.{" "}
                                    <Link href="/marketing/ad-spend" className="underline font-semibold">Link them</Link>
                                </p>
                            </div>
                        )}
                        {pnl.missingDays?.length > 0 && (
                            <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
                                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-500" />
                                <p>
                                    <b>No ad cost for {pnl.missingDays.length} day{pnl.missingDays.length === 1 ? "" : "s"}:</b>{" "}
                                    {pnl.missingDays.slice(0, 8).map(dayLabel).join(", ")}{pnl.missingDays.length > 8 ? ` and ${pnl.missingDays.length - 8} more` : ""}.
                                    <span className="text-amber-800/80"> Those days count as $0. If ads were running, check that the campaigns are linked to the product.</span>
                                </p>
                            </div>
                        )}

                        {/* KPIs */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-2">
                            <Kpi title="Ad spend" value={usd(t.usd)} delta={<Delta cur={t.usd} prev={prev.usd} invert show={hasPrev} />} sub={`${tk(t.adBdt)} · ${(pnl.platforms || []).map((x) => x.name).join(", ") || "—"}`} icon={Megaphone} accent={C.ad} />
                            <Kpi title="Fresh leads → confirmed" value={<span>{t.leads} <span className="text-gray-300">→</span> {t.confirmed}</span>} delta={<Delta cur={t.confirmed} prev={prev.confirmed} show={hasPrev} />} sub={`${t.confirmRate}% confirm rate`} icon={Users} accent={C.sales}>
                                <div className="mt-3 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, t.confirmRate || 0)}%`, background: C.sales }} />
                                </div>
                            </Kpi>
                            <Kpi title="Sales (confirmed)" value={tk(t.sales)} delta={<Delta cur={t.sales} prev={prev.sales} show={hasPrev} />} sub={t.roas !== null ? `${fmt2(t.roas)}x ROAS · delivered ${t.realRoas !== null ? `${fmt2(t.realRoas)}x` : "—"}` : "—"} icon={ShoppingBag} accent={C.cost} />
                            <Kpi
                                title="Expected profit"
                                value={<span className={signCls(t.expectedProfit)}>{tk(t.expectedProfit)}</span>}
                                delta={<Delta cur={t.expectedProfit} prev={prev.expectedProfit} show={hasPrev} />}
                                sub={`Realized so far ${tk(t.realizedProfit)}${t.open ? ` · ${t.open} open at ${t.returnRateUsed ?? 0}% return` : ""}`}
                                icon={profitUp ? TrendingUp : TrendingDown}
                                accent={profitUp ? C.profit : C.loss}
                            />
                        </div>
                        <p className="text-[11px] text-gray-400 mb-6">{hasPrev ? `Arrows compare with the ${prevDays} days before (${dayLabel(pnl.previous.range.start)} – ${dayLabel(pnl.previous.range.end)}).` : "No ads in the period before, so there is nothing to compare with yet."}</p>

                        {/* courier result of the confirmed orders */}
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                            <Kpi title="Delivered" value={t.delivered || 0} sub={`${t.deliveryRate ?? 0}% of confirmed · ${tk(t.deliveredSales)} sales`} icon={PackageCheck} accent={C.profit} />
                            <Kpi title="Returned" value={t.returned || 0} sub={t.returnLoss ? `Courier cost ${tk(t.returnLoss)}${t.returnFee ? ` · fee got ${tk(t.returnFee)}` : ""}` : "No return courier cost"} icon={Undo2} accent={C.loss} />
                            <Kpi title="Return ratio" value={t.returnRate !== null && t.returnRate !== undefined ? `${fmt2(t.returnRate)}%` : "—"} sub={`Of these orders · products' 90-day ratio ${t.returnRateUsed ?? pnl.storeReturnRatio ?? 0}%`} icon={Percent} accent="#be123c" />
                            <Kpi title="Not finished yet" value={t.open || 0} sub={`${tk(t.openValue)} in sales${t.lost ? ` · ${t.lost} lost` : ""}`} icon={Truck} accent={C.sales} />
                        </div>

                        {/* break-even + funnel + quick stats */}
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
                            <BreakEven t={t} />
                            <Funnel t={t} />
                            <div className="grid grid-cols-2 gap-3">
                                {[
                                    ["Per lead", usd(t.perLeadUsd), "ad cost", <Delta key="d" cur={t.perLeadUsd} prev={prev.perLeadUsd} invert show={hasPrev} />],
                                    ["Per confirmed", usd(t.perConfirmUsd), "ad cost", <Delta key="d" cur={t.perConfirmUsd} prev={prev.perConfirmUsd} invert show={hasPrev} />],
                                    ["Avg order", tk(t.aov), "sales per order", <Delta key="d" cur={t.aov} prev={prev.aov} show={hasPrev} />],
                                    ["Profit / order", <span key="p" className={signCls(t.perOrderProfitAfterCancel)}>{tk(t.perOrderProfitAfterCancel)}</span>, "expected, after ads", null],
                                    ["Delivery profit", tk(t.deliveryProfit), t.deliveryPending ? `${t.deliveryPending} waiting for courier` : "from courier bills", null],
                                    ["Waiting calls", t.pending || 0, "leads still Pending", null],
                                ].map(([a, b, c, d]) => (
                                    <div key={a} className="bg-white rounded-xl border border-gray-200 px-4 py-3 shadow-sm">
                                        <p className="text-[10.5px] font-semibold uppercase tracking-wider text-gray-500">{a}</p>
                                        <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                                            <span className="text-lg font-bold tabular-nums text-gray-900">{b}</span>{d}
                                        </div>
                                        <p className="text-[11px] text-gray-400 truncate">{c}</p>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* trend + lead status */}
                        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
                            <Card className="xl:col-span-2 rounded-xl" title="Daily trend" subtitle="Ad cost, sales and expected profit per day, in taka">
                                <div className="h-80 px-2 py-4">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <LineChart data={series} margin={{ top: 8, right: 18, left: 4, bottom: 0 }}>
                                            <CartesianGrid stroke={C.grid} vertical={false} />
                                            <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={{ stroke: C.grid }} minTickGap={16} />
                                            <YAxis tickFormatter={tkShort} tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} width={56} />
                                            <Tooltip content={<ChartTip />} cursor={{ stroke: C.axis, strokeDasharray: "3 3" }} />
                                            <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                                            <ReferenceLine y={0} stroke={C.axis} strokeWidth={1} />
                                            <Line type="monotone" dataKey="sales" name="Sales" stroke={C.sales} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                                            <Line type="monotone" dataKey="adBdt" name="Ad cost" stroke={C.ad} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                                            <Line type="monotone" dataKey="expectedProfit" name="Expected profit" stroke={C.profit} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                                        </LineChart>
                                    </ResponsiveContainer>
                                </div>
                            </Card>

                            <Card className="rounded-xl" title="Lead to delivery" subtitle="What happened to every fresh lead, returns included">
                                <div className="relative h-56">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <PieChart>
                                            <Pie data={leadPie} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="86%" paddingAngle={leadPie.length > 1 ? 2 : 0} stroke="#fff" strokeWidth={2} startAngle={90} endAngle={-270}>
                                                {leadPie.map((d) => <Cell key={d.name} fill={d.fill} />)}
                                            </Pie>
                                            <Tooltip content={<ChartTip money={false} />} />
                                        </PieChart>
                                    </ResponsiveContainer>
                                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                        <span className="text-3xl font-bold tabular-nums text-gray-900">{t.confirmRate}%</span>
                                        <span className="text-[11px] text-gray-500">confirmed</span>
                                        {t.returned > 0 && <span className="text-[11px] font-semibold text-rose-600">{fmt2(t.returnRate)}% returned</span>}
                                    </div>
                                </div>
                                <div className="px-5 pb-5 space-y-1.5">
                                    <div className="flex items-center justify-between text-xs pb-1.5 mb-0.5 border-b border-gray-100">
                                        <span className="inline-flex items-center gap-2 font-semibold text-gray-800"><span className="w-2.5 h-2.5 rounded-full bg-blue-300" />Fresh leads</span>
                                        <span className="tabular-nums font-bold text-gray-900">{t.leads} <span className="text-gray-400 font-normal">· 100%</span></span>
                                    </div>
                                    {LEAD_STATUS.map((s) => (
                                        <div key={s.key} className="flex items-center justify-between text-xs">
                                            <span className="inline-flex items-center gap-2 text-gray-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: s.fill }} />{s.name}</span>
                                            <span className="tabular-nums text-gray-900 font-semibold">{t[s.key] || 0} <span className="text-gray-400 font-normal">· {t.leads ? Math.round(((t[s.key] || 0) / t.leads) * 100) : 0}%</span></span>
                                        </div>
                                    ))}
                                </div>
                            </Card>
                        </div>

                        {/* product profit + platform split */}
                        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
                            <Card className="xl:col-span-2 rounded-xl" title="Profit by product" subtitle="Expected profit (open orders at the product's return ratio) · green earns, red loses">
                                <div className="px-2 py-4" style={{ height: Math.max(220, bars.length * 44 + 40) }}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={bars} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 4 }} barCategoryGap={10}>
                                            <CartesianGrid stroke={C.grid} horizontal={false} />
                                            <XAxis type="number" tickFormatter={tkShort} tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} />
                                            <YAxis type="category" dataKey="name" width={170} tick={{ fontSize: 11, fill: "#475569" }} tickLine={false} axisLine={false} />
                                            <Tooltip content={<ChartTip />} cursor={{ fill: "#f8fafc" }} />
                                            <ReferenceLine x={0} stroke={C.axis} />
                                            <Bar dataKey="profit" name="Profit" radius={4} maxBarSize={22}>
                                                {bars.map((b) => <Cell key={b.full} fill={b.profit < 0 ? C.loss : C.profit} />)}
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </Card>

                            <Card className="rounded-xl" title="Spend by platform" subtitle="Share of the ad cost">
                                <div className="h-56">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <PieChart>
                                            <Pie data={platformPie} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="85%" paddingAngle={platformPie.length > 1 ? 2 : 0} stroke="#fff" strokeWidth={2}>
                                                {platformPie.map((d) => <Cell key={d.name} fill={d.fill} />)}
                                            </Pie>
                                            <Tooltip content={<ChartTip />} />
                                        </PieChart>
                                    </ResponsiveContainer>
                                </div>
                                <div className="px-5 pb-5 space-y-1.5">
                                    {platformPie.map((d) => (
                                        <div key={d.name} className="flex items-center justify-between text-xs">
                                            <span className="inline-flex items-center gap-2 text-gray-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: d.fill }} />{d.name}</span>
                                            <span className="tabular-nums text-gray-900 font-semibold">{tk(d.value)} <span className="text-gray-400 font-normal">· {t.adBdt ? Math.round((d.value / t.adBdt) * 100) : 0}%</span></span>
                                        </div>
                                    ))}
                                </div>
                            </Card>
                        </div>

                        {/* hours + highlights */}
                        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
                            <Card className="xl:col-span-2 rounded-xl" title="When leads come in" subtitle="Fresh leads and confirmed orders by hour of the day (Bangladesh time). Push ads before the busy hours.">
                                <div className="h-64 px-2 py-4">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={hours} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barGap={2}>
                                            <CartesianGrid stroke={C.grid} vertical={false} />
                                            <XAxis dataKey="label" tick={{ fontSize: 10, fill: C.axis }} tickLine={false} axisLine={{ stroke: C.grid }} interval={1} />
                                            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} width={32} />
                                            <Tooltip content={<ChartTip money={false} />} cursor={{ fill: "#f8fafc" }} />
                                            <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 6 }} />
                                            <Bar dataKey="leads" name="Fresh leads" fill="#93c5fd" radius={[4, 4, 0, 0]} maxBarSize={18} />
                                            <Bar dataKey="confirmed" name="Confirmed" fill={C.profit} radius={[4, 4, 0, 0]} maxBarSize={18} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </Card>

                            <Card className="rounded-xl" title="Highlights" subtitle="Worth a look in this period">
                                <ul className="px-5 py-4 space-y-3.5 text-sm">
                                    {byProfit[0] && (
                                        <Insight icon={Sparkles} tone="emerald" title="Best earner" text={<><b>{byProfit[0].name}</b> expected {tk(byProfit[0].expectedProfit)} at {usd(byProfit[0].perConfirmUsd)} ad cost per order</>} />
                                    )}
                                    {byProfit.length > 1 && byProfit[byProfit.length - 1].expectedProfit < 0 && (
                                        <Insight icon={TrendingDown} tone="rose" title="Losing money" text={<><b>{byProfit[byProfit.length - 1].name}</b> expected loss {tk(Math.abs(byProfit[byProfit.length - 1].expectedProfit))}</>} />
                                    )}
                                    {busiest?.leads > 0 && (
                                        <Insight icon={Clock} tone="blue" title="Busiest hour" text={<>{hourLabel(busiest.hour)} to {hourLabel((busiest.hour + 1) % 24)} brought {busiest.leads} lead{busiest.leads === 1 ? "" : "s"}</>} />
                                    )}
                                    {bestDay && (
                                        <Insight icon={TrendingUp} tone="violet" title="Best day" text={<>{dayLabel(bestDay.date)}: {tk(bestDay.expectedProfit)} expected profit from {bestDay.confirmed} order{bestDay.confirmed === 1 ? "" : "s"}</>} />
                                    )}
                                    {t.pending > 0 && (
                                        <Insight icon={AlertTriangle} tone="amber" title="Leads waiting" text={<>{t.pending} lead{t.pending === 1 ? " is" : "s are"} still Pending. Call them before they go cold.</>} />
                                    )}
                                </ul>
                            </Card>
                        </div>

                        {/* the sheet */}
                        <Card className="rounded-xl" title="Product-wise P&L" subtitle={rangeLabel(range)}>
                            <Pagination placement="top" currentPage={pg.currentPage} totalPages={pg.totalPages} onPageChange={pg.setCurrentPage} totalRecords={pg.totalRecords} indexOfFirstRecord={pg.indexOfFirstRecord} indexOfLastRecord={pg.indexOfLastRecord} pageSize={pg.pageSize} onPageSizeChange={pg.setPageSize} label="products" className="border-b border-gray-100" />
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="bg-gray-50 border-b border-gray-200 text-[10.5px] font-bold uppercase tracking-wider text-gray-500">
                                            <th className="px-4 py-3 text-left sticky left-0 bg-gray-50 z-10 min-w-[220px]">Product</th>
                                            <th className="px-3 py-3 text-center whitespace-nowrap">Signal</th>
                                            {[
                                                "Fresh leads", "Confirm", "Confirm %", "Per lead $", "Per confirm $", "Ad cost $", "Ad cost ৳",
                                                "Product cost ৳", "Total cost ৳", "Sales ৳", "Delivery profit ৳", "Delivered", "Returned", "Return %",
                                                "Product return % (90d)", "Open", "If all delivered ৳", "Realized ৳", "Expected profit ৳", "Expected / order ৳",
                                            ].map((h) => <th key={h} className="px-3 py-3 text-right whitespace-nowrap">{h}</th>)}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {pg.currentRecords.map((r) => (
                                            <Row key={r.productId} r={r} href={confirmHref(r.productId)} />
                                        ))}
                                    </tbody>
                                    <tfoot>
                                        <Row r={{ ...t, name: "Total" }} total />
                                    </tfoot>
                                </table>
                            </div>
                            <Pagination currentPage={pg.currentPage} totalPages={pg.totalPages} onPageChange={pg.setCurrentPage} totalRecords={pg.totalRecords} indexOfFirstRecord={pg.indexOfFirstRecord} indexOfLastRecord={pg.indexOfLastRecord} pageSize={pg.pageSize} onPageSizeChange={pg.setPageSize} hideSize label="products" className="border-t border-gray-100 px-4 py-3" />
                        </Card>

                        <div className="mt-4 flex items-start gap-2 text-[11px] text-gray-500 leading-relaxed">
                            <Info size={13} className="mt-0.5 shrink-0" />
                            <p>
                                <b>Fresh leads</b> are orders placed for the product (any status but Trash); <b>confirmed</b> are orders the team confirmed or that went further.
                                <b> Signal</b>: ad cost per confirmed order against <b>break-even</b> (what one order earns before ads, in dollars). Up to 60% is Scale, up to 100% Watch, above that Cut. Click a <b>Confirm %</b> to see who confirmed those orders.
                                <b> Ad cost</b> is the daily spend of the Meta / Google campaigns linked to the product (a campaign on several products is split equally), turned into taka at the dollar rate, plus manual entries for other platforms.
                                <b> Product cost</b> is units × the landed cost price from Inventory. <b>Sales</b> is the product price of confirmed orders after their discount. <b>Delivery profit</b> is the delivery charge minus what the courier billed, for parcels the courier has reported.
                                <b> If all delivered</b> = sales + delivery profit − ad cost − product cost. <b>Realized</b> counts only finished parcels: delivered orders earn their sale + delivery charge − courier charge − product cost, returned orders cost the courier charge (less any paid-return fee; the product goes back to stock), lost parcels cost the product and the courier charge; then all ad cost is taken off.
                                <b> Expected profit</b> adds the orders not finished yet at each product&apos;s own <b>return ratio</b>: returned ÷ finished parcels of that product from the courier in the last {pnl.returnWindow?.days || 90} days, ads and website orders alike (* = under 5 parcels, the store&apos;s ratio is used). A courier charge not billed yet uses the store&apos;s average courier charge.
                            </p>
                        </div>
                    </>
                )}
            </div>
        </ProtectedRoute>
    );
}

function Row({ r, total = false, href }) {
    const sig = total ? null : signalOf(r);
    const cell = "px-3 py-3 text-right tabular-nums whitespace-nowrap";
    return (
        <tr className={total ? "bg-gray-50 border-t-2 border-gray-200 font-bold text-gray-900" : "hover:bg-gray-50/70"}>
            <td className={`px-4 py-3 sticky left-0 z-10 ${total ? "bg-gray-50" : "bg-white"}`}>
                {total ? "Total" : (
                    <div className="flex items-center gap-2.5">
                        <span className="w-8 h-8 rounded-md border border-gray-100 bg-gray-50 overflow-hidden shrink-0 inline-flex items-center justify-center">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {r.image ? <img src={r.image} alt="" className="w-full h-full object-cover" /> : <Package size={14} className="text-gray-300" />}
                        </span>
                        <span className="min-w-0">
                            <span className="block font-medium text-gray-900 max-w-[220px] truncate" title={r.name}>{r.name}</span>
                            {r.campaigns?.length > 0 && (
                                <span className="block text-[10.5px] text-gray-400 max-w-[220px] truncate" title={r.campaigns.map((c) => `${c.name}: $${c.usd}`).join("\n")}>
                                    {r.campaigns.length} campaign{r.campaigns.length === 1 ? "" : "s"} · {r.campaigns[0].name}
                                </span>
                            )}
                        </span>
                    </div>
                )}
            </td>
            <td className="px-3 py-3 text-center">
                {sig && <span title={sig.tip} className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold cursor-help ${sig.cls}`}>{sig.label}</span>}
            </td>
            <td className={cell}>{r.leads}</td>
            <td className={cell}>{r.confirmed}</td>
            <td className={cell}>
                <ConfirmPill r={r} href={href} />
            </td>
            <td className={cell}>{usd(r.perLeadUsd)}</td>
            <td className={cell}>{usd(r.perConfirmUsd)}</td>
            <td className={cell}>{usd(r.usd)}</td>
            <td className={cell}>{tk(r.adBdt)}</td>
            <td className={cell}>{tk(r.productCost)}</td>
            <td className={cell}>{tk(r.totalCost)}</td>
            <td className={cell}>{tk(r.sales)}</td>
            <td className={cell}>{tk(r.deliveryProfit)}</td>
            <td className={cell}>{r.delivered}</td>
            <td className={`${cell} ${r.returned ? "text-rose-600" : ""}`}>{r.returned}</td>
            <td className={cell}>{r.returnRate === null || r.returnRate === undefined ? "—" : `${fmt2(r.returnRate)}%`}</td>
            <td className={cell}>
                {total ? (r.returnRateUsed === null || r.returnRateUsed === undefined ? "—" : `${fmt2(r.returnRateUsed)}%`) : r.returnRatio ? (
                    <span title={`${r.returnRatio.returned} returned of ${r.returnRatio.finished} finished parcels${r.returnRatio.source === "store" ? " (under 5 parcels: store ratio used)" : ""}`} className={`cursor-help ${r.returnRatio.used >= 30 ? "text-rose-600 font-semibold" : r.returnRatio.used >= 15 ? "text-amber-600 font-semibold" : "text-emerald-700"}`}>
                        {fmt2(r.returnRatio.used)}%{r.returnRatio.source === "store" ? "*" : ""}
                    </span>
                ) : "—"}
            </td>
            <td className={cell}>{r.open}</td>
            <td className={`${cell} ${signCls(r.profit)}`}>{tk(r.profit)}</td>
            <td className={`${cell} font-semibold ${signCls(r.realizedProfit)}`}>{tk(r.realizedProfit)}</td>
            <td className={`${cell} font-semibold ${signCls(r.expectedProfit)}`}>{tk(r.expectedProfit)}</td>
            <td className={`${cell} ${signCls(r.perOrderProfitAfterCancel)}`}>{r.perOrderProfitAfterCancel === null ? "—" : fmt2(r.perOrderProfitAfterCancel)}</td>
        </tr>
    );
}

function ConfirmPill({ r, href }) {
    const pill = `inline-flex items-center justify-end gap-0.5 min-w-[52px] px-1.5 py-0.5 rounded text-xs font-semibold ${r.confirmRate >= 70 ? "bg-emerald-50 text-emerald-700" : r.confirmRate >= 40 ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`;
    if (!href || !r.leads) return <span className={pill}>{fmt2(r.confirmRate)}%</span>;
    return (
        <Link href={href} title="See who confirmed these orders" className={`${pill} hover:ring-2 hover:ring-offset-1 hover:ring-current transition`}>
            {fmt2(r.confirmRate)}% <ChevronRight size={12} />
        </Link>
    );
}

const TONES = {
    emerald: "bg-emerald-50 text-emerald-600",
    rose: "bg-rose-50 text-rose-600",
    blue: "bg-blue-50 text-blue-600",
    violet: "bg-violet-50 text-violet-600",
    amber: "bg-amber-50 text-amber-600",
};
function Insight({ icon: Icon, tone, title, text }) {
    return (
        <li className="flex items-start gap-3">
            <span className={`p-2 rounded-lg shrink-0 ${TONES[tone]}`}><Icon size={15} /></span>
            <div className="min-w-0">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-gray-400">{title}</p>
                <p className="text-[13px] text-gray-700 leading-snug">{text}</p>
            </div>
        </li>
    );
}

/** ad cost per confirmed order against what one order can carry */
function BreakEven({ t }) {
    const be = t.breakEvenCpaUsd;
    const cur = t.perConfirmUsd;
    const ok = be > 0 && cur !== null && cur !== undefined;
    const ratio = ok ? cur / be : null;
    const tone = ratio === null ? "#94a3b8" : ratio <= 0.6 ? "#059669" : ratio <= 1 ? "#f59e0b" : "#e11d48";
    const room = ok ? be - cur : null;
    return (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5 flex flex-col">
            <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Break-even health</p>
                <span className="p-2 rounded-lg" style={{ background: `${tone}14`, color: tone }}><Gauge size={16} /></span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                    <p className="text-[11px] text-gray-400">Ad cost / order</p>
                    <p className="text-xl font-bold tabular-nums" style={{ color: tone }}>{usd(cur)}</p>
                </div>
                <div>
                    <p className="text-[11px] text-gray-400">Break-even / order</p>
                    <p className="text-xl font-bold tabular-nums text-gray-900">{be > 0 ? usd(be) : "—"}</p>
                </div>
            </div>
            <div className="mt-4 relative h-2.5 rounded-full bg-gray-100 overflow-hidden">
                <div className="absolute inset-y-0 left-0 rounded-full transition-all" style={{ width: `${Math.min(100, (ratio || 0) * 100)}%`, background: tone }} />
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-gray-400 tabular-nums"><span>$0</span><span>break-even {be > 0 ? usd(be) : ""}</span></div>
            <p className="mt-3 text-xs text-gray-600 leading-relaxed">
                {!ok ? "Shows once there are confirmed orders and product costs."
                    : room >= 0 ? <>Each order can carry <b className="text-gray-900">{usd(room)}</b> more ad cost before it loses money.</>
                        : <>Ads cost <b className="text-rose-600">{usd(-room)}</b> more per order than the order earns.</>}
            </p>
            <div className="mt-auto pt-3 border-t border-gray-100 flex justify-between text-xs">
                <span className="text-gray-500">ROAS <b className="text-gray-900 tabular-nums">{t.roas !== null && t.roas !== undefined ? `${fmt2(t.roas)}x` : "—"}</b></span>
                <span className="text-gray-500">Break-even ROAS <b className="text-gray-900 tabular-nums">{t.breakEvenRoas !== null && t.breakEvenRoas !== undefined ? `${fmt2(t.breakEvenRoas)}x` : "—"}</b></span>
            </div>
        </div>
    );
}

function Funnel({ t }) {
    const steps = [
        { name: "Fresh leads", value: t.leads || 0, color: "#93c5fd" },
        { name: "Confirmed", value: t.confirmed || 0, color: "#2563eb" },
        { name: "Sent to courier", value: t.shipped || 0, color: "#8b5cf6" },
        { name: "Delivered", value: t.delivered || 0, color: "#059669" },
        { name: "Returned", value: t.returned || 0, color: "#e11d48" },
    ];
    const top = Math.max(1, steps[0].value);
    return (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
            <div className="flex items-center justify-between mb-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Order funnel</p>
                <span className="p-2 rounded-lg bg-blue-50 text-blue-600"><Filter size={16} /></span>
            </div>
            <div className="space-y-2.5">
                {steps.map((s, i) => (
                    <div key={s.name}>
                        <div className="flex justify-between text-xs mb-1">
                            <span className="text-gray-600">{s.name}</span>
                            <span className="tabular-nums font-semibold text-gray-900">
                                {s.value}
                                {i > 0 && <span className="text-gray-400 font-normal"> · {Math.round((s.value / top) * 100)}%</span>}
                            </span>
                        </div>
                        <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${(s.value / top) * 100}%`, background: s.color }} />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
