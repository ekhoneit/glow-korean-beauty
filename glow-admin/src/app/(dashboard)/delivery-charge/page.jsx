"use client";

import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import { Truck, Check, MapPin, Info } from "lucide-react";
import LoadingSpinner from "@/components/LoadingSpinner/LoadingSpinner";
import { useStoreSetting, useUpdateStoreSetting } from "@/hooks/useStoreSetting";

const toInput = (value, fallback) => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? String(n) : String(fallback);
};

export default function DeliveryChargePage() {
  const { settings, isLoading, mutate } = useStoreSetting();
  const { updateSettings } = useUpdateStoreSetting();

  const [formData, setFormData] = useState({ insideDhaka: "80", outsideDhaka: "150" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings) {
      setFormData({
        insideDhaka: toInput(settings.insideDhakaDeliveryCharge, 80),
        outsideDhaka: toInput(settings.outsideDhakaDeliveryCharge, 150),
      });
    }
  }, [settings]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const inside = parseFloat(formData.insideDhaka);
    const outside = parseFloat(formData.outsideDhaka);
    if (!Number.isFinite(inside) || inside < 0 || !Number.isFinite(outside) || outside < 0) {
      toast.error("Enter a valid delivery charge (0 or more)");
      return;
    }
    setSaving(true);
    try {
      // Only the delivery fields are sent; the backend does a partial update.
      await updateSettings({ insideDhakaDeliveryCharge: inside, outsideDhakaDeliveryCharge: outside });
      toast.success("Delivery charge saved!");
      mutate();
    } catch (err) {
      toast.error(err.message || "Failed to save delivery charge");
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-[400px] flex items-center justify-center">
        <LoadingSpinner />
      </div>
    );
  }

  const inputCls =
    "w-full pl-8 pr-3.5 py-2.5 bg-white border border-slate-300 rounded-md text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary";

  const fields = [
    { key: "insideDhaka", label: "Inside Dhaka", hint: "ঢাকা সিটির ভিতরে ডেলিভারি চার্জ" },
    { key: "outsideDhaka", label: "Outside Dhaka", hint: "ঢাকা সিটির বাইরে ডেলিভারি চার্জ" },
  ];

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-16">
      <div>
        <div className="flex items-center gap-2 text-primary text-xs font-semibold uppercase tracking-wider mb-1">
          <Truck size={14} /> Store Settings
        </div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Delivery Charge</h1>
        <p className="text-sm text-slate-500 mt-1">
          The default delivery charge for the checkout. Changes go live on the storefront right away.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="bg-white rounded-lg border border-slate-200 p-5 sm:p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {fields.map((f) => (
              <div key={f.key} className="space-y-1.5">
                <label htmlFor={`dc-${f.key}`} className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <MapPin size={15} className="text-primary" /> {f.label}
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">৳</span>
                  <input
                    id={`dc-${f.key}`}
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={formData[f.key]}
                    onChange={(e) => setFormData({ ...formData, [f.key]: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <p className="text-xs text-slate-500 font-hind">{f.hint}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-slate-50 rounded-lg border border-slate-200 p-4 sm:p-5 flex gap-3">
          <Info size={18} className="text-primary shrink-0 mt-0.5" />
          <div className="text-sm text-slate-600 space-y-1.5">
            <p className="font-semibold text-slate-800">How the checkout picks the delivery charge</p>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                <b>One product</b> in the checkout and that product has its own delivery charge: the product&apos;s charge is used.
              </li>
              <li>
                <b>Several products</b> (or a bundle, or an added order bump): the charge on this page is used.
              </li>
              <li>
                The product has <b>no delivery charge</b> set: the charge on this page is used.
              </li>
            </ul>
            <p className="text-xs text-slate-500">Landing pages keep their own delivery charge.</p>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 h-10 rounded-md bg-primary text-white text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer"
          >
            <Check size={16} /> {saving ? "Saving..." : "Save Delivery Charge"}
          </button>
        </div>
      </form>
    </div>
  );
}
