"use client";

// Meta (Facebook + Instagram) tab of Ads Manager: read live from the Marketing API for the chosen dates.
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";
import {
    Wallet, ShoppingBag, Receipt, BadgeDollarSign, TrendingUp, MessageCircle, MessagesSquare, Users, Eye,
    MousePointerClick, Percent, Coins, Gauge, Repeat, ShoppingCart, CreditCard, ChevronRight, ImageOff, Loader2, Plug, X,
} from "lucide-react";
import { fetcher } from "@/utils/authHeader";
import { query } from "@/lib/inventory";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import { Card, LoadingBlock, EmptyState, btn } from "@/components/inventory/InventoryUI";
import { Kpi, Delta, StatusBadge, STATUS, ChartTip, Note, Funnel, moneyKit, int, dec, pct, compact, fmtDate, dayLabel, monthLabel } from "./shared";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const C = { spend: "#b88348", purchases: "#059669", messages: "#0284c7", grid: "#eef2f7", axis: "#94a3b8" };

const LEVELS = [
    { id: "campaign", label: "Campaigns", bn: "ক্যাম্পেইন" },
    { id: "adset", label: "Ad sets", bn: "অ্যাড সেট" },
    { id: "ad", label: "Ads", bn: "অ্যাড" },
];
const SORTS = [
    { id: "spend", label: "Spend: high to low" },
    { id: "results", label: "Results: high to low" },
    { id: "cpr", label: "Cost per result: low to high" },
    { id: "roas", label: "ROAS: high to low" },
    { id: "newest", label: "Newest first" },
];

const matches = (row, search, status) => {
    if (status !== "all" && row.statusGroup !== status) return false;
    if (!search) return true;
    const t = search.toLowerCase();
    return [row.name, row.campaignName, row.adsetName, row.id].some((x) => String(x || "").toLowerCase().includes(t));
};

function sortRows(rows, sort) {
    const r = [...rows];
    if (sort === "results") return r.sort((a, b) => (b.result?.count || 0) - (a.result?.count || 0));
    if (sort === "cpr") return r.sort((a, b) => (a.result?.cost || Infinity) - (b.result?.cost || Infinity));
    if (sort === "roas") return r.sort((a, b) => b.roas - a.roas);
    if (sort === "newest") return r.sort((a, b) => String(b.startTime || b.createdTime || "").localeCompare(String(a.startTime || a.createdTime || "")));
    return r.sort((a, b) => b.spend - a.spend);
}

function totalOf(rows) {
    const t = rows.reduce((a, r) => {
        a.spend += r.spend; a.purchases += r.purchases; a.purchaseValue += r.purchaseValue; a.impressions += r.impressions;
        a.linkClicks += r.linkClicks; a.messages += r.messages; a.reach += r.reach;
        return a;
    }, { spend: 0, purchases: 0, purchaseValue: 0, impressions: 0, linkClicks: 0, messages: 0, reach: 0 });
    t.roas = t.spend ? t.purchaseValue / t.spend : 0;
    t.ctr = t.impressions ? (t.linkClicks / t.impressions) * 100 : 0;
    t.cpc = t.linkClicks ? t.spend / t.linkClicks : 0;
    return t;
}

