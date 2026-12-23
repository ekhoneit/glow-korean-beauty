"use client";
// ROI dashboard building blocks
import { useMemo, useState } from "react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell, ReferenceLine } from "recharts";
import { Download, Info, X, ChevronDown, ChevronUp, AlertTriangle, TrendingDown, ImageOff, Loader2 } from "lucide-react";
import { tk, usd, pctText, count, tone, prettyDay, useRoiProduct, rangeText } from "@/lib/roi";
import { sourceInfo } from "@/lib/orderSource";

// ---------------------------------------------------------------- small parts
export function Panel({ title, hint, action, children, className = "", bodyClass = "" }) {
    return (
        <section className={`min-w-0 bg-white border border-gray-200 rounded-xl ${className}`}>
            {(title || action) && (
                <header className="flex items-center justify-between gap-3 px-4 sm:px-5 pt-4 pb-3">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <h3 className="text-sm font-semibold text-gray-900 truncate">{title}</h3>
                        {hint && <Hint text={hint} />}
                    </div>
                    {action}
                </header>
            )}
            <div className={bodyClass}>{children}</div>
        </section>
    );
}

export function Hint({ text }) {
    return (
        <span className="relative group inline-flex">
            <Info size={13} className="text-gray-400 cursor-help" aria-label={text} />
            <span className="pointer-events-none absolute left-1/2 top-full z-30 mt-1.5 w-60 -translate-x-1/2 rounded-md bg-gray-900 px-2.5 py-2 text-[11px] font-normal leading-snug text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 normal-case tracking-normal">
                {text}
            </span>
        </span>
    );
}

export function IconButton({ onClick, title, children }) {
    return (
        <button type="button" onClick={onClick} title={title} aria-label={title} className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-gray-200 text-gray-500 hover:bg-gray-50 hover:text-gray-800 transition-colors cursor-pointer">
            {children}
        </button>
    );
}
export const DownloadButton = ({ onClick }) => (
    <IconButton onClick={onClick} title="Download CSV"><Download size={15} /></IconButton>
);

export function Segmented({ value, onChange, options, size = "sm" }) {
    return (
        <div className="inline-flex rounded-lg bg-gray-100 p-0.5">
            {options.map((o) => (
                <button
                    key={o.value}
                    type="button"
                    onClick={() => onChange(o.value)}
                    className={`rounded-md px-3 ${size === "sm" ? "h-7 text-xs" : "h-8 text-sm"} font-medium transition-colors cursor-pointer ${
                        value === o.value ? "bg-white text-gray-900 shadow-xs" : "text-gray-500 hover:text-gray-800"
                    }`}
                >
                    {o.label}
                </button>
            ))}
        </div>
    );
}

function Ring({ value, color = "#B88348", size = 64, stroke = 7, children }) {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const v = Math.max(0, Math.min(100, Number(value) || 0));
    return (
        <div className="relative shrink-0" style={{ width: size, height: size }}>
            <svg width={size} height={size} className="-rotate-90">
                <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-gray-100" />
                <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center text-[13px] font-semibold text-gray-900 tabular-nums">{children}</div>
        </div>
    );
}

function Chip({ children }) {
    return <span className="inline-flex items-center rounded-md bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-600 tabular-nums">{children}</span>;
}

function Kpi({ label, dot, hint, value, valueClass = "text-gray-900", sub, children, big = false }) {
    return (
        <div className="bg-white border border-gray-200 rounded-xl p-4 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-gray-500">
                {dot && <span className="h-1.5 w-1.5 rounded-full" style={{ background: dot }} />}
                <span className="truncate">{label}</span>
                {hint && <Hint text={hint} />}
            </div>
            <div className={`mt-1.5 font-semibold tabular-nums leading-tight ${big ? "text-2xl sm:text-[28px]" : "text-xl"} ${valueClass}`}>{value}</div>
            {sub && <div className="mt-1 text-xs text-gray-500 leading-snug">{sub}</div>}
            {children}
        </div>
    );
}

