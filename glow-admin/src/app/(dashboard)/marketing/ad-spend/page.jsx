"use client";

// Marketer's page: link each product to the Meta / Google campaigns running for it (their spend comes by itself),
// and enter by hand only what no connected account reports (TikTok, other platforms).
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import Swal from "sweetalert2";
import { Megaphone, Search, X, Pencil, Trash2, CalendarDays, DollarSign, Save, RotateCcw, Info } from "lucide-react";
import CampaignLinks from "@/components/marketing/CampaignLinks";
import ProductPicker, { Thumb } from "@/components/marketing/ProductPicker";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { fetcher } from "@/utils/authHeader";
import { apiClient } from "@/lib/apiClient";
import { query, fmtDateTime } from "@/lib/inventory";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import MarketerResults from "@/components/marketing/MarketerResults";
import { PageHeader, Card, DateRangePicker, initialRange, LoadingBlock, EmptyState, Pill, btn, input, label, th, td } from "@/components/inventory/InventoryUI";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

const PERIODS = [
    { id: "DAILY", label: "Daily", hint: "One day" },
    { id: "WEEKLY", label: "Weekly", hint: "7 days from the start date" },
    { id: "MONTHLY", label: "Monthly", hint: "The whole month" },
];
const PLATFORMS = ["Facebook", "Instagram", "TikTok", "Google", "YouTube", "Other"];
// platforms a connected ad account already reports: no manual entry for them
const COVERED_BY = { Facebook: "META", Instagram: "META", Google: "GOOGLE", YouTube: "GOOGLE" };
const PERIOD_PILL = {
    DAILY: "bg-sky-50 text-sky-700 border-sky-200",
    WEEKLY: "bg-violet-50 text-violet-700 border-violet-200",
    MONTHLY: "bg-amber-50 text-amber-700 border-amber-200",
};

