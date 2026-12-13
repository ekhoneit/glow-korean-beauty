"use client";

// Ads P&L: ad spend entered by marketers against the store's own orders, cost and delivery data.
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import {
    ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
    PieChart, Pie, Cell, BarChart, Bar, ReferenceLine,
} from "recharts";
import { TrendingUp, TrendingDown, Megaphone, Users, ShoppingBag, Wallet, Target, Percent, Info, Plus, Package } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { fetcher } from "@/utils/authHeader";
import { query, rangeLabel } from "@/lib/inventory";
import ExportButtons from "@/components/accounting/ExportButtons";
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

function Kpi({ title, value, sub, icon: Icon, accent, children }) {
    return (
        <div className="relative overflow-hidden bg-white rounded-xl border border-gray-200 p-5 shadow-sm">
            <div className="absolute inset-x-0 top-0 h-1" style={{ background: accent }} />
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{title}</p>
                    <div className="mt-2 text-2xl font-bold tabular-nums text-gray-900 truncate">{value}</div>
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
    const [range, setRange] = useState(initialRange("last_7"));
    const [productId, setProductId] = useState("");
    const [cancelRatio, setCancelRatio] = useState(15);
    const [ratioDraft, setRatioDraft] = useState("15");

    useEffect(() => {
        const saved = Number(localStorage.getItem("ads-pnl-cancel-ratio"));
        if (Number.isFinite(saved) && saved >= 0 && saved <= 100 && localStorage.getItem("ads-pnl-cancel-ratio") !== null) {
            setCancelRatio(saved);
            setRatioDraft(String(saved));
        }
    }, []);
    const applyRatio = () => {
        const n = Math.min(100, Math.max(0, Number(ratioDraft)));
        if (!Number.isFinite(n)) return setRatioDraft(String(cancelRatio));
        setCancelRatio(n);
        setRatioDraft(String(n));
        localStorage.setItem("ads-pnl-cancel-ratio", String(n));
    };

    const key = `${API_URL}/api/marketing/pnl${query({ start: range.start, end: range.end, productId, cancelRatio })}`;
    const { data, isLoading } = useSWR(key, fetcher, { revalidateOnFocus: false, keepPreviousData: true });
    const { data: productData } = useSWR(`${API_URL}/api/marketing/products`, fetcher, { revalidateOnFocus: false });
    const pnl = data?.data;
    const t = pnl?.totals || {};
    const products = pnl?.products || [];
    const series = useMemo(() => (pnl?.series || []).map((d) => ({ ...d, label: dayLabel(d.date) })), [pnl]);
    const pg = usePagination(products);

    const confirmPie = [
        { name: "Confirmed", value: t.confirmed || 0, fill: C.profit },
        { name: "Not confirmed", value: Math.max(0, (t.leads || 0) - (t.confirmed || 0)), fill: C.muted },
    ];
    const platformPie = (pnl?.platforms || []).map((p) => ({ name: p.name, value: p.bdt, fill: PLATFORM_COLORS[p.name] || PLATFORM_COLORS.Other }));
    const bars = products.map((p) => ({ name: p.name.length > 26 ? `${p.name.slice(0, 25)}…` : p.name, full: p.name, profit: p.profitAfterCancel }));

    const exportColumns = [
        { label: "Product", key: "name" },
        { label: "Fresh Leads", key: "leads" },
        { label: "Order Confirm", key: "confirmed" },
        { label: "Lead to Confirm %", accessor: (r) => r.confirmRate },
        { label: "Per Lead Cost (USD)", accessor: (r) => r.perLeadUsd ?? "" },
        { label: "Per Confirm Cost (USD)", accessor: (r) => r.perConfirmUsd ?? "" },
        { label: "USD Cost", key: "usd" },
        { label: "USD Cost (BDT)", key: "adBdt" },
        { label: "Product Cost (BDT)", key: "productCost" },
        { label: "Total Cost (BDT)", key: "totalCost" },
        { label: "Sales (BDT)", key: "sales" },
        { label: "Delivery Charge Profit (BDT)", key: "deliveryProfit" },
        { label: "Profit or Loss (BDT)", key: "profit" },
        { label: `Return Courier Charge at ${cancelRatio}% (BDT)`, key: "returnLoss" },
        { label: `Profit with Cancel Ratio ${cancelRatio}% (BDT)`, key: "profitAfterCancel" },
        { label: "Per Order Profit (BDT)", accessor: (r) => r.perOrderProfit ?? "" },
        { label: "Per Order Profit with Cancel Ratio (BDT)", accessor: (r) => r.perOrderProfitAfterCancel ?? "" },
    ];
    const exportData = products.length ? [...products, { ...t, name: "TOTAL" }] : [];

    const profitUp = (t.profitAfterCancel || 0) >= 0;

    return (
        <ProtectedRoute requiredPermission="marketing.pnl_view">
            <div className="pb-14 text-gray-800">
                <PageHeader icon={TrendingUp} title="Ads Profit & Loss" subtitle="What each taka spent on ads brought back — leads, confirmed orders, cost and profit per product">
                    <ExportButtons data={exportData} columns={exportColumns} fileName="ads-profit-and-loss" sheetName="Ads P&L" showPrint={false} />
                    {hasPermission(["marketing.ad_spend_create", "marketing.ad_spend_manage"]) && (
                        <Link href="/marketing/ad-spend" className={btn.primary}><Plus size={14} /> Add ad spend</Link>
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
                    <div>
                        <label className={label}>Cancel / return ratio</label>
                        <div className="flex gap-2">
                            <div className="relative flex-1">
                                <input type="number" min="0" max="100" step="0.5" value={ratioDraft} onChange={(e) => setRatioDraft(e.target.value)} onBlur={applyRatio} onKeyDown={(e) => e.key === "Enter" && applyRatio()} className={`${input} pr-8 tabular-nums`} />
                                <Percent size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
                            </div>
                            {t.returnRate !== null && t.returnRate !== undefined && (
                                <button type="button" onClick={() => { setRatioDraft(String(t.returnRate)); setCancelRatio(t.returnRate); localStorage.setItem("ads-pnl-cancel-ratio", String(t.returnRate)); }} className={btn.ghost} title="Use the real return rate of these orders">
                                    Use actual {t.returnRate}%
                                </button>
                            )}
                        </div>
                        <p className="text-[11px] text-gray-400 mt-1">Share of confirmed orders expected to come back from the courier</p>
                    </div>
                </div>

                {isLoading && !pnl ? (
                    <LoadingBlock text="Working out the P&L…" />
                ) : !products.length ? (
                    <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
                        <EmptyState icon={Megaphone} title="No ad spend in this period" text={`Nothing was entered for ${rangeLabel(range)}. The P&L appears once a marketer enters ad spend.`} />
                    </div>
                ) : (
                    <>
                        {/* KPIs */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
                            <Kpi title="Ad spend" value={usd(t.usd)} sub={`${tk(t.adBdt)} · ${pnl.entries} entr${pnl.entries === 1 ? "y" : "ies"}`} icon={Megaphone} accent={C.ad} />
                            <Kpi title="Leads → confirmed" value={<span>{t.leads} <span className="text-gray-300">→</span> {t.confirmed}</span>} sub={`${t.confirmRate}% confirm rate`} icon={Users} accent={C.sales}>
                                <div className="mt-3 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, t.confirmRate || 0)}%`, background: C.sales }} />
                                </div>
                            </Kpi>
                            <Kpi title="Sales (confirmed)" value={tk(t.sales)} sub={t.roas !== null ? `${fmt2(t.roas)}x return on ad spend` : "—"} icon={ShoppingBag} accent={C.cost} />
                            <Kpi
                                title={`Profit · ${cancelRatio}% cancel`}
                                value={<span className={signCls(t.profitAfterCancel)}>{tk(t.profitAfterCancel)}</span>}
                                sub={`Before cancel ratio ${tk(t.profit)}${t.returnLoss ? ` · return courier ${tk(t.returnLoss)}` : ""}`}
                                icon={profitUp ? TrendingUp : TrendingDown}
                                accent={profitUp ? C.profit : C.loss}
                            />
                        </div>
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                            {[
                                ["Per lead", usd(t.perLeadUsd), "ad cost"],
                                ["Per confirmed order", usd(t.perConfirmUsd), "ad cost"],
                                ["Profit per order", <span key="p" className={signCls(t.perOrderProfitAfterCancel)}>{tk(t.perOrderProfitAfterCancel)}</span>, `with ${cancelRatio}% cancel`],
                                ["Delivery charge profit", tk(t.deliveryProfit), t.deliveryPending ? `${t.deliveryPending} order(s) waiting for courier charge` : "from courier charges"],
                            ].map(([a, b, c]) => (
                                <div key={a} className="bg-white rounded-xl border border-gray-200 px-4 py-3 shadow-sm">
                                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{a}</p>
                                    <p className="text-lg font-bold tabular-nums text-gray-900 mt-0.5">{b}</p>
                                    <p className="text-[11px] text-gray-400 truncate">{c}</p>
                                </div>
                            ))}
                        </div>

                        {/* trend + confirm ratio */}
                        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
                            <Card className="xl:col-span-2 rounded-xl" title="Daily trend" subtitle="Ad cost, sales and profit (with cancel ratio) per day, in taka">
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
                                            <Line type="monotone" dataKey="profitAfterCancel" name="Profit" stroke={C.profit} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                                        </LineChart>
                                    </ResponsiveContainer>
                                </div>
                            </Card>

                            <Card className="rounded-xl" title="Lead to confirm" subtitle={`${t.confirmed} of ${t.leads} leads confirmed`}>
                                <div className="relative h-64">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <PieChart>
                                            <Pie data={confirmPie} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="86%" paddingAngle={confirmPie[1].value ? 2 : 0} stroke="#fff" strokeWidth={2} startAngle={90} endAngle={-270}>
                                                {confirmPie.map((d) => <Cell key={d.name} fill={d.fill} />)}
                                            </Pie>
                                            <Tooltip content={<ChartTip money={false} />} />
                                        </PieChart>
                                    </ResponsiveContainer>
                                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                        <span className="text-3xl font-bold tabular-nums text-gray-900">{t.confirmRate}%</span>
                                        <span className="text-[11px] text-gray-500">confirmed</span>
                                    </div>
                                </div>
                                <div className="flex justify-center gap-5 pb-5 text-xs text-gray-600">
                                    {confirmPie.map((d) => (
                                        <span key={d.name} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: d.fill }} />{d.name} <b className="text-gray-900">{d.value}</b></span>
                                    ))}
                                </div>
                            </Card>
                        </div>

                        {/* product profit + platform split */}
                        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
                            <Card className="xl:col-span-2 rounded-xl" title="Profit by product" subtitle={`With ${cancelRatio}% cancel ratio · green earns, red loses`}>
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

                        {/* the sheet */}
                        <Card className="rounded-xl" title="Product-wise P&L" subtitle={rangeLabel(range)}>
                            <Pagination placement="top" currentPage={pg.currentPage} totalPages={pg.totalPages} onPageChange={pg.setCurrentPage} totalRecords={pg.totalRecords} indexOfFirstRecord={pg.indexOfFirstRecord} indexOfLastRecord={pg.indexOfLastRecord} pageSize={pg.pageSize} onPageSizeChange={pg.setPageSize} label="products" className="border-b border-gray-100" />
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="bg-gray-50 border-b border-gray-200 text-[10.5px] font-bold uppercase tracking-wider text-gray-500">
                                            <th className="px-4 py-3 text-left sticky left-0 bg-gray-50 z-10 min-w-[220px]">Product</th>
                                            {[
                                                "Leads", "Confirm", "Confirm %", "Per lead $", "Per confirm $", "USD", "Ad cost ৳",
                                                "Product cost ৳", "Total cost ৳", "Sales ৳", "Delivery profit ৳", "Profit / loss ৳",
                                                `With ${cancelRatio}% cancel ৳`, "Per order ৳", "Per order (cancel) ৳",
                                            ].map((h) => <th key={h} className="px-3 py-3 text-right whitespace-nowrap">{h}</th>)}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {pg.currentRecords.map((r) => (
                                            <Row key={r.productId} r={r} />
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
                                <b>Leads</b> are orders placed for the product (any status but Trash); <b>confirmed</b> are orders the team confirmed or that went further.
                                <b> Ad cost</b> is each entry&apos;s dollars × its dollar rate; weekly and monthly entries are spread evenly over their days.
                                <b> Product cost</b> is units × the landed cost price from Inventory (purchase price with carriage).
                                <b> Sales</b> is the product price of confirmed orders after their discount. <b>Delivery profit</b> is the delivery charge minus what the courier billed, for parcels the courier has reported.
                                <b> Profit</b> = sales + delivery profit − ad cost − product cost. The <b>cancel ratio</b> is the share of confirmed orders that come back from the courier: a returned order brings no sale and its product goes back to stock, but the courier still bills the parcel and the ad money is spent. So <b>profit with cancel ratio</b> = (sales + delivery profit − product cost) × (100 − ratio)% − return courier charges − ad cost.
                            </p>
                        </div>
                    </>
                )}
            </div>
        </ProtectedRoute>
    );
}

function Row({ r, total = false }) {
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
                        <span className="font-medium text-gray-900 max-w-[220px] truncate" title={r.name}>{r.name}</span>
                    </div>
                )}
            </td>
            <td className={cell}>{r.leads}</td>
            <td className={cell}>{r.confirmed}</td>
            <td className={cell}>
                <span className={`inline-block min-w-[52px] px-1.5 py-0.5 rounded text-xs font-semibold ${r.confirmRate >= 70 ? "bg-emerald-50 text-emerald-700" : r.confirmRate >= 40 ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}>
                    {fmt2(r.confirmRate)}%
                </span>
            </td>
            <td className={cell}>{usd(r.perLeadUsd)}</td>
            <td className={cell}>{usd(r.perConfirmUsd)}</td>
            <td className={cell}>{usd(r.usd)}</td>
            <td className={cell}>{tk(r.adBdt)}</td>
            <td className={cell}>{tk(r.productCost)}</td>
            <td className={cell}>{tk(r.totalCost)}</td>
            <td className={cell}>{tk(r.sales)}</td>
            <td className={cell}>{tk(r.deliveryProfit)}</td>
            <td className={`${cell} font-semibold ${signCls(r.profit)}`}>{tk(r.profit)}</td>
            <td className={`${cell} font-semibold ${signCls(r.profitAfterCancel)}`}>{tk(r.profitAfterCancel)}</td>
            <td className={`${cell} ${signCls(r.perOrderProfit)}`}>{r.perOrderProfit === null ? "—" : fmt2(r.perOrderProfit)}</td>
            <td className={`${cell} ${signCls(r.perOrderProfitAfterCancel)}`}>{r.perOrderProfitAfterCancel === null ? "—" : fmt2(r.perOrderProfitAfterCancel)}</td>
        </tr>
    );
}
