"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { ShieldCheck, Search, Settings2, CheckCircle2, CircleDashed } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { FraudCheckDetails, localPhone } from "@/components/shared/FraudCheck";

export default function FraudCheckPage() {
  const [input, setInput] = useState("");
  const [phone, setPhone] = useState("");
  const [run, setRun] = useState(0);
  const [couriers, setCouriers] = useState(null);

  useEffect(() => {
    apiClient("/api/shipments/fraud-settings")
      .then((res) => setCouriers(res.data || []))
      .catch(() => setCouriers([]));
  }, []);

  const check = (e) => {
    e.preventDefault();
    const local = localPhone(input);
    if (!local) return toast.error("Enter a valid Bangladeshi mobile number (01XXXXXXXXX)");
    setPhone(local);
    setRun((n) => n + 1);
  };

  const connected = (couriers || []).filter((c) => c.connected);

  return (
    <div className="space-y-6 max-w-3xl mx-auto pb-16">
      <div>
        <div className="flex items-center gap-2 text-primary text-xs font-semibold uppercase tracking-wider mb-1">
          <ShieldCheck size={14} /> Courier
        </div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Fraud Check</h1>
        <p className="text-sm text-slate-500 mt-1">
          Type a customer&apos;s phone number to see how many parcels it received or returned across couriers.
        </p>
      </div>

      <form onSubmit={check} className="bg-white rounded-lg border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            inputMode="tel"
            autoFocus
            placeholder="01XXXXXXXXX"
            className="flex-1 px-4 py-3 bg-white border border-slate-300 rounded-md text-base font-mono tracking-wide text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          />
          <button type="submit" className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-md bg-primary text-white text-sm font-semibold hover:opacity-90 cursor-pointer">
            <Search size={16} /> Check
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Checking with:</span>
          {couriers === null ? (
            <span className="text-slate-400">…</span>
          ) : (
            couriers.map((c) => (
              <span
                key={c.key}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-semibold ${c.connected ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-50 text-slate-400 border-slate-200"}`}
              >
                {c.connected ? <CheckCircle2 size={11} /> : <CircleDashed size={11} />} {c.name}
              </span>
            ))
          )}
          <Link href="/courier-setup" className="ml-auto inline-flex items-center gap-1 text-primary font-semibold hover:underline">
            <Settings2 size={12} /> Courier Setup
          </Link>
        </div>

        {couriers && !connected.length && (
          <p className="p-3 rounded-md border border-amber-200 bg-amber-50 text-xs text-amber-800">
            No courier is set up yet. Add the Steadfast or Pathao API keys in{" "}
            <Link href="/courier-setup" className="font-semibold underline">Courier Setup</Link>. Until then the check shows only this store&apos;s own orders.
          </p>
        )}
      </form>

      {phone && (
        <div className="bg-white rounded-lg border border-slate-200 p-5">
          <FraudCheckDetails key={`${phone}-${run}`} phone={phone} />
        </div>
      )}
    </div>
  );
}
