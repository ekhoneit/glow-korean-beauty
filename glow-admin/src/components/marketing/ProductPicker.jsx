"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, ChevronDown, Package } from "lucide-react";
import { input } from "@/components/inventory/InventoryUI";

export function Thumb({ src }) {
    return (
        <span className="w-8 h-8 rounded-md border border-gray-100 bg-gray-50 overflow-hidden shrink-0 inline-flex items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {src ? <img src={src} alt="" className="w-full h-full object-cover" /> : <Package size={14} className="text-gray-300" />}
        </span>
    );
}

export default function ProductPicker({ products, value, onChange, placeholder = "Choose the advertised product" }) {
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState("");
    const ref = useRef(null);
    const chosen = products.find((p) => p.id === Number(value));

    useEffect(() => {
        if (!open) return;
        const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, [open]);

    const list = useMemo(() => {
        const t = q.trim().toLowerCase();
        return (t ? products.filter((p) => `${p.productName} ${p.sku}`.toLowerCase().includes(t)) : products).slice(0, 80);
    }, [products, q]);

    return (
        <div className="relative" ref={ref}>
            <button type="button" onClick={() => setOpen((v) => !v)} className={`${input} flex items-center gap-2.5 text-left cursor-pointer`}>
                {chosen ? (
                    <>
                        <Thumb src={chosen.image} />
                        <span className="flex-1 min-w-0 truncate font-medium">{chosen.productName}</span>
                    </>
                ) : (
                    <span className="flex-1 text-gray-400">{placeholder}</span>
                )}
                <ChevronDown size={15} className="text-gray-400 shrink-0" />
            </button>
            {open && (
                <div className="absolute z-30 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-xl overflow-hidden">
                    <div className="p-2 border-b border-gray-100 relative">
                        <Search size={14} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product or SKU" className={`${input} pl-9! py-1.5`} />
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                        {list.length === 0 ? (
                            <p className="p-4 text-xs text-gray-400 text-center">No product found</p>
                        ) : (
                            list.map((p) => (
                                <button
                                    type="button"
                                    key={p.id}
                                    onClick={() => { onChange(String(p.id)); setOpen(false); setQ(""); }}
                                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-gray-50 cursor-pointer ${p.id === Number(value) ? "bg-secound/5" : ""}`}
                                >
                                    <Thumb src={p.image} />
                                    <span className="flex-1 min-w-0">
                                        <span className="block truncate text-gray-900">{p.productName}</span>
                                        {p.sku && <span className="block text-[11px] text-gray-400">{p.sku}</span>}
                                    </span>
                                    {!p.active && <span className="text-[10px] text-gray-400">hidden</span>}
                                </button>
                            ))
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
