"use client";

// Building blocks shared by the Meta and Google tabs of Ads Manager.
import { ArrowUpRight, ArrowDownRight, Info } from "lucide-react";

// ------------------------------------------------------------------ numbers
export const int = (n) => Math.round(Number(n || 0)).toLocaleString("en-US");
export const dec = (n, d = 2) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const pct = (n) => `${dec(n)}%`;
export const compact = (n) => {
    const v = Number(n || 0);
    const a = Math.abs(v);
    if (a >= 10000000) return `${(v / 10000000).toFixed(1)}Cr`;
    if (a >= 100000) return `${(v / 100000).toFixed(1)}L`;
    if (a >= 1000) return `${(v / 1000).toFixed(a >= 10000 ? 0 : 1)}k`;
    return int(v);
};
export const tk = (n) => `৳${Math.round(Number(n || 0)).toLocaleString("en-US")}`;

/**
 * Money helpers for one currency. `money` shows the ad account's own currency;
 * `taka` converts with the dollar rate when the account is in USD (BDT accounts need no rate).
 */
export function moneyKit(currency, usdRate) {
    const cur = String(currency || "USD").toUpperCase();
    const symbol = cur === "USD" ? "$" : cur === "BDT" ? "৳" : `${cur} `;
    const money = (n, d = 2) => (n === null || n === undefined ? "—" : `${Number(n) < 0 ? "-" : ""}${symbol}${dec(Math.abs(Number(n)), cur === "BDT" ? 0 : d)}`);
    const rate = cur === "BDT" ? 1 : cur === "USD" ? Number(usdRate) || 0 : 0;
    const toTk = (n) => (rate ? Number(n || 0) * rate : null);
    const taka = (n) => (rate ? tk(toTk(n)) : "");
    return { cur, symbol, money, taka, toTk, rate, isTaka: cur === "BDT" };
}

export const fmtDate = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Dhaka" });
};
export const monthLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
export const dayLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });

