"use client";

// Partial deliveries whose returned items are not entered yet, so none is forgotten.
import { useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";
import { fetcher } from "@/utils/authHeader";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

export default function PartialPendingAlert({ className = "" }) {
    const [open, setOpen] = useState(false);
    const { data } = useSWR(`${API_URL}/api/shipments/partial-pending`, fetcher, { revalidateOnFocus: true, refreshInterval: 60000 });
    const items = data?.data?.items || [];
    if (!items.length) return null;

    return (
        <div className={`rounded-lg border border-amber-300 bg-amber-50 text-amber-900 ${className}`}>
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
            >
                <span className="inline-flex items-center gap-2 text-sm font-semibold">
                    <AlertTriangle size={16} className="text-amber-600 shrink-0" />
                    {items.length} partial deliver{items.length === 1 ? "y needs" : "ies need"} the returned items entered
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold">
                    {open ? "Hide" : "Show"} {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </span>
            </button>
            {open && (
                <div className="border-t border-amber-200 divide-y divide-amber-100 bg-white rounded-b-lg">
                    {items.map((p) => (
                        <div key={p.shipmentId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm text-slate-700">
                            <div>
                                <span className="font-semibold text-slate-900">#{p.orderNumber}</span>
                                <span className="ml-2">{p.customerName}</span>
                                {p.customerPhone && <span className="ml-2 text-xs text-slate-500">{p.customerPhone}</span>}
                                <p className="text-[11px] text-slate-500">
                                    {p.courier === "STEADFAST" ? "Steadfast" : p.courier === "PATHAO" ? "Pathao" : p.courier}
                                    {p.consignmentId ? ` · ${p.consignmentId}` : ""}
                                    {p.collected !== null && p.collected !== undefined ? ` · collected ৳${Number(p.collected).toLocaleString()} of ৳${Number(p.grandTotal).toLocaleString()}` : ""}
                                </p>
                            </div>
                            <Link
                                href={`/online-order?search=${encodeURIComponent(p.orderNumber || "")}`}
                                className="text-xs font-semibold text-secound hover:underline"
                            >
                                Open order → Manage
                            </Link>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
