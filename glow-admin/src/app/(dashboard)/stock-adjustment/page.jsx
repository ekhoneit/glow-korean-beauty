"use client";

import { useMemo, useState } from "react";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import toast from "react-hot-toast";
import { SlidersHorizontal, Plus, Minus, Trash2, Loader2, TrendingDown, TrendingUp, Scale, PackageX, ClipboardList, PieChart } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { apiClient } from "@/lib/apiClient";
import ExportButtons from "@/components/accounting/ExportButtons";
import { useAdjustments, useLossReport, money, qty, fmtDate, todayBD, rangeLabel } from "@/lib/inventory";
import {
    InventoryNavTabs, PageHeader, StatCard, Card, DateRangePicker, initialRange, LoadingBlock, EmptyState, Modal, ProductUnitPicker, UnitThumb, Pill,
    btn, input, label, th, td,
} from "@/components/inventory/InventoryUI";
import { confirmAction } from "@/lib/confirm";

const DEFAULT_REASONS = {
    ADDITION: ["Stock Count Correction", "Found Stock", "Customer Return (manual)", "Gift / Free Stock Received", "Other"],
    SUBTRACTION: ["Damaged", "Expired", "Lost / Missing", "Theft", "Sample / Tester", "Gift / Promotion", "Personal Use", "Stock Count Correction", "Other"],
};

function TypePill({ type }) {
    return type === "ADDITION"
        ? <Pill className="bg-emerald-50 text-emerald-700 border-emerald-200"><Plus size={11} className="mr-0.5" />Addition</Pill>
        : <Pill className="bg-rose-50 text-rose-700 border-rose-200"><Minus size={11} className="mr-0.5" />Subtraction</Pill>;
}

