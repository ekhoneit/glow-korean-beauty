"use client";

import PartialPendingAlert from "@/components/shared/PartialPendingAlert";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import { useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { Truck, Wallet, TrendingUp, TrendingDown, Search, X, Info } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { fetcher } from "@/utils/authHeader";
import ExportButtons from "@/components/accounting/ExportButtons";
import { query, money, fmtDateTime, rangeLabel } from "@/lib/inventory";
import { PageHeader, StatCard, Card, DateRangePicker, initialRange, LoadingBlock, EmptyState, Pill, input, label, th, td } from "@/components/inventory/InventoryUI";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

const STAGES = { delivered: "Delivered", returned: "Returned", inTransit: "In Transit" };
const STAGE_PILL = {
    delivered: "bg-emerald-50 text-emerald-700 border-emerald-200",
    returned: "bg-rose-50 text-rose-700 border-rose-200",
    inTransit: "bg-sky-50 text-sky-700 border-sky-200",
};
const SOURCES = {
    courier: { label: "From Courier", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", tip: "Reported by the courier (Steadfast webhook)" },
    booking: { label: "From Courier", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", tip: "Given by the courier when the parcel was booked (Pathao)" },
    manual: { label: "Manual", cls: "bg-violet-50 text-violet-700 border-violet-200", tip: "Typed by an admin; replaced as soon as the courier reports its charge" },
    pending: { label: "Waiting", cls: "bg-gray-100 text-gray-500 border-gray-200", tip: "The courier has not sent its charge yet; left out of the totals" },
};

const signed = (n) =>
    n === null || n === undefined ? <span className="text-gray-400">—</span> : (
        <span className={n < 0 ? "text-rose-600" : n > 0 ? "text-emerald-700" : "text-gray-700"}>{n > 0 ? "+" : ""}{money(n)}</span>
    );

export default function DeliveryMarginPage() {
    const [range, setRange] = useState(initialRange("this_month"));
    const [courier, setCourier] = useState("all");
    const [stage, setStage] = useState("all");
    const [search, setSearch] = useState("");

    const params = { start: range.start, end: range.end, courier: courier === "all" ? "" : courier, stage: stage === "all" ? "" : stage };
    const { data, isLoading } = useSWR(`${API_URL}/api/accounting/reports/delivery-margin${query(params)}`, fetcher, { revalidateOnFocus: false, keepPreviousData: true });
    const all = data?.data || [];
    const t = data?.totals || {};
    const q = search.trim().toLowerCase();
    const rows = q
        ? all.filter((r) => [r.orderNumber, r.consignmentId, r.trackingCode, r.recipientName].some((v) => String(v || "").toLowerCase().includes(q)))
        : all;
    const waiting = (t.parcels || 0) - (t.withCharge || 0);

    const exportRows = rows.map((r) => ({
        Order: r.orderNumber,
        Courier: r.courier,
        "Consignment ID": r.consignmentId || "",
        Dispatched: fmtDateTime(r.createdAt),
        Area: r.zoneLabel,
        Status: STAGES[r.stage],
        "Customer Delivery Charge": r.customerCharge,
        "Customer Paid (delivery)": r.customerPaid,
        "Courier Charge": r.courierCharge ?? "",
        "Charge Source": SOURCES[r.chargeSource]?.label || r.chargeSource,
        Profit: r.margin ?? "",
    }));

    const tablePg = usePagination(rows);
    return (
        <ProtectedRoute requiredPermission="accounting.view">
            <div className="pb-12 text-gray-800">
                <PageHeader icon={Truck} title="Delivery Charge Profit" subtitle="What customers paid for delivery against what the courier billed — the difference is yours">
                    <ExportButtons data={exportRows} fileName="delivery-charge-profit" sheetName="Delivery Profit" showPrint={false} />
                </PageHeader>

                <PartialPendingAlert className="mb-6" />

                <Card className="mb-6" bodyClass="p-5">
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                        <div>
                            <label className={label}>Dispatch Date</label>
                            <DateRangePicker value={range} onChange={setRange} />
                        </div>
                        <div>
                            <label className={label}>Courier</label>
                            <select value={courier} onChange={(e) => setCourier(e.target.value)} className={`${input} cursor-pointer`}>
                                <option value="all">All Couriers</option>
                                <option value="STEADFAST">Steadfast</option>
                                <option value="PATHAO">Pathao</option>
                            </select>
                        </div>
                        <div>
                            <label className={label}>Status</label>
                            <select value={stage} onChange={(e) => setStage(e.target.value)} className={`${input} cursor-pointer`}>
                                <option value="all">All</option>
                                {Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className={label}>Search</label>
                            <div className="relative">
                                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                                <input value={search} onChange={(e) => setSearch(e.target.value)} className={`${input} pl-9 pr-8`} placeholder="Order, consignment, customer" />
                                {search && (
                                    <button type="button" onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer" aria-label="Clear search">
                                        <X size={14} />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </Card>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                    <StatCard title="Customers Paid" value={money(t.customerPaid || 0)} hint={`${t.withCharge || 0} parcel(s) · ${rangeLabel(range)}`} icon={Wallet} tone="blue" />
                    <StatCard title="Courier Charged" value={money(t.courierCharge || 0)} hint={waiting > 0 ? `${waiting} parcel(s) waiting for the courier's charge` : "As billed by the courier"} icon={Truck} tone="amber" />
                    <StatCard title="Delivery Profit" value={signed(t.margin || 0)} hint="Customers paid − courier charged" icon={(t.margin || 0) < 0 ? TrendingDown : TrendingUp} tone={(t.margin || 0) < 0 ? "red" : "green"} />
                    <StatCard
                        title="Per Parcel"
                        value={signed(t.withCharge ? Math.round((t.margin / t.withCharge) * 100) / 100 : 0)}
                        hint="Average of parcels with a courier charge"
                        icon={TrendingUp}
                        tone="brand"
                    />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
                    {[
                        ["By Status", (data?.byStage || []).map((g) => ({ ...g, label: STAGES[g.key] }))],
                        ["By Courier", data?.byCourier || []],
                        ["By Area", data?.byZone || []],
                    ].map(([title, groups]) => (
                        <Card key={title} title={title} bodyClass="divide-y divide-gray-100">
                            {groups.filter((g) => g.parcels).length === 0 ? (
                                <p className="p-5 text-xs text-gray-400">No parcels.</p>
                            ) : (
                                groups.filter((g) => g.parcels).map((g) => (
                                    <div key={g.key} className="px-5 py-3 flex items-center justify-between text-sm">
                                        <div>
                                            <p className="font-semibold text-gray-900">{g.label}</p>
                                            <p className="text-[11px] text-gray-500">{g.parcels} parcel(s) · paid {money(g.customerPaid)} · courier {money(g.courierCharge)}</p>
                                        </div>
                                        <strong className="tabular-nums">{signed(g.margin)}</strong>
                                    </div>
                                ))
                            )}
                        </Card>
                    ))}
                </div>

                <Card title="Parcels">
                    {isLoading ? (
                        <LoadingBlock />
                    ) : rows.length === 0 ? (
                        <EmptyState icon={Truck} title="No parcels in this period" text="Parcels show here once they are sent to Steadfast or Pathao." />
                    ) : (
                        <>
                        <Pagination placement="top" currentPage={tablePg.currentPage} totalPages={tablePg.totalPages} onPageChange={tablePg.setCurrentPage} totalRecords={tablePg.totalRecords} indexOfFirstRecord={tablePg.indexOfFirstRecord} indexOfLastRecord={tablePg.indexOfLastRecord} pageSize={tablePg.pageSize} onPageSizeChange={tablePg.setPageSize} label="parcels" className="border-b border-gray-100" />
                        <div className="overflow-x-auto">
                            <table className="w-full">
                                <thead className="bg-gray-50 border-b border-gray-100">
                                    <tr>
                                        <th className={th}>Order</th>
                                        <th className={th}>Courier</th>
                                        <th className={th}>Area</th>
                                        <th className={th}>Status</th>
                                        <th className={`${th} text-right`}>Customer Paid</th>
                                        <th className={`${th} text-right`}>Courier Charge</th>
                                        <th className={`${th} text-right`}>Profit</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {tablePg.currentRecords.map((r) => {
                                        const src = SOURCES[r.chargeSource] || SOURCES.pending;
                                        return (
                                            <tr key={r.id} className="hover:bg-gray-50/70">
                                                <td className={td}>
                                                    <Link href={`/online-order?search=${encodeURIComponent(r.orderNumber || "")}`} className="font-semibold text-gray-900 hover:text-secound">
                                                        #{r.orderNumber}
                                                    </Link>
                                                    <p className="text-[11px] text-gray-400">{fmtDateTime(r.createdAt)}</p>
                                                </td>
                                                <td className={`${td} text-xs`}>
                                                    <p className="font-semibold">{r.courier === "STEADFAST" ? "Steadfast" : r.courier === "PATHAO" ? "Pathao" : r.courier}</p>
                                                    {r.consignmentId && <p className="font-mono text-gray-500">{r.consignmentId}</p>}
                                                </td>
                                                <td className={`${td} text-xs whitespace-nowrap`}>{r.zoneLabel}</td>
                                                <td className={td}><Pill className={STAGE_PILL[r.stage]}>{STAGES[r.stage]}</Pill></td>
                                                <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
                                                    {money(r.customerPaid)}
                                                    {r.stage === "returned" && r.customerCharge > 0 && <p className="text-[11px] text-gray-400">charged {money(r.customerCharge)}</p>}
                                                </td>
                                                <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
                                                    {r.courierCharge === null ? <span className="text-gray-400">—</span> : money(r.courierCharge)}
                                                    <p className="mt-0.5" title={src.tip}><Pill className={`${src.cls} text-[10px]`}>{src.label}</Pill></p>
                                                </td>
                                                <td className={`${td} text-right tabular-nums font-bold whitespace-nowrap`}>{signed(r.margin)}</td>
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
                            label="parcels"
                            className="border-t border-gray-100 px-4 py-3"
                            hideSize
                        />
                        </>
                    )}
                </Card>

                <p className="flex items-start gap-1.5 text-[11px] text-gray-500 mt-3">
                    <Info size={13} className="shrink-0 mt-px" />
                    The courier charge is taken only from the courier: Steadfast sends it in its delivery_status webhook, Pathao when the parcel is booked.
                    A newer figure from the courier always replaces the old one. Parcels still waiting for it are left out of the totals.
                    A returned parcel earns only what the customer actually paid (advance or return fee).
                </p>
            </div>
        </ProtectedRoute>
    );
}
