"use client";

import React, { useMemo, useState } from "react";
import { Scale, TrendingUp, Loader2, DollarSign, Receipt, AlertTriangle } from "lucide-react";
import DateRangeFilter from "@/components/accounting/DateRangeFilter";
import ExportButtons from "@/components/accounting/ExportButtons";
import AccountingNavTabs from "@/components/accounting/AccountingNavTabs";
import AccountingKPICard from "@/components/accounting/AccountingKPICard";
import { generatePnLPDF } from "@/lib/pnlPDF";
import { buildPnlStatement, pnlExportRows, dayDisplay } from "@/lib/pnlStatement";
import { useProfitAndLoss } from "@/hooks/useAccounting";

const money = (v) => {
    const n = Number(v || 0);
    const s = `৳${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
    return n < 0 ? `(${s})` : s;
};

export default function ProfitAndLossPage() {
    const [filter, setFilter] = useState({ period: "yesterday", startDate: "", endDate: "" });
    const { pnlData, isLoading: loading } = useProfitAndLoss(filter);

    const st = useMemo(() => buildPnlStatement(pnlData || {}), [pnlData]);
    const pct = (v) => (st.totalRevenue ? `${((Math.abs(Number(v || 0)) / st.totalRevenue) * 100).toFixed(1)}%` : "—");

    const isYearly = filter.period === "this_year" || filter.period === "last_year";
    const title = isYearly ? "Yearly Profit and Loss Statement" : "Profit and Loss Statement";
    const todayDisplay = dayDisplay(new Date(Date.now() + 6 * 3600 * 1000).toISOString());
    const startDisplay = dayDisplay(pnlData?.period?.startDay) || "Beginning";
    const endDisplay = dayDisplay(pnlData?.period?.endDay) || todayDisplay;
    const companyInfo = pnlData?.companyInfo || { name: "Glow Korean Beauty", address: "", phone: "", email: "" };

    const sc = pnlData?.shippingCost || {};
    const cg = pnlData?.cogs || {};
    const hasEstimates = Number(sc.estimatedChargeCount) > 0 || Number(sc.returnChargeEstimated) > 0 || Number(cg.estimatedItems) > 0;

    const exportRows = useMemo(() => pnlExportRows(st), [st]);
    const exportColumns = [
        { key: "section", label: "Section" },
        { key: "line", label: "Line" },
        { key: "note", label: "Detail" },
        { key: "amount", label: "Amount (BDT)" },
    ];

    const handleDownloadPDF = async () => {
        if (!pnlData) return;
        await generatePnLPDF({ pnlData, filter, companyInfo });
    };

    const revenue = pnlData?.revenue || {};
    const expenses = pnlData?.operatingExpenses || {};
    const grossProfit = pnlData?.grossProfit || {};
    const netProfit = pnlData?.netProfit || {};

    return (
        <div className="space-y-6 text-gray-800 pb-12">
            {/* print only the statement: everything else on the page is hidden */}
            <style>{`
                @media print {
                    @page { size: A4; margin: 12mm; }
                    body * { visibility: hidden !important; }
                    #pnl-print, #pnl-print * { visibility: visible !important; }
                    #pnl-print { position: absolute; left: 0; top: 0; width: 100%; max-width: none; margin: 0; padding: 0; border: 0; box-shadow: none; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                    #pnl-print .pnl-row { break-inside: avoid; }
                    #pnl-print .pnl-new-page { break-before: page; page-break-before: always; padding-top: 4mm; }
                }
            `}</style>

            <AccountingNavTabs />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold font-philosopher text-gray-900">Profit & Loss Statement</h1>
                    <p className="text-gray-600 text-sm mt-1">Sales, cost of sales, other income, every expense head and the net result, for Bangladesh days</p>
                </div>
                <ExportButtons data={exportRows} fileName="profit-and-loss-statement" columns={exportColumns} showPdf onExportPdf={handleDownloadPDF} pdfButtonText="Download PDF" />
            </div>

            <DateRangeFilter period={filter.period} defaultPeriod="yesterday" startDate={filter.startDate} endDate={filter.endDate} showStatus={false} onFilterChange={setFilter} />

            {loading && !pnlData ? (
                <div className="flex flex-col items-center justify-center py-24 bg-white border border-gray-200 rounded-lg shadow-sm">
                    <Loader2 size={32} className="text-secound animate-spin mb-3" />
                    <p className="text-xs text-gray-500 font-medium">Preparing the statement...</p>
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                        <AccountingKPICard title="Total Revenue" amount={revenue.totalRevenue || 0} subtitle={`Sales ${money(st.salesRevenue)} + other income ${money(revenue.otherIncome)}`} icon={DollarSign} variant="secound" />
                        <AccountingKPICard title="Gross Profit" amount={grossProfit.amount || 0} subtitle="Revenue from sales − product cost − courier" badge={`${grossProfit.marginPercent || 0}% margin`} badgeType="warning" icon={TrendingUp} variant="amber" />
                        <AccountingKPICard title="Operating Expenses" amount={expenses.accountHeadExpenses || 0} subtitle={`Ad spend ${money(pnlData?.adSpend?.booked)} included`} icon={Receipt} variant="rose" />
                        <AccountingKPICard title={(netProfit.amount || 0) >= 0 ? "Net Profit" : "Net Loss"} amount={netProfit.amount || 0} subtitle="Gross profit + other income − expenses" badge={`${netProfit.marginPercent || 0}% net`} badgeType={(netProfit.amount || 0) >= 0 ? "success" : "danger"} icon={Scale} variant={(netProfit.amount || 0) >= 0 ? "emerald" : "rose"} />
                    </div>

                    {hasEstimates && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
                            <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-500" />
                            <p>Some lines are not final yet (see their detail): a courier bill or a product cost price is still missing, so a stand-in value is used. They update by themselves once the real numbers are in.</p>
                        </div>
                    )}

                    {/* the statement: this is all that prints */}
                    <div id="pnl-print" className="bg-white border border-gray-200 rounded-lg shadow-sm p-5 sm:p-10 max-w-5xl mx-auto text-gray-800">
                        <div className="text-center pb-4">
                            <h2 className="text-xl sm:text-2xl font-extrabold text-gray-900 tracking-wider uppercase">{title}</h2>
                        </div>
                        <div className="border-b border-gray-300 mb-5" />

                        <div className="grid grid-cols-12 gap-4 pb-5 border-b border-gray-300 text-xs">
                            <div className="col-span-12 sm:col-span-4 space-y-2 min-w-0">
                                <div>
                                    <p className="font-bold text-gray-900 uppercase tracking-wider text-[10px]">Company</p>
                                    <p className="text-gray-900 font-semibold text-sm">{companyInfo.name}</p>
                                </div>
                                {companyInfo.address && (
                                    <div>
                                        <p className="font-bold text-gray-900 uppercase tracking-wider text-[10px]">Address</p>
                                        <p className="text-gray-600 leading-relaxed whitespace-pre-line">{companyInfo.address}</p>
                                    </div>
                                )}
                            </div>
                            <div className="col-span-12 sm:col-span-4 space-y-1 min-w-0">
                                <p className="font-bold text-gray-900 uppercase tracking-wider text-[10px]">Contacts</p>
                                {companyInfo.phone && <p className="text-gray-700">Phone: {companyInfo.phone}</p>}
                                {companyInfo.email && <p className="text-gray-700 break-all">Email: {companyInfo.email}</p>}
                            </div>
                            <div className="col-span-12 sm:col-span-4 flex sm:justify-end min-w-0">
                                <table className="w-full sm:max-w-60 border border-gray-300 text-xs">
                                    <tbody>
                                        {[["Date prepared", todayDisplay], [isYearly ? "Start year" : "Start date", startDisplay], [isYearly ? "End year" : "End date", endDisplay]].map(([a, b]) => (
                                            <tr key={a} className="border-b border-gray-200 last:border-0">
                                                <td className="px-3 py-1.5 font-bold text-gray-700 uppercase text-[10px]">{a}</td>
                                                <td className="px-3 py-1.5 font-semibold text-gray-900 bg-gray-100 text-center tabular-nums">{b}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div className="pt-5 space-y-5 text-xs sm:text-sm">
                            {st.sections.map((s) => (
                                <Section key={s.title} title={s.title}>
                                    {s.rows.map((r, i) => <Line key={`${s.title}-${i}`} r={r} pct={pct} />)}
                                </Section>
                            ))}

                            <div className={`pnl-row flex items-center justify-between gap-4 p-4 rounded-lg border-2 ${st.net.amount >= 0 ? "bg-emerald-50 text-emerald-950 border-emerald-300" : "bg-rose-50 text-rose-950 border-rose-300"}`}>
                                <div>
                                    <p className="text-base sm:text-lg font-extrabold uppercase tracking-wide">{st.net.label}</p>
                                    <p className="text-[11px] text-gray-600 mt-0.5">{st.net.note}</p>
                                </div>
                                <span className="text-xl sm:text-2xl font-extrabold tabular-nums whitespace-nowrap">{money(st.net.amount)}</span>
                            </div>

                            {st.info.map((s) => (
                                <Section key={s.title} title={s.title} muted className={s.title.startsWith("Orders") ? "pnl-new-page" : ""}>
                                    {s.rows.map((r, i) => <Line key={`${s.title}-${i}`} r={r} pct={pct} info />)}
                                </Section>
                            ))}
                        </div>

                        <div className="mt-8 pt-3 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-1 text-[11px] text-gray-400">
                            <span>{companyInfo.name} · Accounting</span>
                            <span>Amounts in taka · (brackets) = cost · % of total revenue</span>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

function Section({ title, muted = false, className = "", children }) {
    return (
        <div className={`pnl-section ${className}`}>
            <div className={`pnl-row flex items-center justify-between px-3 sm:px-4 py-2 rounded font-bold uppercase tracking-wider text-[11px] sm:text-xs ${muted ? "bg-gray-50 text-gray-600 border border-gray-100" : "bg-gray-100 text-gray-900"}`}>
                <span>{title}</span>
                {!muted && (
                    <span className="flex items-center gap-4 sm:gap-10 text-gray-600 font-semibold">
                        <span className="w-24 sm:w-28 text-right">Amount</span>
                        <span className="w-12 sm:w-14 text-right">%</span>
                    </span>
                )}
            </div>
            <div className="divide-y divide-gray-100">{children}</div>
        </div>
    );
}

function Line({ r, pct, info = false }) {
    const strong = r.kind === "subtotal" || r.kind === "total" || r.kind === "grand";
    const cls =
        r.kind === "grand" ? "font-bold text-amber-900 bg-amber-50/80 border-y border-amber-200"
            : r.kind === "total" ? "font-bold text-gray-900 bg-gray-50 border-y border-gray-200"
                : r.kind === "subtotal" ? "font-semibold text-gray-900 bg-gray-50/60"
                    : r.empty ? "italic text-gray-400" : "text-gray-700";
    return (
        <div className={`pnl-row flex items-start justify-between gap-3 py-2 px-3 sm:px-4 ${cls}`}>
            <div className="min-w-0">
                <span className={strong ? "" : "pl-2"}>
                    {r.label}
                    {r.auto && <span className="ml-1.5 align-middle px-1.5 py-px rounded text-[9px] font-bold bg-blue-50 text-blue-700 border border-blue-200">AUTO</span>}
                </span>
                {r.note && <p className={`text-[10.5px] font-normal leading-snug ${r.kind === "grand" ? "text-amber-700" : "text-gray-400"} ${strong ? "" : "pl-2"}`}>{r.note}</p>}
            </div>
            <div className="flex items-center gap-4 sm:gap-10 text-right shrink-0">
                <span className={`${info ? "min-w-24 sm:min-w-28" : "w-24 sm:w-28"} tabular-nums whitespace-nowrap ${(r.amount < 0 && !info) || r.negative ? "text-rose-700" : ""}`}>
                    {r.value !== undefined ? r.value : r.empty ? "—" : money(r.amount)}
                </span>
                {!info && <span className="w-12 sm:w-14 text-gray-500 font-mono text-[11px]">{r.empty ? "" : pct(r.amount)}</span>}
            </div>
        </div>
    );
}
