"use client";

// TikTok tab of Ads Manager: every TikTok campaign with status, budget, spend and results
// for the chosen dates (TikTok Business API, read only).
import { useEffect, useMemo } from "react";
import useSWR from "swr";
import Link from "next/link";
import { Wallet, ShoppingBag, Coins, MousePointerClick, Eye, Percent, Megaphone, Plug, Loader2 } from "lucide-react";
import { fetcher } from "@/utils/authHeader";
import { query } from "@/lib/inventory";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import { Card, LoadingBlock, EmptyState, btn, th, td } from "@/components/inventory/InventoryUI";
import { Kpi, Note, moneyKit, int, dec, pct, compact, fmtDate, STATUS } from "./shared";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

function TikTokStatus({ group }) {
    const s = STATUS[group] || STATUS.other;
    return (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${s.cls}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />{s.label}
        </span>
    );
}

export default function TikTokAdsView({ range, search, status = "all", usdRate, refreshTick = 0, onData }) {
    const key = `${API_URL}/api/ads-manager/tiktok/campaigns${query({ start: range.start, end: range.end })}`;
    const { data, error, isLoading, isValidating, mutate } = useSWR(key, fetcher, { revalidateOnFocus: false, keepPreviousData: true, shouldRetryOnError: false });
    const t = data?.data;
    useEffect(() => { onData?.(t || null); }, [t, onData]);
    useEffect(() => { if (refreshTick) mutate(); }, [refreshTick]); // eslint-disable-line react-hooks/exhaustive-deps

    const rows = useMemo(() => {
        let list = t?.campaigns || [];
        if (status !== "all") list = list.filter((c) => c.status === status);
        const s = (search || "").toLowerCase();
        return s ? list.filter((c) => [c.name, c.id, c.objective].some((x) => String(x || "").toLowerCase().includes(s))) : list;
    }, [t, search, status]);
    const pg = usePagination(rows);

    if (error) {
        const notConnected = error?.info?.notConnected || /not connected/i.test(error.message || "");
        return notConnected ? (
            <EmptyState icon={Plug} title="TikTok Ads is not connected"
                text="Add your TikTok Advertiser ID and access token once, then every TikTok campaign shows here with its spend and results."
                action={<Link href="/tracking-settings" className={btn.primary}>Connect TikTok Ads</Link>} />
        ) : (
            <Note tone="error"><b>TikTok did not send the data.</b> {error.message}</Note>
        );
    }
    if (isLoading && !t) return <LoadingBlock text="Reading campaigns from TikTok…" />;
    if (!t) return null;

    const m = moneyKit(t.currency, usdRate);
    const all = t.campaigns || [];
    const tot = all.reduce((a, c) => ({
        spend: a.spend + (c.spend || 0), results: a.results + (c.results || 0),
        clicks: a.clicks + (c.clicks || 0), impressions: a.impressions + (c.impressions || 0),
    }), { spend: 0, results: 0, clicks: 0, impressions: 0 });
    const sub = (v) => (m.isTaka ? null : m.taka(v) || null);
    const ctr = tot.impressions ? (tot.clicks / tot.impressions) * 100 : 0;
    const active = all.filter((c) => c.status === "active").length;

    const kpis = [
        { title: "Total spend", value: m.money(tot.spend), sub: sub(tot.spend) && `≈ ${sub(tot.spend)}`, icon: Wallet, accent: "#b88348", hint: "TikTok বিজ্ঞাপনে মোট খরচ" },
        { title: "Results", value: int(tot.results), sub: tot.results ? `${m.money(tot.spend / tot.results)} per result` : null, icon: ShoppingBag, accent: "#059669", hint: "TikTok-এর হিসাবে অর্ডার (CompletePayment) বা অন্য কনভার্শন" },
        { title: "Clicks", value: int(tot.clicks), sub: tot.clicks ? `${m.money(tot.spend / tot.clicks)} per click` : null, icon: MousePointerClick, accent: "#2563eb", hint: "কতবার মানুষ বিজ্ঞাপনে ক্লিক করেছে" },
        { title: "Impressions", value: compact(tot.impressions), sub: `${int(tot.impressions)} times`, icon: Eye, accent: "#9333ea", hint: "বিজ্ঞাপন মোট কতবার দেখানো হয়েছে" },
        { title: "CTR", value: tot.impressions ? pct(ctr) : "—", icon: Percent, accent: "#0891b2", hint: "১০০ বার দেখানোয় কতবার ক্লিক" },
    ];

    return (
        <div className="space-y-6">
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
                <span className="text-gray-500">Source <b className="text-gray-900">TikTok Business API</b></span>
                <span className="text-gray-500">Currency <b className="text-gray-900">{m.cur}</b>{m.rate && !m.isTaka ? <span className="text-gray-400"> · ৳{dec(m.rate)} per $1</span> : null}</span>
                <span className="text-gray-500">Campaigns <b className="text-gray-900">{all.length}</b> · <span className="text-emerald-700 font-semibold">{active} active</span></span>
                {isValidating && <span className="ml-auto text-gray-400 inline-flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> Updating</span>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {kpis.map((k) => <Kpi key={k.title} {...k} />)}
            </div>

            <Card title="Campaigns" subtitle={`${rows.length} campaign(s) · numbers for the chosen dates`} bodyClass="p-0">
                {rows.length === 0 ? (
                    <EmptyState icon={Megaphone} title={all.length ? "No campaign matches" : "No TikTok campaigns"} text={all.length ? "Try another status or search." : "Campaigns you create in TikTok Ads Manager show here."} />
                ) : (
                    <>
                        <Pagination placement="top" currentPage={pg.currentPage} totalPages={pg.totalPages} onPageChange={pg.setCurrentPage} totalRecords={pg.totalRecords} indexOfFirstRecord={pg.indexOfFirstRecord} indexOfLastRecord={pg.indexOfLastRecord} pageSize={pg.pageSize} onPageSizeChange={pg.setPageSize} label="campaigns" className="border-b border-gray-100" />
                        <div className="overflow-x-auto">
                            <table className="w-full">
                                <thead className="bg-gray-50 border-b border-gray-100">
                                    <tr>
                                        <th className={th}>Campaign</th>
                                        <th className={th}>Status</th>
                                        <th className={`${th} text-right`}>Daily budget</th>
                                        <th className={`${th} text-right`}>Spend</th>
                                        <th className={`${th} text-right`}>Results</th>
                                        <th className={`${th} text-right`}>Cost / result</th>
                                        <th className={`${th} text-right`}>Clicks</th>
                                        <th className={`${th} text-right`}>Impressions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {pg.currentRecords.map((c) => (
                                        <tr key={c.id} className="hover:bg-gray-50/70">
                                            <td className={td}>
                                                <p className="font-semibold text-gray-900">{c.name}</p>
                                                <p className="text-[11px] text-gray-400 mt-0.5">
                                                    {[c.objective && c.objective.replace(/_/g, " ").toLowerCase(), c.budgetType, c.adsets ? `${c.runningAdsets}/${c.adsets} ad groups running` : null, c.start ? `since ${fmtDate(c.start)}` : null].filter(Boolean).join(" · ")}
                                                </p>
                                            </td>
                                            <td className={td}><TikTokStatus group={c.status} /></td>
                                            <td className={`${td} text-right tabular-nums`}>{c.dailyBudget !== null && c.dailyBudget !== undefined ? m.money(c.dailyBudget) : <span className="text-gray-300">—</span>}</td>
                                            <td className={`${td} text-right tabular-nums font-semibold`}>
                                                {m.money(c.spend)}
                                                {sub(c.spend) && <div className="text-[11px] font-normal text-gray-400">{sub(c.spend)}</div>}
                                            </td>
                                            <td className={`${td} text-right tabular-nums`}>{int(c.results)}<div className="text-[11px] text-gray-400">{c.results ? c.resultType : ""}</div></td>
                                            <td className={`${td} text-right tabular-nums`}>{c.costPerResult !== null && c.costPerResult !== undefined ? m.money(c.costPerResult) : <span className="text-gray-300">—</span>}</td>
                                            <td className={`${td} text-right tabular-nums`}>{int(c.clicks)}</td>
                                            <td className={`${td} text-right tabular-nums`}>{int(c.impressions)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </>
                )}
            </Card>
            <Note>Results are TikTok&apos;s own count. How many orders were really confirmed and delivered is on the ROI Dashboard.</Note>
        </div>
    );
}
