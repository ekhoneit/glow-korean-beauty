"use client";

// Google tab of Ads Manager: Google Ads (Search, YouTube, Display, Performance Max) as GA4 reports them.
import { useEffect, useMemo } from "react";
import useSWR from "swr";
import Link from "next/link";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { Wallet, MousePointerClick, Eye, Percent, Coins, Gauge, Users, ShoppingBag, BadgeDollarSign, TrendingUp, Plug, Link2, Loader2 } from "lucide-react";
import { fetcher } from "@/utils/authHeader";
import { query } from "@/lib/inventory";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import { Card, LoadingBlock, EmptyState, btn } from "@/components/inventory/InventoryUI";
import { Kpi, Delta, ChartTip, Note, moneyKit, int, dec, pct, compact, dayLabel } from "./shared";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const C = { cost: "#b88348", grid: "#eef2f7", axis: "#94a3b8" };
// fixed colour per network, never by rank
const NETWORK_COLORS = {
    "Google Search": "#2563eb",
    "Search partners": "#60a5fa",
    YouTube: "#dc2626",
    "Display (websites & apps)": "#f59e0b",
    "Performance Max / multi-network": "#7c3aed",
    "App campaigns": "#0891b2",
    Social: "#db2777",
};

export default function GoogleAdsView({ range, search, usdRate, onData }) {
    const key = `${API_URL}/api/ads-manager/google/overview${query({ start: range.start, end: range.end })}`;
    const { data, error, isLoading, isValidating } = useSWR(key, fetcher, { revalidateOnFocus: false, keepPreviousData: true, shouldRetryOnError: false });
    const g = data?.data;
    useEffect(() => { onData?.(g || null); }, [g, onData]);

    const rows = useMemo(() => {
        const list = g?.campaigns || [];
        const t = (search || "").toLowerCase();
        return t ? list.filter((c) => [c.name, c.type, c.id].some((x) => String(x || "").toLowerCase().includes(t))) : list;
    }, [g, search]);
    const pg = usePagination(rows);
    const daily = useMemo(() => (g?.daily || []).map((d) => ({ ...d, label: dayLabel(d.date) })), [g]);

    if (error) {
        const notConnected = error?.info?.notConnected || /not connected/i.test(error.message || "");
        return notConnected ? (
            <EmptyState icon={Plug} title="Google Analytics is not connected"
                text="Google ad results come through Google Analytics (GA4). Connect GA4 once, then link your Google Ads account to it."
                action={<Link href="/tracking-settings" className={btn.primary}>Connect Google Analytics</Link>} />
        ) : (
            <Note tone="error"><b>Google did not send the data.</b> {error.message}</Note>
        );
    }
    if (isLoading && !g) return <LoadingBlock text="Reading Google Ads results from Google Analytics…" />;
    if (!g) return null;

    if (!g.linked) {
        return (
            <div className="space-y-4">
                <EmptyState icon={Link2} title="No Google Ads data in these dates"
                    text="Either no Google / YouTube ad ran in this period, or the Google Ads account is not linked to Google Analytics yet." />
                <div className="bg-white rounded-xl border border-gray-200 p-5 text-sm">
                    <p className="font-semibold text-gray-900 mb-2">Link Google Ads to Google Analytics (one time, 2 minutes)</p>
                    <ol className="list-decimal pl-5 space-y-1 text-gray-600 font-hind text-[13px] leading-relaxed">
                        <li>Google Analytics খুলুন → নিচে বাঁয়ে <b>Admin</b> (গিয়ার আইকন)।</li>
                        <li><b>Product links → Google Ads links</b> → <b>Link</b> চাপুন।</li>
                        <li>আপনার Google Ads অ্যাকাউন্ট বাছুন → Next → <b>Enable auto-tagging</b> চালু রাখুন → Submit।</li>
                        <li>লিংক করার দিন থেকে খরচ, ক্লিক ও ইমপ্রেশন এখানে আসবে (সাধারণত ২৪ ঘণ্টার মধ্যে)। লিংকের আগের দিনের হিসাব Google Analytics-এ থাকে না।</li>
                    </ol>
                </div>
            </div>
        );
    }

    const m = moneyKit(g.currency, usdRate);
    const t = g.totals || {};
    const p = g.previous || null;
    const sub = (v) => (m.isTaka ? null : m.taka(v) || null);
    const netTotal = (g.networks || []).reduce((a, n) => a + n.cost, 0);

    const kpis = [
        { title: "Total ad cost", value: m.money(t.cost), sub: sub(t.cost) && `≈ ${sub(t.cost)}`, icon: Wallet, accent: C.cost, delta: <Delta cur={t.cost} prev={p?.cost} invert />, hint: "Google ও YouTube বিজ্ঞাপনে মোট খরচ" },
        { title: "Clicks", value: int(t.clicks), icon: MousePointerClick, accent: "#2563eb", delta: <Delta cur={t.clicks} prev={p?.clicks} />, hint: "কতবার মানুষ বিজ্ঞাপনে ক্লিক করেছে" },
        { title: "Impressions", value: compact(t.impressions), sub: `${int(t.impressions)} times`, icon: Eye, accent: "#9333ea", delta: <Delta cur={t.impressions} prev={p?.impressions} />, hint: "বিজ্ঞাপন মোট কতবার দেখানো হয়েছে" },
        { title: "CTR", value: t.impressions ? pct(t.ctr) : "—", icon: Percent, accent: "#0891b2", delta: <Delta cur={t.ctr} prev={p?.ctr} />, hint: "১০০ বার দেখানোয় কতবার ক্লিক" },
        { title: "Cost per click", value: t.clicks ? m.money(t.cpc) : "—", sub: t.clicks ? sub(t.cpc) : null, icon: Coins, accent: "#ca8a04", delta: <Delta cur={t.cpc} prev={p?.cpc} invert />, hint: "একটি ক্লিক পেতে গড়ে কত খরচ" },
        { title: "CPM", value: t.impressions ? m.money(t.cpm) : "—", sub: t.impressions ? sub(t.cpm) : null, icon: Gauge, accent: "#64748b", delta: <Delta cur={t.cpm} prev={p?.cpm} invert />, hint: "১০০০ বার দেখাতে কত খরচ" },
        { title: "Website visits", value: int(t.sessions), icon: Users, accent: "#db2777", hint: "বিজ্ঞাপন থেকে কতবার মানুষ ওয়েবসাইটে এসেছে" },
        { title: "Purchases", value: int(t.purchases), sub: t.purchases ? `${m.money(t.costPerPurchase)} per purchase` : null, icon: ShoppingBag, accent: "#059669", hint: "বিজ্ঞাপন থেকে আসা মানুষ কতগুলো অর্ডার করেছে" },
        { title: "Sales value", value: m.money(t.revenue), sub: sub(t.revenue), icon: BadgeDollarSign, accent: "#047857", hint: "ওই অর্ডারগুলোর মোট দাম (Google Analytics-এর হিসাবে)" },
        { title: "ROAS", value: t.cost ? `${dec(t.roas)}x` : "—", sub: t.cost ? `${m.money(1)} → ${m.money(t.roas)} sales` : null, icon: TrendingUp, accent: t.roas >= 1 ? "#059669" : "#e11d48", hint: "১ টাকা খরচে কত টাকার বিক্রি — ১-এর বেশি হলে ভালো" },
    ];

    return (
        <div className="space-y-6">
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
                <span className="text-gray-500">Source <b className="text-gray-900">Google Analytics (GA4)</b> · linked Google Ads</span>
                <span className="text-gray-500">Currency <b className="text-gray-900">{m.cur}</b>{m.rate && !m.isTaka ? <span className="text-gray-400"> · ৳{dec(m.rate)} per $1</span> : null}</span>
                <span className="ml-auto text-gray-400 inline-flex items-center gap-1">
                    {isValidating && <Loader2 size={12} className="animate-spin" />}
                    Updated {new Date(g.fetchedAt).toLocaleTimeString()}
                </span>
            </div>
            <Note>Google Analytics gives cost and results for each Google campaign, but not its on / off status, budget or start date. Those stay in Google Ads.</Note>
            {g.siteError && <Note tone="warn">Visits and purchases could not be read: {g.siteError}</Note>}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {kpis.map((k) => <Kpi key={k.title} {...k} delta={p ? k.delta : null} />)}
            </div>
            {p && <p className="-mt-3 text-[11px] text-gray-400">Arrows compare with the previous {g.range.days} days. Green is better, red is worse.</p>}

            <div className="grid lg:grid-cols-3 gap-6">
                <Card title="Cost per day" subtitle={`In ${m.cur}`} className="lg:col-span-2" bodyClass="p-5">
                    <div className="h-72">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                                <CartesianGrid stroke={C.grid} vertical={false} />
                                <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} minTickGap={16} />
                                <YAxis tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} width={56} tickFormatter={(v) => `${m.symbol}${compact(v)}`} />
                                <Tooltip cursor={{ fill: "#f8fafc" }} content={<ChartTip format={(v) => `${m.money(v)}${m.taka(v) && !m.isTaka ? ` (${m.taka(v)})` : ""}`} />} />
                                <Bar isAnimationActive={false} dataKey="cost" name="Cost" fill={C.cost} radius={[4, 4, 0, 0]} maxBarSize={36} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </Card>
                <Card title="Where the money went" subtitle="Google Search, YouTube, Display and more" bodyClass="p-5">
                    {!g.networks?.length ? <p className="text-sm text-gray-400">No network data.</p> : (
                        <div className="space-y-3">
                            {g.networks.map((n) => {
                                const share = netTotal ? (n.cost / netTotal) * 100 : 0;
                                return (
                                    <div key={n.name}>
                                        <div className="flex items-baseline justify-between gap-3 text-xs mb-1">
                                            <span className="inline-flex items-center gap-1.5 font-semibold text-gray-700">
                                                <span className="w-2 h-2 rounded-full" style={{ background: NETWORK_COLORS[n.name] || "#94a3b8" }} />{n.name}
                                            </span>
                                            <span className="tabular-nums font-semibold text-gray-900">{m.money(n.cost)} <span className="font-normal text-gray-400">{share.toFixed(1)}%</span></span>
                                        </div>
                                        <div className="h-2.5 rounded-full bg-gray-100 overflow-hidden">
                                            <div className="h-full rounded-full" style={{ width: `${Math.max(n.cost ? 1.5 : 0, share)}%`, background: NETWORK_COLORS[n.name] || "#94a3b8" }} />
                                        </div>
                                        <p className="text-[11px] text-gray-400 mt-0.5 tabular-nums">{int(n.clicks)} clicks · {compact(n.impressions)} impressions</p>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </Card>
            </div>

            <Card bodyClass="p-0" title="Google campaigns" subtitle="Every Google / YouTube campaign that ran in these dates">
                {!rows.length ? <EmptyState title="No campaign matches the search" /> : (
                    <>
                        <Pagination placement="top" currentPage={pg.currentPage} totalPages={pg.totalPages} onPageChange={pg.setCurrentPage} totalRecords={pg.totalRecords} indexOfFirstRecord={pg.indexOfFirstRecord} indexOfLastRecord={pg.indexOfLastRecord} pageSize={pg.pageSize} onPageSizeChange={pg.setPageSize} label="campaigns" className="border-b border-gray-100" />
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="bg-gray-50 border-b border-gray-200 text-[10.5px] font-bold uppercase tracking-wider text-gray-500">
                                        <th className="px-4 py-3 text-left min-w-[240px]">Campaign</th>
                                        <th className="px-3 py-3 text-left">Type</th>
                                        <th className="px-3 py-3 text-right">Cost</th>
                                        <th className="px-3 py-3 text-right">Clicks</th>
                                        <th className="px-3 py-3 text-right">Impr.</th>
                                        <th className="px-3 py-3 text-right">CTR</th>
                                        <th className="px-3 py-3 text-right">CPC</th>
                                        <th className="px-3 py-3 text-right">Visits</th>
                                        <th className="px-3 py-3 text-right">Purchases</th>
                                        <th className="px-3 py-3 text-right whitespace-nowrap">Sales value</th>
                                        <th className="px-3 py-3 text-right">ROAS</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {pg.currentRecords.map((c) => (
                                        <tr key={c.id} className="hover:bg-amber-50/30">
                                            <td className="px-4 py-3"><p className="font-semibold text-gray-900 line-clamp-2">{c.name}</p><p className="text-[11px] text-gray-400">ID {c.id}</p></td>
                                            <td className="px-3 py-3 text-xs text-gray-600 whitespace-nowrap">{c.type}</td>
                                            <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap"><span className="font-semibold text-gray-900">{m.money(c.cost)}</span>{!m.isTaka && m.rate ? <p className="text-[11px] text-gray-400">{m.taka(c.cost)}</p> : null}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{int(c.clicks)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{compact(c.impressions)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{c.impressions ? pct(c.ctr) : "—"}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{c.clicks ? m.money(c.cpc) : "—"}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{int(c.sessions)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{int(c.purchases)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{m.money(c.revenue)}</td>
                                            <td className={`px-3 py-3 text-right tabular-nums font-semibold ${c.roas >= 1 ? "text-emerald-700" : c.revenue ? "text-rose-600" : "text-gray-400"}`}>{c.revenue ? `${dec(c.roas)}x` : "—"}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <Pagination currentPage={pg.currentPage} totalPages={pg.totalPages} onPageChange={pg.setCurrentPage} totalRecords={pg.totalRecords} indexOfFirstRecord={pg.indexOfFirstRecord} indexOfLastRecord={pg.indexOfLastRecord} pageSize={pg.pageSize} onPageSizeChange={pg.setPageSize} hideSize label="campaigns" className="border-t border-gray-100 px-4 py-3" />
                    </>
                )}
            </Card>
        </div>
    );
}
