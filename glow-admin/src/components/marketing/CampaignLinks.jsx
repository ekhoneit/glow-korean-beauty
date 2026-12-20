"use client";

// Product ↔ campaign links. The dollars come from Meta / Google by themselves, day by day:
// a marketer only says which campaigns run for which product.
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import Swal from "sweetalert2";
import { Link2, Unlink, RefreshCw, Search, CalendarDays, Pencil, AlertTriangle, CheckCircle2, XCircle, Loader2, Save, DollarSign } from "lucide-react";
import { fetcher } from "@/utils/authHeader";
import { apiClient } from "@/lib/apiClient";
import { query, rangeLabel } from "@/lib/inventory";
import { confirmAction } from "@/lib/confirm";
import { Card, LoadingBlock, EmptyState, Pill, btn, input, label, th, td } from "@/components/inventory/InventoryUI";
import ProductPicker, { Thumb } from "./ProductPicker";
import Pagination from "@/components/shared/pagination";

const PAGE_SIZE = 5;
// the server sends one page of each list: { page, pages, total, pageSize }; rows per page can be changed (5, 10, 20… or any number)
function Pager({ meta, onPage, onSize, label: what }) {
    if (!meta || meta.total <= 5) return null;
    const first = (meta.page - 1) * meta.pageSize;
    return (
        <Pagination currentPage={meta.page} totalPages={meta.pages} onPageChange={onPage} totalRecords={meta.total}
            indexOfFirstRecord={meta.total ? first + 1 : 0} indexOfLastRecord={Math.min(first + meta.pageSize, meta.total)} pageSize={meta.pageSize}
            onPageSizeChange={(n) => { onSize(n); onPage(1); }} label={what} className="border-t border-gray-100 px-4 py-3" />
    );
}

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const usd = (n) => `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tk = (n) => `৳${Math.round(Number(n || 0)).toLocaleString("en-US")}`;
const fmtDay = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const fmtTime = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }) : "never");
const PLATFORM_PILL = { META: "bg-blue-50 text-blue-700 border-blue-200", GOOGLE: "bg-amber-50 text-amber-700 border-amber-200" };
const STATUS_PILL = { active: "bg-emerald-50 text-emerald-700 border-emerald-200", paused: "bg-gray-100 text-gray-600 border-gray-200", ended: "bg-gray-100 text-gray-500 border-gray-200" };

export default function CampaignLinks({ range, products, canEnter, canManage, onChanged }) {
    const [linksPage, setLinksPage] = useState(1);
    const [unlinkedPage, setUnlinkedPage] = useState(1);
    const [productsPage, setProductsPage] = useState(1);
    const [linksSize, setLinksSize] = useState(PAGE_SIZE);
    const [unlinkedSize, setUnlinkedSize] = useState(PAGE_SIZE);
    const [productsSize, setProductsSize] = useState(PAGE_SIZE);
    useEffect(() => {
        setLinksPage(1);
        setUnlinkedPage(1);
        setProductsPage(1);
    }, [range.start, range.end]);
    const key = `${API_URL}/api/marketing/spend-overview${query({ start: range.start, end: range.end, linksPage, linksSize, unlinkedPage, unlinkedSize, productsPage, productsSize })}`;
    const { data, isLoading, mutate } = useSWR(key, fetcher, { revalidateOnFocus: false, keepPreviousData: true });
    const ov = data?.data;
    const hasManual = (ov?.totals?.manualUsd || 0) > 0;
    const status = ov?.status || [];
    const connected = status.filter((s) => s.connected);

    const [syncing, setSyncing] = useState(false);
    const refresh = async () => {
        setSyncing(true);
        try {
            const r = await apiClient("/api/marketing/sync", { method: "POST", body: JSON.stringify({ start: range.start, end: range.end }) });
            toast.success(r?.message || "Updated");
            await mutate();
            onChanged?.();
        } catch (e) {
            toast.error(e.message || "Could not read from the ad accounts", { duration: 7000 });
        } finally {
            setSyncing(false);
        }
    };

    const changeRate = async () => {
        const res = await Swal.fire({
            title: "Dollar rate",
            html: `<p style="font-size:13px;color:#64748b;margin-bottom:10px">Taka for 1 US dollar, used to turn the ad account's dollars into taka.</p>
                <input id="sw-rate" type="number" min="1" step="0.01" class="swal2-input" style="width:80%" value="${ov?.rate ?? ""}" placeholder="130">
                <label style="display:block;font-size:12px;color:#475569;margin-top:10px">Use it from (leave empty = new days only)</label>
                <input id="sw-from" type="date" class="swal2-input" style="width:80%">`,
            showCancelButton: true,
            confirmButtonText: "Save rate",
            confirmButtonColor: "#b88348",
            preConfirm: () => {
                const rate = Number(document.getElementById("sw-rate").value);
                if (!(rate > 0)) return Swal.showValidationMessage("Enter the rate");
                return { rate, from: document.getElementById("sw-from").value || null };
            },
        });
        if (!res.isConfirmed) return;
        try {
            const r = await apiClient("/api/marketing/ad-rate", { method: "PUT", body: JSON.stringify(res.value) });
            toast.success(r?.message || "Rate saved");
            mutate();
            onChanged?.();
        } catch (e) {
            toast.error(e.message || "Could not save the rate");
        }
    };

    const editDates = async (l) => {
        const res = await Swal.fire({
            title: "Campaign dates for this product",
            html: `<p style="font-size:13px;color:#64748b;margin-bottom:10px">${l.campaignName}<br>Empty = every day the campaign spends.</p>
                <label style="display:block;font-size:12px;color:#475569">From</label><input id="sw-f" type="date" class="swal2-input" style="width:80%" value="${l.fromDate || ""}">
                <label style="display:block;font-size:12px;color:#475569;margin-top:8px">To</label><input id="sw-t" type="date" class="swal2-input" style="width:80%" value="${l.toDate || ""}">`,
            showCancelButton: true,
            confirmButtonText: "Save dates",
            confirmButtonColor: "#b88348",
            preConfirm: () => {
                const fromDate = document.getElementById("sw-f").value || null;
                const toDate = document.getElementById("sw-t").value || null;
                if (fromDate && toDate && fromDate > toDate) return Swal.showValidationMessage("From is after To");
                return { fromDate, toDate };
            },
        });
        if (!res.isConfirmed) return;
        try {
            await apiClient(`/api/marketing/links/${l.id}`, { method: "PATCH", body: JSON.stringify(res.value) });
            toast.success("Dates saved");
            mutate();
            onChanged?.();
        } catch (e) {
            toast.error(e.message || "Could not save");
        }
    };

    // tick several links and unlink them together
    const [sel, setSel] = useState([]);
    const pageLinks = (ov?.links || []).filter((l) => l.mine || canManage);
    const allOnPage = pageLinks.length > 0 && pageLinks.every((l) => sel.includes(l.id));
    const toggleSel = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    const togglePage = () => setSel((s) => (allOnPage ? s.filter((id) => !pageLinks.some((l) => l.id === id)) : [...new Set([...s, ...pageLinks.map((l) => l.id)])]));
    const unlinkSelected = async () => {
        const ok = await confirmAction({
            title: `Unlink ${sel.length} campaign${sel.length === 1 ? "" : "s"}?`,
            text: "Their spend leaves these products' ad cost, the Ads P&L and the accounting expense.",
            confirmText: "Unlink",
        });
        if (!ok) return;
        try {
            const r = await apiClient("/api/marketing/links/unlink", { method: "POST", body: JSON.stringify({ ids: sel }) });
            toast.success(r?.message || "Unlinked");
            setSel([]);
            mutate();
            onChanged?.();
        } catch (e) {
            toast.error(e.message || "Could not unlink");
        }
    };

    const unlink = async (l) => {
        const ok = await confirmAction({
            title: "Unlink this campaign?",
            text: `${l.campaignName} will no longer count as ad cost for ${l.productName}. Its spend leaves the Ads P&L and the accounting expense.`,
            confirmText: "Unlink",
        });
        if (!ok) return;
        try {
            await apiClient(`/api/marketing/links/${l.id}`, { method: "DELETE" });
            toast.success("Campaign unlinked");
            mutate();
            onChanged?.();
        } catch (e) {
            toast.error(e.message || "Could not unlink");
        }
    };

    return (
        <div className="space-y-6 mb-6">
            {/* connections */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 flex flex-wrap items-center gap-3">
                {status.length === 0 && isLoading && <span className="text-xs text-gray-400">Checking ad accounts…</span>}
                {status.map((s) => (
                    <div key={s.platform} className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${s.connected ? (s.lastError ? "border-amber-200 bg-amber-50/60" : "border-emerald-200 bg-emerald-50/50") : "border-gray-200 bg-gray-50"}`}>
                        {s.connected ? (s.lastError ? <AlertTriangle size={15} className="text-amber-500 mt-px" /> : <CheckCircle2 size={15} className="text-emerald-600 mt-px" />) : <XCircle size={15} className="text-gray-400 mt-px" />}
                        <div>
                            <p className="font-semibold text-gray-800">{s.label} {s.currency ? <span className="text-gray-400 font-normal">· {s.currency}</span> : null}</p>
                            <p className="text-gray-500">{s.connected ? `Last read ${fmtTime(s.syncedAt)}` : "Not connected"}</p>
                            {s.lastError && <p className="text-amber-700 max-w-[320px]">{s.lastError}</p>}
                        </div>
                    </div>
                ))}
                <div className="ml-auto flex items-center gap-2">
                    <span className="text-xs text-gray-500">$1 = <b className="text-gray-900 tabular-nums">৳{ov?.rate ?? "…"}</b></span>
                    {canManage && <button type="button" onClick={changeRate} className={btn.ghost}><DollarSign size={13} /> Change rate</button>}
                    <button type="button" onClick={refresh} disabled={syncing || !connected.length} className={btn.outline}>
                        {syncing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Refresh from ad accounts
                    </button>
                </div>
            </div>
            {(ov?.syncErrors || []).length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900 flex gap-2">
                    <AlertTriangle size={17} className="shrink-0 mt-0.5 text-amber-500" />
                    <p>Could not read new numbers: {ov.syncErrors.map((e) => e.message).join(" · ")}. The numbers saved before are shown.</p>
                </div>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-5 gap-6 items-start">
                {canEnter && <LinkForm products={products} connected={connected} onSaved={() => { mutate(); onChanged?.(); }} />}

                {/* spend per product — the Manual column only while old manual entries exist */}
                <Card className={canEnter ? "xl:col-span-3" : "xl:col-span-5"} title="Ad cost per product" subtitle={`${rangeLabel(range)} · from linked campaigns${hasManual ? " and old manual entries" : ""}`}>
                    {isLoading && !ov ? <LoadingBlock /> : !(ov?.products || []).length ? (
                        <EmptyState icon={Link2} title="No ad cost in this period" text="Link a product's campaigns: what they spend each day shows here and goes to the Ads P&L and accounting." />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full">
                                <thead className="bg-gray-50 border-b border-gray-100">
                                    <tr>
                                        <th className={th}>Product</th>
                                        <th className={`${th} text-right`}>From campaigns</th>
                                        {hasManual && <th className={`${th} text-right`}>Manual</th>}
                                        <th className={`${th} text-right`}>Total</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {ov.products.map((p) => (
                                        <tr key={p.productId} className="hover:bg-gray-50/70">
                                            <td className={td}><div className="flex items-center gap-2.5"><Thumb src={p.image} /><span className="font-medium text-gray-900 truncate max-w-[260px]">{p.name}</span></div></td>
                                            <td className={`${td} text-right tabular-nums`}>{usd(p.auto)}</td>
                                            {hasManual && <td className={`${td} text-right tabular-nums`}>{p.manual ? usd(p.manual) : "—"}</td>}
                                            <td className={`${td} text-right tabular-nums`}><p className="font-bold text-gray-900">{usd(p.usd)}</p><p className="text-[11px] text-gray-500">{tk(p.bdt)}</p></td>
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr className="bg-gray-50 border-t-2 border-gray-200 font-bold text-gray-900">
                                        <td className={td}>Total</td>
                                        <td className={`${td} text-right tabular-nums`}>{usd(ov.totals.linkedUsd)}</td>
                                        {hasManual && <td className={`${td} text-right tabular-nums`}>{usd(ov.totals.usd - ov.totals.linkedUsd)}</td>}
                                        <td className={`${td} text-right tabular-nums`}><p>{usd(ov.totals.usd)}</p><p className="text-[11px] text-gray-500 font-normal">{tk(ov.totals.bdt)}</p></td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    )}
                    <Pager meta={ov?.pages?.products} onPage={setProductsPage} onSize={setProductsSize} label="products" />
                    {(ov?.accounts || []).map((a) => (
                        <p key={a.platform} className="px-5 py-2.5 border-t border-gray-100 text-[11px] text-gray-500">
                            Whole {a.label} account spent <b className="text-gray-800">{usd(a.usd)}</b> in this period; <b className="text-gray-800">{usd(ov.totals.linkedUsd)}</b> of all accounts is linked to products. Only linked spend is counted.
                        </p>
                    ))}
                </Card>
            </div>

            {ov?.seesAll && (
                <Card title={`Campaigns not linked to any product (${ov.pages?.unlinked?.total || 0})`} subtitle="They spent money in this period but are not counted in the Ads P&L or accounting until you link them">
                    {!(ov.unlinked || []).length ? (
                        <EmptyState icon={CheckCircle2} title="Every campaign is linked" text={`All campaigns that spent in ${rangeLabel(range)} are linked to a product.`} />
                    ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100 sticky top-0">
                                <tr><th className={th}>Campaign</th><th className={th}>Platform</th><th className={`${th} text-right`}>Days</th><th className={`${th} text-right`}>Spent</th></tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {ov.unlinked.map((u) => (
                                    <tr key={`${u.platform}-${u.campaignId}`}>
                                        <td className={td}><p className="text-gray-900">{u.campaignName || u.campaignId}</p><p className="text-[11px] text-gray-400">{u.campaignId}</p></td>
                                        <td className={td}><Pill className={PLATFORM_PILL[u.platform]}>{u.platform === "META" ? "Meta" : "Google"}</Pill></td>
                                        <td className={`${td} text-right tabular-nums`}>{u.days}</td>
                                        <td className={`${td} text-right tabular-nums`}><p className="font-semibold text-gray-900">{usd(u.usd)}</p><p className="text-[11px] text-gray-500">{tk(u.bdt)}</p></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    )}
                    <Pager meta={ov.pages?.unlinked} onPage={setUnlinkedPage} onSize={setUnlinkedSize} label="campaigns" />
                </Card>
            )}

            <Card title={`${ov?.seesAll ? "Linked campaigns" : "My linked campaigns"}${ov?.pages?.links?.total ? ` (${ov.pages.links.total})` : ""}`} subtitle={`Spend shown for ${rangeLabel(range)}`}
                actions={sel.length > 0 && (
                    <div className="flex items-center gap-2">
                        <button type="button" onClick={() => setSel([])} className={btn.ghost}>Clear ({sel.length})</button>
                        <button type="button" onClick={unlinkSelected} className={btn.danger}><Unlink size={13} /> Unlink selected ({sel.length})</button>
                    </div>
                )}>
                {isLoading && !ov ? <LoadingBlock /> : !(ov?.links || []).length ? (
                    <EmptyState icon={Link2} title="No campaign linked yet" text="Choose a product and its campaigns above." />
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className={`${th} w-10`}>
                                        {pageLinks.length > 0 && <input type="checkbox" checked={allOnPage} onChange={togglePage} className="accent-secound cursor-pointer" title="Select all on this page" />}
                                    </th>
                                    <th className={th}>Product</th>
                                    <th className={th}>Campaign</th>
                                    <th className={th}>Counts on</th>
                                    <th className={`${th} text-right`}>Spent in period</th>
                                    <th className={th}>By</th>
                                    <th className={th}></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {ov.links.map((l) => (
                                    <tr key={l.id} className={`hover:bg-gray-50/70 ${sel.includes(l.id) ? "bg-amber-50/60" : ""}`}>
                                        <td className={`${td} w-10`}>
                                            {(l.mine || canManage) && <input type="checkbox" checked={sel.includes(l.id)} onChange={() => toggleSel(l.id)} className="accent-secound cursor-pointer" />}
                                        </td>
                                        <td className={td}><div className="flex items-center gap-2.5"><Thumb src={l.productImage} /><span className="font-medium text-gray-900 truncate max-w-[220px]">{l.productName}</span></div></td>
                                        <td className={td}>
                                            <div className="flex items-center gap-2"><Pill className={PLATFORM_PILL[l.platform]}>{l.platform === "META" ? "Meta" : "Google"}</Pill><span className="text-gray-900 truncate max-w-[260px]" title={l.campaignName}>{l.campaignName}</span></div>
                                            {l.sharedWith > 1 && <p className="text-[11px] text-amber-700 mt-0.5">Shared by {l.sharedWith} products: split equally</p>}
                                        </td>
                                        <td className={`${td} text-xs whitespace-nowrap`}>
                                            {l.fromDate || l.toDate ? <span className="inline-flex items-center gap-1"><CalendarDays size={12} />{l.fromDate ? fmtDay(l.fromDate) : "start"} → {l.toDate ? fmtDay(l.toDate) : "now"}</span> : <span className="text-gray-400">Every day it spends</span>}
                                        </td>
                                        <td className={`${td} text-right tabular-nums whitespace-nowrap`}><p className="font-bold text-gray-900">{usd(l.spentUsd)}</p><p className="text-[11px] text-gray-500">{tk(l.spentBdt)} · {l.daysWithSpend} day{l.daysWithSpend === 1 ? "" : "s"}</p></td>
                                        <td className={`${td} text-xs whitespace-nowrap`}>{l.createdBy}</td>
                                        <td className={`${td} text-right whitespace-nowrap`}>
                                            {(l.mine || canManage) && (
                                                <div className="inline-flex gap-1">
                                                    <button type="button" onClick={() => editDates(l)} className="p-1.5 rounded text-gray-500 hover:text-secound hover:bg-gray-100 cursor-pointer" title="Change dates"><Pencil size={14} /></button>
                                                    <button type="button" onClick={() => unlink(l)} className="p-1.5 rounded text-gray-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer" title="Unlink"><Unlink size={14} /></button>
                                                </div>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        <Pager meta={ov.pages?.links} onPage={setLinksPage} onSize={setLinksSize} label="links" />
                    </div>
                )}
            </Card>
        </div>
    );
}

function LinkForm({ products, connected, onSaved }) {
    const [productId, setProductId] = useState("");
    const [platform, setPlatform] = useState("");
    const plat = platform || connected[0]?.platform || "";
    const [picked, setPicked] = useState({});
    const [q, setQ] = useState("");
    const [fromDate, setFromDate] = useState("");
    const [toDate, setToDate] = useState("");
    const [saving, setSaving] = useState(false);
    const { data, isLoading, error } = useSWR(plat ? `${API_URL}/api/marketing/campaigns?platform=${plat}` : null, fetcher, { revalidateOnFocus: false });
    const campaigns = data?.data || [];
    const list = useMemo(() => {
        const t = q.trim().toLowerCase();
        return t ? campaigns.filter((c) => `${c.name} ${c.id}`.toLowerCase().includes(t)) : campaigns;
    }, [campaigns, q]);
    const chosen = Object.values(picked);

    const save = async (e) => {
        e.preventDefault();
        if (!productId) return toast.error("Choose a product");
        if (!chosen.length) return toast.error("Choose at least one campaign");
        if (fromDate && toDate && fromDate > toDate) return toast.error("From date is after the To date");
        setSaving(true);
        try {
            const r = await apiClient("/api/marketing/links", {
                method: "POST",
                body: JSON.stringify({ productId: Number(productId), platform: plat, campaigns: chosen, fromDate: fromDate || null, toDate: toDate || null }),
            });
            toast.success(r?.message || "Linked");
            setPicked({});
            onSaved();
        } catch (err) {
            toast.error(err.message || "Could not link", { duration: 6000 });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card className="xl:col-span-2" title="Link campaigns to a product" subtitle="Their daily spend comes from the ad account by itself">
            {!connected.length ? (
                <p className="p-5 text-sm text-gray-500">No ad account is connected. Connect Meta in Ads Manager (or Google in Analytics) first.</p>
            ) : (
                <form onSubmit={save} className="p-5 space-y-4">
                    <div>
                        <span className={label}>Product</span>
                        <ProductPicker products={products} value={productId} onChange={setProductId} />
                    </div>
                    {connected.length > 1 && (
                        <div>
                            <span className={label}>Platform</span>
                            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-gray-100">
                                {connected.map((s) => (
                                    <button type="button" key={s.platform} onClick={() => { setPlatform(s.platform); setPicked({}); }} className={`py-1.5 rounded-md text-xs font-semibold cursor-pointer ${plat === s.platform ? "bg-white text-gray-900 shadow-sm" : "text-gray-500"}`}>
                                        {s.platform === "META" ? "Meta" : "Google"}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                    <div>
                        <span className={label}>Campaigns running for it {chosen.length > 0 && <span className="text-secound">· {chosen.length} chosen</span>}</span>
                        <div className="border border-gray-200 rounded-lg overflow-hidden">
                            <div className="p-2 border-b border-gray-100 relative">
                                <Search size={14} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search campaign" className={`${input} pl-9! py-1.5`} />
                            </div>
                            <div className="max-h-64 overflow-y-auto divide-y divide-gray-50">
                                {isLoading ? <p className="p-4 text-xs text-gray-400 text-center">Loading campaigns…</p>
                                    : error ? <p className="p-4 text-xs text-rose-600 text-center">{error.message || "Could not load campaigns"}</p>
                                        : list.length === 0 ? <p className="p-4 text-xs text-gray-400 text-center">No campaign found</p>
                                            : list.map((c) => (
                                                <label key={c.id} className="flex items-start gap-2.5 px-3 py-2 text-sm hover:bg-gray-50 cursor-pointer">
                                                    <input type="checkbox" className="mt-1 accent-secound" checked={Boolean(picked[c.id])}
                                                        onChange={(e) => setPicked((p) => { const n = { ...p }; if (e.target.checked) n[c.id] = { id: c.id, name: c.name }; else delete n[c.id]; return n; })} />
                                                    <span className="flex-1 min-w-0">
                                                        <span className="block text-gray-900 break-words">{c.name}</span>
                                                        <span className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-gray-400">
                                                            {c.status && c.status !== "unknown" && <Pill className={STATUS_PILL[c.status] || STATUS_PILL.paused}>{c.status}</Pill>}
                                                            {c.start && <span>from {fmtDay(c.start)}</span>}
                                                            {c.spent180 !== undefined && <span>{usd(c.spent180)} in 180 days</span>}
                                                            {c.linkedTo?.length > 0 && <span className="text-amber-700">linked: {c.linkedTo.join(", ")}</span>}
                                                        </span>
                                                    </span>
                                                </label>
                                            ))}
                            </div>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={label}>From (optional)</label>
                            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={input} />
                        </div>
                        <div>
                            <label className={label}>To (optional)</label>
                            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={input} />
                        </div>
                    </div>
                    <p className="text-[11px] text-gray-400">Leave the dates empty to count every day the campaign spends. A campaign linked to more than one product is split equally between them.</p>
                    <button type="submit" disabled={saving} className={`${btn.primary} w-full justify-center py-2.5 text-sm`}>
                        {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} {saving ? "Saving…" : "Save link"}
                    </button>
                </form>
            )}
        </Card>
    );
}
