"use client";

import { useState } from "react";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import useSWR from "swr";
import toast from "react-hot-toast";
import Swal from "sweetalert2";
import {
    Landmark, Plus, Loader2, Search, X, Ban, ArrowDownCircle, ArrowUpCircle, Wallet, Scale, PiggyBank, HandCoins, CalendarRange,
} from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { apiClient } from "@/lib/apiClient";
import { fetcher } from "@/utils/authHeader";
import ExportButtons from "@/components/accounting/ExportButtons";
import { query, money, fmtDate, fmtDateTime, rangeLabel } from "@/lib/inventory";
import {
    PageHeader, StatCard, Card, DateRangePicker, initialRange, LoadingBlock, EmptyState, Modal, Pill, btn, input, label, th, td,
} from "@/components/inventory/InventoryUI";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const METHODS = ["Cash", "Bank", "bKash", "Nagad", "Rocket", "Card", "Other"];
const CATEGORIES = {
    OWNER_DRAWING: "Owner Drawing",
    SUPPLY_CHAIN: "Supply Chain / Product Purchase",
    PETTY_CASH: "Petty Cash / Office",
    STAFF_ADVANCE: "Staff Advance / Loan",
    OTHER: "Other",
};
const bdToday = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);

const TABS = [
    { id: "statement", label: "Cash Statement", icon: Scale },
    { id: "INVESTMENT", label: "Investment", icon: ArrowDownCircle },
    { id: "WITHDRAWAL", label: "Withdrawals", icon: ArrowUpCircle },
];

// one line per money movement in the statement: [key, label, +1 in / -1 out]
const FLOW_ROWS = [
    ["investment", "Owner / Partner Investment", 1],
    ["collections", "Customer Payments (orders)", 1],
    ["employeeSales", "Employee Sales", 1],
    ["otherIncome", "Other Income", 1],
    ["expenses", "Expenses (ads, salary, rent…)", -1],
    ["supplierPayments", "Supplier Payments (stock)", -1],
    ["courierCharges", "Courier Charges", -1],
    ["refunds", "Customer Refunds", -1],
    ["withdrawals", "Withdrawals", -1],
];

