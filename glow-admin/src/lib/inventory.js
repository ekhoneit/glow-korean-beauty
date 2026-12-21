"use client";

import useSWR from "swr";
import { fetcher } from "@/utils/authHeader";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const EMPTY = [];
const swrConfig = { revalidateOnFocus: false, dedupingInterval: 5000, keepPreviousData: true };

export const query = (params = {}) => {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== "" && v !== "all") sp.set(k, v);
    });
    const s = sp.toString();
    return s ? `?${s}` : "";
};

const useInv = (path, params, enabled = true) => {
    const key = enabled ? `${API_URL}/api/inventory/${path}${query(params)}` : null;
    return useSWR(key, fetcher, swrConfig);
};

export const useInventoryDashboard = (params) => {
    const { data, isLoading, mutate, error } = useInv("dashboard", params);
    return { data: data?.data || null, isLoading: isLoading && !data, mutate, error };
};
export const useLedgerHealth = () => {
    const { data, mutate } = useInv("ledger-health");
    return { health: data?.data || null, mutate };
};
export const useLedger = (params) => {
    const { data, isLoading, mutate, error } = useInv("ledger", params);
    return { data: data?.data || null, isLoading: isLoading && !data, mutate, error };
};
export const useSuppliers = (params) => {
    const { data, isLoading, mutate } = useInv("suppliers", params);
    return { suppliers: data?.data || EMPTY, totals: data?.totals || null, isLoading: isLoading && !data, mutate };
};
export const useSupplierStatement = (id, params) => {
    const { data, isLoading, mutate, error } = useInv(`suppliers/${id}/statement`, params, Boolean(id));
    return { data: data?.data || null, isLoading: isLoading && !data, mutate, error };
};
export const usePurchases = (params) => {
    const { data, isLoading, mutate } = useInv("purchases", params);
    return {
        purchases: data?.data || EMPTY,
        totals: data?.totals || null,
        itemSummary: data?.itemSummary || EMPTY,
        pagination: data?.pagination || null,
        isLoading: isLoading && !data,
        mutate,
    };
};
export const useSupplierPayments = (params) => {
    const { data, isLoading, mutate } = useInv("supplier-payments", params);
    return { payments: data?.data || EMPTY, total: data?.total || 0, isLoading: isLoading && !data, mutate };
};
export const usePurchaseReturns = (params) => {
    const { data, isLoading, mutate } = useInv("purchase-returns", params);
    return { returns: data?.data || EMPTY, totals: data?.totals || null, isLoading: isLoading && !data, mutate };
};
export const useAdjustments = (params) => {
    const { data, isLoading, mutate } = useInv("adjustments", params);
    return { adjustments: data?.data || EMPTY, reasons: data?.reasons || null, isLoading: isLoading && !data, mutate };
};
export const useLossReport = (params, enabled = true) => {
    const { data, isLoading, mutate } = useInv("loss-report", params, enabled);
    return { report: data?.data || null, isLoading: isLoading && !data, mutate };
};

// ------------------------------------------------------------ formatting
export const money = (n, { sign = false } = {}) => {
    const v = Number(n || 0);
    const s = Math.abs(v).toLocaleString("en-BD", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${v < 0 ? "-" : sign && v > 0 ? "+" : ""}৳${s}`;
};
export const qty = (n, { sign = false } = {}) => {
    const v = Number(n || 0);
    return `${sign && v > 0 ? "+" : ""}${v.toLocaleString("en-BD")}`;
};
export const fmtDate = (d) =>
    d ? new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Dhaka" }) : "—";
export const fmtDateTime = (d) =>
    d
        ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Dhaka" })
        : "—";

// ------------------------------------------------------------ dates (Bangladesh days)
const bdNow = () => new Date(Date.now() + 6 * 3600 * 1000); // read with getUTC*
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

export const todayBD = () => iso(bdNow());

export const DATE_PRESETS = [
    { id: "today", label: "Today" },
    { id: "yesterday", label: "Yesterday" },
    { id: "last_7", label: "Last 7 Days" },
    { id: "last_30", label: "Last 30 Days" },
    { id: "this_month", label: "This Month" },
    { id: "last_month", label: "Last Month" },
    { id: "this_year", label: "This Year" },
    { id: "all", label: "All Time" },
    { id: "custom", label: "Custom Range" },
];

/** { start, end } as YYYY-MM-DD in Bangladesh time ('' = open) */
export const presetRange = (id) => {
    const now = bdNow();
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth();
    switch (id) {
        case "today": return { start: iso(now), end: iso(now) };
        case "yesterday": { const d = addDays(now, -1); return { start: iso(d), end: iso(d) }; }
        case "last_7": return { start: iso(addDays(now, -6)), end: iso(now) };
        case "last_30": return { start: iso(addDays(now, -29)), end: iso(now) };
        case "this_month": return { start: iso(new Date(Date.UTC(y, m, 1))), end: iso(now) };
        case "last_month": return { start: iso(new Date(Date.UTC(y, m - 1, 1))), end: iso(new Date(Date.UTC(y, m, 0))) };
        case "this_year": return { start: iso(new Date(Date.UTC(y, 0, 1))), end: iso(now) };
        default: return { start: "", end: "" };
    }
};

export const rangeLabel = ({ start, end }) => {
    const f = (s) => (s ? s.split("-").reverse().join("-") : "");
    if (!start && !end) return "All time";
    if (start === end) return f(start);
    return `${f(start) || "…"} to ${f(end) || "today"}`;
};

// ------------------------------------------------------------ ledger movement types
export const MOVE_TYPES = {
    OPENING: { label: "Opening Stock", cls: "bg-slate-100 text-slate-700" },
    SALE: { label: "Sale", cls: "bg-rose-50 text-rose-700" },
    SALE_RESTORE: { label: "Order Restored", cls: "bg-sky-50 text-sky-700" },
    RETURN: { label: "Customer Return", cls: "bg-sky-50 text-sky-700" },
    PURCHASE: { label: "Purchase", cls: "bg-emerald-50 text-emerald-700" },
    PURCHASE_CANCEL: { label: "Purchase Cancelled", cls: "bg-orange-50 text-orange-700" },
    PURCHASE_RETURN: { label: "Purchase Return", cls: "bg-orange-50 text-orange-700" },
    ADJUSTMENT: { label: "Adjustment", cls: "bg-violet-50 text-violet-700" },
    MANUAL_EDIT: { label: "Manual Edit", cls: "bg-amber-50 text-amber-700" },
    REMOVED: { label: "Variant Removed", cls: "bg-gray-100 text-gray-600" },
    RECONCILE: { label: "Reconcile", cls: "bg-gray-100 text-gray-600" },
};

export const PAYMENT_METHODS = ["Cash", "bKash", "Nagad", "Rocket", "Bank Transfer", "Cheque", "Card", "Other"];

export const PURCHASE_STATUS = {
    RECEIVED: { label: "Received", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    ORDERED: { label: "Ordered", cls: "bg-amber-50 text-amber-700 border-amber-200" },
    CANCELLED: { label: "Cancelled", cls: "bg-gray-100 text-gray-500 border-gray-200" },
};
// combos and the single products they are packed from (a combo keeps no stock of its own)
export const useInventoryCombos = () => {
    const { data, isLoading, mutate } = useInv("combos");
    return { combos: data?.data || EMPTY, isLoading: isLoading && !data, mutate };
};
