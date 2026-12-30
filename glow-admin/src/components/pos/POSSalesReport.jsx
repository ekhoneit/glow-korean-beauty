"use client";

import { useMemo, useState } from "react";
import { Search, Printer, Loader2, Receipt, Wallet, AlertCircle, ShoppingBag } from "lucide-react";
import toast from "react-hot-toast";
import { useOrders } from "@/lib/dataFetch";
import { clientPDFGenerator, printPDFBlob } from "@/lib/invoicePDF";

// a POS sale counts as sold unless it was cancelled, returned, marked fake or trashed
const NOT_SOLD = ["cancelled", "returned", "fake", "trash"];
const isSold = (o) => !NOT_SOLD.includes(String(o?.status || "").toLowerCase());

const PERIODS = [
    { v: "today", label: "Today" },
    { v: "yesterday", label: "Yesterday" },
    { v: "month", label: "This month" },
    { v: "lastMonth", label: "Last month" },
    { v: "all", label: "All time" },
    { v: "custom", label: "Custom" },
];

const money = (n) => `৳${(Number(n) || 0).toLocaleString()}`;

function rangeOf(period, from, to) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const day = 24 * 60 * 60 * 1000;
    if (period === "today") return [today, null];
    if (period === "yesterday") return [new Date(today.getTime() - day), today];
    if (period === "month") return [new Date(now.getFullYear(), now.getMonth(), 1), null];
    if (period === "lastMonth") return [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 1)];
    if (period === "custom") {
        const start = from ? new Date(`${from}T00:00:00`) : null;
        const end = to ? new Date(new Date(`${to}T00:00:00`).getTime() + day) : null;
        return [start, end];
    }
    return [null, null];
}

