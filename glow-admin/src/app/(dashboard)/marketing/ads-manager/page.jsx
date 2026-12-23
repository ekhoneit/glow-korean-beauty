"use client";

// Ads Manager: every Facebook / Instagram ad (Meta Marketing API), Google / YouTube ad (via GA4) and TikTok campaign (TikTok Business API)
// with status, spend and results, read live for any date range. Read only.
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { BarChart3, RefreshCw, FileSpreadsheet, Loader2, Search, Settings2, BookOpen, ChevronDown } from "lucide-react";
import Link from "next/link";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { PageHeader, DateRangePicker, initialRange, btn, input, label } from "@/components/inventory/InventoryUI";
import { rangeLabel } from "@/lib/inventory";
import { useStoreSetting } from "@/hooks/useStoreSetting";
import { usePermission } from "@/context/PermissionProvider";
import { apiClient } from "@/lib/apiClient";
import DollarRateManager from "@/components/marketing/DollarRateManager";
import MetaAdsView from "@/components/adsManager/MetaAdsView";
import GoogleAdsView from "@/components/adsManager/GoogleAdsView";
import TikTokAdsView from "@/components/adsManager/TikTokAdsView";
import { STATUS } from "@/components/adsManager/shared";
import { downloadAdsManagerExcel } from "@/lib/adsManagerExcel";

const PLATFORMS = [
    { id: "meta", label: "Facebook & Instagram", sub: "Meta Ads" },
    { id: "google", label: "Google & YouTube", sub: "Google Ads" },
    { id: "tiktok", label: "TikTok", sub: "TikTok Ads" },
];
const RATE_PLATFORM = { meta: "META", google: "GOOGLE", tiktok: "TIKTOK" };

const GLOSSARY = [
    ["Campaign / Ad set / Ad", "ক্যাম্পেইন হলো বড় বিজ্ঞাপন পরিকল্পনা; তার ভিতরে অ্যাড সেট (কাকে দেখাবে, বাজেট); তার ভিতরে আসল অ্যাড (ছবি/ভিডিও)।"],
    ["Spend / Cost", "বিজ্ঞাপনে খরচ হওয়া টাকা। অ্যাকাউন্ট ডলারে হলে উপরের ডলার রেট দিয়ে টাকায় দেখানো হয়।"],
    ["Results", "যে কাজের জন্য বিজ্ঞাপন চালানো হয়েছে সেটা কতবার হয়েছে — অর্ডার, মেসেজ, লিড বা ক্লিক।"],
    ["Cost per result", "একটি রেজাল্ট পেতে গড় খরচ। যত কম, তত ভালো।"],
    ["ROAS", "বিজ্ঞাপনে ১ টাকা খরচ করে কত টাকার বিক্রি। ২x মানে ১ টাকায় ২ টাকার বিক্রি।"],
    ["Reach / Impressions", "Reach = কতজন আলাদা মানুষ দেখেছে; Impressions = মোট কতবার দেখানো হয়েছে।"],
    ["CTR", "১০০ বার দেখানোয় কতবার ক্লিক হয়েছে। বেশি মানে বিজ্ঞাপনটা মানুষের পছন্দ হচ্ছে।"],
    ["CPC / CPM", "CPC = একটি ক্লিকের খরচ; CPM = ১০০০ বার দেখানোর খরচ।"],
    ["Frequency", "একজন মানুষ গড়ে কতবার দেখেছে। ৩-এর বেশি হলে নতুন ছবি/ভিডিও দেওয়ার সময়।"],
    ["Purchases (Meta / Google / TikTok)", "এটা প্ল্যাটফর্মের নিজের হিসাব। আসলে কতগুলো অর্ডার কনফার্ম হলো তা Ads P&L ড্যাশবোর্ডে দেখুন।"],
];

