"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ShieldCheck, ShieldAlert, ShieldQuestion, Loader2, RefreshCw, X, Flag, Trash2, Truck, Store } from "lucide-react";
import { toast } from "react-hot-toast";
import { apiClient } from "@/lib/apiClient";

/** 11-digit local number (01XXXXXXXXX) or "" */
export const localPhone = (phone) => {
    let d = String(phone || "").replace(/\D/g, "");
    if (d.startsWith("880")) d = d.slice(2);
    else if (d.startsWith("88") && d.length === 13) d = d.slice(2);
    if (d.length === 10 && d.startsWith("1")) d = "0" + d;
    return /^01[3-9]\d{8}$/.test(d) ? d : "";
};

const RISK = {
    low: { label: "Trusted", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", bar: "bg-emerald-500", Icon: ShieldCheck },
    medium: { label: "Caution", cls: "bg-amber-50 text-amber-700 border-amber-200", bar: "bg-amber-500", Icon: ShieldAlert },
    high: { label: "Risky", cls: "bg-rose-50 text-rose-700 border-rose-200", bar: "bg-rose-500", Icon: ShieldAlert },
    new: { label: "No record", cls: "bg-sky-50 text-sky-700 border-sky-200", bar: "bg-sky-500", Icon: ShieldQuestion },
    unchecked: { label: "Could not check", cls: "bg-slate-50 text-slate-700 border-slate-300", bar: "bg-slate-400", Icon: ShieldQuestion },
};
export const riskInfo = (risk) => RISK[risk] || RISK.new;

/**
 * Colour by delivery success: below 50% red, 50-75% yellow, 75-90% light green, 90-100% green.
 * Numbers this store reported as fake stay red whatever their rate.
 */
const TONES = [
    { min: 90, label: "Trusted", cls: "bg-emerald-50 text-emerald-700 border-emerald-300", bar: "bg-emerald-600", Icon: ShieldCheck },
    { min: 75, label: "Good", cls: "bg-lime-50 text-lime-700 border-lime-300", bar: "bg-lime-500", Icon: ShieldCheck },
    { min: 50, label: "Caution", cls: "bg-amber-50 text-amber-700 border-amber-300", bar: "bg-amber-500", Icon: ShieldAlert },
    { min: -1, label: "Risky", cls: "bg-rose-50 text-rose-700 border-rose-300", bar: "bg-rose-500", Icon: ShieldAlert },
];
const hasRatio = (s) => s?.ratio != null && (s.total > 0 || s.approx);
/** Badge / verdict look for a summary: the rate's colour band, else the risk state */
export const summaryLook = (s) => {
    if (s?.reports > 0) return { ...RISK.high, label: "Reported" };
    if (hasRatio(s)) return TONES.find((t) => Number(s.ratio) >= t.min);
    return riskInfo(s?.risk);
};
const pct = (r) => `${Math.round(Number(r))}%`;

const fmtRatio = (r) => (r == null ? "—" : `${Number.isInteger(r) ? r : r.toFixed(1)}%`);
const fmtCount = (n) => (n == null ? "—" : n);
// "no_response" -> "no response"
const categoryLabel = (k) => String(k).replace(/_/g, " ");
/** Parcels figure: the count, or the courier's range ("50+") when it shows only a percentage */
const parcelsLabel = (s) => {
    if (s.risk === "unchecked") return "—";
    if (s.total > 0 && s.volume) return `${s.total} + ${s.volume}`;
    if (s.total > 0) return String(s.total);
    if (s.volume) return s.volume;
    return s.approx ? "—" : "0";
};
const timeAgo = (d) => {
    if (!d) return "";
    const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
    if (m < 1) return "just now";
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
};

/**
 * Saved fraud-check results for the numbers on screen.
 * checkMissing: numbers nobody has checked are checked on the server in the background;
 * the list refreshes itself a few times until they are done.
 * Returns [map phone -> summary, setOne(phone, summary)].
 */
export function useFraudSummaries(phones, { checkMissing = true } = {}) {
    const [map, setMap] = useState({});
    const key = [...new Set((phones || []).map(localPhone).filter(Boolean))].sort().join(",");
    useEffect(() => {
        if (!key) return;
        let alive = true;
        let timer = null;
        let rounds = 0;
        const load = (ask) => apiClient("/api/shipments/fraud-check/cached", {
            method: "POST",
            body: JSON.stringify({ phones: key.split(","), checkMissing: ask }),
        })
            .then((res) => {
                if (!alive) return;
                const data = res?.data || {};
                const waiting = Object.fromEntries((data.pending || []).map((p) => [p, { checking: true }]));
                setMap((m) => {
                    const next = { ...m };
                    // "Checking…" only where nothing real is shown yet
                    for (const p of Object.keys(waiting)) if (!next[p] || next[p].checking) next[p] = waiting[p];
                    return { ...next, ...(data.summaries || {}) };
                });
                // poll while the server is still checking numbers in the background
                if ((data.pending || []).length && rounds++ < 30) timer = setTimeout(() => load(false), 6000);
            })
            .catch(() => {});
        load(checkMissing);
        return () => { alive = false; clearTimeout(timer); };
    }, [key, checkMissing]);
    const setOne = useCallback((phone, summary) => {
        const p = localPhone(phone);
        if (p) setMap((m) => ({ ...m, [p]: summary }));
    }, []);
    return [map, setOne];
}

/** Small pill for the order list: "92% · 24 parcels" or a "Fraud Check" button */
export function FraudBadge({ phone, summary, onClick }) {
    if (!localPhone(phone)) return null;
    const open = (e) => { e.stopPropagation(); onClick?.(); };
    if (summary?.checking) {
        return (
            <button
                type="button"
                onClick={open}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-slate-500 text-[11px] font-semibold cursor-pointer"
                title="Checking this number with the couriers… Click to check now."
            >
                <Loader2 size={12} className="animate-spin" /> Checking…
            </button>
        );
    }
    if (!summary) {
        return (
            <button
                type="button"
                onClick={open}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-[11px] font-semibold cursor-pointer transition-colors"
                title="Check this number's delivery history with all couriers"
            >
                <ShieldQuestion size={12} /> Fraud Check
            </button>
        );
    }
    const r = summaryLook(summary);
    const rated = hasRatio(summary);
    const title = summary.risk === "unchecked"
        ? `Could not check: ${summary.error || "no courier answered"}. Click to try again.`
        : rated
            ? `${r.label}: ${fmtRatio(summary.ratio)} delivered · ${parcelsLabel(summary)} parcels${summary.approx ? "" : ` (${summary.delivered} delivered, ${summary.cancelled} cancelled)`}${summary.merchantReports ? ` · reported by ${summary.merchantReports} merchant(s)` : ""}${summary.reports ? ` · reported ${summary.reports}x here` : ""}. Click for details.`
            : `${r.label}. Click for details.`;
    return (
        <button
            type="button"
            onClick={open}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer hover:brightness-95 ${r.cls}`}
            title={title}
        >
            <r.Icon size={12} />
            {rated ? `${pct(summary.ratio)} Delivery` : r.label}
            {summary.reports > 0 && <Flag size={11} className="ml-0.5" />}
        </button>
    );
}

/** Full result: summary, each courier, the store's own orders and fake reports */
export function FraudCheckDetails({ phone, orderId, onResult }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reason, setReason] = useState("");
    const [reporting, setReporting] = useState(false);
    const [showReport, setShowReport] = useState(false);
    const local = localPhone(phone);

    const load = useCallback(async (refresh = false) => {
        if (!local) { setLoading(false); setError("Not a valid Bangladeshi mobile number"); return; }
        setLoading(true);
        setError("");
        try {
            const res = await apiClient(`/api/shipments/fraud-check/${local}${refresh ? "?refresh=1" : ""}`);
            setData(res.data);
            onResult?.(local, { ...res.data.summary, reports: res.data.reports?.length || 0, checkedAt: res.data.checkedAt });
        } catch (e) {
            setError(e.message || "Fraud check failed");
        } finally {
            setLoading(false);
        }
    }, [local, onResult]);

    useEffect(() => { load(false); }, [load]);

    const submitReport = async () => {
        if (!reason.trim()) return toast.error("Write why this number is fake");
        setReporting(true);
        try {
            await apiClient("/api/shipments/fraud-reports", { method: "POST", body: JSON.stringify({ phone: local, reason, orderId }) });
            toast.success("Number reported");
            setReason("");
            setShowReport(false);
            load(false);
        } catch (e) {
            toast.error(e.message || "Could not report");
        } finally {
            setReporting(false);
        }
    };

    const removeReport = async (id) => {
        try {
            await apiClient(`/api/shipments/fraud-reports/${id}`, { method: "DELETE" });
            toast.success("Report removed");
            load(false);
        } catch (e) {
            toast.error(e.message || "Could not remove");
        }
    };

    if (loading && !data) {
        return (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-500">
                <Loader2 size={18} className="animate-spin" /> Checking with couriers…
            </div>
        );
    }
    if (error && !data) {
        return (
            <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between gap-3">
                <span>{error}</span>
                {local && <button onClick={() => load(true)} className="font-semibold underline cursor-pointer">Try again</button>}
            </div>
        );
    }
    if (!data) return null;

    const s = data.summary;
    const r = summaryLook(s);
    const couriers = data.couriers || [];
    const anyConfigured = couriers.some((c) => c.status !== "not_configured");

    return (
        <div className="space-y-4 text-xs">
            {/* Verdict */}
            <div className={`rounded-lg border p-4 ${r.cls}`}>
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <r.Icon size={22} />
                        <div>
                            <p className="text-sm font-bold">{r.label}</p>
                            <p className="opacity-80 font-mono">{data.phone}</p>
                        </div>
                    </div>
                    <div className="text-right">
                        <p className="text-2xl font-extrabold leading-none">{fmtRatio(s.ratio)}</p>
                        <p className="opacity-80 mt-1">delivery success</p>
                    </div>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-3 text-center">
                    <div className="bg-white/70 rounded-md py-1.5"><p className="font-bold text-sm text-gray-900">{parcelsLabel(s)}</p><p className="text-gray-500">Parcels</p></div>
                    <div className="bg-white/70 rounded-md py-1.5"><p className="font-bold text-sm text-emerald-700">{(s.approx && !s.total) || s.risk === "unchecked" ? "—" : s.delivered}</p><p className="text-gray-500">Delivered</p></div>
                    <div className="bg-white/70 rounded-md py-1.5"><p className="font-bold text-sm text-rose-700">{(s.approx && !s.total) || s.risk === "unchecked" ? "—" : s.cancelled}</p><p className="text-gray-500">Cancelled</p></div>
                </div>
                {s.approx && <p className="mt-2 opacity-80">Steadfast shows only the percentage and a parcel range for this number; exact counts appear while your store books parcels regularly.</p>}
                {s.merchantReports > 0 && <p className="mt-2 font-semibold">Reported {s.merchantReports}× by other merchants on the courier.</p>}
                {s.source === "store" && <p className="mt-2 opacity-80">No courier has a record yet; showing this store&apos;s own orders.</p>}
                {s.risk === "new" && <p className="mt-2 opacity-80">No parcel history found for this number. Call to confirm before shipping.</p>}
                {s.risk === "unchecked" && <p className="mt-2 opacity-80">The couriers could not be checked right now, so this number&apos;s history is unknown. The reason is under Courier history below.</p>}
            </div>

            {/* Per courier */}
            <div className="rounded-lg border border-gray-200 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 bg-gray-50 border-b border-gray-200">
                    <span className="font-bold text-gray-700 flex items-center gap-1.5"><Truck size={13} /> Courier history</span>
                    <button
                        onClick={() => load(true)}
                        disabled={loading || !anyConfigured}
                        className="inline-flex items-center gap-1 text-indigo-600 font-semibold hover:underline cursor-pointer disabled:opacity-50"
                    >
                        <RefreshCw size={12} className={loading ? "animate-spin" : ""} /> Refresh
                    </button>
                </div>
                {!anyConfigured ? (
                    <p className="p-3 text-gray-500">
                        No courier is set up yet.{" "}
                        <Link href="/courier-setup" className="text-indigo-600 font-semibold hover:underline">Add the Steadfast or Pathao API keys in Courier Setup</Link>{" "}
                        to see this number&apos;s delivery history.
                    </p>
                ) : (
                    <table className="w-full">
                        <thead className="text-gray-500">
                            <tr className="border-b border-gray-100">
                                <th className="text-left font-medium px-3 py-1.5">Courier</th>
                                <th className="text-right font-medium px-2 py-1.5">Total</th>
                                <th className="text-right font-medium px-2 py-1.5">Delivered</th>
                                <th className="text-right font-medium px-2 py-1.5">Cancelled</th>
                                <th className="text-left font-medium px-3 py-1.5 w-[34%]">Success</th>
                            </tr>
                        </thead>
                        <tbody>
                            {couriers.map((c) => (
                                <Fragment key={c.key}>
                                <tr className="border-b border-gray-50 last:border-0">
                                    <td className="px-3 py-2 font-semibold text-gray-800">{c.name}</td>
                                    {c.status === "ok" ? (
                                        <>
                                            <td className="text-right px-2 font-mono" title={c.total == null ? "The courier shows only the percentage and a range for this number" : undefined}>{c.total == null ? (c.volume || "—") : c.total}</td>
                                            <td className="text-right px-2 font-mono text-emerald-700">{fmtCount(c.delivered)}</td>
                                            <td className="text-right px-2 font-mono text-rose-700">{fmtCount(c.cancelled)}</td>
                                            <td className="px-3">
                                                {c.ratio != null ? (
                                                    <div className="flex items-center gap-2">
                                                        <div className="flex-1 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                                                            <div className={`h-full ${TONES.find((t) => Number(c.ratio) >= t.min).bar}`} style={{ width: `${c.ratio}%` }} />
                                                        </div>
                                                        <span className="font-semibold w-11 text-right">{fmtRatio(c.ratio)}</span>
                                                    </div>
                                                ) : <span className="text-gray-400">No record</span>}
                                            </td>
                                        </>
                                    ) : (
                                        <td colSpan={4} className={`px-3 py-2 ${c.status === "error" ? "text-rose-600" : "text-gray-400"}`}>
                                            {c.status === "error" ? `Could not check: ${c.error}` : "Not connected"}
                                        </td>
                                    )}
                                </tr>
                                {c.status === "ok" && c.reports > 0 && (
                                    <tr className="border-b border-gray-50 last:border-0 bg-rose-50/50">
                                        <td colSpan={5} className="px-3 py-1.5 text-rose-700">
                                            <Flag size={11} className="inline mr-1" />
                                            Reported {c.reports}× by other merchants
                                            {Object.keys(c.categories || {}).length > 0 && (
                                                <span className="text-rose-600/80">
                                                    {" "}· {Object.entries(c.categories).map(([k, n]) => `${categoryLabel(k)} ×${n}`).join(", ")}
                                                </span>
                                            )}
                                        </td>
                                    </tr>
                                )}
                                </Fragment>
                            ))}
                        </tbody>
                    </table>
                )}
                {data.checkedAt && (
                    <p className="px-3 py-1.5 text-[11px] text-gray-400 border-t border-gray-100">
                        Checked {timeAgo(data.checkedAt)}{data.cached ? " (saved result)" : ""}
                    </p>
                )}
            </div>

            {/* This store */}
            <div className="rounded-lg border border-gray-200 p-3">
                <p className="font-bold text-gray-700 flex items-center gap-1.5 mb-2"><Store size={13} /> With this store</p>
                {data.own.orders ? (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-gray-600">
                        <span>Orders: <b className="text-gray-900">{data.own.orders}</b></span>
                        <span>Delivered: <b className="text-emerald-700">{data.own.delivered}</b></span>
                        <span>Returned: <b className="text-rose-700">{data.own.returned}</b></span>
                        <span>Cancelled: <b className="text-gray-900">{data.own.cancelled}</b></span>
                        {data.own.fake > 0 && <span>Marked fake: <b className="text-rose-700">{data.own.fake}</b></span>}
                    </div>
                ) : <p className="text-gray-500">First order from this number.</p>}
            </div>

            {/* Fake reports */}
            <div className="rounded-lg border border-gray-200 p-3 space-y-2">
                <div className="flex items-center justify-between">
                    <p className="font-bold text-gray-700 flex items-center gap-1.5"><Flag size={13} /> Fake reports ({data.reports.length})</p>
                    {!showReport && (
                        <button onClick={() => setShowReport(true)} className="text-rose-600 font-semibold hover:underline cursor-pointer">Report as fake</button>
                    )}
                </div>
                {data.reports.map((rep) => (
                    <div key={rep.id} className="flex items-start justify-between gap-2 p-2 rounded-md bg-rose-50/60 border border-rose-100">
                        <div>
                            <p className="text-gray-800">{rep.reason}</p>
                            <p className="text-[11px] text-gray-400 mt-0.5">{rep.reportedBy || "Team"} · {new Date(rep.createdAt).toLocaleDateString("en-GB")}</p>
                        </div>
                        <button onClick={() => removeReport(rep.id)} title="Remove report" className="text-gray-400 hover:text-rose-600 cursor-pointer"><Trash2 size={13} /></button>
                    </div>
                ))}
                {showReport && (
                    <div className="space-y-2">
                        <input
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="e.g. Refused parcel twice, phone off"
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-200"
                            maxLength={500}
                        />
                        <div className="flex justify-end gap-2">
                            <button onClick={() => { setShowReport(false); setReason(""); }} className="px-3 py-1.5 rounded-lg border border-gray-300 font-semibold cursor-pointer">Cancel</button>
                            <button onClick={submitReport} disabled={reporting} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1">
                                {reporting && <Loader2 size={12} className="animate-spin" />} Report
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

/** Popup with the full fraud check */
export function FraudCheckModal({ phone, orderId, customerName, open, onClose, onResult }) {
    useEffect(() => {
        if (!open) return;
        const esc = (e) => e.key === "Escape" && onClose?.();
        window.addEventListener("keydown", esc);
        return () => window.removeEventListener("keydown", esc);
    }, [open, onClose]);
    if (!open || typeof document === "undefined") return null;
    return createPortal(
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black/40" onClick={onClose}>
            <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-xl shadow-xl" onClick={(e) => e.stopPropagation()}>
                <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-3 bg-white border-b border-gray-200">
                    <div>
                        <h3 className="text-sm font-bold text-gray-900">Fraud Check</h3>
                        {customerName && <p className="text-xs text-gray-500">{customerName}</p>}
                    </div>
                    <button onClick={onClose} title="Close" className="p-1.5 rounded-lg hover:bg-gray-100 cursor-pointer"><X size={16} /></button>
                </div>
                <div className="p-5">
                    <FraudCheckDetails phone={phone} orderId={orderId} onResult={onResult} />
                </div>
            </div>
        </div>,
        document.body
    );
}