export default function MetaAdsView({ range, search, status, usdRate, refreshTick, onData }) {
    const key = `${API_URL}/api/ads-manager/meta/overview${query({ start: range.start, end: range.end })}`;
    const { data, error, isLoading, isValidating, mutate } = useSWR(key, fetcher, { revalidateOnFocus: false, keepPreviousData: true, shouldRetryOnError: false });
    const ov = data?.data;

    // Refresh button: ask the server to skip its short cache once, then show the fresh answer
    useEffect(() => {
        if (!refreshTick) return;
        mutate(fetcher(`${key}${key.includes("?") ? "&" : "?"}refresh=1`), { revalidate: false }).catch(() => {});
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refreshTick]);

    useEffect(() => { onData?.(ov || null); }, [ov, onData]);

    const [level, setLevel] = useState("campaign");
    const [campaign, setCampaign] = useState(null); // { id, name } to drill into
    const [sort, setSort] = useState("spend");

    const bdKey = level !== "campaign" && ov
        ? `${API_URL}/api/ads-manager/meta/breakdown${query({ level, start: range.start, end: range.end, campaignId: campaign?.id || "" })}`
        : null;
    const { data: bdData, error: bdError, isLoading: bdLoading } = useSWR(bdKey, fetcher, { revalidateOnFocus: false, keepPreviousData: false, shouldRetryOnError: false });

    const m = moneyKit(ov?.account?.currency, usdRate);
    const t = ov?.totals || {};
    const p = ov?.previous || null;

    const rowsAll = level === "campaign" ? ov?.campaigns || [] : bdData?.data?.items || [];
    const rows = useMemo(() => sortRows(rowsAll.filter((r) => matches(r, search, status)), sort), [rowsAll, search, status, sort]);
    const totals = useMemo(() => totalOf(rows), [rows]);
    const pg = usePagination(rows);

    const monthly = ov?.granularity === "month";
    const daily = useMemo(() => (ov?.daily || []).map((d) => ({ ...d, label: monthly ? monthLabel(d.date) : dayLabel(d.date) })), [ov, monthly]);

    if (error) {
        const notConnected = error?.info?.notConnected;
        return notConnected ? (
            <EmptyState icon={Plug} title="Meta Ads is not connected yet"
                text="Connect the ad account once (Ad Account ID + access token) and every Facebook and Instagram ad shows here, for any date."
                action={<Link href="/tracking-settings" className={btn.primary}>Connect Meta Ads</Link>} />
        ) : (
            <Note tone="error"><b>Meta did not send the data.</b> {error.message}</Note>
        );
    }
    if (isLoading && !ov) return <LoadingBlock text="Reading your ad account from Meta…" />;
    if (!ov) return null;

    const counts = ov.counts || {};
    const money2 = (v) => m.money(v);
    const sub = (v) => (m.isTaka ? null : m.taka(v) || null);

    const kpis = [
        { title: "Total ad spend", value: m.money(t.spend), sub: sub(t.spend) && `≈ ${sub(t.spend)}`, icon: Wallet, accent: C.spend, delta: <Delta cur={t.spend} prev={p?.spend} invert />, hint: "এই সময়ে বিজ্ঞাপনে মোট কত টাকা খরচ হয়েছে" },
        { title: "Purchases", value: int(t.purchases), sub: `${int(t.checkouts)} checkouts · ${int(t.addToCart)} add to cart`, icon: ShoppingBag, accent: C.purchases, delta: <Delta cur={t.purchases} prev={p?.purchases} />, hint: "বিজ্ঞাপন দেখে ওয়েবসাইটে কতগুলো অর্ডার হয়েছে (Meta-র হিসাবে)" },
        { title: "Cost per purchase", value: t.purchases ? m.money(t.costPerPurchase) : "—", sub: t.purchases ? sub(t.costPerPurchase) : "No purchase yet", icon: Receipt, accent: "#7c3aed", delta: <Delta cur={t.costPerPurchase} prev={p?.costPerPurchase} invert />, hint: "একটি অর্ডার আনতে গড়ে কত খরচ — যত কম, তত ভালো" },
        { title: "Purchase value", value: m.money(t.purchaseValue), sub: sub(t.purchaseValue), icon: BadgeDollarSign, accent: "#059669", delta: <Delta cur={t.purchaseValue} prev={p?.purchaseValue} />, hint: "ওই অর্ডারগুলোর মোট দাম (Meta যা গুনেছে)" },
        { title: "ROAS", value: t.spend ? `${dec(t.roas)}x` : "—", sub: t.spend ? `${m.money(1)} → ${m.money(t.roas)} sales` : null, icon: TrendingUp, accent: t.roas >= 1 ? "#059669" : "#e11d48", delta: <Delta cur={t.roas} prev={p?.roas} />, hint: "বিজ্ঞাপনে ১ টাকা খরচে কত টাকার বিক্রি — ১-এর বেশি হলে ভালো" },
        { title: "Messages started", value: int(t.messages), icon: MessageCircle, accent: C.messages, delta: <Delta cur={t.messages} prev={p?.messages} />, hint: "বিজ্ঞাপন থেকে কতজন পেজে মেসেজ দিয়েছে (Messenger / WhatsApp / Instagram)" },
        { title: "Cost per message", value: t.messages ? m.money(t.costPerMessage) : "—", sub: t.messages ? sub(t.costPerMessage) : "No message ads", icon: MessagesSquare, accent: "#0369a1", delta: <Delta cur={t.costPerMessage} prev={p?.costPerMessage} invert />, hint: "একটি মেসেজ পেতে গড়ে কত খরচ" },
        { title: "Reach", value: compact(t.reach), sub: `${int(t.reach)} people`, icon: Users, accent: "#db2777", delta: <Delta cur={t.reach} prev={p?.reach} />, hint: "কতজন আলাদা মানুষ বিজ্ঞাপনটি দেখেছে" },
        { title: "Impressions", value: compact(t.impressions), sub: `${int(t.impressions)} times`, icon: Eye, accent: "#9333ea", delta: <Delta cur={t.impressions} prev={p?.impressions} />, hint: "বিজ্ঞাপনটি মোট কতবার স্ক্রিনে দেখানো হয়েছে" },
        { title: "Link clicks", value: int(t.linkClicks), sub: `${int(t.landingViews)} landing page views`, icon: MousePointerClick, accent: "#2563eb", delta: <Delta cur={t.linkClicks} prev={p?.linkClicks} />, hint: "কতবার মানুষ বিজ্ঞাপনের লিংকে ক্লিক করেছে" },
        { title: "CTR (link)", value: pct(t.ctr), sub: "clicks ÷ impressions", icon: Percent, accent: "#0891b2", delta: <Delta cur={t.ctr} prev={p?.ctr} />, hint: "১০০ বার দেখানোয় কতবার ক্লিক — ১%-এর বেশি হলে ভালো" },
        { title: "Cost per click", value: t.linkClicks ? m.money(t.cpc) : "—", sub: t.linkClicks ? sub(t.cpc) : null, icon: Coins, accent: "#ca8a04", delta: <Delta cur={t.cpc} prev={p?.cpc} invert />, hint: "একটি ক্লিক পেতে গড়ে কত খরচ (CPC)" },
        { title: "CPM", value: t.impressions ? m.money(t.cpm) : "—", sub: t.impressions ? sub(t.cpm) : null, icon: Gauge, accent: "#64748b", delta: <Delta cur={t.cpm} prev={p?.cpm} invert />, hint: "১০০০ বার দেখাতে কত খরচ" },
        { title: "Frequency", value: dec(t.frequency), sub: "times per person", icon: Repeat, accent: "#475569", hint: "একজন মানুষ গড়ে কতবার দেখেছে — ৩-এর বেশি হলে মানুষ বিরক্ত হতে পারে" },
        { title: "Add to cart", value: int(t.addToCart), icon: ShoppingCart, accent: "#ea580c", delta: <Delta cur={t.addToCart} prev={p?.addToCart} />, hint: "কতবার পণ্য কার্টে যোগ করা হয়েছে" },
        { title: "Active ads now", value: int(counts.ads?.active), sub: `${int(counts.campaigns?.active)} active campaigns`, icon: CreditCard, accent: "#16a34a", hint: "এই মুহূর্তে কতগুলো বিজ্ঞাপন চলছে" },
    ];

    const funnel = [
        { label: "Impressions", bn: "দেখানো হয়েছে", value: t.impressions },
        { label: "Link clicks", bn: "ক্লিক", value: t.linkClicks },
        { label: "Landing page views", bn: "ওয়েবসাইটে এসেছে", value: t.landingViews },
        { label: "Add to cart", bn: "কার্টে যোগ", value: t.addToCart },
        { label: "Checkouts", bn: "চেকআউট শুরু", value: t.checkouts },
        { label: "Purchases", bn: "অর্ডার", value: t.purchases },
    ];

    const pickCampaign = (c) => {
        if (c.unlisted) return;
        setCampaign({ id: c.id, name: c.name });
        setLevel("adset");
    };

    const acc = ov.account || {};
    const accountBad = acc.statusCode && acc.statusCode !== 1;

    return (
        <div className="space-y-6">
            {/* account strip */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
                <span className="text-gray-500">Ad account <b className="text-gray-900">{acc.name}</b> <span className="text-gray-400">act_{acc.id}</span></span>
                <span className="text-gray-500">Status <b className={accountBad ? "text-rose-700" : "text-emerald-700"}>{acc.status}</b></span>
                <span className="text-gray-500">Currency <b className="text-gray-900">{acc.currency}</b>{m.rate && !m.isTaka ? <span className="text-gray-400"> · ৳{dec(m.rate)} per $1</span> : null}</span>
                {acc.lifetimeSpent !== null && <span className="text-gray-500">Spent since opening <b className="text-gray-900">{m.money(acc.lifetimeSpent)}</b></span>}
                {acc.balanceDue ? <span className="text-gray-500">Unpaid balance <b className="text-amber-700">{m.money(acc.balanceDue)}</b></span> : null}
                <span className="ml-auto text-gray-400 inline-flex items-center gap-1">
                    {isValidating && <Loader2 size={12} className="animate-spin" />}
                    Updated {new Date(ov.fetchedAt).toLocaleTimeString()}
                </span>
            </div>
            {accountBad && <Note tone="error"><b>The ad account is not active ({acc.status}).</b> Ads cannot run until this is fixed in Meta Ads Manager → Billing / Account quality.</Note>}
            {!m.rate && !m.isTaka && <Note tone="warn">Enter the dollar rate at the top to see every amount in taka too.</Note>}

            {/* KPI cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {kpis.map((k) => <Kpi key={k.title} {...k} delta={p ? k.delta : null} />)}
            </div>
            {p && <p className="-mt-3 text-[11px] text-gray-400">Arrows compare with the previous {ov.range.days} days ({ov.previousRange.since} to {ov.previousRange.until}). Green is better, red is worse.</p>}

            {/* status overview */}
            <Card title="What is running" subtitle="Every campaign and ad in the account right now, by status" bodyClass="p-5">
                <div className="grid md:grid-cols-2 gap-5">
                    {[["Campaigns", counts.campaigns, counts.campaignsTotal], ["Ads", counts.ads, counts.adsTotal]].map(([name, c, total]) => (
                        <div key={name}>
                            <p className="text-xs font-semibold text-gray-700 mb-2">{name} <span className="text-gray-400 font-normal">({int(total)} total)</span></p>
                            <div className="flex flex-wrap gap-2">
                                {["active", "paused", "issue", "review", "ended"].map((g) => (
                                    <span key={g} className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold ${STATUS[g].cls}`}>
                                        <span className={`w-2 h-2 rounded-full ${STATUS[g].dot}`} />{STATUS[g].label}
                                        <span className="font-hind font-normal opacity-80">({STATUS[g].bn})</span>
                                        <span className="tabular-nums text-sm">{int(c?.[g])}</span>
                                    </span>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
                {(counts.ads?.issue || 0) > 0 && <div className="mt-4"><Note tone="error"><b>{counts.ads.issue} ad(s) have a problem</b> (rejected by Meta, payment needed or other issue). Filter Status → Problem to see them.</Note></div>}
            </Card>

            {/* charts */}
            <div className="grid lg:grid-cols-3 gap-6">
                <Card title={monthly ? "Spend per month" : "Spend per day"} subtitle={`In ${m.cur}${m.rate && !m.isTaka ? " (tooltip shows taka too)" : ""}`} className="lg:col-span-2" bodyClass="p-5">
                    <div className="h-72">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                                <CartesianGrid stroke={C.grid} vertical={false} />
                                <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} minTickGap={16} />
                                <YAxis tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} width={56} tickFormatter={(v) => `${m.symbol}${compact(v)}`} />
                                <Tooltip cursor={{ fill: "#f8fafc" }} content={<ChartTip format={(v) => `${m.money(v)}${m.taka(v) && !m.isTaka ? ` (${m.taka(v)})` : ""}`} />} />
                                <Bar isAnimationActive={false} dataKey="spend" name="Spend" fill={C.spend} radius={[4, 4, 0, 0]} maxBarSize={36} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </Card>
                <Card title="From ad to order" subtitle="How many people moved to the next step" bodyClass="p-5">
                    <Funnel steps={funnel} color={C.spend} />
                </Card>
            </div>
            <Card title={monthly ? "Results per month" : "Results per day"} subtitle="Orders and messages that came from the ads" bodyClass="p-5">
                <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                            <CartesianGrid stroke={C.grid} vertical={false} />
                            <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} minTickGap={16} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: C.axis }} tickLine={false} axisLine={false} width={40} />
                            <Tooltip cursor={{ fill: "#f8fafc" }} content={<ChartTip format={(v) => int(v)} />} />
                            <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                            <Bar isAnimationActive={false} dataKey="purchases" name="Purchases" fill={C.purchases} radius={[4, 4, 0, 0]} maxBarSize={22} />
                            <Bar isAnimationActive={false} dataKey="messages" name="Messages" fill={C.messages} radius={[4, 4, 0, 0]} maxBarSize={22} />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            </Card>

            {/* table */}
            <Card bodyClass="p-0">
                <div className="px-4 pt-4 pb-3 flex flex-wrap items-center gap-3 border-b border-gray-100">
                    <div className="inline-flex rounded-lg border border-gray-200 p-0.5 bg-gray-50">
                        {LEVELS.map((l) => (
                            <button key={l.id} type="button" onClick={() => setLevel(l.id)}
                                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${level === l.id ? "bg-white text-secound shadow-sm" : "text-gray-600 hover:text-gray-900"}`}>
                                {l.label} <span className="font-hind font-normal text-gray-400">{l.bn}</span>
                            </button>
                        ))}
                    </div>
                    {campaign && level !== "campaign" && (
                        <span className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-xs text-amber-900">
                            Campaign: <b className="max-w-[260px] truncate">{campaign.name}</b>
                            <button type="button" onClick={() => setCampaign(null)} className="p-0.5 rounded-full hover:bg-amber-100 cursor-pointer" aria-label="Show all campaigns"><X size={12} /></button>
                        </span>
                    )}
                    <select value={sort} onChange={(e) => setSort(e.target.value)} className="ml-auto px-3 py-1.5 border border-gray-300 rounded text-xs bg-white cursor-pointer">
                        {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                </div>

                {level !== "campaign" && bdLoading ? (
                    <LoadingBlock text="Loading from Meta…" />
                ) : level !== "campaign" && bdError ? (
                    <div className="p-4"><Note tone="error">{bdError.message}</Note></div>
                ) : !rows.length ? (
                    <EmptyState title="Nothing for this filter" text="No ad spent money in these dates with this status. Try another date range or status." />
                ) : (
                    <>
                        <Pagination placement="top" currentPage={pg.currentPage} totalPages={pg.totalPages} onPageChange={pg.setCurrentPage} totalRecords={pg.totalRecords} indexOfFirstRecord={pg.indexOfFirstRecord} indexOfLastRecord={pg.indexOfLastRecord} pageSize={pg.pageSize} onPageSizeChange={pg.setPageSize} label={LEVELS.find((l) => l.id === level).label.toLowerCase()} className="border-b border-gray-100" />
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="bg-gray-50 border-b border-gray-200 text-[10.5px] font-bold uppercase tracking-wider text-gray-500">
                                        <th className="px-4 py-3 text-left sticky left-0 bg-gray-50 z-10 min-w-[260px]">{LEVELS.find((l) => l.id === level).label.slice(0, -1)}</th>
                                        <th className="px-3 py-3 text-left">Status</th>
                                        {level !== "ad" && <th className="px-3 py-3 text-right whitespace-nowrap">Budget</th>}
                                        <th className="px-3 py-3 text-right">Spend</th>
                                        <th className="px-3 py-3 text-right">Results</th>
                                        <th className="px-3 py-3 text-right whitespace-nowrap">Cost / result</th>
                                        <th className="px-3 py-3 text-right">Purchases</th>
                                        <th className="px-3 py-3 text-right">ROAS</th>
                                        <th className="px-3 py-3 text-right">Messages</th>
                                        <th className="px-3 py-3 text-right">Reach</th>
                                        <th className="px-3 py-3 text-right">Impr.</th>
                                        <th className="px-3 py-3 text-right whitespace-nowrap">Link clicks</th>
                                        <th className="px-3 py-3 text-right">CTR</th>
                                        <th className="px-3 py-3 text-right">CPC</th>
                                        <th className="px-3 py-3 text-left whitespace-nowrap">{level === "ad" ? "Created" : "Schedule"}</th>
                                        {level === "campaign" && <th className="px-3 py-3 text-center">Ads</th>}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {pg.currentRecords.map((r) => (
                                        <tr key={r.id} className="hover:bg-amber-50/30 align-top">
                                            <td className="px-4 py-3 sticky left-0 bg-white z-10">
                                                <div className="flex items-start gap-3">
                                                    {level === "ad" && (
                                                        r.thumbnail
                                                            ? <img src={r.thumbnail} alt="" className="w-11 h-11 rounded object-cover border border-gray-200 shrink-0" loading="lazy" referrerPolicy="no-referrer" />
                                                            : <span className="w-11 h-11 rounded bg-gray-100 border border-gray-200 flex items-center justify-center text-gray-400 shrink-0"><ImageOff size={16} /></span>
                                                    )}
                                                    <div className="min-w-0">
                                                        {level === "campaign" && !r.unlisted ? (
                                                            <button type="button" onClick={() => pickCampaign(r)} className="text-left font-semibold text-gray-900 hover:text-secound cursor-pointer inline-flex items-start gap-1">
                                                                <span className="line-clamp-2">{r.name}</span><ChevronRight size={14} className="shrink-0 mt-0.5 text-gray-400" />
                                                            </button>
                                                        ) : (
                                                            <p className="font-semibold text-gray-900 line-clamp-2">{r.name}</p>
                                                        )}
                                                        <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-1">
                                                            {level === "campaign" ? (r.unlisted ? "Spend Meta did not split by campaign (usually deleted campaigns)" : `Goal: ${r.objective}`) : level === "adset" ? `${r.campaignName}${r.optimization ? ` · ${r.optimization}` : ""}` : `${r.adsetName || "—"} · ${r.campaignName}`}
                                                        </p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-3 py-3"><StatusBadge group={r.statusGroup} raw={r.status} stopTime={r.stopTime} /></td>
                                            {level !== "ad" && (
                                                <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap text-gray-700">
                                                    {r.dailyBudget ? <>{m.money(r.dailyBudget)}<span className="text-[11px] text-gray-400"> /day</span></> : r.lifetimeBudget ? <>{m.money(r.lifetimeBudget)}<span className="text-[11px] text-gray-400"> total</span></> : <span className="text-gray-400">{level === "campaign" ? "Ad set level" : "—"}</span>}
                                                </td>
                                            )}
                                            <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                                                <span className="font-semibold text-gray-900">{money2(r.spend)}</span>
                                                {!m.isTaka && m.rate ? <p className="text-[11px] text-gray-400">{m.taka(r.spend)}</p> : null}
                                            </td>
                                            <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                                                <span className="font-semibold text-gray-900">{r.result?.count ? int(r.result.count) : "—"}</span>
                                                <p className="text-[11px] text-gray-400">{r.result?.type}</p>
                                            </td>
                                            <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                                                {r.result?.cost ? <>{m.money(r.result.cost)}{r.result.per ? <span className="text-[11px] text-gray-400"> /1000</span> : null}{!m.isTaka && m.rate ? <p className="text-[11px] text-gray-400">{m.taka(r.result.cost)}</p> : null}</> : "—"}
                                            </td>
                                            <td className="px-3 py-3 text-right tabular-nums">{int(r.purchases)}</td>
                                            <td className={`px-3 py-3 text-right tabular-nums font-semibold ${r.roas >= 1 ? "text-emerald-700" : r.spend && r.purchaseValue ? "text-rose-600" : "text-gray-400"}`}>{r.purchaseValue ? `${dec(r.roas)}x` : "—"}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{int(r.messages)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{compact(r.reach)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{compact(r.impressions)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{int(r.linkClicks)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{r.impressions ? pct(r.ctr) : "—"}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{r.linkClicks ? m.money(r.cpc) : "—"}</td>
                                            <td className="px-3 py-3 text-[11.5px] text-gray-600 whitespace-nowrap">
                                                {level === "ad" ? fmtDate(r.createdTime) : r.startTime ? <>{fmtDate(r.startTime)}<br /><span className="text-gray-400">{r.stopTime ? `to ${fmtDate(r.stopTime)}` : "no end date"}</span></> : "—"}
                                            </td>
                                            {level === "campaign" && (
                                                <td className="px-3 py-3 text-center text-xs tabular-nums whitespace-nowrap">
                                                    {r.unlisted ? "—" : <><b className="text-emerald-700">{r.ads?.active || 0}</b><span className="text-gray-400"> / {r.ads?.total || 0}</span></>}
                                                </td>
                                            )}
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr className="bg-[#faf7f2] border-t-2 border-secound/40 text-sm font-semibold text-gray-900">
                                        <td className="px-4 py-3 sticky left-0 bg-[#faf7f2] z-10">Total ({int(rows.length)} shown)</td>
                                        <td />
                                        {level !== "ad" && <td />}
                                        <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">{m.money(totals.spend)}{!m.isTaka && m.rate ? <p className="text-[11px] font-normal text-gray-500">{m.taka(totals.spend)}</p> : null}</td>
                                        <td /><td />
                                        <td className="px-3 py-3 text-right tabular-nums">{int(totals.purchases)}</td>
                                        <td className="px-3 py-3 text-right tabular-nums">{totals.purchaseValue ? `${dec(totals.roas)}x` : "—"}</td>
                                        <td className="px-3 py-3 text-right tabular-nums">{int(totals.messages)}</td>
                                        <td className="px-3 py-3 text-right text-[11px] font-normal text-gray-400" title="People overlap between rows, so reach is not added up">—</td>
                                        <td className="px-3 py-3 text-right tabular-nums">{compact(totals.impressions)}</td>
                                        <td className="px-3 py-3 text-right tabular-nums">{int(totals.linkClicks)}</td>
                                        <td className="px-3 py-3 text-right tabular-nums">{totals.impressions ? pct(totals.ctr) : "—"}</td>
                                        <td className="px-3 py-3 text-right tabular-nums">{totals.linkClicks ? m.money(totals.cpc) : "—"}</td>
                                        <td />
                                        {level === "campaign" && <td />}
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                        <Pagination currentPage={pg.currentPage} totalPages={pg.totalPages} onPageChange={pg.setCurrentPage} totalRecords={pg.totalRecords} indexOfFirstRecord={pg.indexOfFirstRecord} indexOfLastRecord={pg.indexOfLastRecord} pageSize={pg.pageSize} onPageSizeChange={pg.setPageSize} hideSize label="rows" className="border-t border-gray-100 px-4 py-3" />
                    </>
                )}
                {level === "campaign" && <p className="px-4 pb-4 text-[11px] text-gray-400">Click a campaign name to see its ad sets and ads. Campaigns with no spend in these dates are listed only while they are running.</p>}
            </Card>
        </div>
    );
}
