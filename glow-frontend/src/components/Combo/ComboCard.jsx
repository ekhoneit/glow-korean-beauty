"use client";

import { useRouter } from "next/navigation";
import { Package, ShoppingBag, Zap } from "lucide-react";
import { useCart } from "@/hooks/useCart";

const tk = (n) => `৳${Math.round(Number(n || 0)).toLocaleString("en-US")}`;
const firstImage = (p) => {
  const im = Array.isArray(p?.images) ? p.images[0] : null;
  return typeof im === "string" ? im : im?.url || im?.image || null;
};

export default function ComboCard({ bundle }) {
  const router = useRouter();
  const { addBundleToCart, setBuyNowBundle } = useCart();
  const price = Number(bundle.price || 0);
  const final = Number(bundle.finalPrice ?? price);
  const save = Math.max(0, price - final);
  const items = bundle.bundleItems || [];

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex flex-col">
      <div className="relative aspect-[4/3] bg-gray-50">
        {bundle.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={bundle.image} alt={bundle.name} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-gray-300"><Package size={40} /></div>
        )}
        {save > 0 && (
          <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-primary text-white text-[11px] font-bold">
            Save {tk(save)}
          </span>
        )}
      </div>
      <div className="p-4 flex flex-col flex-1">
        <h3 className="font-semibold text-gray-900 leading-snug">{bundle.name}</h3>
        {bundle.description && <p className="text-xs text-gray-500 mt-1 line-clamp-2">{bundle.description}</p>}
        <ul className="mt-3 space-y-1.5">
          {items.map((bi) => (
            <li key={bi.id} className="flex items-center gap-2 text-xs text-gray-700">
              <span className="w-7 h-7 rounded-md bg-gray-50 border border-gray-100 overflow-hidden shrink-0">
                {firstImage(bi.product) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={firstImage(bi.product)} alt="" className="w-full h-full object-cover" />
                )}
              </span>
              <span className="flex-1 min-w-0 truncate">{bi.quantity > 1 ? `${bi.quantity}× ` : ""}{bi.product?.productName}</span>
            </li>
          ))}
        </ul>
        <div className="mt-auto pt-4">
          <div className="flex items-baseline gap-2">
            <span className="text-lg font-bold text-gray-900">{tk(final)}</span>
            {save > 0 && <span className="text-sm text-gray-400 line-through">{tk(price)}</span>}
          </div>
          <div className="grid grid-cols-2 gap-2 mt-3">
            <button type="button" onClick={() => addBundleToCart(bundle, 1)}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-primary text-primary text-sm font-semibold hover:bg-primary-light transition-colors cursor-pointer">
              <ShoppingBag size={15} /> Add to cart
            </button>
            <button type="button" onClick={() => { if (setBuyNowBundle(bundle, 1)) router.push("/checkout?buyNow=true"); }}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary-hover transition-colors cursor-pointer">
              <Zap size={15} /> Buy now
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