const signed = (n) => (n < 0 ? <span className="text-rose-600">{money(n)}</span> : money(n));
const monthLabel = (m) => new Date(`${m}-01T00:00:00+06:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "Asia/Dhaka" });

// ------------------------------------------------------------ new entry
function EntryModal({ type, open, onClose, onSaved }) {
    const isInv = type === "INVESTMENT";
    const blank = { amount: "", date: bdToday(), personName: "", employeeId: "", purpose: "", category: "SUPPLY_CHAIN", method: "Cash", reference: "", note: "" };
    const [f, setF] = useState(blank);
    const [saving, setSaving] = useState(false);
    const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

    const close = () => {
        setF(blank);
        onClose();
    };

    const save = async () => {
        const amount = Number(f.amount);
        if (!(amount > 0)) return toast.error("Enter an amount above 0");
        if (f.personName.trim().length < 2) return toast.error(isInv ? "Enter who is investing" : "Enter who is taking the money");
        if (!isInv && f.purpose.trim().length < 3) return toast.error("Write the purpose of the withdrawal");
        setSaving(true);
        try {
            const res = await apiClient("/api/accounting/funds", {
                method: "POST",
                body: JSON.stringify({ ...f, type, amount, category: isInv ? null : f.category }),
            });
            toast.success(res.message || "Saved");
            onSaved?.();
            close();
        } catch (e) {
            toast.error(e.message || "Could not save");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            open={open}
            onClose={close}
            icon={isInv ? ArrowDownCircle : ArrowUpCircle}
            size="lg"
            title={isInv ? "New Investment" : "New Withdrawal"}
            subtitle={
                isInv
                    ? "Capital put into the business account. It pays for expenses but never counts as income or profit."
                    : "Money taken out of the business account — by the owner or anyone else — with its purpose."
            }
            footer={
                <>
                    <button type="button" onClick={close} className={btn.ghost}>Cancel</button>
                    <button type="button" onClick={save} disabled={saving} className={btn.primary}>
                        {saving && <Loader2 size={14} className="animate-spin" />} Save {isInv ? "Investment" : "Withdrawal"}
                    </button>
                </>
            }
        >
            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                    <label className={label}>Amount (৳) <span className="text-rose-500">*</span></label>
                    <input type="number" min="0" step="any" value={f.amount} onChange={set("amount")} className={`${input} font-semibold`} placeholder="0" autoFocus />
                </div>
                <div>
                    <label className={label}>Date <span className="text-rose-500">*</span></label>
                    <input type="date" value={f.date} max={bdToday()} onChange={set("date")} className={input} />
                </div>
                <div>
                    <label className={label}>{isInv ? "Investor Name" : "Name"} <span className="text-rose-500">*</span></label>
                    <input value={f.personName} onChange={set("personName")} className={input} placeholder={isInv ? "e.g. Owner name / partner" : "Who is taking the money"} maxLength={100} />
                </div>
                <div>
                    <label className={label}>Employee ID <span className="text-gray-400 font-normal">(optional)</span></label>
                    <input value={f.employeeId} onChange={set("employeeId")} className={input} placeholder="e.g. EMP-012" maxLength={50} />
                </div>
                {!isInv && (
                    <>
                        <div>
                            <label className={label}>Withdrawal Type <span className="text-rose-500">*</span></label>
                            <select value={f.category} onChange={set("category")} className={`${input} cursor-pointer`}>
                                {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className={label}>Purpose <span className="text-rose-500">*</span></label>
                            <input value={f.purpose} onChange={set("purpose")} className={input} placeholder="e.g. Product pickup from Chawkbazar" maxLength={300} />
                        </div>
                    </>
                )}
                <div>
                    <label className={label}>Paid Via</label>
                    <select value={f.method} onChange={set("method")} className={`${input} cursor-pointer`}>
                        {METHODS.map((m) => <option key={m}>{m}</option>)}
                    </select>
                </div>
                <div>
                    <label className={label}>Trx ID / Reference <span className="text-gray-400 font-normal">(optional)</span></label>
                    <input value={f.reference} onChange={set("reference")} className={input} maxLength={120} />
                </div>
                <div className="sm:col-span-2">
                    <label className={label}>Note <span className="text-gray-400 font-normal">(optional)</span></label>
                    <textarea value={f.note} onChange={set("note")} rows={2} className={input} maxLength={1000} />
                </div>
            </div>
        </Modal>
    );
}

// ------------------------------------------------------------ entries list
function EntriesTab({ type, range, canCreate, canCancel }) {
    const isInv = type === "INVESTMENT";
    const [search, setSearch] = useState("");
    const [status, setStatus] = useState("ACTIVE");
    const [category, setCategory] = useState("all");
    const [open, setOpen] = useState(false);
    const params = { type, start: range.start, end: range.end, status: status === "all" ? "" : status, category: category === "all" ? "" : category, search: search.trim() };
    const { data, isLoading, mutate } = useSWR(`${API_URL}/api/accounting/funds${query(params)}`, fetcher, { revalidateOnFocus: false, keepPreviousData: true });
    const rows = data?.data || [];
    const t = data?.totals || {};

    const cancel = async (e) => {
        const ok = await Swal.fire({
            title: `Cancel ${e.entryNo}?`,
            text: `${money(e.amount)} · ${e.personName}. The entry stays in the list as cancelled.`,
            input: "text",
            inputPlaceholder: "Why is it cancelled? (required)",
            inputValidator: (v) => (!v || v.trim().length < 3 ? "Write a reason" : undefined),
            icon: "warning",
            showCancelButton: true,
            confirmButtonText: "Cancel Entry",
            cancelButtonText: "Keep",
            confirmButtonColor: "#e11d48",
        });
        if (!ok.isConfirmed) return;
        try {
            const res = await apiClient(`/api/accounting/funds/${e.id}/cancel`, { method: "POST", body: JSON.stringify({ reason: ok.value }) });
            toast.success(res.message || "Cancelled");
            mutate();
        } catch (err) {
            toast.error(err.message || "Could not cancel");
        }
    };

    const exportRows = rows.map((e) => ({
        "Entry No": e.entryNo,
        Date: fmtDate(e.date),
        Name: e.personName,
        "Employee ID": e.employeeId || "",
        ...(isInv ? {} : { Type: e.categoryLabel || "", Purpose: e.purpose || "" }),
        Amount: e.amount,
        "Paid Via": e.method,
        Reference: e.reference || "",
        Note: e.note || "",
        Status: e.status === "CANCELLED" ? `Cancelled (${e.cancelReason || ""})` : "Active",
        "Entered By": e.createdBy || "",
        "Entered At": fmtDateTime(e.createdAt),
    }));

    const tablePg = usePagination(rows);
    return (
        <>
            <Card className="mb-6" bodyClass="p-5">
                <div className={`grid grid-cols-1 gap-4 ${isInv ? "md:grid-cols-2" : "md:grid-cols-3"}`}>
                    <div>
                        <label className={label}>Search</label>
                        <div className="relative">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                            <input value={search} onChange={(e) => setSearch(e.target.value)} className={`${input} pl-9 pr-8`} placeholder="Name, employee ID, purpose, entry no." />
                            {search && (
                                <button type="button" onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer" aria-label="Clear search">
                                    <X size={14} />
                                </button>
                            )}
                        </div>
                    </div>
                    {!isInv && (
                        <div>
                            <label className={label}>Withdrawal Type</label>
                            <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${input} cursor-pointer`}>
                                <option value="all">All Types</option>
                                {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </select>
                        </div>
                    )}
                    <div>
                        <label className={label}>Status</label>
                        <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${input} cursor-pointer`}>
                            <option value="ACTIVE">Active</option>
                            <option value="CANCELLED">Cancelled</option>
                            <option value="all">All</option>
                        </select>
                    </div>
                </div>
            </Card>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                <StatCard
                    title={isInv ? "Total Investment" : "Total Withdrawn"}
                    value={money(isInv ? t.investment || 0 : t.withdrawal || 0)}
                    hint={rangeLabel(range)}
                    icon={isInv ? PiggyBank : HandCoins}
                    tone={isInv ? "green" : "red"}
                />
                <StatCard title="Entries" value={t.entries || 0} hint={t.cancelled ? `${t.cancelled} cancelled` : "Active entries"} icon={Landmark} tone="slate" />
                {(t.byPerson || [])
                    .filter((p) => p.type === type)
                    .slice(0, 2)
                    .map((p) => (
                        <StatCard
                            key={`${p.personName}|${p.employeeId || ""}`}
                            title={p.personName}
                            value={money(p.amount)}
                            hint={`${p.count} entr${p.count === 1 ? "y" : "ies"}${p.employeeId ? ` · ID ${p.employeeId}` : ""}`}
                            icon={Wallet}
                            tone="brand"
                        />
                    ))}
            </div>

            {!isInv && (t.byCategory || []).some((c) => c.amount > 0) && (
                <div className="flex flex-wrap gap-2 mb-6">
                    {t.byCategory.filter((c) => c.amount > 0).map((c) => (
                        <Pill key={c.category} className="bg-white text-gray-700 border-gray-200 px-3 py-1.5 text-xs">
                            {c.label}: <strong className="ml-1 tabular-nums">{money(c.amount)}</strong>
                        </Pill>
                    ))}
                </div>
            )}

            <Card
                title={isInv ? "Investments" : "Withdrawals"}
                actions={
                    <>
                        <ExportButtons data={exportRows} fileName={isInv ? "investments" : "withdrawals"} sheetName={isInv ? "Investments" : "Withdrawals"} showPrint={false} />
                        {canCreate && (
                            <button type="button" onClick={() => setOpen(true)} className={btn.primary}>
                                <Plus size={15} /> {isInv ? "New Investment" : "New Withdrawal"}
                            </button>
                        )}
                    </>
                }
            >
                {isLoading ? (
                    <LoadingBlock />
                ) : rows.length === 0 ? (
                    <EmptyState
                        icon={isInv ? PiggyBank : HandCoins}
                        title={isInv ? "No investment in this period" : "No withdrawal in this period"}
                        text={isInv ? "Record the money the owner or a partner puts into the business." : "Record every taka taken out of the account, with who took it and why."}
                    />
                ) : (
                    <>
                    <Pagination placement="top" currentPage={tablePg.currentPage} totalPages={tablePg.totalPages} onPageChange={tablePg.setCurrentPage} totalRecords={tablePg.totalRecords} indexOfFirstRecord={tablePg.indexOfFirstRecord} indexOfLastRecord={tablePg.indexOfLastRecord} pageSize={tablePg.pageSize} onPageSizeChange={tablePg.setPageSize} label="entries" className="border-b border-gray-100" />
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className={th}>Entry No.</th>
                                    <th className={th}>Date</th>
                                    <th className={th}>Name</th>
                                    {!isInv && <th className={th}>Type / Purpose</th>}
                                    <th className={th}>Paid Via</th>
                                    <th className={`${th} text-right`}>Amount</th>
                                    <th className={th}>Status</th>
                                    {canCancel && <th className={`${th} text-right`}>Action</th>}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {tablePg.currentRecords.map((e) => {
                                    const cancelled = e.status === "CANCELLED";
                                    return (
                                        <tr key={e.id} className={`align-top hover:bg-gray-50/70 ${cancelled ? "opacity-60" : ""}`}>
                                            <td className={`${td} font-mono text-xs font-semibold whitespace-nowrap`}>{e.entryNo}</td>
                                            <td className={`${td} whitespace-nowrap text-xs`}>
                                                {fmtDate(e.date)}
                                                {e.createdBy && <p className="text-[11px] text-gray-400">entered by {e.createdBy}</p>}
                                            </td>
                                            <td className={td}>
                                                <p className="font-semibold text-gray-900">{e.personName}</p>
                                                {e.employeeId && <p className="text-[11px] text-gray-500 font-mono">ID: {e.employeeId}</p>}
                                            </td>
                                            {!isInv && (
                                                <td className={`${td} max-w-[280px]`}>
                                                    <p className="text-xs font-semibold text-gray-600">{e.categoryLabel}</p>
                                                    <p className="text-sm text-gray-800">{e.purpose}</p>
                                                </td>
                                            )}
                                            <td className={`${td} text-xs whitespace-nowrap`}>
                                                {e.method}
                                                {e.reference && <p className="text-[11px] text-gray-400 font-mono">{e.reference}</p>}
                                            </td>
                                            <td className={`${td} text-right tabular-nums font-bold whitespace-nowrap ${isInv ? "text-emerald-700" : "text-rose-600"}`}>
                                                {isInv ? "+" : "−"}{money(e.amount)}
                                            </td>
                                            <td className={td}>
                                                {cancelled ? (
                                                    <>
                                                        <Pill className="bg-gray-100 text-gray-500 border-gray-200">Cancelled</Pill>
                                                        <p className="text-[11px] text-gray-500 mt-1 max-w-[200px]">
                                                            {fmtDateTime(e.cancelledAt)}{e.cancelledBy ? ` by ${e.cancelledBy}` : ""}{e.cancelReason ? ` · ${e.cancelReason}` : ""}
                                                        </p>
                                                    </>
                                                ) : (
                                                    <Pill className="bg-emerald-50 text-emerald-700 border-emerald-200">Active</Pill>
                                                )}
                                                {e.note && <p className="text-[11px] text-gray-500 mt-1 max-w-[200px]">{e.note}</p>}
                                            </td>
                                            {canCancel && (
                                                <td className={`${td} text-right`}>
                                                    {!cancelled && (
                                                        <button type="button" onClick={() => cancel(e)} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border border-gray-200 text-rose-600 hover:bg-rose-50 cursor-pointer">
                                                            <Ban size={13} /> Cancel
                                                        </button>
                                                    )}
                                                </td>
                                            )}
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    <Pagination
                        currentPage={tablePg.currentPage}
                        totalPages={tablePg.totalPages}
                        onPageChange={tablePg.setCurrentPage}
                        totalRecords={tablePg.totalRecords}
                        indexOfFirstRecord={tablePg.indexOfFirstRecord}
                        indexOfLastRecord={tablePg.indexOfLastRecord}
                        pageSize={tablePg.pageSize}
                        onPageSizeChange={tablePg.setPageSize}
                        label="entries"
                        className="border-t border-gray-100 px-4 py-3"
                        hideSize
                    />
                    </>
                )}
            </Card>

            <EntryModal type={type} open={open} onClose={() => setOpen(false)} onSaved={() => mutate()} />
        </>
    );
}

// ------------------------------------------------------------ cash statement
function StatementTab({ range }) {
    const { data, isLoading } = useSWR(`${API_URL}/api/accounting/funds/statement${query({ start: range.start, end: range.end })}`, fetcher, {
        revalidateOnFocus: false,
        keepPreviousData: true,
    });
    const s = data?.data;
    if (isLoading || !s) return <LoadingBlock />;

    const notBack = s.balanceWithoutInvestment < 0;
    const exportRows = s.monthly.map((m) => ({
        Month: monthLabel(m.month),
        "Opening Balance": m.opening,
        ...Object.fromEntries(FLOW_ROWS.map(([k, l, dir]) => [l, dir * m[k]])),
        "Net Change": m.net,
        "Closing Balance": m.closing,
    }));

    return (
        <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                <StatCard title="Account Balance" value={signed(s.closing)} hint={`Opening ${money(s.opening)} · ${rangeLabel(range)}`} icon={Wallet} tone="brand" />
                <StatCard title="Raw Investment (to date)" value={money(s.investmentToDate)} hint="Capital — never counted as profit" icon={PiggyBank} tone="blue" />
                <StatCard
                    title="Balance Without Investment"
                    value={signed(s.balanceWithoutInvestment)}
                    hint={notBack ? `${money(-s.balanceWithoutInvestment)} of the capital is not back yet` : "Earned by the business itself"}
                    icon={Scale}
                    tone={notBack ? "red" : "green"}
                />
                <StatCard title="Owner Drawings (to date)" value={money(s.ownerDrawingsToDate)} hint="Taken by the owner, inside Withdrawals" icon={HandCoins} tone="amber" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 mb-6">
                <Card title="Money In & Out" subtitle={rangeLabel(range)} className="lg:col-span-3">
                    <table className="w-full">
                        <tbody className="divide-y divide-gray-100">
                            <tr className="bg-gray-50">
                                <td className={`${td} font-semibold`}>Opening Balance</td>
                                <td className={`${td} text-right tabular-nums font-semibold`}>{signed(s.opening)}</td>
                            </tr>
                            {FLOW_ROWS.map(([k, l, dir]) => (
                                <tr key={k}>
                                    <td className={td}>
                                        <span className={`inline-block w-4 font-bold ${dir > 0 ? "text-emerald-600" : "text-rose-600"}`}>{dir > 0 ? "+" : "−"}</span>
                                        {l}
                                    </td>
                                    <td className={`${td} text-right tabular-nums ${s.period[k] ? (dir > 0 ? "text-emerald-700" : "text-rose-600") : "text-gray-400"}`}>
                                        {money(s.period[k])}
                                    </td>
                                </tr>
                            ))}
                            <tr className="bg-gray-50">
                                <td className={`${td} font-bold text-gray-900`}>Closing Balance</td>
                                <td className={`${td} text-right tabular-nums font-bold text-gray-900`}>{signed(s.closing)}</td>
                            </tr>
                            <tr>
                                <td className={`${td} text-gray-600`}>− Raw Investment (to date)</td>
                                <td className={`${td} text-right tabular-nums text-gray-600`}>{money(s.investmentToDate)}</td>
                            </tr>
                            <tr className={notBack ? "bg-rose-50/60" : "bg-emerald-50/60"}>
                                <td className={`${td} font-bold`}>Balance Without Investment</td>
                                <td className={`${td} text-right tabular-nums font-bold`}>{signed(s.balanceWithoutInvestment)}</td>
                            </tr>
                        </tbody>
                    </table>
                </Card>

                <div className="lg:col-span-2 space-y-6">
                    <Card title="This Period" bodyClass="p-5 space-y-3 text-sm">
                        <div className="flex justify-between"><span className="text-gray-600">Total In</span><strong className="tabular-nums text-emerald-700">{money(s.totalIn)}</strong></div>
                        <div className="flex justify-between"><span className="text-gray-600">Total Out</span><strong className="tabular-nums text-rose-600">{money(s.totalOut)}</strong></div>
                        <div className="flex justify-between pt-3 border-t border-gray-100">
                            <span className="text-gray-600">Business cash flow <span className="text-[11px] text-gray-400">(without investment)</span></span>
                            <strong className="tabular-nums">{signed(s.businessNet)}</strong>
                        </div>
                    </Card>
                    <Card title="Withdrawals by Type" bodyClass="p-5 space-y-2 text-sm">
                        {s.withdrawalsByCategory.every((c) => !c.amount) ? (
                            <p className="text-xs text-gray-400">No withdrawals in this period.</p>
                        ) : (
                            s.withdrawalsByCategory.filter((c) => c.amount).map((c) => (
                                <div key={c.category} className="flex justify-between">
                                    <span className="text-gray-600">{c.label}</span>
                                    <strong className="tabular-nums">{money(c.amount)}</strong>
                                </div>
                            ))
                        )}
                    </Card>
                </div>
            </div>

            <Card
                title="Month by Month"
                subtitle="Each month starts from the previous month's closing balance"
                actions={<ExportButtons data={exportRows} fileName="cash-statement" sheetName="Cash Statement" showPrint={false} />}
            >
                {s.monthly.length === 0 ? (
                    <EmptyState icon={CalendarRange} title="No money movement in this period" />
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className={th}>Month</th>
                                    <th className={`${th} text-right`}>Opening</th>
                                    <th className={`${th} text-right`}>Investment</th>
                                    <th className={`${th} text-right`}>Business In</th>
                                    <th className={`${th} text-right`}>Business Out</th>
                                    <th className={`${th} text-right`}>Withdrawals</th>
                                    <th className={`${th} text-right`}>Closing</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {s.monthly.map((m) => {
                                    const bizIn = m.collections + m.employeeSales + m.otherIncome;
                                    const bizOut = m.expenses + m.supplierPayments + m.courierCharges + m.refunds;
                                    return (
                                        <tr key={m.month} className="hover:bg-gray-50/70">
                                            <td className={`${td} font-semibold whitespace-nowrap`}>{monthLabel(m.month)}</td>
                                            <td className={`${td} text-right tabular-nums`}>{signed(m.opening)}</td>
                                            <td className={`${td} text-right tabular-nums text-blue-700`}>{m.investment ? `+${money(m.investment)}` : "—"}</td>
                                            <td className={`${td} text-right tabular-nums text-emerald-700`}>{bizIn ? `+${money(bizIn)}` : "—"}</td>
                                            <td className={`${td} text-right tabular-nums text-rose-600`}>{bizOut ? `−${money(bizOut)}` : "—"}</td>
                                            <td className={`${td} text-right tabular-nums text-amber-700`}>{m.withdrawals ? `−${money(m.withdrawals)}` : "—"}</td>
                                            <td className={`${td} text-right tabular-nums font-bold`}>{signed(m.closing)}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>
            <p className="text-[11px] text-gray-400 mt-3">
                Customer payments count on the order date, like the other accounting reports. A withdrawal used to pay a supplier should not also be entered as a supplier payment, or it is counted twice.
            </p>
        </>
    );
}

// ------------------------------------------------------------ page
export default function InvestmentPage() {
    const [tab, setTab] = useState("statement");
    const [range, setRange] = useState(initialRange("this_month"));
    const { hasPermission } = usePermission();
    const canCreate = hasPermission("accounting.fund_create");
    const canCancel = hasPermission("accounting.fund_cancel");

    return (
        <ProtectedRoute requiredPermission="accounting.fund_view">
            <div className="pb-12 text-gray-800">
                <PageHeader icon={Landmark} title="Investment & Withdrawal" subtitle="Owner capital, money taken out of the account, and the cash balance with and without investment">
                    <div className="w-full sm:w-64">
                        <DateRangePicker value={range} onChange={setRange} />
                    </div>
                </PageHeader>

                <div className="flex flex-wrap gap-2 mb-6 border-b border-gray-200">
                    {TABS.map((t) => {
                        const Icon = t.icon;
                        const active = tab === t.id;
                        return (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setTab(t.id)}
                                className={`inline-flex items-center gap-1.5 px-4 py-2.5 -mb-px text-sm font-semibold border-b-2 cursor-pointer transition-colors ${
                                    active ? "border-secound text-secound" : "border-transparent text-gray-500 hover:text-gray-800"
                                }`}
                            >
                                <Icon size={15} /> {t.label}
                            </button>
                        );
                    })}
                </div>

                {tab === "statement" ? (
                    <StatementTab range={range} />
                ) : (
                    <EntriesTab key={tab} type={tab} range={range} canCreate={canCreate} canCancel={canCancel} />
                )}
            </div>
        </ProtectedRoute>
    );
}