// ---------------------------------------------------------------- KPI grid
export function KpiGrid({ s, m, budget }) {
    const ap = s.profit.approved;
    const rp = s.profit.requested;
    return (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 min-w-0">
            <Kpi big label="Approved profit" dot="#059669" value={tk(ap.profit)} valueClass={tone(ap.profit)}
                hint="Approved orders: delivered ones as they ended, returned ones as their loss, open ones at the return ratio of their day. Ad spend taken out."
                sub={<>{count(ap.orders)} orders · {pctText(ap.returnPct, 1)} return · before ads {tk(ap.beforeAds)}</>} />
            <Kpi label="Cost / approved" value={usd(s.cost.perApprovedUsd)} sub={<>{tk(s.cost.perApprovedBdt)} · {count(s.orders.approved)} orders</>}
                hint="Ad spend of the period divided by the approved orders." />
            <div className="col-span-2 lg:col-span-1 bg-white border border-gray-200 rounded-xl p-4 flex items-center gap-3 min-w-0">
                <Ring value={s.orders.approvalPct} color="#059669">{pctText(s.orders.approvalPct)}</Ring>
                <div className="min-w-0">
                    <div className="text-xs font-medium text-gray-500">Approval rate</div>
                    <div className="mt-1 text-sm text-gray-700 tabular-nums">{count(s.orders.approved)} of {count(s.orders.requested)}</div>
                    <div className="text-xs text-gray-500 tabular-nums">{count(s.orders.pending + s.orders.hold)} waiting · {count(s.orders.cancelled)} cancelled</div>
                </div>
            </div>
            <TargetMini m={m} />

            <Kpi big label="Requested profit" dot="#d97706" value={tk(rp.profit)} valueClass={Number(rp.profit) < 0 ? "text-rose-600" : "text-amber-700"}
                hint="Every requested order as if delivered, less the cancel % of this period. Ad spend taken out."
                sub={<>{count(rp.orders)} orders · after {pctText(rp.cancelPct, 1)} cancel</>} />
            <Kpi label="Cost / requested" value={usd(s.cost.perRequestedUsd)} sub={<>{tk(s.cost.perRequestedBdt)} · {count(s.orders.requested)} orders</>}
                hint="Ad spend of the period divided by every order placed." />
            <Kpi label="Ad budget / day" value={budget ? usd(budget.dailyBudget) : "…"}
                hint="Daily budgets of the campaigns running now (Meta). ABO campaigns add up their running ad sets. Google reports no budget."
                sub={budget ? `${budget.runningCampaigns} running campaigns` : "Reading from Meta…"}>
                {budget && Object.keys(budget.perPlatform || {}).length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">{Object.entries(budget.perPlatform).map(([p, v]) => <Chip key={p}>{p} {usd(v)}</Chip>)}</div>
                )}
            </Kpi>
            <Kpi label="Ad spend" value={usd(s.spend.usd)} sub={<>{tk(s.spend.bdt)}{s.spend.rate ? ` at ৳${s.spend.rate}` : ""}</>}
                hint="Whole ad accounts (Meta, Google) plus manual Ad Spend entries, at the dollar rate of each day.">
                {s.spend.platforms.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">{s.spend.platforms.map((p) => <Chip key={p.platform}>{p.platform} {usd(p.usd)}</Chip>)}</div>
                )}
            </Kpi>
        </div>
    );
}