export default function AdsManagerPage() {
    const { settings: storeSettings } = useStoreSetting();
    const { hasPermission } = usePermission();
    const [platform, setPlatform] = useState("meta");
    const [range, setRange] = useState(initialRange("yesterday"));
    const [status, setStatus] = useState("all");
    const [search, setSearch] = useState("");
    const [rate, setRate] = useState(null);
    const [rateTick, setRateTick] = useState(0);
    const [refreshTick, setRefreshTick] = useState(0);
    const [metaData, setMetaData] = useState(null);
    const [googleData, setGoogleData] = useState(null);
    const [tiktokData, setTiktokData] = useState(null);
    const [exporting, setExporting] = useState(false);
    const [glossary, setGlossary] = useState(false);

    // one dollar rate for the whole admin (store setting): the same one Ad Spend, Ads P&L and accounting use
    const canSetRate = hasPermission("marketing.ad_spend_manage") || hasPermission("marketing.ads_manager_connect");
    // the rate for the chosen days: each day at the rate that was in force on it (rate history)
    useEffect(() => {
        const q = new URLSearchParams({ start: range.start || "", end: range.end || "", platform: RATE_PLATFORM[platform] || "META" });
        apiClient(`/api/marketing/ad-rate?${q}`)
            .then((r) => {
                const n = Number(r?.data?.rangeRate || r?.data?.rate);
                setRate(n > 0 ? n : null);
            })
            .catch(() => {});
    }, [range.start, range.end, platform, rateTick]);

    const onMeta = useCallback((d) => setMetaData(d), []);
    const onGoogle = useCallback((d) => setGoogleData(d), []);
    const onTiktok = useCallback((d) => setTiktokData(d), []);

    const exportExcel = async () => {
        const meta = platform === "meta" ? metaData : null;
        const google = platform === "google" ? googleData : null;
        const tiktok = platform === "tiktok" ? tiktokData : null;
        if (!meta && !google?.linked && !tiktok?.campaigns?.length) return toast.error("Nothing to export yet");
        try {
            setExporting(true);
            await downloadAdsManagerExcel({ storeName: storeSettings?.siteTitle || "Glow Korean Beauty", rangeText: rangeLabel(range), meta, google, tiktok, usdRate: rate });
            toast.success("Excel downloaded");
        } catch (e) {
            console.error(e);
            toast.error("Could not make the Excel file");
        } finally {
            setExporting(false);
        }
    };

    return (
        <ProtectedRoute requiredPermission={["marketing.ads_manager_view", "marketing.ads_manager_connect"]}>
            <div className="pb-14 text-gray-800">
                <PageHeader icon={BarChart3} title="Ads Manager" subtitle="Every Facebook, Instagram, Google, YouTube and TikTok ad in one place — what is running, what it cost and what it brought, for any date">
                    <button type="button" onClick={() => setRefreshTick((x) => x + 1)} className={btn.ghost} title="Read the latest numbers from Meta / Google / TikTok now">
                        <RefreshCw size={14} /> Refresh
                    </button>
                    {hasPermission("marketing.ads_manager_export") && (
                        <button type="button" onClick={exportExcel} disabled={exporting} className={btn.outline}>
                            {exporting ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />} Export Excel
                        </button>
                    )}
                    {hasPermission("marketing.ads_manager_connect") && (
                        <Link href="/tracking-settings" className={btn.ghost}><Settings2 size={14} /> Connections</Link>
                    )}
                </PageHeader>

                {/* platform tabs */}
                <div className="flex flex-wrap gap-2 mb-4">
                    {PLATFORMS.map((p) => (
                        <button key={p.id} type="button" onClick={() => setPlatform(p.id)}
                            className={`px-4 py-2 rounded-xl border text-left cursor-pointer transition-all ${platform === p.id ? "bg-white border-secound shadow-sm ring-1 ring-secound/30" : "bg-white/60 border-gray-200 hover:border-gray-300"}`}>
                            <p className={`text-sm font-semibold ${platform === p.id ? "text-secound" : "text-gray-800"}`}>{p.label}</p>
                            <p className="text-[11px] text-gray-500">{p.sub}</p>
                        </button>
                    ))}
                </div>

                {/* filters */}
                <div className={`bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-6 grid grid-cols-1 sm:grid-cols-2 ${platform !== "google" ? "lg:grid-cols-4" : "lg:grid-cols-3"} gap-4 items-start`}>
                    <div>
                        <span className={label}>Period</span>
                        <DateRangePicker value={range} onChange={setRange} />
                    </div>
                    {platform !== "google" && (
                        <div>
                            <label className={label}>Status</label>
                            <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${input} cursor-pointer`}>
                                <option value="all">All statuses</option>
                                {(platform === "tiktok" ? ["active", "paused", "ended"] : ["active", "paused", "issue", "review", "ended"]).map((g) => (
                                    <option key={g} value={g}>{STATUS[g].label} ({STATUS[g].bn})</option>
                                ))}
                            </select>
                        </div>
                    )}
                    <div>
                        <label className={label}>Search</label>
                        <div className="relative">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Campaign, ad set or ad name" className={`${input} pl-9!`} />
                        </div>
                    </div>
                    <div>
                        <label className={label}>Dollar rate</label>
                        <DollarRateManager canManage={canSetRate} onChanged={() => setRateTick((t) => t + 1)} />
                        <p className="text-[11px] text-gray-400 mt-1">
                            These days: <b className="text-gray-700 tabular-nums">{rate ? `৳${rate}` : "—"}</b> per $1 (each day at its own rate)
                        </p>
                    </div>
                </div>

                {platform === "meta" && <MetaAdsView range={range} search={search} status={status} usdRate={rate} refreshTick={refreshTick} onData={onMeta} />}
                {platform === "google" && <GoogleAdsView key={refreshTick} range={range} search={search} usdRate={rate} onData={onGoogle} />}
                {platform === "tiktok" && <TikTokAdsView range={range} search={search} status={status} usdRate={rate} refreshTick={refreshTick} onData={onTiktok} />}

                {/* glossary */}
                <div className="mt-8 bg-white rounded-xl border border-gray-200 shadow-sm">
                    <button type="button" onClick={() => setGlossary((g) => !g)} className="w-full flex items-center justify-between gap-3 px-5 py-4 cursor-pointer">
                        <span className="inline-flex items-center gap-2 text-sm font-semibold text-gray-900"><BookOpen size={16} className="text-secound" /> What do these words mean? <span className="font-hind font-normal text-gray-500">(সহজ বাংলায়)</span></span>
                        <ChevronDown size={16} className={`text-gray-400 transition-transform ${glossary ? "rotate-180" : ""}`} />
                    </button>
                    {glossary && (
                        <dl className="px-5 pb-5 grid md:grid-cols-2 gap-x-8 gap-y-3">
                            {GLOSSARY.map(([k, v]) => (
                                <div key={k} className="border-t border-gray-100 pt-3">
                                    <dt className="text-xs font-bold text-gray-800">{k}</dt>
                                    <dd className="text-[13px] text-gray-600 font-hind leading-relaxed mt-0.5">{v}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                </div>
            </div>
        </ProtectedRoute>
    );
}
