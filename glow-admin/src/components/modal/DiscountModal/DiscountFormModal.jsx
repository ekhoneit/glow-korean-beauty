"use client";

// One form for creating and editing a discount campaign.
// Products load once (no polling); categories and sub-categories can be picked too —
// a campaign covers every product inside a picked category.
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Search, X, Zap, CalendarDays, Layers, Flame, Package, Sparkles, Tag, Gift, BadgePercent, Check, Package as Box } from "lucide-react";
import BaseModal from "../BaseModal";
import { apiClient } from "@/lib/apiClient";
import { fetcher } from "@/utils/authHeader";
import { useCategories, useSubCategories } from "@/lib/dataFetch";
import { input, label, btn } from "@/components/inventory/InventoryUI";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

// must match the server (services/campaignPricing.js TYPES) — the storefront link uses the same names
export const CAMPAIGN_TYPES = [
    { value: "FlashDeal", label: "Flash Deals", icon: Zap },
    { value: "DealsToday", label: "Deals Today", icon: Flame },
    { value: "SeasonalSale", label: "Seasonal Sale", icon: CalendarDays },
    { value: "CategorySale", label: "Category Sale", icon: Layers },
    { value: "ClearanceSale", label: "Clearance Sale", icon: Tag },
    { value: "BulkDiscount", label: "Bulk Discount", icon: Package },
    { value: "NewArrival", label: "New Arrival Offers", icon: Sparkles },
    { value: "BrandPromo", label: "Brand Promo", icon: BadgePercent },
    { value: "SpecialOffer", label: "Special Offers", icon: Gift },
];
export const typeLabel = (v) => CAMPAIGN_TYPES.find((t) => t.value === v)?.label || v;

const pad = (n) => String(n).padStart(2, "0");
const toLocalInput = (d) => {
    if (!d) return "";
    const x = new Date(d);
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
};
const firstImage = (p) => {
    const im = Array.isArray(p?.images) ? p.images[0] : null;
    return typeof im === "string" ? im : im?.url || im?.image || null;
};

const blank = {
    campaignType: "FlashDeal",
    name: "",
    campaignCode: "",
    description: "",
    discountType: "Percentage",
    discountValue: "",
    maxDiscountAmount: "",
    priority: "0",
    startAt: "",
    endAt: "",
    appliesToAll: false,
    active: true,
    isFeatured: false,
    showCountdown: false,
    showBadge: true,
    badgeText: "",
    products: [],
    categories: [],
    subCategories: [],
};

const fromCampaign = (c) => ({
    campaignType: c.campaignType || "FlashDeal",
    name: c.name || "",
    campaignCode: c.campaignCode || "",
    description: c.description || "",
    discountType: c.discountType || "Percentage",
    discountValue: c.discountValue != null ? String(Number(c.discountValue)) : "",
    maxDiscountAmount: c.maxDiscountAmount != null ? String(Number(c.maxDiscountAmount)) : "",
    priority: String(c.priority ?? 0),
    startAt: toLocalInput(c.startAt),
    endAt: toLocalInput(c.endAt),
    appliesToAll: Boolean(c.appliesToAll),
    active: Boolean(c.active),
    isFeatured: Boolean(c.isFeatured),
    showCountdown: Boolean(c.showCountdown),
    showBadge: c.showBadge !== false,
    badgeText: c.badgeText || "",
    products: (c.discountProducts || []).map((x) => x.productId ?? x.product?.id).filter(Boolean),
    categories: (c.discountCategories || []).map((x) => x.categoryId ?? x.category?.id).filter(Boolean),
    subCategories: (c.discountSubCategories || []).map((x) => x.subCategoryId ?? x.subCategory?.id).filter(Boolean),
});

function Toggle({ checked, onChange, title, hint }) {
    return (
        <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${checked ? "border-secound bg-amber-50/60" : "border-gray-200 hover:bg-gray-50"}`}>
            <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#b88348]" />
            <span>
                <span className="block text-sm font-medium text-gray-800">{title}</span>
                {hint && <span className="block text-[11px] text-gray-500 mt-0.5">{hint}</span>}
            </span>
        </label>
    );
}

function PickList({ items, selected, onToggle, onAll, onClear, search, setSearch, placeholder, loading, render }) {
    const sel = new Set(selected);
    return (
        <div className="border border-gray-200 rounded-lg overflow-hidden">
            <div className="flex items-center gap-2 p-2 border-b border-gray-100 bg-gray-50">
                <div className="relative flex-1">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                    <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={placeholder} className={`${input} pl-9!`} />
                    {search && (
                        <button type="button" onClick={() => setSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"><X size={14} /></button>
                    )}
                </div>
                <button type="button" onClick={onAll} className={btn.ghost}>Select shown</button>
                <button type="button" onClick={onClear} className={btn.ghost}>Clear</button>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-gray-100">
                {loading ? (
                    <p className="p-6 text-center text-xs text-gray-400">Loading…</p>
                ) : items.length === 0 ? (
                    <p className="p-6 text-center text-xs text-gray-400">Nothing found</p>
                ) : (
                    items.map((it) => {
                        const on = sel.has(it.id);
                        return (
                            <button type="button" key={it.id} onClick={() => onToggle(it.id)}
                                className={`w-full flex items-center gap-3 px-3 py-2 text-left cursor-pointer transition-colors ${on ? "bg-amber-50" : "hover:bg-gray-50"}`}>
                                <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${on ? "bg-secound border-secound text-white" : "border-gray-300 bg-white"}`}>
                                    {on && <Check size={11} strokeWidth={3} />}
                                </span>
                                {render(it)}
                            </button>
                        );
                    })
                )}
            </div>
        </div>
    );
}

