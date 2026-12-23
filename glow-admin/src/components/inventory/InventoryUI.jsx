"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
    LayoutDashboard, Boxes, BookOpenText, Truck, ShoppingBag, Undo2, SlidersHorizontal,
    Calendar, ChevronDown, X, Search, Loader2, Package, Inbox, Store, Warehouse,
} from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { DATE_PRESETS, presetRange, rangeLabel, qty as fmtQty, money } from "@/lib/inventory";

// ------------------------------------------------------------ tabs
const TABS = [
    { name: "Dashboard", href: "/inventory", icon: LayoutDashboard },
    { name: "Products & Stock", href: "/manage-stock", icon: Boxes },
    { name: "Stock Ledger", href: "/stock-ledger", icon: BookOpenText },
    { name: "Stores", href: "/store", icon: Store },
    { name: "Warehouses", href: "/warehouse", icon: Warehouse },
    { name: "Suppliers", href: "/suppliers", icon: Truck },
    { name: "Purchases", href: "/purchases", icon: ShoppingBag },
    { name: "Purchase Returns", href: "/purchase-returns", icon: Undo2 },
    { name: "Stock Adjustment", href: "/stock-adjustment", icon: SlidersHorizontal },
];

export function InventoryNavTabs() {
    const pathname = usePathname();
    return (
        <div className="bg-white border border-gray-200 rounded-xl p-1.5 shadow-2xs mb-6 overflow-x-auto scrollbar-none print:hidden">
            <nav className="flex items-center gap-1 min-w-max">
                {TABS.map((t) => {
                    const active = pathname === t.href || (t.href !== "/inventory" && pathname.startsWith(`${t.href}/`));
                    const Icon = t.icon;
                    return (
                        <Link
                            key={t.href}
                            href={t.href}
                            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-200 whitespace-nowrap ${
                                active ? "bg-secound text-white shadow-xs" : "text-gray-600 hover:text-gray-900 hover:bg-gray-100/80"
                            }`}
                        >
                            <Icon size={15} className={active ? "text-white" : "text-gray-500"} />
                            {t.name}
                        </Link>
                    );
                })}
            </nav>
        </div>
    );
}

// ------------------------------------------------------------ header
export function PageHeader({ icon: Icon, title, subtitle, children }) {
    return (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-3">
                {Icon && (
                    <div className="p-2.5 rounded-lg bg-secound/10 text-secound shrink-0">
                        <Icon size={22} />
                    </div>
                )}
                <div>
                    <h1 className="text-2xl font-bold font-philosopher text-gray-900">{title}</h1>
                    {subtitle && <p className="text-gray-500 text-sm mt-0.5">{subtitle}</p>}
                </div>
            </div>
            {children && <div className="flex flex-wrap items-center gap-2 print:hidden">{children}</div>}
        </div>
    );
}

// ------------------------------------------------------------ stat card
const TONES = {
    slate: { icon: "bg-slate-100 text-slate-600", value: "text-slate-900", ring: "ring-slate-400" },
    blue: { icon: "bg-blue-50 text-blue-600", value: "text-blue-700", ring: "ring-blue-400" },
    green: { icon: "bg-emerald-50 text-emerald-600", value: "text-emerald-700", ring: "ring-emerald-400" },
    amber: { icon: "bg-amber-50 text-amber-600", value: "text-amber-700", ring: "ring-amber-400" },
    red: { icon: "bg-rose-50 text-rose-600", value: "text-rose-700", ring: "ring-rose-400" },
    violet: { icon: "bg-violet-50 text-violet-600", value: "text-violet-700", ring: "ring-violet-400" },
    brand: { icon: "bg-secound/10 text-secound", value: "text-gray-900", ring: "ring-secound" },
};

export function StatCard({ title, value, hint, icon: Icon, tone = "slate", onClick, active = false, footer }) {
    const t = TONES[tone] || TONES.slate;
    const Tag = onClick ? "button" : "div";
    return (
        <Tag
            type={onClick ? "button" : undefined}
            onClick={onClick}
            className={`@container text-left w-full bg-white p-4 sm:p-5 rounded-lg border border-gray-200 shadow-sm transition-all ${
                onClick ? "cursor-pointer hover:shadow-md hover:border-gray-300" : ""
            } ${active ? `ring-2 ${t.ring} ring-offset-1` : ""}`}
        >
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide leading-snug">{title}</p>
                    <p className={`text-lg @[190px]:text-xl @[230px]:text-2xl font-bold mt-1.5 tabular-nums leading-tight wrap-break-word ${t.value}`}>{value}</p>
                    {hint && <p className="text-[11px] text-gray-400 mt-1 leading-snug line-clamp-2" title={typeof hint === "string" ? hint : undefined}>{hint}</p>}
                </div>
                {Icon && (
                    <div className={`p-2.5 rounded-lg shrink-0 ${t.icon}`}>
                        <Icon size={20} />
                    </div>
                )}
            </div>
            {footer && <div className="mt-3 pt-3 border-t border-gray-100 text-xs text-gray-500">{footer}</div>}
        </Tag>
    );
}

// ------------------------------------------------------------ card
export function Card({ title, subtitle, actions, children, className = "", bodyClass = "" }) {
    return (
        <div className={`bg-white border border-gray-200 rounded-lg shadow-sm ${className}`}>
            {(title || actions) && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-gray-100">
                    <div>
                        {title && <h3 className="text-base font-bold font-philosopher text-gray-900">{title}</h3>}
                        {subtitle && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
                    </div>
                    {actions && <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div>}
                </div>
            )}
            <div className={bodyClass}>{children}</div>
        </div>
    );
}

export function EmptyState({ icon: Icon = Inbox, title = "Nothing here yet", text, action }) {
    return (
        <div className="flex flex-col items-center justify-center text-center py-14 px-4">
            <div className="p-3 rounded-full bg-gray-100 text-gray-400 mb-3">
                <Icon size={26} />
            </div>
            <p className="text-sm font-semibold text-gray-800">{title}</p>
            {text && <p className="text-xs text-gray-500 mt-1 max-w-sm">{text}</p>}
            {action && <div className="mt-4">{action}</div>}
        </div>
    );
}

export function LoadingBlock({ text = "Loading…" }) {
    return (
        <div className="flex items-center justify-center py-16 text-sm text-gray-500 gap-2">
            <Loader2 size={18} className="animate-spin text-secound" />
            {text}
        </div>
    );
}

export const btn = {
    primary: "inline-flex items-center gap-1.5 px-3.5 py-2 bg-secound hover:bg-secound-hover text-white rounded text-xs font-semibold cursor-pointer transition-colors shadow-xs disabled:opacity-50 disabled:cursor-not-allowed",
    outline: "inline-flex items-center gap-1.5 px-3.5 py-2 border border-secound text-secound hover:bg-secound hover:text-white rounded text-xs font-semibold cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed",
    ghost: "inline-flex items-center gap-1.5 px-3 py-2 border border-gray-300 text-gray-700 hover:bg-gray-50 rounded text-xs font-medium cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
    danger: "inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded text-xs font-semibold cursor-pointer transition-colors shadow-xs disabled:opacity-50 disabled:cursor-not-allowed",
    success: "inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-semibold cursor-pointer transition-colors shadow-xs disabled:opacity-50 disabled:cursor-not-allowed",
};
export const input = "w-full px-3 py-2 border border-gray-300 rounded text-sm bg-white text-gray-800 focus:outline-none focus:ring-1 focus:ring-secound focus:border-secound";
export const label = "block text-xs font-semibold text-gray-700 mb-1";
export const th = "px-4 py-3 text-left text-[11px] font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap";
export const td = "px-4 py-3 text-sm text-gray-700";

// ------------------------------------------------------------ date range
export function DateRangePicker({ value, onChange, className = "" }) {
    const [custom, setCustom] = useState({ start: value.start, end: value.end });
    useEffect(() => setCustom({ start: value.start, end: value.end }), [value.start, value.end]);
    return (
        <div className={className}>
            <div className="relative">
                <Calendar size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-secound pointer-events-none" />
                <select
                    value={value.preset}
                    onChange={(e) => {
                        const preset = e.target.value;
                        onChange(preset === "custom" ? { preset, ...custom } : { preset, ...presetRange(preset) });
                    }}
                    className={`${input} pl-9 pr-8 appearance-none cursor-pointer`}
                >
                    {DATE_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                </select>
                <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            </div>
            {value.preset === "custom" ? (
                <div className="flex items-center gap-2 mt-2">
                    <input type="date" value={custom.start} max={custom.end || undefined} onChange={(e) => setCustom((c) => ({ ...c, start: e.target.value }))} className={`${input} py-1.5 text-xs`} />
                    <span className="text-xs text-gray-400">to</span>
                    <input type="date" value={custom.end} min={custom.start || undefined} onChange={(e) => setCustom((c) => ({ ...c, end: e.target.value }))} className={`${input} py-1.5 text-xs`} />
                    <button type="button" onClick={() => onChange({ preset: "custom", ...custom })} className={btn.primary}>Apply</button>
                </div>
            ) : (
                <p className="text-[11px] text-gray-400 mt-1">{rangeLabel(value)}</p>
            )}
        </div>
    );
}

export const initialRange = (preset = "last_30") => ({ preset, ...presetRange(preset) });

// ------------------------------------------------------------ modal
export function Modal({ open, onClose, title, subtitle, icon: Icon, children, footer, size = "lg", bodyClass = "px-6 py-5" }) {
    useEffect(() => {
        if (!open) return;
        const onKey = (e) => e.key === "Escape" && onClose?.();
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, onClose]);
    if (!open) return null;
    const width = { md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl", "2xl": "max-w-6xl" }[size] || "max-w-2xl";
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
            <div className={`relative w-full ${width} max-h-[92vh] flex flex-col bg-white rounded-lg shadow-xl border border-gray-200 overflow-hidden`}>
                <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-gray-50 shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                        {Icon && (
                            <div className="p-2 rounded bg-secound/10 text-secound shrink-0">
                                <Icon size={20} />
                            </div>
                        )}
                        <div className="min-w-0">
                            <h3 className="text-lg font-bold font-philosopher text-gray-900 truncate">{title}</h3>
                            {subtitle && <p className="text-xs text-gray-500 truncate">{subtitle}</p>}
                        </div>
                    </div>
                    <button type="button" onClick={onClose} className="p-1 rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100 cursor-pointer" aria-label="Close">
                        <X size={18} />
                    </button>
                </div>
                <div className={`overflow-y-auto flex-1 ${bodyClass}`}>{children}</div>
                {footer && <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 flex items-center justify-end gap-2 shrink-0">{footer}</div>}
            </div>
        </div>
    );
}

// ------------------------------------------------------------ product / variant picker
export function UnitThumb({ src, size = 36 }) {
    return (
        <div className="relative rounded-md border border-gray-100 bg-gray-50 overflow-hidden flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
            {src ? <Image src={src} alt="" fill sizes={`${size}px`} className="object-cover" /> : <Package size={size * 0.45} className="text-gray-300" />}
        </div>
    );
}

export const unitName = (u) => `${u.productName}${u.variantLabel ? ` — ${u.variantLabel}` : ""}`;

/**
 * Search stock-holding units (single products + each variant).
 * onSelect(unit) — unit: { key, productId, productVariantId, productName, variantLabel, sku, quantity, costPrice, price, image }
 */
export function ProductUnitPicker({ onSelect, placeholder = "Search product by name or SKU…", selected, onClear, autoFocus = false, showCost = true }) {
    const [q, setQ] = useState("");
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(false);
    const ticket = useRef(0);
    const boxRef = useRef(null);

    useEffect(() => {
        if (!open) return;
        const t = ++ticket.current;
        setLoading(true);
        const timer = setTimeout(async () => {
            try {
                const res = await apiClient(`/api/inventory/stock-units?search=${encodeURIComponent(q.trim())}`);
                if (t === ticket.current) setItems(res?.data || []);
            } catch {
                if (t === ticket.current) setItems([]);
            } finally {
                if (t === ticket.current) setLoading(false);
            }
        }, 250);
        return () => clearTimeout(timer);
    }, [q, open]);

    useEffect(() => {
        const close = (e) => boxRef.current && !boxRef.current.contains(e.target) && setOpen(false);
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, []);

    if (selected) {
        return (
            <div className="flex items-center gap-2.5 px-3 py-1.5 border border-secound/40 bg-secound/5 rounded min-h-[38px]">
                <UnitThumb src={selected.image} size={26} />
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-gray-900 truncate">{unitName(selected)}</p>
                    {selected.sku && <p className="text-[10px] text-gray-500 font-mono">{selected.sku}</p>}
                </div>
                {onClear && (
                    <button type="button" onClick={onClear} className="p-1 text-gray-400 hover:text-rose-600 cursor-pointer" aria-label="Clear product">
                        <X size={15} />
                    </button>
                )}
            </div>
        );
    }

    return (
        <div className="relative" ref={boxRef}>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <input
                value={q}
                autoFocus={autoFocus}
                onChange={(e) => { setQ(e.target.value); setOpen(true); }}
                onFocus={() => setOpen(true)}
                placeholder={placeholder}
                className={`${input} pl-9`}
            />
            {open && (
                <div className="absolute z-30 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-80 overflow-y-auto">
                    {loading && items.length === 0 ? (
                        <div className="flex items-center gap-2 px-3 py-3 text-xs text-gray-500"><Loader2 size={14} className="animate-spin" /> Searching…</div>
                    ) : items.length === 0 ? (
                        <div className="px-3 py-3 text-xs text-gray-500">No product found</div>
                    ) : (
                        items.map((u) => (
                            <button
                                key={u.key}
                                type="button"
                                onClick={() => { onSelect(u); setQ(""); setOpen(false); }}
                                className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-secound/5 border-b border-gray-50 last:border-0 cursor-pointer"
                            >
                                <UnitThumb src={u.image} size={34} />
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm text-gray-900 truncate">{u.productName}</p>
                                    <p className="text-[11px] text-gray-500 truncate">
                                        {u.variantLabel && <span className="text-violet-600 font-medium mr-1.5">{u.variantLabel}</span>}
                                        {u.sku && <span className="font-mono">{u.sku}</span>}
                                    </p>
                                </div>
                                <div className="text-right shrink-0">
                                    <p className={`text-xs font-semibold tabular-nums ${u.quantity < 0 ? "text-rose-600" : u.quantity === 0 ? "text-gray-400" : "text-gray-700"}`}>{fmtQty(u.quantity)} in stock</p>
                                    {showCost && <p className="text-[10px] text-gray-400">Cost {money(u.costPrice)}</p>}
                                </div>
                            </button>
                        ))
                    )}
                </div>
            )}
        </div>
    );
}

// ------------------------------------------------------------ pills
export function Pill({ className = "", children }) {
    return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border border-transparent whitespace-nowrap ${className}`}>{children}</span>;
}

export function StockStatusPill({ quantity, alertQty = 10 }) {
    if (quantity < 0) return <Pill className="bg-violet-50 text-violet-700 border-violet-200">Negative</Pill>;
    if (quantity === 0) return <Pill className="bg-rose-50 text-rose-700 border-rose-200">Out of stock</Pill>;
    if (quantity <= alertQty) return <Pill className="bg-amber-50 text-amber-700 border-amber-200">Low stock</Pill>;
    return <Pill className="bg-emerald-50 text-emerald-700 border-emerald-200">Healthy</Pill>;
}
