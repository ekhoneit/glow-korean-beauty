"use client";

import { useEffect, useState } from "react";
import ProductCard from "@/components/Shared/ProductCard";
import QuickViewModal from "@/components/Shared/QuickViewModal";

function left(end) {
  const ms = new Date(end).getTime() - Date.now();
  if (!(ms > 0)) return null;
  const s = Math.floor(ms / 1000);
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

export function Countdown({ endAt }) {
  const [t, setT] = useState(null);
  useEffect(() => {
    setT(left(endAt));
    const id = setInterval(() => setT(left(endAt)), 1000);
    return () => clearInterval(id);
  }, [endAt]);
  if (!t) return null;
  const box = (v, l) => (
    <div className="flex flex-col items-center min-w-[52px] px-2 py-1.5 rounded-lg bg-white/90 text-gray-900 shadow-sm">
      <span className="text-lg font-bold tabular-nums leading-none">{String(v).padStart(2, "0")}</span>
      <span className="text-[10px] uppercase tracking-wider text-gray-500 mt-1">{l}</span>
    </div>
  );
  return (
    <div className="flex items-center gap-2">
      {t.d > 0 && box(t.d, "days")}
      {box(t.h, "hrs")}
      {box(t.m, "min")}
      {box(t.s, "sec")}
    </div>
  );
}

export default function DealsGrid({ products }) {
  const [selected, setSelected] = useState(null);
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
        {products.map((p) => (
          <ProductCard key={p.id} product={p} onOpenQuickView={setSelected} />
        ))}
      </div>
      <QuickViewModal product={selected} isOpen={Boolean(selected)} onClose={() => setSelected(null)} />
    </>
  );
}