function TargetMini({ m }) {
    if (!m) return <Kpi label="Month target" value="…" />;
    if (!m.target) return <Kpi label={`${monthName(m.m)} target`} value="Not set" valueClass="text-gray-400" sub="Set it from Month → Target." />;
    return (
        <div className="col-span-2 lg:col-span-1 bg-white border border-gray-200 rounded-xl p-4 flex items-center gap-3 min-w-0">
            <Ring value={m.achievedPct} color="#B88348">{pctText(m.achievedPct)}</Ring>
            <div className="min-w-0 text-xs text-gray-500 leading-relaxed tabular-nums">
                <div className="font-medium text-gray-900 text-sm">{monthName(m.m)} target</div>
                <div>{tk(m.achieved)} of {tk(m.target)}</div>
                {m.needPerDay !== null && <div>Need <span className="text-rose-600 font-medium">{tk(m.needPerDay)}</span>/day · {m.daysLeft}d left</div>}
                {m.willReach !== null && <div>Will reach <span className="font-medium text-gray-800">{tk(m.willReach)}</span></div>}
            </div>
        </div>
    );
}
export const monthName = (ym) => (ym ? new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" }) : "");

// ---------------------------------------------------------------- orders bar
export function OrdersBar({ o, onDownload }) {
    const total = o.requested || 0;
    const segs = [
        { key: "approved", label: "approved", n: o.approved, cls: "bg-emerald-600 text-white" },
        { key: "waiting", label: "waiting", n: o.pending + o.hold, cls: "bg-amber-400 text-amber-950" },
        { key: "cancelled", label: "cancelled", n: o.cancelled, cls: "bg-rose-600 text-white" },
    ].filter((x) => x.n > 0);
    return (
        <Panel title="Orders" action={onDownload && <DownloadButton onClick={onDownload} />} bodyClass="px-4 sm:px-5 pb-4">
            {total ? (
                <>
                    <div className="flex h-7 w-full overflow-hidden rounded-md gap-0.5">
                        {segs.map((x) => (
                            <div key={x.key} className={`${x.cls} flex items-center justify-center overflow-hidden whitespace-nowrap px-1 text-[11px] font-semibold tabular-nums min-w-[28px]`} style={{ width: `${(x.n / total) * 100}%` }} title={`${x.n} ${x.label}`}>
                                {(x.n / total) * 100 >= 35 ? `${x.n} ${x.label} · ${Math.round((x.n / total) * 100)}%` : `${Math.round((x.n / total) * 100)}%`}
                            </div>
                        ))}
                    </div>
                    <div className="mt-2 flex justify-between text-xs text-gray-500 tabular-nums">
                        <span>{count(total)} requested</span>
                        <span>approval {pctText(o.approvalPct)}</span>
                    </div>
                </>
            ) : (
                <p className="text-sm text-gray-500 py-2">No orders in this period yet.</p>
            )}
        </Panel>
    );
}

// ---------------------------------------------------------------- target
export function TargetPanel({ m, onDownload }) {
    if (!m) return null;
    const target = m.target || 0;
    const w = (n) => (target ? `${Math.max(0, Math.min(100, (n / target) * 100))}%` : "0%");
    const doneBeforeToday = (m.achieved || 0) - (m.todayAchieved || 0);
    return (
        <Panel title={`${monthName(m.m)} target`} action={onDownload && <DownloadButton onClick={onDownload} />} bodyClass="px-4 sm:px-5 pb-4"
            hint={`Counts ${m.metric === "SALES" ? "approved sales" : "approved profit (after ads)"}. Forecast = average of the last ${m.forecastDays || 7} full days.`}>
            {!target ? (
                <p className="text-sm text-gray-500">No target for {monthName(m.m)}. Set one from the Month tab.</p>
            ) : (
                <>
                    <div className="flex items-baseline justify-between text-sm">
                        <span className="font-semibold text-gray-900">{pctText(m.achievedPct)} achieved</span>
                        <span className="text-xs text-gray-500 tabular-nums">{tk(m.left)} left</span>
                    </div>
                    <div className="relative mt-2 h-2.5 rounded-full bg-gray-100 overflow-hidden">
                        <div className="absolute inset-y-0 left-0 bg-amber-200" style={{ width: w(m.willReach || 0) }} />
                        <div className="absolute inset-y-0 left-0 bg-amber-400" style={{ width: w(m.achieved || 0) }} />
                        <div className="absolute inset-y-0 left-0 bg-secound" style={{ width: w(doneBeforeToday) }} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-500">
                        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-secound" />Achieved</span>
                        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-amber-400" />Today</span>
                        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-amber-200" />By month end</span>
                    </div>
                    <dl className="mt-3 divide-y divide-gray-100 text-sm">
                        <Row k="Target" v={tk(target)} />
                        <Row k="Achieved" v={tk(m.achieved)} />
                        <Row k={`Will reach by ${prettyDay(m.last, { day: "numeric", month: "short" })}`} v={m.willReach !== null ? tk(m.willReach) : "—"} vClass="text-amber-700" sub={m.willReachPct !== null ? `${pctText(m.willReachPct)} of target` : null} />
                        <Row k="Need each day now" v={m.needPerDay !== null ? tk(m.needPerDay) : "—"} vClass="text-rose-600" sub={`${m.daysLeft} days left`} />
                    </dl>
                </>
            )}
        </Panel>
    );
}
function Row({ k, v, vClass = "text-gray-900", sub }) {
    return (
        <div className="flex items-center justify-between py-2">
            <div>
                <dt className="text-gray-600">{k}</dt>
                {sub && <div className="text-[11px] text-gray-400">{sub}</div>}
            </div>
            <dd className={`font-semibold tabular-nums ${vClass}`}>{v}</dd>
        </div>
    );
}

// ---------------------------------------------------------------- orders by origin
const th = "px-3 py-2 text-[11px] font-medium text-gray-500 whitespace-nowrap";
const td = "px-3 py-2.5 text-[13px] tabular-nums whitespace-nowrap";
export function OriginsTable({ origins, totals, o, onDownload, detailed = false }) {
    const [all, setAll] = useState(false);
    const list = all ? origins : origins.slice(0, 4);
    const pctCell = (v, cls) => <td className={`${td} text-right ${v === null ? "text-gray-300" : cls}`}>{pctText(v)}</td>;
    return (
        <Panel title="Orders by origin" action={onDownload && <DownloadButton onClick={onDownload} />}
            hint="Where each order came from. Delivery and return % = the last 90 days of finished parcels from that origin.">
            {origins.length ? (
                <>
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[520px]">
                            <thead className="border-y border-gray-100 bg-gray-50/60">
                                <tr>
                                    <th className={`${th} text-left pl-4 sm:pl-5`}>Origin</th>
                                    <th className={`${th} text-right`}>Orders</th>
                                    {detailed && <th className={`${th} text-right`}>Pending</th>}
                                    {detailed && <th className={`${th} text-right`}>On hold</th>}
                                    {detailed && <th className={`${th} text-right`}>Approved</th>}
                                    {detailed && <th className={`${th} text-right`}>Cancelled</th>}
                                    <th className={`${th} text-right`}>Approval</th>
                                    <th className={`${th} text-right`}>Cancel</th>
                                    <th className={`${th} text-right`}>Delivery</th>
                                    <th className={`${th} text-right pr-4 sm:pr-5`}>Return</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {list.map((r) => (
                                    <tr key={r.source}>
                                        <td className={`${td} pl-4 sm:pl-5 text-gray-900`}>
                                            <span className="inline-flex items-center gap-2"><i className="h-2 w-2 rounded-full" style={{ background: sourceInfo(r.source).color }} />{r.label}</span>
                                        </td>
                                        <td className={`${td} text-right font-semibold text-gray-900`}>{count(r.orders)}</td>
                                        {detailed && <td className={`${td} text-right text-amber-700`}>{count(r.pending)}</td>}
                                        {detailed && <td className={`${td} text-right text-gray-600`}>{count(r.hold)}</td>}
                                        {detailed && <td className={`${td} text-right text-emerald-700`}>{count(r.approved)}</td>}
                                        {detailed && <td className={`${td} text-right text-rose-600`}>{count(r.cancelled)}</td>}
                                        {pctCell(r.approvalPct, "text-emerald-700")}
                                        {pctCell(r.cancelPct, "text-rose-600")}
                                        {pctCell(r.deliveryPct, "text-blue-700")}
                                        <td className={`${td} text-right pr-4 sm:pr-5 ${r.returnPct === null ? "text-gray-300" : "text-rose-600"}`}>{pctText(r.returnPct)}</td>
                                    </tr>
                                ))}
                                <tr className="bg-gray-50/60">
                                    <td className={`${td} pl-4 sm:pl-5 font-semibold text-gray-900`}>Total</td>
                                    <td className={`${td} text-right font-semibold text-gray-900`}>{count(o.requested)}</td>
                                    {detailed && <td className={`${td} text-right font-medium text-amber-700`}>{count(o.pending)}</td>}
                                    {detailed && <td className={`${td} text-right font-medium text-gray-600`}>{count(o.hold)}</td>}
                                    {detailed && <td className={`${td} text-right font-medium text-emerald-700`}>{count(o.approved)}</td>}
                                    {detailed && <td className={`${td} text-right font-medium text-rose-600`}>{count(o.cancelled)}</td>}
                                    {pctCell(o.approvalPct, "text-emerald-700 font-semibold")}
                                    {pctCell(o.cancelPct, "text-rose-600 font-semibold")}
                                    {pctCell(totals.deliveryPct, "text-blue-700 font-semibold")}
                                    <td className={`${td} text-right pr-4 sm:pr-5 font-semibold ${totals.returnPct === null ? "text-gray-300" : "text-rose-600"}`}>{pctText(totals.returnPct)}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                    {origins.length > 4 && (
                        <button type="button" onClick={() => setAll((v) => !v)} className="flex w-full items-center justify-center gap-1 border-t border-gray-100 py-2.5 text-xs font-medium text-gray-600 hover:text-gray-900 cursor-pointer">
                            {all ? <>Show less <ChevronUp size={14} /></> : <>Show all ({origins.length - 4} more) <ChevronDown size={14} /></>}
                        </button>
                    )}
                </>
            ) : (
                <p className="px-4 sm:px-5 pb-4 text-sm text-gray-500">No orders in this period yet.</p>
            )}
        </Panel>
    );
}

// ---------------------------------------------------------------- month by day chart
const AD_COLOR = "#EBD9C0";
const PROFIT_COLOR = "#B88348";
export function MonthChart({ m, onDownload }) {
    const data = useMemo(() => (m?.rows || []).map((r) => ({ day: Number(r.date.slice(8)), date: r.date, ad: r.future ? null : r.adBdt, profit: r.future ? null : r.approvedProfit })), [m]);
    if (!m) return null;
    return (
        <Panel title="This month by day" action={
            <div className="flex items-center gap-3">
                <span className="hidden sm:inline-flex items-center gap-3 text-[11px] text-gray-500">
                    <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm" style={{ background: AD_COLOR }} />Ad spend</span>
                    <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm" style={{ background: PROFIT_COLOR }} />Approved profit</span>
                </span>
                {onDownload && <DownloadButton onClick={onDownload} />}
            </div>
        } bodyClass="px-2 sm:px-3 pb-3">
            <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
                        <CartesianGrid vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#94a3b8" }} interval="preserveStartEnd" />
                        <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#94a3b8" }} width={52} tickFormatter={(v) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : v)} />
                        <ReferenceLine y={0} stroke="#e5e7eb" />
                        <Tooltip cursor={{ fill: "rgba(148,163,184,0.08)" }} content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const p = payload[0].payload;
                            return (
                                <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-lg">
                                    <div className="font-semibold text-gray-900 mb-1">{prettyDay(p.date, { day: "numeric", month: "short" })}</div>
                                    <div className="flex justify-between gap-6 text-gray-600"><span>Ad spend</span><span className="tabular-nums">{tk(p.ad)}</span></div>
                                    <div className="flex justify-between gap-6 text-gray-600"><span>Approved profit</span><span className={`tabular-nums ${tone(p.profit)}`}>{tk(p.profit)}</span></div>
                                </div>
                            );
                        }} />
                        <Bar dataKey="ad" fill={AD_COLOR} radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={false} />
                        <Bar dataKey="profit" radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={false}>
                            {data.map((d) => <Cell key={d.date} fill={d.profit < 0 ? "#e11d48" : PROFIT_COLOR} />)}
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
        </Panel>
    );
}

