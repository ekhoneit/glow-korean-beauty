"use client";

import { useState } from "react";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import useSWR from "swr";
import toast from "react-hot-toast";
import Swal from "sweetalert2";
import { BadgePercent, Plus, Trash2, Loader2, Search, Users, Package, Wallet, TrendingDown, Ban, X } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { apiClient } from "@/lib/apiClient";
import { fetcher } from "@/utils/authHeader";
import ExportButtons from "@/components/accounting/ExportButtons";
import { query, money, qty, fmtDateTime, rangeLabel } from "@/lib/inventory";
import {
    PageHeader, StatCard, Card, DateRangePicker, initialRange, LoadingBlock, EmptyState, Modal, ProductUnitPicker, UnitThumb, Pill,
    btn, input, label, th, td,
} from "@/components/inventory/InventoryUI";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

function useEmployeeSales(params) {
    const { data, isLoading, mutate } = useSWR(`${API_URL}/api/employee-sales${query(params)}`, fetcher, {
        revalidateOnFocus: false,
        keepPreviousData: true,
    });
    return { sales: data?.data || [], totals: data?.totals || null, isLoading: isLoading && !data, mutate };
}

function StatusPill({ status }) {
    return status === "CANCELLED"
        ? <Pill className="bg-gray-100 text-gray-500 border-gray-200">Cancelled</Pill>
        : <Pill className="bg-emerald-50 text-emerald-700 border-emerald-200">Completed</Pill>;
}

