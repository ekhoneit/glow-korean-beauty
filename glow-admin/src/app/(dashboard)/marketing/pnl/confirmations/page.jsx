"use client";

// Who confirmed one advertised product's fresh leads: agent by agent, order by order.
import { Suspense, useMemo, useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell, PieChart, Pie } from "recharts";
import { ArrowLeft, UserCheck, Users, Clock, ShieldCheck, Package, Info, Headphones, Trophy } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { fetcher } from "@/utils/authHeader";
import { query, fmtDateTime, rangeLabel } from "@/lib/inventory";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import { Card, DateRangePicker, initialRange, LoadingBlock, EmptyState, btn, input } from "@/components/inventory/InventoryUI";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const tk = (n) => `৳${Math.round(Number(n || 0)).toLocaleString("en-US")}`;
const AGENT_COLORS = ["#2563eb", "#059669", "#8b5cf6", "#f59e0b", "#db2777", "#0891b2", "#65a30d", "#ea580c"];
const NOT_RECORDED = "#cbd5e1";
const STATUS_COLORS = { confirmed: "#059669", pending: "#f59e0b", cancelled: "#e11d48", fake: "#64748b" };
const VIA_COLORS = { "Follow-up call": "#8b5cf6", "Online Orders": "#2563eb", "Not recorded": NOT_RECORDED };
const STATUS_PILL = {
    Pending: "bg-amber-50 text-amber-700",
    Cancelled: "bg-rose-50 text-rose-700",
    Fake: "bg-slate-100 text-slate-600",
    Delivered: "bg-emerald-50 text-emerald-700",
    Returned: "bg-rose-50 text-rose-700",
};
const hoursText = (h) => {
    if (h === null || h === undefined) return "—";
    if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
    if (h < 48) return `${h.toFixed(1)} h`;
    return `${(h / 24).toFixed(1)} days`;
};

function Tip({ active, payload }) {
    if (!active || !payload?.length) return null;
    const p = payload[0];
    return (
        <div className="bg-white border border-gray-200 rounded-lg shadow-lg px-3 py-2 text-xs">
            <p className="font-semibold text-gray-900">{p.payload.full || p.payload.name}</p>
            <p className="text-gray-600 tabular-nums">{p.value} order{p.value === 1 ? "" : "s"}</p>
        </div>
    );
}

function Stat({ icon: Icon, title, value, sub, color }) {
    return (
        <div className="relative overflow-hidden bg-white rounded-xl border border-gray-200 p-5 shadow-sm">
            <div className="absolute inset-x-0 top-0 h-1" style={{ background: color }} />
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{title}</p>
                    <p className="mt-2 text-2xl font-bold tabular-nums text-gray-900">{value}</p>
                    {sub && <p className="mt-1 text-xs text-gray-500 truncate">{sub}</p>}
                </div>
                <span className="p-2.5 rounded-lg shrink-0" style={{ background: `${color}14`, color }}><Icon size={18} /></span>
            </div>
        </div>
    );
}

function Donut({ data, center, sub }) {
    const shown = data.filter((d) => d.value > 0);
    return (
        <>
            <div className="relative h-48">
                <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                        <Pie data={shown} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="88%" paddingAngle={shown.length > 1 ? 2 : 0} stroke="#fff" strokeWidth={2} startAngle={90} endAngle={-270}>
                            {shown.map((d) => <Cell key={d.name} fill={d.fill} />)}
                        </Pie>
                        <Tooltip content={<Tip />} />
                    </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-2xl font-bold tabular-nums text-gray-900">{center}</span>
                    <span className="text-[11px] text-gray-500">{sub}</span>
                </div>
            </div>
            <div className="px-5 pb-5 space-y-1.5">
                {data.map((d) => (
                    <div key={d.name} className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-2 text-gray-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: d.fill }} />{d.name}</span>
                        <span className="tabular-nums font-semibold text-gray-900">{d.value}</span>
                    </div>
                ))}
            </div>
        </>
    );
}