// ---------------------------------------------------------------- needs attention
export function Attention({ s, m, onOpen, onDownload }) {
    const items = s.attention.products;
    const behind = m && m.target && m.forecastPerDay !== null && m.perDayTarget && m.forecastPerDay < m.perDayTarget;
    const n = items.length + s.attention.noOrders.length + (behind ? 1 : 0);
    if (!n) return null;
    return (
        <Panel title="Needs attention" action={<div className="flex items-center gap-2"><span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-600">{n}</span>{onDownload && <DownloadButton onClick={onDownload} />}</div>}
            hint={`Products earning less than ৳${s.attention.alertProfitPerPc} per piece after ad cost (requested basis). Change the amount from Settings.`}
            bodyClass="divide-y divide-gray-100 border-t border-gray-100">
            {items.map((p) => (
                <button key={p.productId} type="button" onClick={() => onOpen(p.productId)} className="flex w-full items-start gap-3 px-4 sm:px-5 py-3 text-left hover:bg-gray-50 cursor-pointer">
                    <TrendingDown size={16} className="mt-0.5 shrink-0 text-rose-600" />
                    <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-gray-900 truncate">{p.name}</div>
                        <div className="text-xs text-gray-500 mt-0.5">
                            <span className={`font-semibold ${tone(p.profitPerPc)}`}>Profit {tk(p.profitPerPc)}/pc</span> · under ৳{s.attention.alertProfitPerPc} · {usd(p.spendUsd)} spend
                        </div>
                        <div className="text-xs text-gray-500">Before ads <span className="font-medium text-gray-700">{tk(p.overallPerPc)}/pc</span></div>
                    </div>
                    <span className="text-xs font-medium text-secound shrink-0">Open</span>
                </button>
            ))}
            {s.attention.noOrders.map((p) => (
                <button key={`n${p.productId}`} type="button" onClick={() => onOpen(p.productId)} className="flex w-full items-start gap-3 px-4 sm:px-5 py-3 text-left hover:bg-gray-50 cursor-pointer">
                    <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
                    <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-gray-900 truncate">{p.name}</div>
                        <div className="text-xs text-gray-500 mt-0.5">{usd(p.spendUsd)} spent, no order yet</div>
                    </div>
                    <span className="text-xs font-medium text-secound shrink-0">Open</span>
                </button>
            ))}
            {behind && (
                <div className="flex items-start gap-3 px-4 sm:px-5 py-3">
                    <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
                    <div className="text-sm">
                        <div className="font-medium text-gray-900">Behind plan</div>
                        <div className="text-xs text-gray-500 mt-0.5 tabular-nums">Last {m.forecastDays} days {tk(m.forecastPerDay)}/day vs plan {tk(m.perDayTarget)}</div>
                    </div>
                </div>
            )}
        </Panel>
    );
}

// ---------------------------------------------------------------- products
export function Thumb({ src, size = 36 }) {
    return src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" width={size} height={size} className="rounded-md object-cover border border-gray-100 bg-gray-50 shrink-0" style={{ width: size, height: size }} />
    ) : (
        <div className="flex items-center justify-center rounded-md bg-gray-100 text-gray-300 shrink-0" style={{ width: size, height: size }}><ImageOff size={size / 2.4} /></div>
    );
}

