"use client";

import React, { useState } from "react";
import { Truck, PackageCheck, RefreshCw, Loader2, Info } from "lucide-react";
import { fetcher } from "@/utils/authHeader";
import { useCourierMoney } from "@/hooks/useAccounting";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const tk = (n) => `৳${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;

// One card per courier: what it holds for the store now, plus cash still to be collected on the way
export default function CourierMoneyCards() {
    const { courierMoney, isLoading, error, mutate } = useCourierMoney();
    const [refreshing, setRefreshing] = useState(false);

    const refresh = async () => {
        setRefreshing(true);
        try {
            const fresh = await fetcher(`${API_URL}/api/accounting/courier-money?refresh=1`);
            await mutate(fresh, { revalidate: false });
        } catch {
            /* keep the last numbers */
        } finally {
            setRefreshing(false);
        }
    };

    const couriers = courierMoney?.couriers || [];
    const way = courierMoney?.onTheWay || { parcels: 0, due: 0 };
    const held = Number(courierMoney?.held) || 0;

    return (
        <div>
            <div className="flex items-center justify-between mb-2 gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500">Money with Couriers</h2>
                <div className="flex items-center gap-3">
                    {courierMoney?.at && (
                        <span className="text-[11px] text-gray-400">
                            Right now · {new Date(courierMoney.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                        </span>
                    )}
                    <button
                        type="button"
                        onClick={refresh}
                        disabled={refreshing}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-secound hover:underline disabled:opacity-50"
                    >
                        {refreshing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                        Refresh
                    </button>
                </div>
            </div>

            {isLoading && !courierMoney ? (
                <div className="bg-white rounded-xl border border-gray-100 p-6 flex justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-secound" />
                </div>
            ) : error && !courierMoney ? (
                <div className="bg-white rounded-xl border border-rose-100 p-4 text-sm text-rose-600">Could not load courier money.</div>
            ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    {couriers.map((c) => {
                        const has = c.balance !== null && c.balance !== undefined;
                        const owe = has && c.balance < 0;
                        return (
                            <div key={c.courier} className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col gap-2">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <span className="w-9 h-9 rounded-lg bg-secound/10 text-secound flex items-center justify-center">
                                            <Truck className="w-4 h-4" />
                                        </span>
                                        <div>
                                            <p className="text-sm font-semibold text-gray-800">{c.name}</p>
                                            <p className="text-[11px] text-gray-400">
                                                {!c.connected ? "Not connected" : c.source === "courier" ? "Live balance from courier" : "Worked out from your orders"}
                                            </p>
                                        </div>
                                    </div>
                                    {has && (
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${owe ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"}`}>
                                            {owe ? "You owe courier" : "Courier owes you"}
                                        </span>
                                    )}
                                </div>
                                <p className={`text-2xl font-bold ${owe ? "text-rose-600" : "text-gray-900"}`}>
                                    {has ? (owe ? `−${tk(-c.balance)}` : tk(c.balance)) : "—"}
                                </p>
                                {c.note && (
                                    <p className="text-[11px] text-gray-500 flex gap-1 leading-snug">
                                        <Info className="w-3 h-3 mt-0.5 shrink-0" />
                                        {c.note}
                                    </p>
                                )}
                                {c.onTheWayParcels > 0 && (
                                    <p className="text-[11px] text-gray-500 border-t border-gray-50 pt-2">
                                        On the way: {c.onTheWayParcels} parcel{c.onTheWayParcels > 1 ? "s" : ""} · {tk(c.onTheWayDue)} to collect
                                    </p>
                                )}
                            </div>
                        );
                    })}

                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                            <span className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                                <PackageCheck className="w-4 h-4" />
                            </span>
                            <div>
                                <p className="text-sm font-semibold text-gray-800">On the Way</p>
                                <p className="text-[11px] text-gray-400">Cash still to be collected</p>
                            </div>
                        </div>
                        <p className="text-2xl font-bold text-gray-900">{tk(way.due)}</p>
                        <p className="text-[11px] text-gray-500">
                            {way.parcels} parcel{way.parcels === 1 ? "" : "s"} with couriers, not delivered yet
                        </p>
                    </div>

                    {couriers.length > 0 && (
                        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 flex flex-col gap-2">
                            <p className="text-sm font-semibold text-gray-800">Total held by couriers</p>
                            <p className={`text-2xl font-bold ${held < 0 ? "text-rose-600" : "text-gray-900"}`}>
                                {held < 0 ? `−${tk(-held)}` : tk(held)}
                            </p>
                            <p className="text-[11px] text-gray-500 leading-snug">
                                {held < 0
                                    ? "Negative: courier charges are more than what they collected. You pay this to the courier."
                                    : "Collected from customers and not paid to you yet."}
                                {!courierMoney?.heldComplete && " Some couriers could not be read."}
                            </p>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