// ------------------------------------------------------------------ status
export const STATUS = {
    active: { label: "Active", bn: "চলছে", dot: "bg-emerald-500", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    paused: { label: "Paused", bn: "বন্ধ রাখা", dot: "bg-amber-500", cls: "bg-amber-50 text-amber-700 border-amber-200" },
    issue: { label: "Problem", bn: "সমস্যা", dot: "bg-rose-500", cls: "bg-rose-50 text-rose-700 border-rose-200" },
    review: { label: "In review", bn: "রিভিউতে", dot: "bg-sky-500", cls: "bg-sky-50 text-sky-700 border-sky-200" },
    ended: { label: "Ended", bn: "শেষ", dot: "bg-gray-400", cls: "bg-gray-100 text-gray-600 border-gray-200" },
    other: { label: "Other", bn: "অন্যান্য", dot: "bg-gray-400", cls: "bg-gray-100 text-gray-600 border-gray-200" },
};
const RAW_STATUS = {
    ACTIVE: "Active", PAUSED: "Paused", CAMPAIGN_PAUSED: "Campaign paused", ADSET_PAUSED: "Ad set paused",
    DISAPPROVED: "Rejected by Meta", WITH_ISSUES: "Has issues", PENDING_BILLING_INFO: "Payment needed",
    PENDING_REVIEW: "In review", IN_PROCESS: "Processing", PREAPPROVED: "Pre-approved", ARCHIVED: "Archived", DELETED: "Deleted",
};

export function StatusBadge({ group, raw, stopTime }) {
    const s = STATUS[group] || STATUS.other;
    let text = RAW_STATUS[raw] || s.label;
    if (group === "ended" && raw === "ACTIVE" && stopTime) text = "Completed";
    return (
        <span title={s.bn} className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap ${s.cls}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />{text}
        </span>
    );
}

// ------------------------------------------------------------------ KPI card
/** change vs the previous period; invert = a rise is bad (costs) */
export function Delta({ cur, prev, invert = false }) {
    if (prev === null || prev === undefined || cur === null || cur === undefined) return null;
    const c = Number(cur);
    const p = Number(prev);
    if (!p) return c ? <span className="text-[10.5px] font-semibold text-gray-400">new</span> : null;
    const change = ((c - p) / Math.abs(p)) * 100;
    if (Math.abs(change) < 0.05) return <span className="text-[10.5px] font-semibold text-gray-400">same</span>;
    const good = invert ? change < 0 : change > 0;
    const Icon = change > 0 ? ArrowUpRight : ArrowDownRight;
    return (
        <span title="Compared with the previous period of the same length" className={`inline-flex items-center gap-0.5 text-[10.5px] font-semibold px-1.5 py-0.5 rounded-full ${good ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
            <Icon size={11} />{Math.abs(change) >= 1000 ? ">999" : Math.abs(change).toFixed(Math.abs(change) < 10 ? 1 : 0)}%
        </span>
    );
}

export function Kpi({ title, value, sub, hint, icon: Icon, accent = "#b88348", delta }) {
    return (
        <div className="relative overflow-hidden bg-white rounded-xl border border-gray-200 p-4 shadow-sm flex flex-col">
            <div className="absolute inset-x-0 top-0 h-1" style={{ background: accent }} />
            <div className="flex items-start justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 leading-tight">{title}</p>
                {Icon && (
                    <span className="p-2 rounded-lg shrink-0" style={{ background: `${accent}14`, color: accent }}>
                        <Icon size={16} />
                    </span>
                )}
            </div>
            <div className="mt-1 flex items-center gap-2 flex-wrap">
                <span className="text-[22px] font-bold tabular-nums text-gray-900 leading-tight">{value}</span>
                {delta}
            </div>
            {sub && <p className="text-xs text-gray-500 tabular-nums mt-0.5">{sub}</p>}
            {hint && <p className="mt-auto pt-2 text-[11.5px] leading-snug text-gray-500 font-hind">{hint}</p>}
        </div>
    );
}

export function ChartTip({ active, payload, label, format }) {
    if (!active || !payload?.length) return null;
    return (
        <div className="bg-white/95 backdrop-blur border border-gray-200 rounded-lg shadow-lg px-3 py-2 text-xs">
            {label && <p className="font-semibold text-gray-900 mb-1">{label}</p>}
            {payload.map((p) => (
                <p key={p.dataKey || p.name} className="flex items-center justify-between gap-4 text-gray-600">
                    <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full" style={{ background: p.color || p.payload?.fill }} />
                        {p.name}
                    </span>
                    <span className="font-semibold text-gray-900 tabular-nums">{format ? format(p.value, p.dataKey) : p.value}</span>
                </p>
            ))}
        </div>
    );
}

export function Note({ tone = "info", children }) {
    const cls = {
        info: "bg-sky-50 border-sky-200 text-sky-900",
        warn: "bg-amber-50 border-amber-200 text-amber-900",
        error: "bg-rose-50 border-rose-200 text-rose-800",
    }[tone];
    return (
        <div className={`flex items-start gap-2 border rounded-lg px-3.5 py-2.5 text-xs leading-relaxed ${cls}`}>
            <Info size={14} className="shrink-0 mt-0.5" />
            <div className="min-w-0">{children}</div>
        </div>
    );
}

/** Funnel: each step as a bar, with the share kept from the step before */
export function Funnel({ steps, color = "#b88348" }) {
    // the first step (impressions) is far larger than the rest: it gets a full bar and the others are
    // scaled to the second step, so every later step stays readable
    const top = Math.max(...steps.slice(1).map((s) => s.value), 1);
    return (
        <div className="space-y-2.5">
            {steps.map((s, i) => {
                const prev = i > 0 ? steps[i - 1].value : null;
                const keep = prev ? (s.value / prev) * 100 : null;
                return (
                    <div key={s.label}>
                        <div className="flex items-baseline justify-between gap-3 text-xs mb-1">
                            <span className="font-semibold text-gray-700">{s.label} <span className="font-hind font-normal text-gray-400">· {s.bn}</span></span>
                            <span className="tabular-nums text-gray-900 font-semibold">
                                {int(s.value)}
                                {keep !== null && <span className="ml-2 font-normal text-gray-400">{keep >= 100 ? "100" : keep.toFixed(keep < 1 ? 2 : 1)}% of previous</span>}
                            </span>
                        </div>
                        <div className="h-2.5 rounded-full bg-gray-100 overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${i === 0 ? (s.value ? 100 : 0) : Math.min(100, Math.max(s.value ? 1.5 : 0, (s.value / top) * 100))}%`, background: color, opacity: 1 - i * 0.1 }} />
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
