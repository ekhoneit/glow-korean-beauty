"use client";
// ROI dashboard: live profit against ad spend, by origin, product and month
import { useMemo, useState } from "react";
import { LayoutDashboard, Package, Wallet, FileBarChart2, CalendarDays, Settings2, RefreshCw, Search, Loader2, Download } from "lucide-react";
import toast from "react-hot-toast";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { apiClient } from "@/lib/apiClient";
import {
    RANGE_PRESETS, rangeFor, rangeText, bdToday, prettyDay, tk, usd, pctText, count, tone, downloadCsv,
    useRoiSummary, useRoiMonth, useRoiBudget, useRoiSettings,
} from "@/lib/roi";
import {
    Panel, KpiGrid, OrdersBar, TargetPanel, OriginsTable, MonthChart, Attention, ProductsTable, TopProducts, ProductDrawer,
    Segmented, DownloadButton, monthName, IconButton,
} from "@/components/roi/RoiParts";
import { Modal, btn, input, label } from "@/components/inventory/InventoryUI";

const TABS = [
    { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { key: "products", label: "Products", icon: Package },
    { key: "budget", label: "Budget", icon: Wallet },
    { key: "report", label: "Report", icon: FileBarChart2 },
    { key: "month", label: "Month", icon: CalendarDays },
];

export default function RoiPage() {
    return (
        <ProtectedRoute requiredPermission="roi.view">
            <Roi />
        </ProtectedRoute>
    );
}

function Roi() {
    const { hasPermission } = usePermission();
    const canExport = hasPermission("roi.export");
    const canSettings = hasPermission("roi.settings");
    const [tab, setTab] = useState("dashboard");
    const [preset, setPreset] = useState("today");
    const [custom, setCustom] = useState({ start: bdToday(), end: bdToday() });
    const range = useMemo(() => rangeFor(preset, custom), [preset, custom]);
    const [basis, setBasis] = useState("requested");
    const [openId, setOpenId] = useState(null);
    const [monthKey, setMonthKey] = useState(bdToday().slice(0, 7));
    const [settingsOpen, setSettingsOpen] = useState(false);

    const sum = useRoiSummary(range);
    const mon = useRoiMonth(tab === "month" ? monthKey : bdToday().slice(0, 7));
    const bud = useRoiBudget(range, tab === "dashboard" || tab === "budget" || tab === "report");
    const s = sum.data?.data;
    const m = mon.data?.data;
    const budget = bud.data?.data;
    const isLive = range.end >= bdToday();
    const dl = canExport ? (fn) => fn : () => undefined;

    const exports = useMemo(() => makeExports(s, m, budget, range), [s, m, budget, range]);

    return (
        <div className="pb-28 lg:pb-6 min-w-0">
            {/* header */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
                <div className="min-w-0">
                    <h1 className="text-xl font-semibold text-gray-900">ROI Dashboard</h1>
                    <p className="mt-0.5 flex items-center gap-2 text-xs text-gray-500">
                        <span>{rangeText(range)}</span>
                        {isLive && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700"><i className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />Live</span>}
                        {sum.isValidating && <Loader2 size={12} className="animate-spin text-gray-400" />}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <IconButton onClick={() => { sum.mutate(); mon.mutate(); bud.mutate(); }} title="Refresh"><RefreshCw size={15} /></IconButton>
                    {canSettings && <button type="button" onClick={() => setSettingsOpen(true)} className={btn.ghost}><Settings2 size={14} />Settings</button>}
                </div>
            </div>

            {/* desktop tabs + range */}
            <div className="hidden lg:flex items-center justify-between gap-3 mb-4">
                <nav className="flex gap-1 rounded-lg bg-gray-100 p-1">
                    {TABS.map((t) => (
                        <button key={t.key} type="button" onClick={() => setTab(t.key)} className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors cursor-pointer ${tab === t.key ? "bg-white text-gray-900 shadow-xs" : "text-gray-500 hover:text-gray-800"}`}>
                            <t.icon size={15} />{t.label}
                        </button>
                    ))}
                </nav>
                {tab !== "month" && <RangeBar preset={preset} setPreset={setPreset} custom={custom} setCustom={setCustom} />}
            </div>
            {tab !== "month" && (
                <div className="lg:hidden mb-3">
                    <RangeBar preset={preset} setPreset={setPreset} custom={custom} setCustom={setCustom} />
                </div>
            )}

            {sum.error && tab !== "month" ? (
                <Panel><p className="p-5 text-sm text-rose-600">{sum.error.message}</p></Panel>
            ) : !s && tab !== "month" ? (
                <Loading />
            ) : (
                <>
                    {s?.sync?.errors?.length > 0 && tab !== "month" && (
                        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
                            Ad spend could not be refreshed: {s.sync.errors.map((e) => e.message).join(" · ")}. Saved numbers are shown.
                        </div>
                    )}
                    {tab === "dashboard" && (
                        <div className="space-y-4">
                            <KpiGrid s={s} m={m} budget={budget} />
                            <div className="grid gap-4 xl:grid-cols-3 min-w-0">
                                <div className="space-y-4 xl:col-span-2 min-w-0">
                                    <OrdersBar o={s.orders} onDownload={dl(exports.orders)} />
                                    <OriginsTable origins={s.origins} totals={s.originTotals} o={s.orders} onDownload={dl(exports.origins)} />
                                    <MonthChart m={m} onDownload={dl(exports.month)} />
                                </div>
                                <div className="space-y-4 min-w-0">
                                    <Attention s={s} m={m} onOpen={setOpenId} onDownload={dl(exports.attention)} />
                                    <TargetPanel m={m} onDownload={dl(exports.month)} />
                                </div>
                            </div>
                            <ProductsTable title={`Products ${preset === "today" ? "today" : ""}`.trim()} products={s.products} basis={basis} setBasis={setBasis} onOpen={setOpenId} limit={8} onDownload={dl(exports.products)} />
                            <TopProducts products={s.products} basis={basis} setBasis={setBasis} onOpen={setOpenId} onDownload={dl(exports.products)} />
                        </div>
                    )}
                    {tab === "products" && <ProductsTab s={s} basis={basis} setBasis={setBasis} onOpen={setOpenId} onDownload={dl(exports.products)} />}
                    {tab === "budget" && <BudgetTab budget={budget} loading={bud.isLoading} error={bud.error} onDownload={dl(exports.budget)} />}
                    {tab === "report" && <ReportTab s={s} exports={exports} canExport={canExport} />}
                    {tab === "month" && <MonthTab m={m} loading={mon.isLoading} error={mon.error} monthKey={monthKey} setMonthKey={setMonthKey} onDownload={dl(exports.month)} />}
                </>
            )}

            {/* mobile bottom bar */}
            <nav className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
                <div className="grid grid-cols-5">
                    {TABS.map((t) => (
                        <button key={t.key} type="button" onClick={() => { setTab(t.key); window.scrollTo({ top: 0, behavior: "smooth" }); }} className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium cursor-pointer ${tab === t.key ? "text-secound" : "text-gray-500"}`}>
                            <t.icon size={19} />{t.label}
                        </button>
                    ))}
                </div>
            </nav>

            <ProductDrawer id={openId} range={range} onClose={() => setOpenId(null)} />
            {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} onSaved={() => { sum.mutate(); mon.mutate(); }} />}
        </div>
    );
}

function Loading() {
    return <div className="flex items-center justify-center gap-2 py-24 text-sm text-gray-500"><Loader2 size={16} className="animate-spin text-secound" />Loading numbers…</div>;
}

function RangeBar({ preset, setPreset, custom, setCustom }) {
    return (
        <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 overflow-x-auto rounded-lg bg-gray-100 p-0.5 max-w-full">
                {RANGE_PRESETS.map((p) => (
                    <button key={p.key} type="button" onClick={() => setPreset(p.key)} className={`h-7 shrink-0 rounded-md px-3 text-xs font-medium transition-colors cursor-pointer ${preset === p.key ? "bg-gray-900 text-white" : "text-gray-600 hover:text-gray-900"}`}>
                        {p.label}
                    </button>
                ))}
            </div>
            {preset === "custom" && (
                <div className="flex items-center gap-1.5">
                    <input type="date" value={custom.start} max={bdToday()} onChange={(e) => setCustom((c) => ({ ...c, start: e.target.value }))} className="h-8 rounded-md border border-gray-300 bg-white px-2 text-xs text-gray-800" />
                    <span className="text-xs text-gray-400">to</span>
                    <input type="date" value={custom.end} max={bdToday()} onChange={(e) => setCustom((c) => ({ ...c, end: e.target.value }))} className="h-8 rounded-md border border-gray-300 bg-white px-2 text-xs text-gray-800" />
                </div>
            )}
        </div>
    );
}

// ---------------------------------------------------------------- products tab
function ProductsTab({ s, basis, setBasis, onOpen, onDownload }) {
    const [q, setQ] = useState("");
    return (
        <div className="space-y-4">
            <div className="relative max-w-sm">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product or SKU" className={`${input} pl-9 h-9`} />
            </div>
            <ProductsTable title="All products" products={s.products} basis={basis} setBasis={setBasis} onOpen={onOpen} onDownload={onDownload} search={q} />
        </div>
    );
}

// ---------------------------------------------------------------- budget tab
function BudgetTab({ budget, loading, error, onDownload }) {
    const [show, setShow] = useState("running");
    if (error) return <Panel><p className="p-5 text-sm text-rose-600">{error.message}</p></Panel>;
    if (loading && !budget) return <Loading />;
    if (!budget) return null;
    const list = budget.campaigns.filter((c) => (show === "running" ? c.status === "active" : true));
    const th = "px-3 py-2 text-[11px] font-medium text-gray-500 whitespace-nowrap";
    const td = "px-3 py-2.5 text-[13px] tabular-nums whitespace-nowrap";
    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Mini k="Daily budget" v={usd(budget.dailyBudget)} sub="campaigns running now" />
                {Object.entries(budget.perPlatform).map(([p, v]) => <Mini key={p} k={`${p} / day`} v={usd(v)} />)}
                <Mini k="Running campaigns" v={count(budget.runningCampaigns)} />
                <Mini k="Spend in period" v={usd(budget.campaigns.reduce((t, c) => t + (c.spend || 0), 0))} />
            </div>
            {budget.errors.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">{budget.errors.map((e) => `${e.platform}: ${e.message}`).join(" · ")}</div>
            )}
            <Panel title="Campaigns" action={<div className="flex items-center gap-2"><Segmented value={show} onChange={setShow} options={[{ value: "running", label: "Running" }, { value: "all", label: "All with spend" }]} />{onDownload && <DownloadButton onClick={onDownload} />}</div>}
                hint="Read live from Meta and Google. Google comes through Analytics, which gives cost and site results but not budgets.">
                {list.length ? (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[720px]">
                            <thead className="border-y border-gray-100 bg-gray-50/60">
                                <tr>
                                    <th className={`${th} text-left pl-4 sm:pl-5`}>Campaign</th>
                                    <th className={`${th} text-right`}>Daily budget</th>
                                    <th className={`${th} text-right`}>Spent</th>
                                    <th className={`${th} text-right`}>Results</th>
                                    <th className={`${th} text-right`}>Cost / result</th>
                                    <th className={`${th} text-left pr-4 sm:pr-5`}>Products</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {list.map((c) => (
                                    <tr key={`${c.platform}${c.id}`}>
                                        <td className={`${td} pl-4 sm:pl-5`}>
                                            <div className="flex items-center gap-2 max-w-[300px]">
                                                <i className={`h-2 w-2 shrink-0 rounded-full ${c.platform === "Meta" ? "bg-blue-600" : "bg-green-600"}`} />
                                                <span className="truncate font-medium text-gray-900" title={c.name}>{c.name}</span>
                                                {c.budgetType && <span className="rounded bg-gray-100 px-1.5 text-[10px] font-semibold text-gray-600">{c.budgetType}</span>}
                                            </div>
                                            {c.budgetType === "ABO" && <div className="pl-4 text-[11px] text-gray-400">{c.runningAdsets} of {c.adsets} ad sets running</div>}
                                        </td>
                                        <td className={`${td} text-right text-gray-900`}>{usd(c.dailyBudget)}</td>
                                        <td className={`${td} text-right font-medium text-gray-900`}>{usd(c.spend)}</td>
                                        <td className={`${td} text-right text-gray-700`}>{count(c.results)}<div className="text-[11px] text-gray-400">{c.resultType}</div></td>
                                        <td className={`${td} text-right text-gray-700`}>{usd(c.costPerResult)}</td>
                                        <td className={`${td} pr-4 sm:pr-5 text-gray-600`}>
                                            <span className="block max-w-[200px] truncate" title={c.products.map((p) => p.name).join(", ")}>{c.products.length ? c.products.map((p) => p.name).join(", ") : <span className="text-amber-600">Not linked</span>}</span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <p className="px-4 sm:px-5 pb-4 text-sm text-gray-500">{show === "running" ? "No campaign is running right now." : "No campaign spent in this period."}</p>
                )}
            </Panel>
        </div>
    );
}
function Mini({ k, v, sub }) {
    return (
        <div className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="text-xs font-medium text-gray-500">{k}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-gray-900">{v}</div>
            {sub && <div className="text-xs text-gray-500">{sub}</div>}
        </div>
    );
}

// ---------------------------------------------------------------- report tab
function ReportTab({ s, exports, canExport }) {
    const items = [
        { k: "Products", d: "Orders, pieces, profit and spend per product (requested and approved).", fn: exports.products },
        { k: "Orders by origin", d: "Orders, approval, cancel, delivery and return % per origin.", fn: exports.origins },
        { k: "Target vs achievement", d: "Every day of the month: target, achieved, ad spend, return %.", fn: exports.month },
        { k: "Campaign budgets", d: "Running campaigns with budget, spend, results and linked products.", fn: exports.budget },
        { k: "Needs attention", d: "Products under the loss alert amount.", fn: exports.attention },
    ];
    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Mini k="Approved profit" v={<span className={tone(s.profit.approved.profit)}>{tk(s.profit.approved.profit)}</span>} sub={`${count(s.orders.approved)} orders`} />
                <Mini k="Requested profit" v={<span className={tone(s.profit.requested.profit)}>{tk(s.profit.requested.profit)}</span>} sub={`${count(s.orders.requested)} orders`} />
                <Mini k="Ad spend" v={usd(s.spend.usd)} sub={tk(s.spend.bdt)} />
                <Mini k="Approved sales" v={tk(s.orders.approvedSales)} sub={`${count(s.orders.approvedPcs)} pcs`} />
            </div>
            <Panel title="Download reports" bodyClass="divide-y divide-gray-100 border-t border-gray-100">
                {items.map((it) => (
                    <div key={it.k} className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3">
                        <div className="min-w-0">
                            <div className="text-sm font-medium text-gray-900">{it.k}</div>
                            <div className="text-xs text-gray-500">{it.d}</div>
                        </div>
                        <button type="button" disabled={!canExport || !it.fn} onClick={it.fn} className={btn.ghost}><Download size={14} />CSV</button>
                    </div>
                ))}
            </Panel>
            {!canExport && <p className="text-xs text-gray-500">Downloading needs the “roi.export” permission.</p>}
        </div>
    );
}

// ---------------------------------------------------------------- month tab
function MonthTab({ m, loading, error, monthKey, setMonthKey, onDownload }) {
    const months = useMemo(() => {
        const out = [];
        const t = bdToday();
        let y = Number(t.slice(0, 4));
        let mo = Number(t.slice(5, 7));
        for (let i = 0; i < 12; i++) {
            out.push(`${y}-${String(mo).padStart(2, "0")}`);
            mo -= 1;
            if (!mo) { mo = 12; y -= 1; }
        }
        return out;
    }, []);
    const th = "px-3 py-2 text-[11px] font-medium text-gray-500 whitespace-nowrap";
    const td = "px-3 py-2 text-[13px] tabular-nums whitespace-nowrap";
    return (
        <div className="space-y-4">
            <div className="flex items-center gap-2">
                <select value={monthKey} onChange={(e) => setMonthKey(e.target.value)} className="h-9 rounded-md border border-gray-300 bg-white px-3 text-sm text-gray-800">
                    {months.map((x) => <option key={x} value={x}>{monthName(x)} {x.slice(0, 4)}</option>)}
                </select>
            </div>
            {error ? <Panel><p className="p-5 text-sm text-rose-600">{error.message}</p></Panel> : !m || (loading && m.m !== monthKey) ? <Loading /> : (
                <>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <Mini k="Target" v={m.target ? tk(m.target) : "Not set"} sub={m.target ? `${tk(m.perDayTarget)} per day` : "Settings → Monthly target"} />
                        <Mini k="Achieved" v={tk(m.achieved)} sub={m.achievedPct !== null ? `${pctText(m.achievedPct)} · ${tk(m.left)} left` : m.metric === "SALES" ? "approved sales" : "approved profit"} />
                        <Mini k="Forecast" v={m.willReach !== null ? <span className="text-amber-700">{tk(m.willReach)}</span> : "—"} sub={m.forecastPerDay !== null ? `${tk(m.forecastPerDay)}/day, last ${m.forecastDays} days pace` : "not enough days yet"} />
                        <Mini k="Needed per day" v={m.needPerDay !== null ? <span className="text-rose-600">{tk(m.needPerDay)}</span> : "—"} sub={`${m.daysLeft} days left`} />
                    </div>
                    <MonthChart m={m} onDownload={onDownload} />
                    <Panel title="Target vs achievement" action={onDownload && <DownloadButton onClick={onDownload} />}
                        hint={`Achieved = ${m.metric === "SALES" ? "approved sales" : "approved profit after that day's ad spend"}. Return % = the store's 90-day ratio on that day.`}>
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[640px]">
                                <thead className="border-y border-gray-100 bg-gray-50/60">
                                    <tr>
                                        <th className={`${th} text-left pl-4 sm:pl-5`}>Date</th>
                                        <th className={`${th} text-right`}>Target</th>
                                        <th className={`${th} text-right`}>Achieved</th>
                                        <th className={`${th} text-left w-40`}>%</th>
                                        <th className={`${th} text-right`}>Orders</th>
                                        <th className={`${th} text-right`}>Ad spend</th>
                                        <th className={`${th} text-right pr-4 sm:pr-5`}>Return</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {m.rows.filter((r) => !r.future).slice().reverse().map((r) => {
                                        const p = r.pct;
                                        const bar = p === null ? "bg-gray-200" : p >= 100 ? "bg-emerald-600" : p >= 70 ? "bg-amber-500" : "bg-rose-500";
                                        return (
                                            <tr key={r.date} className={r.today ? "bg-amber-50/40" : ""}>
                                                <td className={`${td} pl-4 sm:pl-5 text-gray-900`}>{prettyDay(r.date, { day: "numeric", month: "short" })}{r.today && <span className="ml-1.5 text-[10px] font-semibold text-amber-700">TODAY</span>}</td>
                                                <td className={`${td} text-right text-gray-500`}>{m.target ? tk(r.target) : "—"}</td>
                                                <td className={`${td} text-right font-medium ${tone(r.achieved)}`}>{tk(r.achieved)}</td>
                                                <td className={`${td}`}>
                                                    {p !== null ? (
                                                        <div className="flex items-center gap-2"><div className="h-1.5 w-20 rounded-full bg-gray-100 overflow-hidden"><div className={`h-full ${bar}`} style={{ width: `${Math.max(0, Math.min(100, p))}%` }} /></div><span className="text-xs text-gray-600">{pctText(p)}</span></div>
                                                    ) : <span className="text-gray-300">—</span>}
                                                </td>
                                                <td className={`${td} text-right text-gray-700`}>{count(r.approved)}<span className="text-gray-400"> / {count(r.requested)}</span></td>
                                                <td className={`${td} text-right text-gray-700`}>{usd(r.adUsd)}</td>
                                                <td className={`${td} text-right pr-4 sm:pr-5 text-rose-600`}>{pctText(r.returnPct, 1)}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </Panel>
                </>
            )}
        </div>
    );
}

// ---------------------------------------------------------------- settings
function SettingsModal({ onClose, onSaved }) {
    const { data, mutate } = useRoiSettings();
    const st = data?.data;
    const [alert, setAlert] = useState(null);
    const [metric, setMetric] = useState(null);
    const [month, setMonth] = useState(bdToday().slice(0, 7));
    const [amount, setAmount] = useState("");
    const [busy, setBusy] = useState(false);
    const cur = st?.targets?.find((t) => t.month === month);

    const save = async () => {
        setBusy(true);
        try {
            const body = {};
            if (alert !== null) body.alertProfitPerPc = Number(alert);
            if (metric !== null) body.targetMetric = metric;
            if (Object.keys(body).length) {
                const r = await apiClient("/api/roi/settings", { method: "PUT", body: JSON.stringify(body) });
                if (r?.success === false) throw new Error(r.message);
            }
            if (amount !== "") {
                const r = await apiClient(`/api/roi/targets/${month}`, { method: "PUT", body: JSON.stringify({ amount: Number(amount) }) });
                if (r?.success === false) throw new Error(r.message);
            }
            toast.success("Saved");
            mutate();
            onSaved();
            onClose();
        } catch (e) {
            toast.error(e.message || "Could not save");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal open onClose={onClose} title="ROI settings" icon={Settings2} size="md" footer={
            <div className="flex justify-end gap-2">
                <button type="button" onClick={onClose} className={btn.ghost}>Cancel</button>
                <button type="button" onClick={save} disabled={busy || !st} className={btn.primary}>{busy && <Loader2 size={14} className="animate-spin" />}Save</button>
            </div>
        }>
            {!st ? <Loading /> : (
                <div className="space-y-5">
                    <div>
                        <div className="text-sm font-semibold text-gray-900">Monthly target</div>
                        <div className="mt-2 grid grid-cols-2 gap-3">
                            <div>
                                <label className={label}>Month</label>
                                <input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setAmount(""); }} className={input} />
                            </div>
                            <div>
                                <label className={label}>Target (৳)</label>
                                <input type="number" min="0" value={amount} placeholder={cur ? String(cur.amount) : "e.g. 5500000"} onChange={(e) => setAmount(e.target.value)} className={input} />
                            </div>
                        </div>
                        <p className="mt-1.5 text-xs text-gray-500">{cur ? `Now ${tk(cur.amount)}${cur.setBy ? `, set by ${cur.setBy}` : ""}. Enter 0 to remove.` : "No target for this month yet."}</p>
                        <label className={`${label} mt-3`}>The target counts</label>
                        <Segmented size="md" value={metric ?? st.settings.targetMetric} onChange={setMetric} options={[{ value: "PROFIT", label: "Approved profit" }, { value: "SALES", label: "Approved sales" }]} />
                    </div>
                    <div>
                        <div className="text-sm font-semibold text-gray-900">Loss alert</div>
                        <label className={`${label} mt-2`}>Show a product in “Needs attention” when its profit per piece (after ads) is under ৳</label>
                        <input type="number" min="0" value={alert ?? st.settings.alertProfitPerPc} onChange={(e) => setAlert(e.target.value)} className={input} />
                    </div>
                </div>
            )}
        </Modal>
    );
}

// ---------------------------------------------------------------- CSV exports
function makeExports(s, m, budget, range) {
    const tag = range.start === range.end ? range.start : `${range.start}_to_${range.end}`;
    return {
        products: s && (() => downloadCsv(`roi-products-${tag}`, ["Product", "SKU", "Requested orders", "Requested pcs", "Requested profit", "Requested profit/pc", "Approved orders", "Approved pcs", "Approved profit", "Approved profit/pc", "Before ads/pc (approved)", "Ad spend USD", "Ad spend BDT"],
            s.products.map((p) => [p.name, p.sku, p.requested.orders, p.requested.pcs, p.requested.profit, p.requested.profitPerPc, p.approved.orders, p.approved.pcs, p.approved.profit, p.approved.profitPerPc, p.approved.overallPerPc, p.spendUsd, p.spendBdt]))),
        origins: s && (() => downloadCsv(`roi-origins-${tag}`, ["Origin", "Orders", "Pending", "On hold", "Approved", "Cancelled", "Approval %", "Cancel %", "Delivery % (90d)", "Return % (90d)"],
            s.origins.map((o) => [o.label, o.orders, o.pending, o.hold, o.approved, o.cancelled, o.approvalPct, o.cancelPct, o.deliveryPct, o.returnPct]))),
        orders: s && (() => downloadCsv(`roi-orders-${tag}`, ["Requested", "Approved", "Pending", "On hold", "Cancelled", "Approval %", "Approved profit", "Requested profit", "Ad spend USD", "Ad spend BDT"],
            [[s.orders.requested, s.orders.approved, s.orders.pending, s.orders.hold, s.orders.cancelled, s.orders.approvalPct, s.profit.approved.profit, s.profit.requested.profit, s.spend.usd, s.spend.bdt]])),
        attention: s && (() => downloadCsv(`roi-attention-${tag}`, ["Product", "Profit/pc after ads", "Before ads/pc", "Spend USD"], s.attention.products.map((p) => [p.name, p.profitPerPc, p.overallPerPc, p.spendUsd]))),
        month: m && (() => downloadCsv(`roi-month-${m.m}`, ["Date", "Target", "Achieved", "%", "Approved profit", "Approved sales", "Requested orders", "Approved orders", "Ad spend USD", "Ad spend BDT", "Return %"],
            m.rows.filter((r) => !r.future).map((r) => [r.date, r.target, r.achieved, r.pct, r.approvedProfit, r.approvedSales, r.requested, r.approved, r.adUsd, r.adBdt, r.returnPct]))),
        budget: budget && (() => downloadCsv(`roi-budget-${tag}`, ["Platform", "Campaign", "Type", "Status", "Daily budget", "Spent", "Results", "Result type", "Cost/result", "Products"],
            budget.campaigns.map((c) => [c.platform, c.name, c.budgetType || "", c.status, c.dailyBudget, c.spend, c.results, c.resultType, c.costPerResult, c.products.map((p) => p.name).join("; ")]))),
    };
}
