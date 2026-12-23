"use client";
// ROI dashboard: data hooks, ranges and number formats
import useSWR from "swr";
import { fetcher } from "@/utils/authHeader";

const API = process.env.NEXT_PUBLIC_API_URL;

// ---------------------------------------------------------------- Bangladesh days
const DAY = 86400000;
export const bdToday = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
export const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
export const RANGE_PRESETS = [
    { key: "today", label: "Today" },
    { key: "yesterday", label: "Yesterday" },
    { key: "7d", label: "7 days" },
    { key: "month", label: "This month" },
    { key: "custom", label: "Custom" },
];
export function rangeFor(key, custom) {
    const t = bdToday();
    if (key === "yesterday") return { start: addDays(t, -1), end: addDays(t, -1) };
    if (key === "7d") return { start: addDays(t, -6), end: t };
    if (key === "month") return { start: `${t.slice(0, 7)}-01`, end: t };
    if (key === "custom" && custom?.start && custom?.end) return custom.start <= custom.end ? custom : { start: custom.end, end: custom.start };
    return { start: t, end: t };
}
export const prettyDay = (d, opts = { day: "numeric", month: "short", year: "numeric" }) =>
    d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" }) : "";
export const rangeText = (r) => (r.start === r.end ? prettyDay(r.start) : `${prettyDay(r.start, { day: "numeric", month: "short" })} – ${prettyDay(r.end)}`);

// ---------------------------------------------------------------- numbers
const isNum = (n) => n !== null && n !== undefined && Number.isFinite(Number(n));
export const tk = (n) => (isNum(n) ? `${Number(n) < 0 ? "-" : ""}৳${Math.abs(Math.round(Number(n))).toLocaleString("en-IN")}` : "—");
export const usd = (n) => (isNum(n) ? `${Number(n) < 0 ? "-" : ""}$${Math.abs(Number(n)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—");
export const pctText = (n, digits = 0) => (isNum(n) ? `${Number(n).toFixed(digits)}%` : "—");
export const count = (n) => (isNum(n) ? Number(n).toLocaleString("en-IN") : "—");
export const tone = (n) => (!isNum(n) ? "text-gray-400" : Number(n) < 0 ? "text-rose-600" : "text-emerald-700");

// ---------------------------------------------------------------- data
const q = (r) => `start=${r.start}&end=${r.end}`;
const live = (r) => (r.end >= bdToday() ? 60000 : 0);
export const useRoiSummary = (r) => useSWR(`${API}/api/roi/summary?${q(r)}`, fetcher, { refreshInterval: live(r), keepPreviousData: true, revalidateOnFocus: false });
export const useRoiMonth = (month) => useSWR(`${API}/api/roi/month?month=${month}`, fetcher, { refreshInterval: month === bdToday().slice(0, 7) ? 120000 : 0, keepPreviousData: true, revalidateOnFocus: false });
export const useRoiBudget = (r, on = true) => useSWR(on ? `${API}/api/roi/budget?${q(r)}` : null, fetcher, { refreshInterval: live(r) ? 300000 : 0, keepPreviousData: true, revalidateOnFocus: false });
export const useRoiProduct = (id, r) => useSWR(id ? `${API}/api/roi/product/${id}?${q(r)}` : null, fetcher, { keepPreviousData: true, revalidateOnFocus: false });
export const useRoiSettings = () => useSWR(`${API}/api/roi/settings`, fetcher, { revalidateOnFocus: false });

// ---------------------------------------------------------------- CSV download
export function downloadCsv(name, header, rows) {
    const cell = (v) => {
        const s = v === null || v === undefined ? "" : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const text = [header, ...rows].map((r) => r.map(cell).join(",")).join("\n");
    const blob = new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name.endsWith(".csv") ? name : `${name}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