// Bangladesh calendar days
const bdDay = (offsetDays = 0) => new Date(Date.now() + 6 * 3600 * 1000 + offsetDays * 86400000).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
const fmtDay = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const usd = (n) => `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tk = (n) => `৳${Math.round(Number(n || 0)).toLocaleString("en-US")}`;

const emptyForm = (rate) => ({ id: null, period: "DAILY", date: bdDay(-1), productId: "", platform: "TikTok", usdAmount: "", usdRate: rate ? String(rate) : "", note: "" });

function rangeOf(period, date) {
    if (!date) return null;
    if (period === "WEEKLY") return { start: date, end: addDays(date, 6) };
    if (period === "MONTHLY") {
        const [y, m] = date.split("-").map(Number);
        return { start: `${date.slice(0, 7)}-01`, end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
    }
    return { start: date, end: date };
}

export default function AdSpendPage() {
    const { hasPermission } = usePermission();
    const canEnter = hasPermission(["marketing.ad_spend_create", "marketing.ad_spend_manage"]);
    const canManage = hasPermission("marketing.ad_spend_manage");

    // one filter bar on top drives the charts, the results and the entry list
    const [range, setRange] = useState(initialRange("yesterday"));
    const [filterProduct, setFilterProduct] = useState("");
    const [search, setSearch] = useState("");
    const listKey = `${API_URL}/api/marketing/ad-spend${query({ start: range.start, end: range.end, productId: filterProduct })}`;
    const { data, isLoading, mutate } = useSWR(listKey, fetcher, { revalidateOnFocus: false, keepPreviousData: true });
    const { data: productData } = useSWR(`${API_URL}/api/marketing/products`, fetcher, { revalidateOnFocus: false });
    const products = productData?.data || [];
    const meta = data?.meta || {};
    const { data: ovData } = useSWR(`${API_URL}/api/marketing/spend-overview${query({ start: range.start, end: range.end })}`, fetcher, { revalidateOnFocus: false, keepPreviousData: true });
    const connectedSet = new Set((ovData?.data?.status || []).filter((s) => s.connected).map((s) => s.platform));
    const manualPlatforms = PLATFORMS.filter((p) => !connectedSet.has(COVERED_BY[p]));

    const [form, setForm] = useState(() => emptyForm());
    const [saving, setSaving] = useState(false);
    const rateSet = useRef(false);
    useEffect(() => {
        if (!rateSet.current && meta.lastRate) {
            rateSet.current = true;
            setForm((f) => (f.usdRate ? f : { ...f, usdRate: String(meta.lastRate) }));
        }
    }, [meta.lastRate]);

    const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
    const period = PERIODS.find((p) => p.id === form.period);
    const span = rangeOf(form.period, form.date);
    const bdt = (Number(form.usdAmount) || 0) * (Number(form.usdRate) || 0);
    const today = meta.today || bdDay();

    const rows = useMemo(() => {
        const t = search.trim().toLowerCase();
        const all = data?.data || [];
        return t ? all.filter((e) => `${e.productName} ${e.entryNo} ${e.createdBy} ${e.platform}`.toLowerCase().includes(t)) : all;
    }, [data, search]);
    const pg = usePagination(rows);

    const save = async (e) => {
        e.preventDefault();
        if (!form.productId) return toast.error("Choose a product");
        if (!(Number(form.usdAmount) > 0)) return toast.error("Enter the dollars spent");
        if (!(Number(form.usdRate) > 0)) return toast.error("Enter the dollar rate");
        setSaving(true);
        try {
            const body = JSON.stringify({ ...form, productId: Number(form.productId), usdAmount: Number(form.usdAmount), usdRate: Number(form.usdRate) });
            if (form.id) await apiClient(`/api/marketing/ad-spend/${form.id}`, { method: "PUT", body });
            else await apiClient("/api/marketing/ad-spend", { method: "POST", body });
            toast.success(form.id ? "Entry updated" : "Ad spend saved");
            setForm((f) => ({ ...emptyForm(f.usdRate), period: f.period, platform: f.platform, date: f.date }));
            mutate();
        } catch (err) {
            toast.error(err.message || "Could not save", { duration: 6000 });
        } finally {
            setSaving(false);
        }
    };

    const edit = (en) => {
        setForm({
            id: en.id,
            period: en.period,
            date: en.period === "MONTHLY" ? en.startDate : en.startDate,
            productId: String(en.productId),
            platform: en.platform,
            usdAmount: String(en.usdAmount),
            usdRate: String(en.usdRate),
            note: en.note || "",
        });
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const remove = async (en) => {
        const ok = await Swal.fire({
            title: `Delete ${en.entryNo}?`,
            text: `${usd(en.usdAmount)} for ${en.productName} will be removed from the P&L.`,
            icon: "warning",
            showCancelButton: true,
            confirmButtonText: "Delete",
            confirmButtonColor: "#e11d48",
        });
        if (!ok.isConfirmed) return;
        try {
            await apiClient(`/api/marketing/ad-spend/${en.id}`, { method: "DELETE" });
            toast.success("Entry deleted");
            if (form.id === en.id) setForm(emptyForm(form.usdRate));
            mutate();
        } catch (err) {
            toast.error(err.message || "Could not delete");
        }
    };

    return (
        <ProtectedRoute requiredPermission={["marketing.ad_spend_create", "marketing.ad_spend_manage", "marketing.pnl_view"]}>
            <div className="pb-12 text-gray-800">
                <PageHeader icon={Megaphone} title="Ad Spend" subtitle="Link each product to its Meta / Google campaigns: their daily spend comes by itself. Enter by hand only other platforms." />

                <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-6 grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-4 items-start">
                    <div>
                        <span className={label}>Period</span>
                        <DateRangePicker value={range} onChange={setRange} />
                    </div>
                    <div>
                        <label className={label}>Product</label>
                        <select value={filterProduct} onChange={(e) => setFilterProduct(e.target.value)} className={`${input} cursor-pointer`}>
                            <option value="">All products</option>
                            {products.map((p) => <option key={p.id} value={p.id}>{p.productName}</option>)}
                        </select>
                    </div>
                    <p className="text-[11px] text-gray-400 md:max-w-[220px] md:self-center">Charts, results and the entry list all follow this period and product.</p>
                </div>

                <CampaignLinks range={range} products={products} canEnter={canEnter} canManage={canManage} onChanged={() => mutate()} />

                <MarketerResults range={range} productId={filterProduct} />

                <div className="grid grid-cols-1 xl:grid-cols-5 gap-6 items-start">
                    {canEnter && (
                        <Card className="xl:col-span-2 xl:sticky xl:top-4" title={form.id ? "Edit manual entry" : "Manual entry"} subtitle={`Only for platforms no connected account reports (${manualPlatforms.filter((p) => p !== "Other").join(", ") || "none"}, Other) · ${period?.hint}`}
                            actions={form.id && (
                                <button type="button" onClick={() => setForm(emptyForm(form.usdRate))} className={btn.ghost}>
                                    <RotateCcw size={13} /> Cancel edit
                                </button>
                            )}
                        >
                            <form onSubmit={save} className="p-5 space-y-4">
                                <div>
                                    <span className={label}>Period</span>
                                    <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-gray-100">
                                        {PERIODS.map((p) => (
                                            <button
                                                type="button"
                                                key={p.id}
                                                onClick={() => set("period", p.id)}
                                                className={`py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${form.period === p.id ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"}`}
                                            >
                                                {p.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div>
                                    <label className={label}>{form.period === "MONTHLY" ? "Month" : form.period === "WEEKLY" ? "Week starts on" : "Date"}</label>
                                    {form.period === "MONTHLY" ? (
                                        <input type="month" value={form.date.slice(0, 7)} max={today.slice(0, 7)} onChange={(e) => set("date", `${e.target.value}-01`)} className={input} />
                                    ) : (
                                        <input type="date" value={form.date} max={today} onChange={(e) => set("date", e.target.value)} className={input} />
                                    )}
                                    {span && (
                                        <p className="flex items-center gap-1 text-[11px] text-gray-500 mt-1">
                                            <CalendarDays size={12} />
                                            {span.start === span.end ? fmtDay(span.start) : `${fmtDay(span.start)} → ${fmtDay(span.end)}`}
                                            {span.start !== span.end && " · spread evenly over these days"}
                                        </p>
                                    )}
                                </div>

                                <div>
                                    <span className={label}>Product</span>
                                    <ProductPicker products={products} value={form.productId} onChange={(v) => set("productId", v)} />
                                </div>

                                <div>
                                    <label className={label}>Platform</label>
                                    <select value={form.platform} onChange={(e) => set("platform", e.target.value)} className={`${input} cursor-pointer`}>
                                        {(manualPlatforms.includes(form.platform) ? manualPlatforms : [form.platform, ...manualPlatforms]).map((p) => <option key={p} value={p}>{p}</option>)}
                                    </select>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className={label}>Dollars spent (USD)</label>
                                        <div className="relative">
                                            <DollarSign size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                            <input type="number" min="0" step="0.01" value={form.usdAmount} onChange={(e) => set("usdAmount", e.target.value)} className={`${input} pl-8 tabular-nums`} placeholder="0.00" />
                                        </div>
                                    </div>
                                    <div>
                                        <label className={label}>Dollar rate (৳ per $1)</label>
                                        <input type="number" min="0" step="0.01" value={form.usdRate} onChange={(e) => set("usdRate", e.target.value)} className={`${input} tabular-nums`} placeholder="130" />
                                    </div>
                                </div>

                                <div className="rounded-lg bg-gray-50 border border-gray-100 px-4 py-3 flex items-center justify-between">
                                    <span className="text-xs text-gray-500">In taka</span>
                                    <span className="text-lg font-bold tabular-nums text-gray-900">{tk(bdt)}</span>
                                </div>

                                <div>
                                    <label className={label}>Note (optional)</label>
                                    <input value={form.note} onChange={(e) => set("note", e.target.value)} maxLength={300} className={input} placeholder="Campaign name, ad set…" />
                                </div>

                                <button type="submit" disabled={saving} className={`${btn.primary} w-full justify-center py-2.5 text-sm`}>
                                    <Save size={15} /> {saving ? "Saving…" : form.id ? "Update entry" : "Save ad spend"}
                                </button>
                                <p className="flex items-start gap-1.5 text-[11px] text-gray-400">
                                    <Info size={12} className="mt-px shrink-0" />
                                    One entry per product, platform and day. Manual entries go to the Ads P&L and the accounting expense the same way as linked campaigns.
                                </p>
                            </form>
                        </Card>
                    )}

                    <Card
                        className={canEnter ? "xl:col-span-3" : "xl:col-span-5"}
                        title={meta.seesAll ? "Manual entries" : "My manual entries"}
                        subtitle={data?.totals ? `${data.totals.entries} entr${data.totals.entries === 1 ? "y" : "ies"} · ${usd(data.totals.usd)} · ${tk(data.totals.bdt)}` : ""}
                    >
                        <div className="p-4 border-b border-gray-100">
                            <div className="relative">
                                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                                <input value={search} onChange={(e) => setSearch(e.target.value)} className={`${input} pl-9! pr-8!`} placeholder="Search product, entry no, person" />
                                {search && (
                                    <button type="button" onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer" aria-label="Clear">
                                        <X size={14} />
                                    </button>
                                )}
                            </div>
                        </div>
                        {isLoading && !data ? (
                            <LoadingBlock />
                        ) : rows.length === 0 ? (
                            <EmptyState icon={Megaphone} title="No ad spend in this period" text="Entries you save show here." />
                        ) : (
                            <>
                                <Pagination placement="top" currentPage={pg.currentPage} totalPages={pg.totalPages} onPageChange={pg.setCurrentPage} totalRecords={pg.totalRecords} indexOfFirstRecord={pg.indexOfFirstRecord} indexOfLastRecord={pg.indexOfLastRecord} pageSize={pg.pageSize} onPageSizeChange={pg.setPageSize} label="entries" className="border-b border-gray-100" />
                                <div className="overflow-x-auto">
                                    <table className="w-full">
                                        <thead className="bg-gray-50 border-b border-gray-100">
                                            <tr>
                                                <th className={th}>Date</th>
                                                <th className={th}>Product</th>
                                                <th className={`${th} text-right`}>Spent</th>
                                                <th className={th}>By</th>
                                                <th className={`${th} text-right`}></th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100">
                                            {pg.currentRecords.map((en) => (
                                                <tr key={en.id} className={`hover:bg-gray-50/70 ${form.id === en.id ? "bg-secound/5" : ""}`}>
                                                    <td className={`${td} whitespace-nowrap`}>
                                                        <p className="font-semibold text-gray-900">{en.startDate === en.endDate ? fmtDay(en.startDate) : `${fmtDay(en.startDate)} →`}</p>
                                                        {en.startDate !== en.endDate && <p className="text-xs text-gray-500">{fmtDay(en.endDate)}</p>}
                                                        <Pill className={`${PERIOD_PILL[en.period]} mt-1 text-[10px]`}>{en.period.toLowerCase()}</Pill>
                                                    </td>
                                                    <td className={td}>
                                                        <div className="flex items-center gap-2.5">
                                                            <Thumb src={en.productImage} />
                                                            <div className="min-w-0">
                                                                <p className="font-medium text-gray-900 truncate max-w-[240px]">{en.productName}</p>
                                                                <p className="text-[11px] text-gray-400">{en.entryNo} · {en.platform}{en.note ? ` · ${en.note}` : ""}</p>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
                                                        <p className="font-bold text-gray-900">{usd(en.usdAmount)}</p>
                                                        <p className="text-[11px] text-gray-500">{tk(en.bdtAmount)} @ {en.usdRate}</p>
                                                    </td>
                                                    <td className={`${td} text-xs whitespace-nowrap`}>
                                                        <p>{en.createdBy}</p>
                                                        <p className="text-gray-400">{fmtDateTime(en.createdAt)}</p>
                                                    </td>
                                                    <td className={`${td} text-right whitespace-nowrap`}>
                                                        {(en.mine || canManage) && (
                                                            <div className="inline-flex gap-1">
                                                                <button type="button" onClick={() => edit(en)} className="p-1.5 rounded text-gray-500 hover:text-secound hover:bg-gray-100 cursor-pointer" title="Edit"><Pencil size={14} /></button>
                                                                <button type="button" onClick={() => remove(en)} className="p-1.5 rounded text-gray-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer" title="Delete"><Trash2 size={14} /></button>
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                <Pagination currentPage={pg.currentPage} totalPages={pg.totalPages} onPageChange={pg.setCurrentPage} totalRecords={pg.totalRecords} indexOfFirstRecord={pg.indexOfFirstRecord} indexOfLastRecord={pg.indexOfLastRecord} pageSize={pg.pageSize} onPageSizeChange={pg.setPageSize} hideSize label="entries" className="border-t border-gray-100 px-4 py-3" />
                            </>
                        )}
                    </Card>
                </div>
            </div>
        </ProtectedRoute>
    );
}