function ConfirmationsView() {
    const router = useRouter();
    const params = useSearchParams();
    const productId = params.get("productId") || "";
    const fallback = initialRange("yesterday");
    const range = { ...fallback, start: params.get("start") || fallback.start, end: params.get("end") || fallback.end, preset: params.get("start") ? "custom" : fallback.preset };
    const go = (next) => router.replace(`/marketing/pnl/confirmations${query({ productId, start: range.start, end: range.end, ...next })}`);
    const setRange = (r) => go({ start: r.start, end: r.end });
    const { data: productData } = useSWR(`${API_URL}/api/marketing/products`, fetcher, { revalidateOnFocus: false });
    const [tab, setTab] = useState("confirmed");

    const { data, isLoading } = useSWR(`${API_URL}/api/marketing/confirmations${query({ productId, start: range.start, end: range.end })}`, fetcher, { revalidateOnFocus: false, keepPreviousData: true });
    const d = data?.data;
    const t = d?.totals || {};
    const agents = useMemo(() => d?.agents || [], [d]);
    const colorOf = useMemo(() => {
        const m = new Map();
        let i = 0;
        for (const a of agents) m.set(a.name, a.recorded ? AGENT_COLORS[i++ % AGENT_COLORS.length] : NOT_RECORDED);
        return m;
    }, [agents]);
    const orders = useMemo(() => (d?.orders || []).filter((o) => (tab === "all" ? true : tab === "confirmed" ? o.confirmed : !o.confirmed)), [d, tab]);
    const pg = usePagination(orders);
    const leader = agents.find((a) => a.recorded);

    return (
        <div className="pb-14 text-gray-800">
            {/* header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                <div className="flex items-center gap-4 min-w-0">
                    <Link href="/marketing/pnl" className="p-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 shrink-0" title="Back to Ads P&L"><ArrowLeft size={18} /></Link>
                    <span className="w-14 h-14 rounded-xl border border-gray-200 bg-white overflow-hidden shrink-0 inline-flex items-center justify-center shadow-sm">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {d?.product?.image ? <img src={d.product.image} alt="" className="w-full h-full object-cover" /> : productId ? <Package size={20} className="text-gray-300" /> : <UserCheck size={22} className="text-secound" />}
                    </span>
                    <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-secound">Who confirmed the orders</p>
                        <h1 className="text-xl font-bold text-gray-900 truncate">{productId ? d?.product?.name || "…" : "All advertised products"}</h1>
                        <p className="text-xs text-gray-500">{rangeLabel(range)}{!productId && d ? ` · ${d.products} product${d.products === 1 ? "" : "s"} with ad spend` : ""}</p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <select value={productId} onChange={(e) => go({ productId: e.target.value })} className={`${input} w-auto max-w-[260px] cursor-pointer`} aria-label="Product">
                        <option value="">All advertised products</option>
                        {(productData?.data || []).map((p) => <option key={p.id} value={p.id}>{p.productName}</option>)}
                    </select>
                    <DateRangePicker value={range} onChange={setRange} />
                    <Link href="/agent-performance" className={btn.outline}><Headphones size={14} /> Agent Performance</Link>
                </div>
            </div>

            {isLoading && !d ? (
                <LoadingBlock text="Finding who confirmed…" />
            ) : !t.leads ? (
                <div className="bg-white rounded-xl border border-gray-200 shadow-sm"><EmptyState icon={Users} title="No fresh leads in this period" text={productId ? "No orders for this product in the chosen dates." : "No advertised product got orders in the chosen dates. Ad spend has to be entered for a product to appear here."} /></div>
            ) : (
                <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
                        <Stat icon={Users} title="Fresh leads → confirmed" value={<span>{t.leads} <span className="text-gray-300">→</span> {t.confirmed}</span>} sub={`${t.confirmRate}% confirm rate`} color="#2563eb" />
                        <Stat icon={Trophy} title="Top confirmer" value={leader ? leader.name : "—"} sub={leader ? `${leader.confirmed} order${leader.confirmed === 1 ? "" : "s"} · ${leader.share}% of confirmed` : "Nobody recorded yet"} color="#059669" />
                        <Stat icon={Clock} title="Avg time to confirm" value={hoursText(t.avgHoursToConfirm)} sub="from order placed to confirmed" color="#8b5cf6" />
                        <Stat icon={ShieldCheck} title="Confirmer known" value={`${t.recorded} / ${t.confirmed}`} sub={t.confirmed - t.recorded > 0 ? `${t.confirmed - t.recorded} confirmed before tracking started` : "every confirmation is recorded"} color="#f59e0b" />
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
                        <Card className="xl:col-span-2 rounded-xl" title="Confirmed orders by agent" subtitle={`Each bar is one person's confirmed orders${productId ? " for this product" : " for the advertised products"}`}>
                            <div className="px-2 py-4" style={{ height: Math.max(200, agents.length * 46 + 40) }}>
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={agents.map((a) => ({ name: a.name.length > 22 ? `${a.name.slice(0, 21)}…` : a.name, full: a.name, confirmed: a.confirmed }))} layout="vertical" margin={{ top: 4, right: 28, left: 8, bottom: 4 }}>
                                        <CartesianGrid stroke="#eef2f7" horizontal={false} />
                                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#94a3b8" }} tickLine={false} axisLine={false} />
                                        <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 12, fill: "#475569" }} tickLine={false} axisLine={false} />
                                        <Tooltip content={<Tip />} cursor={{ fill: "#f8fafc" }} />
                                        <Bar dataKey="confirmed" radius={4} maxBarSize={24} label={{ position: "right", fontSize: 11, fill: "#475569" }}>
                                            {agents.map((a) => <Cell key={a.name} fill={colorOf.get(a.name)} />)}
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </Card>
                        <div className="grid grid-cols-1 gap-6">
                            <Card className="rounded-xl" title="Fresh leads" subtitle="Where every lead ended up">
                                <Donut
                                    center={`${t.confirmRate}%`}
                                    sub="confirmed"
                                    data={[
                                        { name: "Confirmed", value: t.confirmed, fill: STATUS_COLORS.confirmed },
                                        { name: "Pending", value: t.pending, fill: STATUS_COLORS.pending },
                                        { name: "Cancelled", value: t.cancelled, fill: STATUS_COLORS.cancelled },
                                        { name: "Fake", value: t.fake, fill: STATUS_COLORS.fake },
                                    ]}
                                />
                            </Card>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
                        <Card className="xl:col-span-2 rounded-xl" title="Agent scorecard" subtitle="Confirmed orders, what they were worth and how they ended">
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="bg-gray-50 border-b border-gray-200 text-[10.5px] font-bold uppercase tracking-wider text-gray-500">
                                            <th className="px-4 py-3 text-left">Agent</th>
                                            {["Confirmed", "Share", "Units", "Sales", "Calls", "Delivered", "Returned"].map((h) => <th key={h} className="px-3 py-3 text-right">{h}</th>)}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {agents.map((a) => (
                                            <tr key={a.name} className="hover:bg-gray-50/70">
                                                <td className="px-4 py-3">
                                                    <span className="inline-flex items-center gap-2.5">
                                                        <span className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[11px] font-bold text-white" style={{ background: colorOf.get(a.name) }}>
                                                            {a.recorded ? a.name.slice(0, 1).toUpperCase() : "?"}
                                                        </span>
                                                        <span className={a.recorded ? "font-medium text-gray-900" : "text-gray-400 italic"}>{a.name}</span>
                                                    </span>
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums font-semibold">{a.confirmed}</td>
                                                <td className="px-3 py-3 text-right">
                                                    <div className="flex items-center justify-end gap-2">
                                                        <div className="w-16 h-1.5 rounded-full bg-gray-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${a.share}%`, background: colorOf.get(a.name) }} /></div>
                                                        <span className="tabular-nums text-xs text-gray-600 w-10">{a.share}%</span>
                                                    </div>
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums">{a.units}</td>
                                                <td className="px-3 py-3 text-right tabular-nums">{tk(a.sales)}</td>
                                                <td className="px-3 py-3 text-right tabular-nums">{a.calls || "—"}</td>
                                                <td className="px-3 py-3 text-right tabular-nums text-emerald-700">{a.delivered}</td>
                                                <td className="px-3 py-3 text-right tabular-nums text-rose-700">{a.returned}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </Card>
                        <Card className="rounded-xl" title="Confirmed from" subtitle="Where the confirmation was done">
                            <Donut center={t.confirmed} sub="confirmed" data={(d.via || []).map((v) => ({ name: v.name, value: v.count, fill: VIA_COLORS[v.name] || NOT_RECORDED }))} />
                        </Card>
                    </div>

                    <Card
                        className="rounded-xl"
                        title="Orders"
                        subtitle={`Every fresh lead${productId ? " for this product" : " for the advertised products"} in the period`}
                        actions={
                            <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-xs font-semibold">
                                {[["confirmed", `Confirmed (${t.confirmed})`], ["open", `Not confirmed (${t.leads - t.confirmed})`], ["all", `All (${t.leads})`]].map(([k, l]) => (
                                    <button key={k} type="button" onClick={() => { setTab(k); pg.resetToFirstPage(); }} className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === k ? "bg-white shadow-sm text-gray-900" : "text-gray-500 hover:text-gray-800"}`}>{l}</button>
                                ))}
                            </div>
                        }
                    >
                        <Pagination placement="top" currentPage={pg.currentPage} totalPages={pg.totalPages} onPageChange={pg.setCurrentPage} totalRecords={pg.totalRecords} indexOfFirstRecord={pg.indexOfFirstRecord} indexOfLastRecord={pg.indexOfLastRecord} pageSize={pg.pageSize} onPageSizeChange={pg.setPageSize} label="orders" className="border-b border-gray-100" />
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="bg-gray-50 border-b border-gray-200 text-[10.5px] font-bold uppercase tracking-wider text-gray-500">
                                        <th className="px-4 py-3 text-left">Order</th>
                                        <th className="px-3 py-3 text-left">Customer</th>
                                        <th className="px-3 py-3 text-right">Qty</th>
                                        <th className="px-3 py-3 text-right">Value</th>
                                        <th className="px-3 py-3 text-left">Status</th>
                                        <th className="px-3 py-3 text-left">Confirmed by</th>
                                        <th className="px-3 py-3 text-left">From</th>
                                        <th className="px-3 py-3 text-right">Time to confirm</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {pg.currentRecords.map((o) => (
                                        <tr key={o.id} className="hover:bg-gray-50/70">
                                            <td className="px-4 py-3">
                                                <p className="font-semibold text-gray-900">{o.orderNumber}</p>
                                                <p className="text-[11px] text-gray-400">{fmtDateTime(o.orderDate)}</p>
                                            </td>
                                            <td className="px-3 py-3">
                                                <p className="text-gray-800">{o.customer || "—"}</p>
                                                <p className="text-[11px] text-gray-400 tabular-nums">{o.phone}</p>
                                            </td>
                                            <td className="px-3 py-3 text-right tabular-nums">{o.qty}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{tk(o.sale)}</td>
                                            <td className="px-3 py-3">
                                                <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_PILL[o.status] || (o.confirmed ? "bg-blue-50 text-blue-700" : "bg-gray-100 text-gray-600")}`}>{o.status}</span>
                                            </td>
                                            <td className="px-3 py-3">
                                                {o.confirmedBy ? (
                                                    <span className="inline-flex items-center gap-1.5 font-medium text-gray-900">
                                                        <span className="w-2 h-2 rounded-full" style={{ background: colorOf.get(o.confirmedBy) || "#2563eb" }} />{o.confirmedBy}
                                                    </span>
                                                ) : o.confirmed ? <span className="text-gray-400 italic text-xs">Not recorded</span> : <span className="text-gray-300">—</span>}
                                                {o.confirmedAt && <p className="text-[11px] text-gray-400">{fmtDateTime(o.confirmedAt)}</p>}
                                            </td>
                                            <td className="px-3 py-3 text-xs text-gray-600">{o.via || "—"}</td>
                                            <td className="px-3 py-3 text-right tabular-nums text-gray-700">{hoursText(o.hoursToConfirm)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <Pagination currentPage={pg.currentPage} totalPages={pg.totalPages} onPageChange={pg.setCurrentPage} totalRecords={pg.totalRecords} indexOfFirstRecord={pg.indexOfFirstRecord} indexOfLastRecord={pg.indexOfLastRecord} pageSize={pg.pageSize} onPageSizeChange={pg.setPageSize} hideSize label="orders" className="border-t border-gray-100 px-4 py-3" />
                    </Card>

                    <div className="mt-4 flex items-start gap-2 text-[11px] text-gray-500 leading-relaxed">
                        <Info size={13} className="mt-0.5 shrink-0" />
                        <p>
                            <b>Confirmed by</b> is saved the moment someone moves an order out of Pending, from Online Orders or from a Follow-up call. For orders confirmed before this tracking started, the agent comes from the follow-up call log; when there is none it shows <i>Not recorded</i>.
                            <b> Calls</b> are follow-up calls made on these orders. <b>Time to confirm</b> runs from the order being placed to its confirmation.
                        </p>
                    </div>
                </>
            )}
        </div>
    );
}

export default function ConfirmationsPage() {
    return (
        <ProtectedRoute requiredPermission="marketing.agent_confirmations_view">
            <Suspense fallback={<LoadingBlock text="Loading…" />}>
                <ConfirmationsView />
            </Suspense>
        </ProtectedRoute>
    );
}