export default function DiscountFormModal({ isOpen, onClose, onSuccess, campaign = null }) {
    const editing = Boolean(campaign?.id);
    const [f, setF] = useState(blank);
    const [codeTouched, setCodeTouched] = useState(false);
    const [scope, setScope] = useState("products");
    const [q, setQ] = useState("");
    const [saving, setSaving] = useState(false);

    // all products once, no polling (the old hook polled every 4 s and read the wrong field, so the list was empty)
    const { data: prodData, isLoading: productsLoading } = useSWR(isOpen ? `${API_URL}/api/products?page=1&limit=2000` : null, fetcher, {
        revalidateOnFocus: false,
        revalidateIfStale: false,
    });
    const products = useMemo(() => prodData?.products || [], [prodData]);
    const { data: categories = [], isLoading: catLoading } = useCategories();
    const { data: subCategories = [], isLoading: subLoading } = useSubCategories();

    useEffect(() => {
        if (!isOpen) return;
        setF(campaign ? fromCampaign(campaign) : blank);
        setCodeTouched(Boolean(campaign));
        setScope("products");
        setQ("");
    }, [isOpen, campaign]);

    const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
    const setName = (v) => setF((x) => ({ ...x, name: v, campaignCode: codeTouched ? x.campaignCode : v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20) }));

    const term = q.trim().toLowerCase();
    const shownProducts = useMemo(
        () => (term ? products.filter((p) => `${p.productName} ${p.sku || ""}`.toLowerCase().includes(term)) : products),
        [products, term]
    );
    const shownCats = useMemo(() => (Array.isArray(categories) ? categories : []).filter((c) => !term || c.name?.toLowerCase().includes(term)), [categories, term]);
    const shownSubs = useMemo(() => (Array.isArray(subCategories) ? subCategories : []).filter((c) => !term || `${c.name} ${c.category?.name || ""}`.toLowerCase().includes(term)), [subCategories, term]);

    const toggleIn = (key, id) => setF((x) => ({ ...x, [key]: x[key].includes(id) ? x[key].filter((i) => i !== id) : [...x[key], id] }));
    const addAll = (key, list) => setF((x) => ({ ...x, [key]: Array.from(new Set([...x[key], ...list.map((i) => i.id)])) }));

    const value = Number(f.discountValue);
    const preview = value > 0 ? (f.discountType === "Percentage" ? `${value}% OFF` : `৳${value} OFF`) : null;
    const picked = f.products.length + f.categories.length + f.subCategories.length;

    const submit = async (e) => {
        e.preventDefault();
        if (f.name.trim().length < 3) return toast.error("Campaign name must be at least 3 characters");
        if (!/^[A-Z0-9]+$/.test(f.campaignCode)) return toast.error("Campaign code: only capital letters and numbers");
        if (!(value > 0)) return toast.error("Enter the discount");
        if (f.discountType === "Percentage" && value > 100) return toast.error("Percentage cannot be more than 100");
        if (f.startAt && f.endAt && new Date(f.startAt) >= new Date(f.endAt)) return toast.error("End must be after start");
        if (!f.appliesToAll && picked === 0) return toast.error("Pick at least one product, category or sub-category — or apply to all products");

        const payload = {
            campaignType: f.campaignType,
            name: f.name.trim(),
            campaignCode: f.campaignCode,
            description: f.description.trim() || null,
            discountType: f.discountType,
            discountValue: value,
            maxDiscountAmount: f.discountType === "Percentage" && Number(f.maxDiscountAmount) > 0 ? Number(f.maxDiscountAmount) : null,
            priority: parseInt(f.priority) || 0,
            startAt: f.startAt ? new Date(f.startAt).toISOString() : null,
            endAt: f.endAt ? new Date(f.endAt).toISOString() : null,
            appliesToAll: f.appliesToAll,
            active: f.active,
            isFeatured: f.isFeatured,
            showCountdown: f.showCountdown,
            showBadge: f.showBadge,
            badgeText: f.badgeText.trim() || null,
            products: f.appliesToAll ? [] : f.products.map((id) => ({ productId: id })),
            categories: f.appliesToAll ? [] : f.categories.map((id) => ({ categoryId: id })),
            subCategories: f.appliesToAll ? [] : f.subCategories.map((id) => ({ subCategoryId: id })),
        };
        setSaving(true);
        try {
            await apiClient(editing ? `/api/discount-campaign/${campaign.id}` : "/api/discount-campaign", {
                method: editing ? "PATCH" : "POST",
                body: JSON.stringify(payload),
            });
            toast.success(editing ? "Campaign updated" : "Campaign created");
            onSuccess?.();
        } catch (err) {
            toast.error(err.message || "Could not save the campaign");
        } finally {
            setSaving(false);
        }
    };

    return (
        <BaseModal isOpen={isOpen} onClose={onClose} title={editing ? "Edit Discount Campaign" : "Create Discount Campaign"} size="5xl">
            <form onSubmit={submit} className="space-y-6 text-gray-800">
                {/* type */}
                <section>
                    <p className={label}>Campaign type <span className="text-rose-500">*</span></p>
                    <p className="text-[11px] text-gray-500 mb-2">While a campaign of this type is running, its page shows in the website footer (for example “Flash Deals”).</p>
                    <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
                        {CAMPAIGN_TYPES.map((t) => {
                            const Icon = t.icon;
                            const on = f.campaignType === t.value;
                            return (
                                <button type="button" key={t.value} onClick={() => set("campaignType", t.value)}
                                    className={`flex flex-col items-center gap-1 px-2 py-2 rounded-lg border text-center cursor-pointer transition-all ${on ? "border-secound bg-amber-50 text-secound shadow-xs" : "border-gray-200 text-gray-600 hover:border-gray-300"}`}>
                                    <Icon size={18} />
                                    <span className="text-[11px] font-semibold leading-tight">{t.label}</span>
                                </button>
                            );
                        })}
                    </div>
                </section>

                {/* basics */}
                <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                        <label className={label}>Campaign name <span className="text-rose-500">*</span></label>
                        <input value={f.name} onChange={(e) => setName(e.target.value)} className={input} placeholder="Winter Glow Sale" />
                    </div>
                    <div>
                        <label className={label}>Campaign code <span className="text-rose-500">*</span></label>
                        <input value={f.campaignCode} onChange={(e) => { setCodeTouched(true); set("campaignCode", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "")); }}
                            className={`${input} font-mono`} placeholder="WINTERGLOW" />
                    </div>
                    <div className="md:col-span-2">
                        <label className={label}>Description (shown on the campaign page)</label>
                        <textarea value={f.description} onChange={(e) => set("description", e.target.value)} rows={2} className={`${input} resize-none`} placeholder="Short line about the offer" />
                    </div>
                </section>

                {/* discount */}
                <section className="grid grid-cols-2 md:grid-cols-4 gap-4 items-end">
                    <div>
                        <label className={label}>Discount type</label>
                        <select value={f.discountType} onChange={(e) => set("discountType", e.target.value)} className={`${input} cursor-pointer`}>
                            <option value="Percentage">Percentage (%)</option>
                            <option value="Fixed">Fixed amount (৳)</option>
                        </select>
                    </div>
                    <div>
                        <label className={label}>Discount <span className="text-rose-500">*</span></label>
                        <input type="number" min="0.01" step="0.01" value={f.discountValue} onChange={(e) => set("discountValue", e.target.value)} className={input} placeholder={f.discountType === "Percentage" ? "10" : "100"} />
                    </div>
                    {f.discountType === "Percentage" ? (
                        <div>
                            <label className={label}>Max discount (৳, optional)</label>
                            <input type="number" min="0" step="1" value={f.maxDiscountAmount} onChange={(e) => set("maxDiscountAmount", e.target.value)} className={input} placeholder="No limit" />
                        </div>
                    ) : <div className="hidden md:block" />}
                    <div>
                        <label className={label}>Priority</label>
                        <input type="number" min="0" value={f.priority} onChange={(e) => set("priority", e.target.value)} className={input} />
                    </div>
                    <p className="col-span-2 md:col-span-4 text-[11px] text-gray-500 -mt-2">
                        If a product is in more than one running campaign, the one with the higher priority is used.
                        {preview && <span className="ml-2 inline-block px-2 py-0.5 rounded bg-rose-50 text-rose-600 font-bold">{preview}</span>}
                    </p>
                </section>

                {/* dates */}
                <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                        <label className={label}>Starts</label>
                        <input type="datetime-local" value={f.startAt} onChange={(e) => set("startAt", e.target.value)} className={input} />
                        <p className="text-[11px] text-gray-400 mt-1">Empty = starts now</p>
                    </div>
                    <div>
                        <label className={label}>Ends</label>
                        <input type="datetime-local" value={f.endAt} onChange={(e) => set("endAt", e.target.value)} className={input} />
                        <p className="text-[11px] text-gray-400 mt-1">Empty = runs until you switch it off</p>
                    </div>
                </section>

                {/* what it covers */}
                <section className="space-y-3">
                    <Toggle checked={f.appliesToAll} onChange={(v) => set("appliesToAll", v)} title="Apply to every product" hint="Otherwise pick products, categories or sub-categories below" />
                    {!f.appliesToAll && (
                        <>
                            <div className="flex flex-wrap gap-2">
                                {[
                                    ["products", "Products", f.products.length],
                                    ["categories", "Categories", f.categories.length],
                                    ["subCategories", "Sub-categories", f.subCategories.length],
                                ].map(([k, t, n]) => (
                                    <button type="button" key={k} onClick={() => { setScope(k); setQ(""); }}
                                        className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${scope === k ? "bg-secound border-secound text-white" : "border-gray-300 text-gray-600 hover:bg-gray-50"}`}>
                                        {t} <span className="opacity-80">({n})</span>
                                    </button>
                                ))}
                            </div>
                            {scope === "products" && (
                                <PickList items={shownProducts} selected={f.products} onToggle={(id) => toggleIn("products", id)}
                                    onAll={() => addAll("products", shownProducts)} onClear={() => set("products", [])}
                                    search={q} setSearch={setQ} placeholder={`Search ${products.length} products by name or SKU`} loading={productsLoading}
                                    render={(p) => (
                                        <>
                                            <span className="w-9 h-9 rounded-md border border-gray-100 bg-gray-50 overflow-hidden shrink-0 inline-flex items-center justify-center">
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                {firstImage(p) ? <img src={firstImage(p)} alt="" className="w-full h-full object-cover" /> : <Box size={14} className="text-gray-300" />}
                                            </span>
                                            <span className="flex-1 min-w-0">
                                                <span className="block text-sm font-medium text-gray-800 truncate">{p.productName}</span>
                                                <span className="block text-[11px] text-gray-500">{p.sku ? `SKU ${p.sku}` : ""}{p.price != null ? ` · ৳${Number(p.price).toLocaleString()}` : ""}{p.status === false ? " · hidden" : ""}</span>
                                            </span>
                                        </>
                                    )} />
                            )}
                            {scope === "categories" && (
                                <PickList items={shownCats} selected={f.categories} onToggle={(id) => toggleIn("categories", id)}
                                    onAll={() => addAll("categories", shownCats)} onClear={() => set("categories", [])}
                                    search={q} setSearch={setQ} placeholder="Search categories" loading={catLoading}
                                    render={(c) => <span className="text-sm text-gray-800">{c.name}</span>} />
                            )}
                            {scope === "subCategories" && (
                                <PickList items={shownSubs} selected={f.subCategories} onToggle={(id) => toggleIn("subCategories", id)}
                                    onAll={() => addAll("subCategories", shownSubs)} onClear={() => set("subCategories", [])}
                                    search={q} setSearch={setQ} placeholder="Search sub-categories" loading={subLoading}
                                    render={(c) => (
                                        <span className="min-w-0">
                                            <span className="block text-sm text-gray-800">{c.name}</span>
                                            {c.category?.name && <span className="block text-[11px] text-gray-500">{c.category.name}</span>}
                                        </span>
                                    )} />
                            )}
                        </>
                    )}
                </section>

                {/* display */}
                <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <Toggle checked={f.active} onChange={(v) => set("active", v)} title="Switched on" hint="Runs between the dates above" />
                    <Toggle checked={f.isFeatured} onChange={(v) => set("isFeatured", v)} title="Featured" hint="Shown first on its page" />
                    <Toggle checked={f.showCountdown} onChange={(v) => set("showCountdown", v)} title="Countdown" hint="Time left on the campaign page (needs an end)" />
                    <Toggle checked={f.showBadge} onChange={(v) => set("showBadge", v)} title="Badge on products" hint="Discount badge on product cards" />
                </section>
                {f.showBadge && (
                    <div className="max-w-sm">
                        <label className={label}>Badge text (optional)</label>
                        <input value={f.badgeText} onChange={(e) => set("badgeText", e.target.value)} maxLength={30} className={input} placeholder={preview || "e.g. Flash Sale"} />
                    </div>
                )}

                <div className="flex justify-end gap-2 pt-4 border-t border-gray-200">
                    <button type="button" onClick={onClose} className={btn.ghost}>Cancel</button>
                    <button type="submit" disabled={saving} className={btn.primary}>{saving ? "Saving…" : editing ? "Save changes" : "Create campaign"}</button>
                </div>
            </form>
        </BaseModal>
    );
}
