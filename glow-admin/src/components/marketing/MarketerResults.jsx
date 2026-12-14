"use client";

// What the marketer's ads brought in: fresh leads and confirmations per product and per day.
// Counts and the marketer's own dollars only; no taka, sales or profit.
import useSWR from "swr";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, PieChart, Pie, Cell } from "recharts";
import { Users, UserCheck, Target, MousePointerClick, Package } from "lucide-react";
import { fetcher } from "@/utils/authHeader";
import { query } from "@/lib/inventory";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const usd = (n) => (n === null || n === undefined ? "—" : `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const dayLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
const STATUS = [
    { key: "confirmed", name: "Confirmed", fill: "#059669" },
    { key: "pending", name: "Pending", fill: "#f59e0b" },
    { key: "cancelled", name: "Cancelled", fill: "#e11d48" },
    { key: "fake", name: "Fake", fill: "#64748b" },
];

function Tip({ active, payload, label }) {
    if (!active || !payload?.length) return null;
    return (
        <div className="bg-white border border-gray-200 rounded-lg shadow-lg px-3 py-2 text-xs">
            {label && <p className="font-semibold text-gray-900 mb-1">{label}</p>}
            {payload.map((p) => (
                <p key={p.dataKey || p.name} className="flex items-center justify-between gap-4 text-gray-600">
                    <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: p.color || p.payload?.fill }} />{p.name}</span>
                    <span className="font-semibold text-gray-900 tabular-nums">{p.value}</span>
                </p>
            ))}
        </div>
    );
}

function Stat({ icon: Icon, title, value, sub, color, children }) {
    return (
        <div className="relative overflow-hidden bg-white rounded-xl border border-gray-200 shadow-sm p-4">
            <div className="absolute inset-x-0 top-0 h-1" style={{ background: color }} />
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wider text-gray-500">{title}</p>
                    <p className="text-xl font-bold tabular-nums text-gray-900 mt-1">{value}</p>
                    {sub && <p className="text-[11px] text-gray-400 truncate">{sub}</p>}
                </div>
                <span className="p-2 rounded-lg shrink-0" style={{ background: `${color}14`, color }}><Icon size={16} /></span>
            </div>
            {children}
        </div>
    );
}

export default function MarketerResults({ range, productId = "" }) {
    const { data } = useSWR(`${API_URL}/api/marketing/my-results${query({ start: range.start, end: range.end, productId })}`, fetcher, { revalidateOnFocus: false, keepPreviousData: true });
    const r = data?.data;
    if (!r || !r.products.length) return null;
    const t = r.totals;
    const pie = STATUS.map((s) => ({ name: s.name, value: t[s.key] || 0, fill: s.fill })).filter((d) => d.value);
    const series = r.series.map((d) => ({ ...d, label: dayLabel(d.date) }));

    return (
        <div className="mb-6 space-y-4">
            <div className="flex items-end justify-between">
                <div>
                    <p className="text-sm font-semibold text-gray-900">{r.mine ? "What my ads brought in" : "What the ads brought in"}</p>
                    <p className="text-xs text-gray-500">Fresh leads (orders placed) and how many the team confirmed, for the advertised products</p>
                </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <Stat icon={Users} title="Fresh leads" value={t.leads} sub={`${t.pending} still pending`} color="#2563eb" />
                <Stat icon={UserCheck} title="Confirmed" value={t.confirmed} sub={`${t.confirmRate}% of fresh leads`} color="#059669">
                    <div className="mt-2.5 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.min(100, t.confirmRate)}%` }} />
                    </div>
                </Stat>
                <Stat icon={MousePointerClick} title="Cost per lead" value={usd(t.perLeadUsd)} sub={`${usd(t.usd)} spent`} color="#f97316" />
                <Stat icon={Target} title="Cost per confirmed" value={usd(t.perConfirmUsd)} sub="dollars per confirmed order" color="#8b5cf6" />
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                <div className="xl:col-span-2 bg-white rounded-xl border border-gray-200 shadow-sm">
                    <div className="px-5 pt-4">
                        <p className="text-sm font-semibold text-gray-900">Leads per day</p>
                        <p className="text-xs text-gray-500">Fresh leads and the ones confirmed, by the day the order came in</p>
                    </div>
                    <div className="h-60 px-2 py-3">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barGap={2}>
                                <CartesianGrid stroke="#eef2f7" vertical={false} />
                                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#94a3b8" }} tickLine={false} axisLine={{ stroke: "#eef2f7" }} minTickGap={12} />
                                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#94a3b8" }} tickLine={false} axisLine={false} width={32} />
                                <Tooltip content={<Tip />} cursor={{ fill: "#f8fafc" }} />
                                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 6 }} />
                                <Bar dataKey="leads" name="Fresh leads" fill="#93c5fd" radius={[4, 4, 0, 0]} maxBarSize={20} />
                                <Bar dataKey="confirmed" name="Confirmed" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={20} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
                    <div className="px-5 pt-4">
                        <p className="text-sm font-semibold text-gray-900">Lead to confirm</p>
                        <p className="text-xs text-gray-500">Where every fresh lead ended up</p>
                    </div>
                    <div className="relative h-44">
                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                                <Pie data={pie} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="88%" paddingAngle={pie.length > 1 ? 2 : 0} stroke="#fff" strokeWidth={2} startAngle={90} endAngle={-270}>
                                    {pie.map((d) => <Cell key={d.name} fill={d.fill} />)}
                                </Pie>
                                <Tooltip content={<Tip />} />
                            </PieChart>
                        </ResponsiveContainer>
                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                            <span className="text-2xl font-bold tabular-nums text-gray-900">{t.confirmRate}%</span>
                            <span className="text-[11px] text-gray-500">confirmed</span>
                        </div>
                    </div>
                    <div className="px-5 pb-4 space-y-1.5">
                        <div className="flex items-center justify-between text-xs pb-1.5 border-b border-gray-100">
                            <span className="inline-flex items-center gap-2 font-semibold text-gray-800"><span className="w-2.5 h-2.5 rounded-full bg-blue-300" />Fresh leads</span>
                            <span className="tabular-nums font-bold text-gray-900">{t.leads}</span>
                        </div>
                        {STATUS.map((s) => (
                            <div key={s.key} className="flex items-center justify-between text-xs">
                                <span className="inline-flex items-center gap-2 text-gray-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: s.fill }} />{s.name}</span>
                                <span className="tabular-nums font-semibold text-gray-900">{t[s.key]} <span className="text-gray-400 font-normal">· {t.leads ? Math.round((t[s.key] / t.leads) * 100) : 0}%</span></span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="px-5 py-3 border-b border-gray-100">
                    <p className="text-sm font-semibold text-gray-900">By product</p>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="bg-gray-50 border-b border-gray-200 text-[10.5px] font-bold uppercase tracking-wider text-gray-500">
                                <th className="px-4 py-2.5 text-left">Product</th>
                                {["Ad cost $", "Fresh leads", "Confirmed", "Confirm %", "Pending", "Cancelled", "Fake", "Per lead $", "Per confirm $"].map((h) => <th key={h} className="px-3 py-2.5 text-right whitespace-nowrap">{h}</th>)}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {r.products.map((p) => (
                                <tr key={p.productId} className="hover:bg-gray-50/70">
                                    <td className="px-4 py-2.5">
                                        <span className="flex items-center gap-2.5">
                                            <span className="w-8 h-8 rounded-md border border-gray-100 bg-gray-50 overflow-hidden shrink-0 inline-flex items-center justify-center">
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                {p.image ? <img src={p.image} alt="" className="w-full h-full object-cover" /> : <Package size={14} className="text-gray-300" />}
                                            </span>
                                            <span className="font-medium text-gray-900 max-w-[240px] truncate" title={p.name}>{p.name}</span>
                                        </span>
                                    </td>
                                    <td className="px-3 py-2.5 text-right tabular-nums">{usd(p.usd)}</td>
                                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{p.leads}</td>
                                    <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-emerald-700">{p.confirmed}</td>
                                    <td className="px-3 py-2.5 text-right">
                                        <span className={`inline-block min-w-[52px] px-1.5 py-0.5 rounded text-xs font-semibold ${p.confirmRate >= 70 ? "bg-emerald-50 text-emerald-700" : p.confirmRate >= 40 ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}>{p.confirmRate}%</span>
                                    </td>
                                    <td className="px-3 py-2.5 text-right tabular-nums text-amber-700">{p.pending}</td>
                                    <td className="px-3 py-2.5 text-right tabular-nums text-rose-700">{p.cancelled}</td>
                                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">{p.fake}</td>
                                    <td className="px-3 py-2.5 text-right tabular-nums">{usd(p.perLeadUsd)}</td>
                                    <td className="px-3 py-2.5 text-right tabular-nums">{usd(p.perConfirmUsd)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