export const BASIS = [{ value: "requested", label: "Requested" }, { value: "approved", label: "Approved" }];

export function ProductsTable({ products, basis, setBasis, onOpen, title = "Products", limit, onDownload, search }) {
    const [sort, setSort] = useState("spend");
    const [all, setAll] = useState(false);
    const rows = useMemo(() => {
        const list = products.filter((p) => !search || `${p.name} ${p.sku}`.toLowerCase().includes(search.toLowerCase()));
        const key = { spend: (p) => p.spendUsd, orders: (p) => p[basis].orders, profit: (p) => p[basis].profit, perPc: (p) => p[basis].profitPerPc ?? -1e9 }[sort];
        return list.sort((a, b) => key(b) - key(a) || b[basis].orders - a[basis].orders);
    }, [products, basis, sort, search]);
    const shown = limit && !all ? rows.slice(0, limit) : rows;
    const H = ({ k, children, className = "" }) => (
        <th className={`${th} text-right ${className}`}>
            <button type="button" onClick={() => setSort(k)} className={`cursor-pointer hover:text-gray-900 ${sort === k ? "text-gray-900" : ""}`}>{children}{sort === k ? " ↓" : ""}</button>
        </th>
    );
    return (
        <Panel title={title} action={<div className="flex items-center gap-2"><Segmented value={basis} onChange={setBasis} options={BASIS} />{onDownload && <DownloadButton onClick={onDownload} />}</div>}
            hint={basis === "requested" ? "Every order placed, less the cancel % of the period. Profit / pc is after ad cost; the small line is before ads." : "Approved orders at their real or expected result (returns taken out). Profit / pc is after ad cost; the small line is before ads."}>
            {rows.length ? (
                <>
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[560px]">
                            <thead className="border-y border-gray-100 bg-gray-50/60">
                                <tr>
                                    <th className={`${th} text-left pl-4 sm:pl-5`}>Product</th>
                                    <H k="orders">Orders</H>
                                    <th className={`${th} text-right`}>Cost / order</th>
                                    <H k="perPc">Profit / pc</H>
                                    <H k="profit">Profit</H>
                                    <H k="spend" className="pr-4 sm:pr-5">Spend</H>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {shown.map((p) => {
                                    const b = p[basis];
                                    return (
                                        <tr key={p.productId} onClick={() => onOpen(p.productId)} className="cursor-pointer hover:bg-gray-50">
                                            <td className={`${td} pl-4 sm:pl-5`}>
                                                <div className="flex items-center gap-2.5 min-w-0 max-w-[260px]">
                                                    <Thumb src={p.image} size={32} />
                                                    <div className="min-w-0">
                                                        <div className="font-medium text-gray-900 truncate">{p.name}</div>
                                                        <div className="text-[11px] text-gray-400 truncate">{p.sku}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className={`${td} text-right text-gray-900`}>{count(b.orders)}<div className="text-[11px] text-gray-400">{count(b.pcs)} pcs</div></td>
                                            <td className={`${td} text-right text-gray-700`}>{usd(b.costPerOrderUsd)}</td>
                                            <td className={`${td} text-right`}>
                                                <span className={`font-semibold ${tone(b.profitPerPc)}`}>{tk(b.profitPerPc)}</span>
                                                <div className="text-[11px] text-gray-400">before ads {tk(b.overallPerPc)}</div>
                                            </td>
                                            <td className={`${td} text-right font-medium ${tone(b.profit)}`}>{tk(b.profit)}</td>
                                            <td className={`${td} text-right pr-4 sm:pr-5 text-gray-900`}>{p.spendUsd ? usd(p.spendUsd) : <span className="text-gray-300">—</span>}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {limit && rows.length > limit && (
                        <button type="button" onClick={() => setAll((v) => !v)} className="flex w-full items-center justify-center gap-1 border-t border-gray-100 py-2.5 text-xs font-medium text-gray-600 hover:text-gray-900 cursor-pointer">
                            {all ? <>Show less <ChevronUp size={14} /></> : <>Show all ({rows.length - limit} more) <ChevronDown size={14} /></>}
                        </button>
                    )}
                </>
            ) : (
                <p className="px-4 sm:px-5 pb-4 text-sm text-gray-500">{search ? "No product matches your search." : "No product orders or ad spend in this period."}</p>
            )}
        </Panel>
    );
}

export function TopProducts({ products, basis, setBasis, onOpen, onDownload }) {
    const top = useMemo(() => [...products].filter((p) => p[basis].orders > 0).sort((a, b) => b[basis].profit - a[basis].profit).slice(0, 10), [products, basis]);
    if (!top.length) return null;
    return (
        <Panel title="Top 10 products" action={<div className="flex items-center gap-2"><Segmented value={basis} onChange={setBasis} options={BASIS} />{onDownload && <DownloadButton onClick={onDownload} />}</div>} bodyClass="pb-4">
            <div className="flex gap-3 overflow-x-auto px-4 sm:px-5 snap-x">
                {top.map((p, i) => {
                    const b = p[basis];
                    return (
                        <button key={p.productId} type="button" onClick={() => onOpen(p.productId)} className="snap-start w-40 shrink-0 rounded-lg border border-gray-200 p-3 text-left hover:border-gray-300 hover:shadow-sm transition cursor-pointer">
                            <div className="relative">
                                <Thumb src={p.image} size={134} />
                                <span className="absolute left-1.5 top-1.5 rounded bg-white/90 px-1.5 text-[11px] font-semibold text-gray-700 shadow-xs">#{i + 1}</span>
                            </div>
                            <div className="mt-2 text-[13px] font-medium text-gray-900 line-clamp-2 min-h-[36px]">{p.name}</div>
                            <div className="mt-1.5 grid grid-cols-2 gap-1 text-[11px] text-gray-500">
                                <div>Profit / pc<div className={`text-[13px] font-semibold ${tone(b.profitPerPc)}`}>{tk(b.profitPerPc)}</div></div>
                                <div>Total<div className={`text-[13px] font-semibold ${tone(b.profit)}`}>{tk(b.profit)}</div></div>
                            </div>
                            <div className="mt-1 text-[11px] text-gray-400">ad {tk(b.adPerPc)}/pc</div>
                        </button>
                    );
                })}
            </div>
        </Panel>
    );
}

// ---------------------------------------------------------------- product drawer
export function ProductDrawer({ id, range, onClose }) {
    const { data, error, isLoading } = useRoiProduct(id, range);
    const d = data?.data;
    if (!id) return null;
    return (
        <div className="fixed inset-0 z-[60] flex justify-end">
            <div className="absolute inset-0 bg-gray-900/30" onClick={onClose} />
            <aside className="relative h-full w-full max-w-xl overflow-y-auto bg-white shadow-2xl">
                <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-gray-100 bg-white px-5 py-4">
                    <div className="flex items-center gap-3 min-w-0">
                        {d && <Thumb src={d.product.image} size={40} />}
                        <div className="min-w-0">
                            <h2 className="text-base font-semibold text-gray-900 truncate">{d?.product.name || "Product"}</h2>
                            <p className="text-xs text-gray-500">{d?.product.sku ? `${d.product.sku} · ` : ""}{rangeText(range)}</p>
                        </div>
                    </div>
                    <IconButton onClick={onClose} title="Close"><X size={16} /></IconButton>
                </div>
                {isLoading && !d ? (
                    <div className="flex items-center justify-center gap-2 py-20 text-sm text-gray-500"><Loader2 size={16} className="animate-spin" />Loading…</div>
                ) : error ? (
                    <p className="p-5 text-sm text-rose-600">{error.message}</p>
                ) : d ? (
                    <ProductDetail d={d} />
                ) : null}
            </aside>
        </div>
    );
}

function ProductDetail({ d }) {
    const [basis, setBasis] = useState("requested");
    const b = d.row?.[basis];
    const sec = "px-5 py-4 border-b border-gray-100";
    return (
        <div>
            <div className={sec}>
                <Segmented value={basis} onChange={setBasis} options={BASIS} />
                <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <Stat k="Profit" v={tk(b?.profit)} cls={tone(b?.profit)} />
                    <Stat k="Profit / pc" v={tk(b?.profitPerPc)} cls={tone(b?.profitPerPc)} />
                    <Stat k={basis === "requested" ? "Requested pcs" : "Approved pcs"} v={count(b?.pcs)} />
                    <Stat k="Ad spend" v={usd(d.spend.usd)} sub={tk(d.spend.bdt)} />
                </div>
            </div>

            <div className={sec}>
                <h4 className="text-xs font-semibold text-gray-900">Pieces</h4>
                <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                    <span className="rounded-md bg-gray-900 px-2 py-1 font-medium text-white">Total {count(d.pcs.total)}</span>
                    <span className="rounded-md bg-emerald-50 px-2 py-1 font-medium text-emerald-700">Approved {count(d.pcs.approved)}</span>
                    <span className="rounded-md bg-amber-50 px-2 py-1 font-medium text-amber-700">Pending {count(d.pcs.pending)}</span>
                    <span className="rounded-md bg-gray-100 px-2 py-1 font-medium text-gray-600">On hold {count(d.pcs.hold)}</span>
                    <span className="rounded-md bg-rose-50 px-2 py-1 font-medium text-rose-600">Cancelled {count(d.pcs.cancelled)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between text-sm">
                    <span className="text-gray-600">From ads (Meta, Google, TikTok)</span>
                    <span className="tabular-nums font-medium text-gray-900">{count(d.withAds.pcs)} pcs · {usd(d.withAds.costPerPcUsd)}/pc</span>
                </div>
            </div>

            <div className={sec}>
                <h4 className="text-xs font-semibold text-gray-900">Where the orders came from</h4>
                {d.sources.length ? (
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
                        {d.sources.map((s) => (
                            <span key={s.source} className="inline-flex items-center gap-1.5 text-gray-600"><i className="h-2 w-2 rounded-full" style={{ background: sourceInfo(s.source).color }} />{s.label}: <b className="font-semibold text-gray-900 tabular-nums">{s.pcs}</b></span>
                        ))}
                    </div>
                ) : <p className="mt-2 text-sm text-gray-500">No orders in this period.</p>}
            </div>

            <div className={sec}>
                <h4 className="text-xs font-semibold text-gray-900">Ad spend by platform</h4>
                {d.spend.platforms.length ? (
                    <div className="mt-2 divide-y divide-gray-100 text-sm">
                        {d.spend.platforms.map((p) => <div key={p.platform} className="flex justify-between py-1.5"><span className="text-gray-600">{p.platform}</span><span className="tabular-nums font-medium text-gray-900">{usd(p.usd)}</span></div>)}
                    </div>
                ) : <p className="mt-2 text-sm text-gray-500">No ad spend linked to this product. Link its campaigns from Marketing → Ad Spend Entry.</p>}
                {d.links.length > 0 && (
                    <div className="mt-2 text-[11px] text-gray-400">Linked: {d.links.map((l) => `${{ META: "Meta", GOOGLE: "Google", TIKTOK: "TikTok" }[l.platform] || l.platform} · ${l.campaignName}`).join(", ")}</div>
                )}
            </div>

            <div className="px-5 py-4">
                <h4 className="text-xs font-semibold text-gray-900">Variants</h4>
                {d.variants.length ? (
                    <table className="mt-2 w-full text-sm">
                        <thead><tr className="text-[11px] text-gray-500"><th className="py-1.5 text-left font-medium">Variant</th><th className="py-1.5 text-right font-medium">Requested</th><th className="py-1.5 text-right font-medium">Approved</th><th className="py-1.5 text-right font-medium">Profit / pc</th><th className="py-1.5 text-right font-medium">Profit</th></tr></thead>
                        <tbody className="divide-y divide-gray-100">
                            {d.variants.map((v) => (
                                <tr key={v.variantId || 0}>
                                    <td className="py-2 text-gray-900">{v.label}<div className="text-[11px] text-gray-400">{v.sku}</div></td>
                                    <td className="py-2 text-right tabular-nums">{count(v.requested)}</td>
                                    <td className="py-2 text-right tabular-nums">{count(v.approved)}</td>
                                    <td className={`py-2 text-right tabular-nums ${tone(v.profitPerPc)}`}>{tk(v.profitPerPc)}</td>
                                    <td className={`py-2 text-right tabular-nums font-medium ${tone(v.profit)}`}>{tk(v.profit)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                ) : <p className="mt-2 text-sm text-gray-500">No orders in this period.</p>}
                <p className="mt-2 text-[11px] text-gray-400">Variant profit = approved pieces if delivered, before ad cost and returns. Return ratio used now: {pctText(d.returnPct, 1)}.</p>
            </div>
        </div>
    );
}
function Stat({ k, v, cls = "text-gray-900", sub }) {
    return (
        <div className="rounded-lg bg-gray-50 px-3 py-2.5">
            <div className="text-[11px] text-gray-500">{k}</div>
            <div className={`text-base font-semibold tabular-nums ${cls}`}>{v}</div>
            {sub && <div className="text-[11px] text-gray-400 tabular-nums">{sub}</div>}
        </div>
    );
}