function CreateAdjustmentModal({ open, onClose, onSaved, reasons }) {
    const [lines, setLines] = useState([]);
    const [date, setDate] = useState(todayBD());
    const [note, setNote] = useState("");
    const [saving, setSaving] = useState(false);

    const add = (u) => {
        setLines((ls) => (ls.some((l) => l.key === u.key) ? ls : [...ls, { ...u, stock: u.quantity, type: "SUBTRACTION", reason: reasons.SUBTRACTION[0], quantity: "1" }]));
    };
    const upd = (key, k, v) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, [k]: v, ...(k === "type" ? { reason: reasons[v][0] } : {}) } : l)));
    const lossValue = lines.filter((l) => l.type === "SUBTRACTION").reduce((s, l) => s + (parseInt(l.quantity, 10) || 0) * (l.costPrice || 0), 0);

    const close = () => { setLines([]); setNote(""); setDate(todayBD()); onClose(); };

    const save = async () => {
        if (!lines.length) return toast.error("Add at least one product");
        const bad = lines.find((l) => !(parseInt(l.quantity, 10) >= 1));
        if (bad) return toast.error(`Enter a quantity for ${bad.productName}`);
        const goesNegative = lines.find((l) => l.type === "SUBTRACTION" && l.stock - parseInt(l.quantity, 10) < 0);
        if (goesNegative && !(await confirmAction({ title: "Stock will go below zero", text: `${goesNegative.productName} will go below zero (${l2(goesNegative)}). Save anyway?`, confirmText: "Save anyway" }))) return;
        setSaving(true);
        try {
            const res = await apiClient("/api/inventory/adjustments", {
                method: "POST",
                body: JSON.stringify({ date, note, items: lines.map((l) => ({ productId: l.productId, productVariantId: l.productVariantId, type: l.type, reason: l.reason, quantity: parseInt(l.quantity, 10) })) }),
            });
            toast.success(res.message);
            onSaved?.();
            close();
        } catch (e) {
            toast.error(e.message);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            open={open}
            onClose={close}
            icon={SlidersHorizontal}
            size="xl"
            title="Create Stock Adjustment"
            subtitle="Correct stock for damage, expiry, loss or a physical count"
            footer={
                <>
                    <span className="mr-auto text-sm text-gray-600">Loss value at cost: <strong className="text-rose-600 tabular-nums">{money(lossValue)}</strong></span>
                    <button type="button" onClick={close} className={btn.ghost}>Cancel</button>
                    <button type="button" onClick={save} disabled={saving} className={btn.primary}>{saving && <Loader2 size={14} className="animate-spin" />} Save Adjustment</button>
                </>
            }
        >
            <div className="p-6 space-y-5">
                <ProductUnitPicker onSelect={add} placeholder="Search a product or variant to adjust…" autoFocus />
                {lines.length === 0 ? (
                    <EmptyState icon={SlidersHorizontal} title="No products added" text="Add every product whose stock you need to correct." />
                ) : (
                    <div className="border border-gray-200 rounded-lg overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className={th}>Product</th>
                                    <th className={th}>Type</th>
                                    <th className={th}>Reason</th>
                                    <th className={`${th} text-right w-24`}>Qty</th>
                                    <th className={`${th} text-right`}>Stock</th>
                                    <th className={th} />
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {lines.map((l) => {
                                    const q = parseInt(l.quantity, 10) || 0;
                                    const after = l.type === "ADDITION" ? l.stock + q : l.stock - q;
                                    return (
                                        <tr key={l.key}>
                                            <td className={td}>
                                                <div className="flex items-center gap-2.5">
                                                    <UnitThumb src={l.image} size={30} />
                                                    <div className="min-w-0">
                                                        <p className="font-medium text-gray-900 truncate max-w-[200px]">{l.productName}</p>
                                                        {l.variantLabel && <p className="text-[11px] text-violet-600 font-medium">{l.variantLabel}</p>}
                                                    </div>
                                                </div>
                                            </td>
                                            <td className={td}>
                                                <div className="inline-flex rounded border border-gray-200 overflow-hidden text-xs font-semibold">
                                                    <button type="button" onClick={() => upd(l.key, "type", "ADDITION")} className={`px-2.5 py-1.5 cursor-pointer ${l.type === "ADDITION" ? "bg-emerald-600 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}>+ Add</button>
                                                    <button type="button" onClick={() => upd(l.key, "type", "SUBTRACTION")} className={`px-2.5 py-1.5 cursor-pointer ${l.type === "SUBTRACTION" ? "bg-rose-600 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}>− Remove</button>
                                                </div>
                                            </td>
                                            <td className={td}>
                                                <select value={l.reason} onChange={(e) => upd(l.key, "reason", e.target.value)} className={`${input} py-1.5 cursor-pointer min-w-40`}>
                                                    {reasons[l.type].map((r) => <option key={r}>{r}</option>)}
                                                </select>
                                            </td>
                                            <td className={`${td} text-right`}>
                                                <input type="number" min="1" value={l.quantity} onChange={(e) => upd(l.key, "quantity", e.target.value)} className={`${input} py-1.5 text-right`} />
                                            </td>
                                            <td className={`${td} text-right whitespace-nowrap tabular-nums text-xs`}>
                                                <span className="text-gray-500">{qty(l.stock)}</span>
                                                <span className="text-gray-300 mx-1">→</span>
                                                <span className={`font-bold ${after < 0 ? "text-violet-700" : "text-gray-900"}`}>{qty(after)}</span>
                                            </td>
                                            <td className={`${td} text-right`}>
                                                <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="p-1.5 text-gray-400 hover:text-rose-600 cursor-pointer" aria-label="Remove"><Trash2 size={15} /></button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                        <label className={label}>Date</label>
                        <input type="date" value={date} max={todayBD()} onChange={(e) => setDate(e.target.value)} className={input} />
                    </div>
                    <div className="sm:col-span-2">
                        <label className={label}>Note</label>
                        <input value={note} onChange={(e) => setNote(e.target.value)} className={input} placeholder="e.g. Monthly stock count, rack 3" />
                    </div>
                </div>
            </div>
        </Modal>
    );
}
const l2 = (l) => `${qty(l.stock)} − ${l.quantity}`;

function LossReport({ params }) {
    const { report, isLoading } = useLossReport(params);
    if (isLoading || !report) return <Card><LoadingBlock text="Building loss report…" /></Card>;
    const maxReason = Math.max(1, ...report.byReason.map((r) => r.value));
    const exportRows = report.lines.map((i) => ({
        Date: fmtDate(i.adjustment.date), Adjustment: i.adjustment.adjustmentNo, Product: `${i.productName}${i.variantLabel ? ` (${i.variantLabel})` : ""}`,
        Reason: i.reason, Qty: i.quantity, "Unit Cost": i.unitCost, "Loss Value": i.lineValue, By: i.adjustment.createdBy || "",
    }));
    return (
        <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard title="Units Lost" value={qty(report.lossQty)} hint="Removed by adjustments" icon={PackageX} tone="red" />
                <StatCard title="Loss Value" value={money(report.lossValue)} hint="At cost price when removed" icon={TrendingDown} tone="red" />
                <StatCard title="Stock Found / Added" value={money(report.gainValue)} hint={`${qty(report.gainQty)} unit(s) added`} icon={TrendingUp} tone="green" />
                <StatCard title="Net Effect" value={money(report.netValue, { sign: true })} hint="Added − lost" icon={Scale} tone={report.netValue < 0 ? "red" : "green"} />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card title="Loss by Reason" subtitle="Where stock value is going">
                    {report.byReason.length === 0 ? <EmptyState icon={PieChart} title="No losses in this period" /> : (
                        <ul className="p-5 space-y-4">
                            {report.byReason.map((r) => (
                                <li key={r.reason}>
                                    <div className="flex items-center justify-between text-sm mb-1.5">
                                        <span className="font-medium text-gray-800">{r.reason}</span>
                                        <span className="tabular-nums"><span className="text-gray-500 text-xs mr-2">{qty(r.quantity)} units</span><strong>{money(r.value)}</strong></span>
                                    </div>
                                    <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                                        <div className="h-full rounded-full bg-rose-500" style={{ width: `${(r.value / maxReason) * 100}%` }} />
                                    </div>
                                    <p className="text-[10px] text-gray-400 mt-1">{report.lossValue ? ((r.value / report.lossValue) * 100).toFixed(1) : 0}% of loss value · {r.entries} entr{r.entries === 1 ? "y" : "ies"}</p>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
                <Card title="Top Lost Products" subtitle="Highest loss value first">
                    {report.byProduct.length === 0 ? <EmptyState icon={PackageX} title="No losses in this period" /> : (
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr><th className={th}>Product</th><th className={`${th} text-right`}>Qty</th><th className={`${th} text-right`}>Loss Value</th></tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {report.byProduct.slice(0, 10).map((p) => (
                                    <tr key={`${p.productId}-${p.productVariantId || 0}`}>
                                        <td className={td}>{p.productName}{p.variantLabel && <span className="ml-1.5 text-xs text-violet-600 font-medium">{p.variantLabel}</span>}</td>
                                        <td className={`${td} text-right tabular-nums`}>{qty(p.quantity)}</td>
                                        <td className={`${td} text-right tabular-nums font-semibold text-rose-600`}>{money(p.value)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </Card>
            </div>
            <Card title="Loss Details" subtitle="Every unit removed by an adjustment" actions={<ExportButtons data={exportRows} fileName="stock-loss-report" sheetName="Loss Report" />}>
                {report.lines.length === 0 ? <EmptyState title="No losses in this period" /> : (
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className={th}>Date</th><th className={th}>Adjustment</th><th className={th}>Product</th><th className={th}>Reason</th><th className={th}>By</th>
                                    <th className={`${th} text-right`}>Qty</th><th className={`${th} text-right`}>Unit Cost</th><th className={`${th} text-right`}>Loss</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {report.lines.map((i) => (
                                    <tr key={i.id}>
                                        <td className={`${td} whitespace-nowrap`}>{fmtDate(i.adjustment.date)}</td>
                                        <td className={`${td} font-mono text-xs`}>{i.adjustment.adjustmentNo}</td>
                                        <td className={td}>{i.productName}{i.variantLabel && <span className="ml-1.5 text-xs text-violet-600 font-medium">{i.variantLabel}</span>}</td>
                                        <td className={`${td} text-xs`}>{i.reason}</td>
                                        <td className={`${td} text-xs text-gray-500`}>{i.adjustment.createdBy || "—"}</td>
                                        <td className={`${td} text-right tabular-nums`}>{qty(i.quantity)}</td>
                                        <td className={`${td} text-right tabular-nums`}>{money(i.unitCost)}</td>
                                        <td className={`${td} text-right tabular-nums font-semibold text-rose-600`}>{money(i.lineValue)}</td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot className="bg-gray-50 border-t-2 border-gray-200 font-bold text-sm">
                                <tr>
                                    <td className={td} colSpan={5}>Total</td>
                                    <td className={`${td} text-right tabular-nums`}>{qty(report.lossQty)}</td>
                                    <td className={td} />
                                    <td className={`${td} text-right tabular-nums text-rose-600`}>{money(report.lossValue)}</td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                )}
            </Card>
        </div>
    );
}

export default function StockAdjustmentPage() {
    const [tab, setTab] = useState("adjustments");
    const [range, setRange] = useState(initialRange("last_30"));
    const [type, setType] = useState("all");
    const [reason, setReason] = useState("all");
    const [product, setProduct] = useState(null);
    const [createOpen, setCreateOpen] = useState(false);
    const { hasPermission } = usePermission();
    const canManage = hasPermission(["stock_adjustment.update_stock", "manage_stock.update"]);

    const params = { start: range.start, end: range.end, type, reason, productId: product?.productId };
    const { adjustments, reasons: serverReasons, isLoading, mutate } = useAdjustments(params);
    const reasons = serverReasons || DEFAULT_REASONS;
    const reasonOptions = useMemo(() => (type === "all" ? [...new Set([...reasons.SUBTRACTION, ...reasons.ADDITION])] : reasons[type]), [type, reasons]);

    const remove = async (a) => {
        if (!(await confirmAction({ title: `Delete ${a.adjustmentNo}?`, text: "The stock change will be reversed.", confirmText: "Delete" }))) return;
        try {
            const res = await apiClient(`/api/inventory/adjustments/${a.id}`, { method: "DELETE" });
            toast.success(res.message);
            mutate();
        } catch (e) {
            toast.error(e.message);
        }
    };

    const totals = adjustments.reduce((t, a) => ({ added: t.added + a.addedQty, removed: t.removed + a.removedQty, loss: t.loss + a.lossValue }), { added: 0, removed: 0, loss: 0 });
    const exportRows = adjustments.flatMap((a) => a.items.map((i) => ({
        No: a.adjustmentNo, Date: fmtDate(a.date), Type: i.type, Reason: i.reason, Product: `${i.productName}${i.variantLabel ? ` (${i.variantLabel})` : ""}`,
        Qty: i.quantity, "Unit Cost": i.unitCost, Value: i.lineValue, "Added By": a.createdBy || "", Note: a.note || "",
    })));

    const tablePg = usePagination(adjustments || []);
    return (
        <ProtectedRoute requiredPermission={["stock_adjustment.view", "manage_stock.view"]}>
            <div className="pb-12 text-gray-800">
                <InventoryNavTabs />
                <PageHeader icon={SlidersHorizontal} title="Stock Adjustment" subtitle="Add or remove stock with a reason — every change is logged in the stock ledger">
                    {tab === "adjustments" && <ExportButtons data={exportRows} fileName="stock-adjustments" sheetName="Adjustments" showPrint={false} />}
                    {canManage && <button type="button" onClick={() => setCreateOpen(true)} className={btn.primary}><Plus size={15} /> Create Adjustment</button>}
                </PageHeader>

                <div className="inline-flex bg-white border border-gray-200 rounded-lg p-1 mb-6 shadow-2xs">
                    {[["adjustments", "Adjustments", ClipboardList], ["loss", "Loss Report", TrendingDown]].map(([k, t, Icon]) => (
                        <button key={k} type="button" onClick={() => setTab(k)} className={`flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold cursor-pointer transition-colors ${tab === k ? (k === "loss" ? "bg-rose-600 text-white" : "bg-secound text-white") : "text-gray-600 hover:bg-gray-100"}`}>
                            <Icon size={14} /> {t}
                        </button>
                    ))}
                </div>

                <Card className="mb-6" bodyClass="p-5">
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                        <div>
                            <label className={label}>Date Range</label>
                            <DateRangePicker value={range} onChange={setRange} />
                        </div>
                        <div>
                            <label className={label}>Product</label>
                            <ProductUnitPicker selected={product} onSelect={setProduct} onClear={() => setProduct(null)} placeholder="Any product" showCost={false} />
                        </div>
                        {tab === "adjustments" && (
                            <div>
                                <label className={label}>Type</label>
                                <select value={type} onChange={(e) => { setType(e.target.value); setReason("all"); }} className={`${input} cursor-pointer`}>
                                    <option value="all">All</option>
                                    <option value="ADDITION">Addition</option>
                                    <option value="SUBTRACTION">Subtraction</option>
                                </select>
                            </div>
                        )}
                        <div>
                            <label className={label}>Reason</label>
                            <select value={reason} onChange={(e) => setReason(e.target.value)} className={`${input} cursor-pointer`}>
                                <option value="all">All</option>
                                {(tab === "loss" ? reasons.SUBTRACTION : reasonOptions).map((r) => <option key={r}>{r}</option>)}
                            </select>
                        </div>
                    </div>
                </Card>

                {tab === "loss" ? (
                    <LossReport params={{ start: range.start, end: range.end, reason, productId: product?.productId }} />
                ) : (
                    <>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                            <StatCard title="Units Added" value={qty(totals.added, { sign: true })} hint={rangeLabel(range)} icon={TrendingUp} tone="green" />
                            <StatCard title="Units Removed" value={qty(-totals.removed)} hint={`${adjustments.length} adjustment(s)`} icon={TrendingDown} tone="red" />
                            <StatCard title="Loss Value" value={money(totals.loss)} hint="Removed units at cost" icon={PackageX} tone="amber" footer={<button type="button" onClick={() => setTab("loss")} className="text-rose-600 font-semibold hover:underline cursor-pointer">Open loss report →</button>} />
                        </div>
                        <Card title="Adjustments">
                            {isLoading ? <LoadingBlock /> : adjustments.length === 0 ? (
                                <EmptyState icon={SlidersHorizontal} title="No adjustments in this period" text="Use an adjustment for damaged, expired or lost items, or after a stock count." action={canManage && <button type="button" onClick={() => setCreateOpen(true)} className={btn.primary}><Plus size={15} /> Create Adjustment</button>} />
                            ) : (
                                <>
                                <Pagination placement="top" currentPage={tablePg.currentPage} totalPages={tablePg.totalPages} onPageChange={tablePg.setCurrentPage} totalRecords={tablePg.totalRecords} indexOfFirstRecord={tablePg.indexOfFirstRecord} indexOfLastRecord={tablePg.indexOfLastRecord} pageSize={tablePg.pageSize} onPageSizeChange={tablePg.setPageSize} label="adjustments" className="border-b border-gray-100" />
                                <div className="overflow-x-auto">
                                    <table className="w-full">
                                        <thead className="bg-gray-50 border-b border-gray-100">
                                            <tr>
                                                <th className={th}>No.</th>
                                                <th className={th}>Date</th>
                                                <th className={th}>Items</th>
                                                <th className={th}>Added By</th>
                                                <th className={th}>Note</th>
                                                <th className={`${th} text-right`}>Loss Value</th>
                                                {canManage && <th className={`${th} text-right`}>Action</th>}
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100">
                                            {tablePg.currentRecords.map((a) => (
                                                <tr key={a.id} className="hover:bg-gray-50/70 align-top">
                                                    <td className={`${td} font-mono text-xs font-semibold`}>{a.adjustmentNo}</td>
                                                    <td className={`${td} whitespace-nowrap`}>{fmtDate(a.date)}</td>
                                                    <td className={td}>
                                                        <ul className="space-y-1.5">
                                                            {a.items.map((i) => (
                                                                <li key={i.id} className="flex flex-wrap items-center gap-2 text-sm">
                                                                    <TypePill type={i.type} />
                                                                    <span className="text-gray-900">{i.productName}</span>
                                                                    {i.variantLabel && <span className="text-xs text-violet-600 font-medium">{i.variantLabel}</span>}
                                                                    <span className="font-semibold tabular-nums">× {qty(i.quantity)}</span>
                                                                    <span className="text-[11px] text-gray-500">· {i.reason}</span>
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    </td>
                                                    <td className={`${td} text-xs text-gray-600`}>{a.createdBy || "—"}</td>
                                                    <td className={`${td} text-xs text-gray-500 max-w-xs`}>{a.note || "—"}</td>
                                                    <td className={`${td} text-right tabular-nums font-semibold ${a.lossValue ? "text-rose-600" : "text-gray-300"}`}>{a.lossValue ? money(a.lossValue) : "—"}</td>
                                                    {canManage && (
                                                        <td className={`${td} text-right`}>
                                                            <button type="button" onClick={() => remove(a)} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border border-gray-200 text-rose-600 hover:bg-rose-50 cursor-pointer"><Trash2 size={13} /> Reverse</button>
                                                        </td>
                                                    )}
                                                </tr>
                                            ))}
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
                                    label="adjustments"
                                    className="border-t border-gray-100 px-4 py-3"
                                    hideSize
                                />
                                </>
                            )}
                        </Card>
                    </>
                )}

                <CreateAdjustmentModal open={createOpen} onClose={() => setCreateOpen(false)} onSaved={() => mutate()} reasons={reasons} />
            </div>
        </ProtectedRoute>
    );
}
