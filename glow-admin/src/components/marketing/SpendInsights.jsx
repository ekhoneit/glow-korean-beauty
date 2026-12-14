"use client";

// Spend-only charts for the Ad Spend Entry page: what was entered, when, where and on which product.
// No sales or profit here: marketers see their own spend, the P&L stays with the owners.
import { useMemo } from "react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, PieChart, Pie, Cell } from "recharts";
import { DollarSign, CalendarCheck, TrendingUp, Package, AlertTriangle } from "lucide-react";

const PLATFORM_COLORS = { Facebook: "#2563eb", Instagram: "#db2777", TikTok: "#0f172a", Google: "#f59e0b", YouTube: "#dc2626", Other: "#94a3b8" };
const DAY = 86400000;
const usd = (n) => `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const asDate = (d) => new Date(`${d}T00:00:00Z`);
const addDays = (d, n) => new Date(asDate(d).getTime() + n * DAY).toISOString().slice(0, 10);
const dayLabel = (d) => asDate(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });

function Tip({ active, payload, label }) {
    if (!active || !payload?.length) return null;
    return (
        <div className="bg-white border border-gray-200 rounded-lg shadow-lg px-3 py-2 text-xs">
            {label && <p className="font-semibold text-gray-900 mb-1">{label}</p>}
            {payload.filter((p) => p.value).map((p) => (
                <p key={p.dataKey || p.name} className="flex items-center justify-between gap-4 text-gray-600">
                    <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: p.color || p.payload?.fill }} />{p.name}</span>
                    <span className="font-semibold text-gray-900 tabular-nums">{usd(p.value)}</span>
                </p>
            ))}
        </div>
    );
}

function Mini({ icon: Icon, title, value, sub, color }) {
    return (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-gray-500">{title}</p>
                <p className="text-xl font-bold tabular-nums text-gray-900 mt-1 truncate">{value}</p>
                {sub && <p className="text-[11px] text-gray-400 truncate">{sub}</p>}
            </div>
            <span className="p-2 rounded-lg shrink-0" style={{ background: `${color}14`, color }}><Icon size={16} /></span>
        </div>
    );
}

export default function SpendInsights({ entries = [], range, today, mine }) {
    const calc = useMemo(() => {
        const days = [];
        for (let d = range.start; d <= range.end; d = addDays(d, 1)) days.push(d);
        const byDay = new Map(days.map((d) => [d, { date: d, label: dayLabel(d) }]));
        const platforms = new Map();
        const products = new Map();
        let total = 0;
        for (const e of entries) {
            const perDay = e.usdAmount / Math.max(1, e.days);
            for (let d = e.startDate; d <= e.endDate; d = addDays(d, 1)) {
                const row = byDay.get(d);
                if (!row) continue;
                row[e.platform] = (row[e.platform] || 0) + perDay;
                total += perDay;
                platforms.set(e.platform, (platforms.get(e.platform) || 0) + perDay);
                const p = products.get(e.productId) || { name: e.productName, usd: 0 };
                p.usd += perDay;
                products.set(e.productId, p);
            }
        }
        const series = [...byDay.values()];
        const hasSpend = (r) => Object.keys(r).length > 2; // more than date + label
        const covered = series.filter(hasSpend).length;
        const missing = days.filter((d) => d < today && !hasSpend(byDay.get(d)));
        return {
            series,
            total,
            covered,
            days: days.length,
            missing,
            platformList: [...platforms.entries()].map(([name, value]) => ({ name, value, fill: PLATFORM_COLORS[name] || PLATFORM_COLORS.Other })).sort((a, b) => b.value - a.value),
            productList: [...products.values()].sort((a, b) => b.usd - a.usd).slice(0, 6).map((p) => ({ ...p, short: p.name.length > 24 ? `${p.name.slice(0, 23)}…` : p.name })),
            usedPlatforms: [...platforms.keys()],
        };
    }, [entries, range.start, range.end, today]);

    if (!entries.length) return null;
    const avg = calc.covered ? calc.total / calc.covered : 0;

    return (
        <div className="mb-6 space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <Mini icon={DollarSign} title={mine ? "My ad spend" : "Ad spend"} value={usd(calc.total)} sub={`${entries.length} entr${entries.length === 1 ? "y" : "ies"} in this period`} color="#f97316" />
                <Mini icon={TrendingUp} title="Average per day" value={usd(avg)} sub="on days with spend" color="#2563eb" />
                <Mini icon={CalendarCheck} title="Days covered" value={`${calc.covered} / ${calc.days}`} sub={calc.missing.length ? `${calc.missing.length} finished day${calc.missing.length === 1 ? "" : "s"} without an entry` : "every finished day has an entry"} color={calc.missing.length ? "#f59e0b" : "#059669"} />
                <Mini icon={Package} title="Products advertised" value={calc.productList.length} sub={calc.productList[0] ? `Most: ${calc.productList[0].short}` : ""} color="#8b5cf6" />
            </div>

            {calc.missing.length > 0 && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
                    <AlertTriangle size={15} className="mt-px shrink-0 text-amber-500" />
                    <p><b>No entry yet for:</b> {calc.missing.slice(-10).map(dayLabel).join(", ")}{calc.missing.length > 10 ? ` and ${calc.missing.length - 10} earlier` : ""}. If ads ran on those days, add them so the numbers stay right.</p>
                </div>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                <div className="xl:col-span-2 bg-white rounded-xl border border-gray-200 shadow-sm">
                    <div className="px-5 pt-4">
                        <p className="text-sm font-semibold text-gray-900">Daily spend</p>
                        <p className="text-xs text-gray-500">Dollars per day by platform (weekly and monthly entries spread over their days)</p>
                    </div>
                    <div className="h-60 px-2 py-3">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={calc.series} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                                <CartesianGrid stroke="#eef2f7" vertical={false} />
                                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#94a3b8" }} tickLine={false} axisLine={{ stroke: "#eef2f7" }} minTickGap={12} />
                                <YAxis tickFormatter={(v) => `$${v}`} tick={{ fontSize: 11, fill: "#94a3b8" }} tickLine={false} axisLine={false} width={44} />
                                <Tooltip content={<Tip />} cursor={{ fill: "#f8fafc" }} />
                                {calc.usedPlatforms.map((p, i) => (
                                    <Bar key={p} dataKey={p} name={p} stackId="s" fill={PLATFORM_COLORS[p] || PLATFORM_COLORS.Other} radius={i === calc.usedPlatforms.length - 1 ? [4, 4, 0, 0] : 0} maxBarSize={26} />
                                ))}
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
                    <div className="px-5 pt-4">
                        <p className="text-sm font-semibold text-gray-900">By platform</p>
                        <p className="text-xs text-gray-500">Share of the dollars</p>
                    </div>
                    <div className="h-40">
                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                                <Pie data={calc.platformList} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="88%" paddingAngle={calc.platformList.length > 1 ? 2 : 0} stroke="#fff" strokeWidth={2}>
                                    {calc.platformList.map((d) => <Cell key={d.name} fill={d.fill} />)}
                                </Pie>
                                <Tooltip content={<Tip />} />
                            </PieChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="px-5 pb-4 space-y-1.5">
                        {calc.platformList.map((d) => (
                            <div key={d.name} className="flex items-center justify-between text-xs">
                                <span className="inline-flex items-center gap-2 text-gray-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: d.fill }} />{d.name}</span>
                                <span className="tabular-nums font-semibold text-gray-900">{usd(d.value)} <span className="text-gray-400 font-normal">· {calc.total ? Math.round((d.value / calc.total) * 100) : 0}%</span></span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {calc.productList.length > 1 && (
                <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
                    <div className="px-5 pt-4">
                        <p className="text-sm font-semibold text-gray-900">By product</p>
                        <p className="text-xs text-gray-500">Where the dollars went (top 6)</p>
                    </div>
                    <div className="px-2 py-3" style={{ height: calc.productList.length * 38 + 30 }}>
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={calc.productList} layout="vertical" margin={{ top: 0, right: 40, left: 8, bottom: 0 }}>
                                <XAxis type="number" hide />
                                <YAxis type="category" dataKey="short" width={180} tick={{ fontSize: 11, fill: "#475569" }} tickLine={false} axisLine={false} />
                                <Tooltip content={<Tip />} cursor={{ fill: "#f8fafc" }} />
                                <Bar dataKey="usd" name="Spend" fill="#f97316" radius={4} maxBarSize={20} label={{ position: "right", fontSize: 11, fill: "#475569", formatter: (v) => usd(v) }} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            )}
        </div>
    );
}