// ------------------------------------------------------------ new sale
function CreateSaleModal({ open, onClose, onSaved }) {
    const [employeeName, setEmployeeName] = useState("");
    const [employeeId, setEmployeeId] = useState("");
    const [lines, setLines] = useState([]);
    const [saving, setSaving] = useState(false);

    // a product picked twice adds to its line instead of a second row
    const add = (u) =>
        setLines((ls) =>
            ls.some((l) => l.key === u.key)
                ? ls.map((l) => (l.key === u.key ? { ...l, quantity: String((parseInt(l.quantity, 10) || 0) + 1) } : l))
                : [...ls, { ...u, stock: u.quantity, quantity: "1", unitPrice: String(u.price ?? "") }]
        );
    const upd = (key, k, v) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, [k]: v } : l)));

    const parsed = lines.map((l) => ({ ...l, q: parseInt(l.quantity, 10) || 0, p: l.unitPrice === "" ? NaN : Number(l.unitPrice) }));
    const total = parsed.reduce((s, l) => s + l.q * (Number.isFinite(l.p) ? l.p : 0), 0);
    const regular = parsed.reduce((s, l) => s + l.q * (Number(l.price) || 0), 0);

    const close = () => {
        setEmployeeName("");
        setEmployeeId("");
        setLines([]);
        onClose();
    };

    const save = async () => {
        if (employeeName.trim().length < 2) return toast.error("Enter the employee's name");
        if (!lines.length) return toast.error("Add at least one product");
        const badQty = parsed.find((l) => l.q < 1);
        if (badQty) return toast.error(`Enter a quantity for ${badQty.productName}`);
        const badPrice = parsed.find((l) => !Number.isFinite(l.p) || l.p < 0);
        if (badPrice) return toast.error(`Enter the price for ${badPrice.productName}`);
        setSaving(true);
        try {
            const res = await apiClient("/api/employee-sales", {
                method: "POST",
                body: JSON.stringify({
                    employeeName: employeeName.trim(),
                    employeeId: employeeId.trim(),
                    items: parsed.map((l) => ({ productId: l.productId, productVariantId: l.productVariantId, quantity: l.q, unitPrice: l.p })),
                }),
            });
            toast.success(res.message || "Employee sale saved");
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
            icon={BadgePercent}
            size="xl"
            title="New Employee Sale"
            subtitle="Products sold to a staff member at the price you set; stock is reduced right away"
            footer={
                <>
                    <span className="mr-auto text-sm text-gray-600">
                        Total: <strong className="text-gray-900 tabular-nums">{money(total)}</strong>
                        {regular > total && <span className="ml-2 text-xs text-gray-500">(website price {money(regular)} · staff discount {money(regular - total)})</span>}
                    </span>
                    <button type="button" onClick={close} className={btn.ghost}>Cancel</button>
                    <button type="button" onClick={save} disabled={saving} className={btn.primary}>
                        {saving && <Loader2 size={14} className="animate-spin" />} Save Sale
                    </button>
                </>
            }
        >
            <div className="p-6 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <label className={label}>Employee Name <span className="text-rose-500">*</span></label>
                        <input value={employeeName} onChange={(e) => setEmployeeName(e.target.value)} className={input} placeholder="e.g. Rahim Uddin" autoFocus maxLength={100} />
                    </div>
                    <div>
                        <label className={label}>Employee ID <span className="text-gray-400 font-normal">(optional)</span></label>
                        <input value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className={input} placeholder="e.g. EMP-012" maxLength={50} />
                    </div>
                </div>

                <ProductUnitPicker onSelect={add} placeholder="Search a product or variant by name or SKU…" showCost={false} />

                {lines.length === 0 ? (
                    <EmptyState icon={Package} title="No products added" text="Search above and add each product the employee is taking." />
                ) : (
                    <div className="border border-gray-200 rounded-lg overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className={th}>Product</th>
                                    <th className={`${th} text-right`}>Website Price</th>
                                    <th className={`${th} text-right w-24`}>Qty</th>
                                    <th className={`${th} text-right w-32`}>Employee Price</th>
                                    <th className={`${th} text-right`}>Line Total</th>
                                    <th className={`${th} text-right`}>Stock</th>
                                    <th className={th} />
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {parsed.map((l) => {
                                    const after = l.stock - l.q;
                                    return (
                                        <tr key={l.key}>
                                            <td className={td}>
                                                <div className="flex items-center gap-2.5">
                                                    <UnitThumb src={l.image} size={30} />
                                                    <div className="min-w-0">
                                                        <p className="font-medium text-gray-900 truncate max-w-[220px]">{l.productName}</p>
                                                        <p className="text-[11px] text-gray-500">
                                                            {l.variantLabel && <span className="text-violet-600 font-medium mr-1.5">{l.variantLabel}</span>}
                                                            {l.sku}
                                                        </p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className={`${td} text-right tabular-nums text-gray-500`}>{money(l.price)}</td>
                                            <td className={`${td} text-right`}>
                                                <input type="number" min="1" value={l.quantity} onChange={(e) => upd(l.key, "quantity", e.target.value)} className={`${input} py-1.5 text-right`} />
                                            </td>
                                            <td className={`${td} text-right`}>
                                                <input type="number" min="0" step="any" value={l.unitPrice} onChange={(e) => upd(l.key, "unitPrice", e.target.value)} className={`${input} py-1.5 text-right font-semibold`} />
                                            </td>
                                            <td className={`${td} text-right tabular-nums font-semibold text-gray-900 whitespace-nowrap`}>{money(l.q * (Number.isFinite(l.p) ? l.p : 0))}</td>
                                            <td className={`${td} text-right whitespace-nowrap tabular-nums text-xs`} title={after < 0 ? "Stock will go below zero, like an order for an out-of-stock product" : undefined}>
                                                <span className="text-gray-500">{qty(l.stock)}</span>
                                                <span className="text-gray-300 mx-1">→</span>
                                                <span className={`font-bold ${after < 0 ? "text-violet-700" : "text-gray-900"}`}>{qty(after)}</span>
                                            </td>
                                            <td className={`${td} text-right`}>
                                                <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="p-1.5 text-gray-400 hover:text-rose-600 cursor-pointer" aria-label="Remove">
                                                    <Trash2 size={15} />
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
                {parsed.some((l) => l.stock - l.q < 0) && (
                    <p className="text-xs text-violet-700">Some stock will go below zero. It is still sold and counted, the same as an order for an out-of-stock product.</p>
                )}
            </div>
        </Modal>
    );
}

// ------------------------------------------------------------ page
export default function EmployeeSalesPage() {
    const [range, setRange] = useState(initialRange("this_month"));
    const [status, setStatus] = useState("all");
    const [search, setSearch] = useState("");
    const [createOpen, setCreateOpen] = useState(false);
    const { hasPermission } = usePermission();
    const canCreate = hasPermission("employee_sale.create");
    const canCancel = hasPermission("employee_sale.cancel");

    const { sales, totals, isLoading, mutate } = useEmployeeSales({ start: range.start, end: range.end, status, search: search.trim() });

    const cancel = async (s) => {
        const ok = await Swal.fire({
            title: `Cancel ${s.saleNo}?`,
            text: `${s.totalQty} unit(s) go back to stock. This cannot be undone.`,
            input: "text",
            inputPlaceholder: "Reason (optional)",
            icon: "warning",
            showCancelButton: true,
            confirmButtonText: "Cancel Sale",
            cancelButtonText: "Keep",
            confirmButtonColor: "#e11d48",
        });
        if (!ok.isConfirmed) return;
        try {
            const res = await apiClient(`/api/employee-sales/${s.id}/cancel`, { method: "POST", body: JSON.stringify({ reason: ok.value || "" }) });
            toast.success(res.message || "Sale cancelled");
            mutate();
        } catch (e) {
            toast.error(e.message || "Could not cancel");
        }
    };

    const exportRows = sales.flatMap((s) =>
        s.items.map((i) => ({
            "Sale No": s.saleNo,
            Date: fmtDateTime(s.createdAt),
            "Employee Name": s.employeeName,
            "Employee ID": s.employeeId || "",
            Product: `${i.productName}${i.variantLabel ? ` (${i.variantLabel})` : ""}`,
            SKU: i.sku || "",
            Qty: i.quantity,
            "Website Price": i.regularPrice,
            "Employee Price": i.unitPrice,
            "Line Total": i.lineTotal,
            Status: s.status === "CANCELLED" ? "Cancelled" : "Completed",
            "Entered By": s.createdBy || "",
        }))
    );

    const t = totals || {};

    const tablePg = usePagination(sales || []);
    return (
        <ProtectedRoute requiredPermission="employee_sale.view">
            <div className="pb-12 text-gray-800">
                <PageHeader icon={BadgePercent} title="Employee Sales" subtitle="Products sold to staff at a special price — stock is reduced and logged in the stock ledger">
                    <ExportButtons data={exportRows} fileName="employee-sales" sheetName="Employee Sales" showPrint={false} />
                    {canCreate && (
                        <button type="button" onClick={() => setCreateOpen(true)} className={btn.primary}>
                            <Plus size={15} /> New Employee Sale
                        </button>
                    )}
                </PageHeader>

                <Card className="mb-6" bodyClass="p-5">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                            <label className={label}>Date Range</label>
                            <DateRangePicker value={range} onChange={setRange} />
                        </div>
                        <div>
                            <label className={label}>Search</label>
                            <div className="relative">
                                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                                <input value={search} onChange={(e) => setSearch(e.target.value)} className={`${input} pl-9 pr-8`} placeholder="Employee name or ID, sale no., product" />
                                {search && (
                                    <button type="button" onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer" aria-label="Clear search">
                                        <X size={14} />
                                    </button>
                                )}
                            </div>
                        </div>
                        <div>
                            <label className={label}>Status</label>
                            <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${input} cursor-pointer`}>
                                <option value="all">All</option>
                                <option value="COMPLETED">Completed</option>
                                <option value="CANCELLED">Cancelled</option>
                            </select>
                        </div>
                    </div>
                </Card>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                    <StatCard title="Sales" value={qty(t.sales || 0)} hint={`${t.employees || 0} employee(s) · ${rangeLabel(range)}`} icon={Users} tone="brand" />
                    <StatCard title="Units Sold" value={qty(t.units || 0)} hint="Taken out of stock" icon={Package} tone="blue" />
                    <StatCard title="Amount Charged" value={money(t.amount || 0)} hint={`Website price ${money(t.regularAmount || 0)}`} icon={Wallet} tone="green" />
                    <StatCard title="Staff Discount" value={money(t.discount || 0)} hint={`Margin over cost ${money(t.profit || 0)}`} icon={TrendingDown} tone="amber" />
                </div>

                <Card title="Employee Sales">
                    {isLoading ? (
                        <LoadingBlock />
                    ) : sales.length === 0 ? (
                        <EmptyState
                            icon={BadgePercent}
                            title="No employee sales in this period"
                            text="Record products sold to staff at a special price."
                            action={canCreate && <button type="button" onClick={() => setCreateOpen(true)} className={btn.primary}><Plus size={15} /> New Employee Sale</button>}
                        />
                    ) : (
                        <>
                        <Pagination placement="top" currentPage={tablePg.currentPage} totalPages={tablePg.totalPages} onPageChange={tablePg.setCurrentPage} totalRecords={tablePg.totalRecords} indexOfFirstRecord={tablePg.indexOfFirstRecord} indexOfLastRecord={tablePg.indexOfLastRecord} pageSize={tablePg.pageSize} onPageSizeChange={tablePg.setPageSize} label="sales" className="border-b border-gray-100" />
                        <div className="overflow-x-auto">
                            <table className="w-full">
                                <thead className="bg-gray-50 border-b border-gray-100">
                                    <tr>
                                        <th className={th}>Sale No.</th>
                                        <th className={th}>Date</th>
                                        <th className={th}>Employee</th>
                                        <th className={th}>Products</th>
                                        <th className={`${th} text-right`}>Website Price</th>
                                        <th className={`${th} text-right`}>Charged</th>
                                        <th className={th}>Status</th>
                                        {canCancel && <th className={`${th} text-right`}>Action</th>}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {tablePg.currentRecords.map((s) => {
                                        const cancelled = s.status === "CANCELLED";
                                        return (
                                            <tr key={s.id} className={`align-top hover:bg-gray-50/70 ${cancelled ? "opacity-60" : ""}`}>
                                                <td className={`${td} font-mono text-xs font-semibold whitespace-nowrap`}>{s.saleNo}</td>
                                                <td className={`${td} whitespace-nowrap text-xs`}>
                                                    {fmtDateTime(s.createdAt)}
                                                    {s.createdBy && <p className="text-[11px] text-gray-400">by {s.createdBy}</p>}
                                                </td>
                                                <td className={td}>
                                                    <p className="font-semibold text-gray-900">{s.employeeName}</p>
                                                    {s.employeeId && <p className="text-[11px] text-gray-500 font-mono">ID: {s.employeeId}</p>}
                                                </td>
                                                <td className={td}>
                                                    <ul className="space-y-1">
                                                        {s.items.map((i) => (
                                                            <li key={i.id} className="text-sm">
                                                                <span className="text-gray-900">{i.productName}</span>
                                                                {i.variantLabel && <span className="ml-1.5 text-xs text-violet-600 font-medium">{i.variantLabel}</span>}
                                                                <span className="ml-1.5 font-semibold tabular-nums">× {qty(i.quantity)}</span>
                                                                <span className="ml-1.5 text-xs text-gray-500 tabular-nums">
                                                                    @ {money(i.unitPrice)}
                                                                    {i.regularPrice > i.unitPrice && <span className="line-through ml-1 text-gray-400">{money(i.regularPrice)}</span>}
                                                                </span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                    {cancelled && (
                                                        <p className="text-[11px] text-gray-500 mt-1">
                                                            Cancelled {fmtDateTime(s.cancelledAt)}{s.cancelledBy ? ` by ${s.cancelledBy}` : ""}{s.cancelReason ? ` · ${s.cancelReason}` : ""}
                                                        </p>
                                                    )}
                                                </td>
                                                <td className={`${td} text-right tabular-nums text-gray-500 whitespace-nowrap`}>{money(s.regularAmount)}</td>
                                                <td className={`${td} text-right tabular-nums font-bold text-gray-900 whitespace-nowrap`}>
                                                    {money(s.totalAmount)}
                                                    {s.discount > 0 && <p className="text-[11px] font-medium text-amber-600">−{money(s.discount)} off</p>}
                                                </td>
                                                <td className={td}><StatusPill status={s.status} /></td>
                                                {canCancel && (
                                                    <td className={`${td} text-right`}>
                                                        {!cancelled && (
                                                            <button type="button" onClick={() => cancel(s)} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border border-gray-200 text-rose-600 hover:bg-rose-50 cursor-pointer">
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
                            label="sales"
                            className="border-t border-gray-100 px-4 py-3"
                            hideSize
                        />
                        </>
                    )}
                </Card>

                <CreateSaleModal open={createOpen} onClose={() => setCreateOpen(false)} onSaved={() => mutate()} />
            </div>
        </ProtectedRoute>
    );
}
