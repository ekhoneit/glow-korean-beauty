"use client";

// Combo packs in inventory: a combo has no stock of its own. Selling one takes stock from each
// single product inside it, so this shows those products, their stock and how many full sets they make.
import Link from "next/link";
import { Layers, Package } from "lucide-react";
import { Card } from "@/components/inventory/InventoryUI";
import { useInventoryCombos } from "@/lib/inventory";

const n = (v) => Number(v || 0).toLocaleString("en-US");

function setsTone(sets) {
    if (sets <= 0) return "bg-rose-50 text-rose-700 border-rose-200";
    if (sets <= 10) return "bg-amber-50 text-amber-700 border-amber-200";
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
}

export default function ComboStockCard({ className = "" }) {
    const { combos, isLoading } = useInventoryCombos();
    if (isLoading || !combos.length) return null;
    return (
        <Card
            className={className}
            title={
                <span className="inline-flex items-center gap-2">
                    <Layers size={16} className="text-secound" /> Combo Packs
                </span>
            }
            subtitle="A combo has no stock of its own. Each combo sold takes stock from the single products inside it, so change their stock, not the combo's."
        >
            <div className="divide-y divide-gray-100">
                {combos.map((c) => (
                    <div key={c.id} className="p-4 sm:p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                                {c.image ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={c.image} alt="" className="w-11 h-11 rounded-lg object-cover border border-gray-200 shrink-0" />
                                ) : (
                                    <div className="w-11 h-11 rounded-lg bg-gray-100 flex items-center justify-center shrink-0"><Package size={18} className="text-gray-400" /></div>
                                )}
                                <div className="min-w-0">
                                    <p className="font-semibold text-gray-900 leading-snug">{c.productName}</p>
                                    <p className="text-[11px] text-gray-500 font-mono">{c.sku} · {c.items.length} product{c.items.length === 1 ? "" : "s"} inside</p>
                                </div>
                            </div>
                            <div className="text-right">
                                <span className={`inline-flex items-center px-2.5 py-1 rounded-md border text-xs font-bold tabular-nums ${setsTone(c.setsAvailable)}`}>
                                    {n(c.setsAvailable)} set{c.setsAvailable === 1 ? "" : "s"} can be packed
                                </span>
                                {c.items.length > 1 && c.limitedBy && (
                                    <p className="text-[10.5px] text-gray-400 mt-1">Limited by {c.limitedBy}</p>
                                )}
                            </div>
                        </div>

                        <div className="mt-3 overflow-x-auto">
                            <table className="w-full min-w-[520px] text-xs">
                                <thead className="text-[10.5px] uppercase tracking-wider text-gray-500">
                                    <tr className="border-b border-gray-100">
                                        <th className="py-2 pr-3 text-left font-semibold">Product inside</th>
                                        <th className="py-2 px-3 text-right font-semibold">Per combo</th>
                                        <th className="py-2 px-3 text-right font-semibold">Stock on hand</th>
                                        <th className="py-2 pl-3 text-right font-semibold">Makes</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {c.items.map((i) => (
                                        <tr key={i.productId} className="border-b border-gray-50 last:border-0">
                                            <td className="py-2 pr-3">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    {i.image ? (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={i.image} alt="" className="w-7 h-7 rounded object-cover border border-gray-200 shrink-0" />
                                                    ) : null}
                                                    <div className="min-w-0">
                                                        <p className="text-gray-800 font-medium truncate">{i.productName}</p>
                                                        <p className="text-[10.5px] text-gray-400 font-mono">{i.sku}</p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="py-2 px-3 text-right tabular-nums text-gray-700">× {n(i.perCombo)}</td>
                                            <td className={`py-2 px-3 text-right tabular-nums font-semibold ${i.stock <= 0 ? "text-rose-700" : i.stock <= i.alert ? "text-amber-700" : "text-gray-900"}`}>
                                                {n(i.stock)}
                                                {!i.trackQuantity && <span className="block text-[10px] font-normal text-gray-400">not limited at checkout</span>}
                                            </td>
                                            <td className="py-2 pl-3 text-right tabular-nums text-gray-700">{n(i.setsFromThis)} sets</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <div className="mt-2 text-right">
                            <Link href="/manage-stock" className="text-[11px] font-semibold text-secound hover:underline">Change stock in Manage Stock →</Link>
                        </div>
                    </div>
                ))}
            </div>
        </Card>
    );
}