export default function POSSalesReport({ shop }) {
    const { data: orders = [], isLoading } = useOrders(1, 10000, "", "", "", "pos");
    const [period, setPeriod] = useState("today");
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");
    const [search, setSearch] = useState("");
    const [printingId, setPrintingId] = useState(null);

    const list = useMemo(() => {
        const [start, end] = rangeOf(period, from, to);
        const term = search.trim().toLowerCase();
        return (Array.isArray(orders) ? orders : []).filter((o) => {
            const d = new Date(o.createdAt || o.orderDate);
            if (start && d < start) return false;
            if (end && d >= end) return false;
            if (!term) return true;
            return [o.orderNumber, o.customer?.fullName, o.customer?.phone, ...(o.orderItems || []).map((it) => it.product?.productName)]
                .some((f) => String(f || "").toLowerCase().includes(term));
        });
    }, [orders, period, from, to, search]);

    const summary = useMemo(() => {
        const s = { count: 0, total: 0, paid: 0, due: 0, pcs: 0, methods: {} };
        list.filter(isSold).forEach((o) => {
            const total = Number(o.grandTotal) || 0;
            const paid = Number(o.paidAmount) || 0;
            s.count += 1;
            s.total += total;
            s.paid += paid;
            s.due += Number(o.dueAmount) || 0;
            s.pcs += (o.orderItems || []).reduce((t, it) => t + (Number(it.quantity) || 0), 0);
            const m = o.paymentMethod || "Other";
            s.methods[m] = (s.methods[m] || 0) + total;
        });
        return s;
    }, [list]);

    const printSlip = async (o) => {
        setPrintingId(o.id);
        try {
            const blob = await clientPDFGenerator.generatePOSReceipt(o, shop);
            printPDFBlob(blob);
        } catch (e) {
            console.error("POS slip print failed:", e);
            toast.error("Could not make the slip");
        } finally {
            setPrintingId(null);
        }
    };

    const cards = [
        { label: "Sales", value: summary.count, sub: `${summary.pcs} item(s) sold`, icon: ShoppingBag, tone: "text-secound bg-secound/10" },
        { label: "Total sold", value: money(summary.total), sub: "Cancelled / returned not counted", icon: Receipt, tone: "text-emerald-700 bg-emerald-50" },
        { label: "Collected", value: money(summary.paid), sub: Object.entries(summary.methods).map(([m, v]) => `${m}: ${money(v)}`).join(" · ") || "—", icon: Wallet, tone: "text-blue-700 bg-blue-50" },
        { label: "Due", value: money(summary.due), sub: "Still to collect", icon: AlertCircle, tone: "text-amber-700 bg-amber-50" },
    ];

    return (
        <div className="space-y-4">
            {/* Filters */}
            <div className="bg-white p-3 rounded border border-gray-200 shadow-xs flex flex-col lg:flex-row lg:items-center gap-3">
                <div className="flex flex-wrap gap-1">
                    {PERIODS.map((p) => (
                        <button
                            key={p.v}
                            type="button"
                            onClick={() => setPeriod(p.v)}
                            className={`px-3 py-1.5 rounded text-xs font-semibold border transition cursor-pointer ${period === p.v ? "bg-secound text-white border-secound" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"}`}
                        >
                            {p.label}
                        </button>
                    ))}
                </div>
                {period === "custom" && (
                    <div className="flex items-center gap-2 text-xs">
                        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-2 py-1.5 border border-gray-300 rounded text-xs" />
                        <span className="text-gray-400">to</span>
                        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="px-2 py-1.5 border border-gray-300 rounded text-xs" />
                    </div>
                )}
                <div className="relative lg:ml-auto lg:w-72">
                    <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search order, customer, product..."
                        className="w-full pl-8 pr-3 py-1.5 border border-gray-300 rounded text-xs focus:outline-none focus:border-secound"
                    />
                </div>
            </div>

            {/* Summary */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {cards.map((c) => (
                    <div key={c.label} className="bg-white p-3 rounded border border-gray-200 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-gray-500">{c.label}</span>
                            <span className={`p-1.5 rounded ${c.tone}`}><c.icon size={14} /></span>
                        </div>
                        <div className="text-lg font-bold text-gray-900 mt-1 tabular-nums">{c.value}</div>
                        <div className="text-[11px] text-gray-500 truncate" title={c.sub}>{c.sub}</div>
                    </div>
                ))}
            </div>

            {/* Sales list */}
            <div className="bg-white rounded border border-gray-200 shadow-xs overflow-x-auto">
                <table className="w-full text-xs">
                    <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase text-[10px] tracking-wide">
                        <tr>
                            <th className="text-left px-3 py-2">Order</th>
                            <th className="text-left px-3 py-2">Time</th>
                            <th className="text-left px-3 py-2">Customer</th>
                            <th className="text-left px-3 py-2">Items</th>
                            <th className="text-right px-3 py-2">Total</th>
                            <th className="text-right px-3 py-2">Paid</th>
                            <th className="text-left px-3 py-2">Method</th>
                            <th className="text-left px-3 py-2">Status</th>
                            <th className="text-right px-3 py-2">Slip</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {isLoading ? (
                            <tr><td colSpan={9} className="px-3 py-8 text-center text-gray-400"><Loader2 size={16} className="inline animate-spin" /></td></tr>
                        ) : list.length === 0 ? (
                            <tr><td colSpan={9} className="px-3 py-8 text-center text-gray-400">No POS sales in this period</td></tr>
                        ) : list.map((o) => (
                            <tr key={o.id} className={isSold(o) ? "" : "opacity-60"}>
                                <td className="px-3 py-2 font-mono font-semibold text-gray-800 whitespace-nowrap">{o.orderNumber}</td>
                                <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{new Date(o.createdAt || o.orderDate).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                                <td className="px-3 py-2 text-gray-700">{o.customer?.fullName || "—"}</td>
                                <td className="px-3 py-2 text-gray-600 max-w-[260px]">
                                    {(o.orderItems || []).map((it) => `${it.product?.productName || "Item"} × ${it.quantity}`).join(", ")}
                                </td>
                                <td className="px-3 py-2 text-right font-semibold text-gray-900 tabular-nums">{money(o.grandTotal)}</td>
                                <td className="px-3 py-2 text-right tabular-nums text-gray-700">{money(o.paidAmount)}</td>
                                <td className="px-3 py-2 text-gray-600">{o.paymentMethod || "—"}</td>
                                <td className="px-3 py-2">
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${isSold(o) ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-gray-100 text-gray-600 border-gray-200"}`}>{o.status}</span>
                                </td>
                                <td className="px-3 py-2 text-right">
                                    <button
                                        type="button"
                                        onClick={() => printSlip(o)}
                                        disabled={printingId === o.id}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-secound text-secound hover:bg-secound/10 font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                        {printingId === o.id ? <Loader2 size={12} className="animate-spin" /> : <Printer size={12} />}
                                        Print
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
