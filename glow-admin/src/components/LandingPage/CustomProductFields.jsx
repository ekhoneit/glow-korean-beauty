"use client";

import { MousePointerClick, PackagePlus } from "lucide-react";

const input =
  "w-full px-3 py-2 rounded border border-stone-300 text-sm font-hind focus:outline-none focus:border-secound focus:ring-2 focus:ring-secound/20 bg-white";

/** On/off switch: "the product is not on the website". */
export function CustomProductToggle({ checked, onChange, disabled }) {
  return (
    <div className={`flex items-start gap-3 p-3 rounded-lg border ${checked ? "border-secound bg-secound/5" : "border-gray-200 bg-gray-50"} ${disabled ? "opacity-60" : "cursor-pointer"}`}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`mt-0.5 relative w-10 h-5 rounded-full shrink-0 transition ${checked ? "bg-secound" : "bg-gray-300"} ${disabled ? "" : "cursor-pointer"}`}
      >
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${checked ? "left-5.5" : "left-0.5"}`} />
      </button>
      <span onClick={() => !disabled && onChange(!checked)}>
        <span className="flex items-center gap-1.5 text-sm font-semibold text-gray-800">
          <PackagePlus size={15} className="text-secound" /> Product not on the website
        </span>
        <span className="block text-xs text-gray-500 mt-0.5">
          Turn on to sell a product that is not in your shop. Type its name and price; orders, stock and courier work as usual.
        </span>
      </span>
    </div>
  );
}

/** Name and prices of a product that is not on the website. */
export function CustomProductFields({ value, onChange }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div className="md:col-span-3">
        <label className="block text-sm font-medium text-gray-700 font-hind mb-1">
          Product Name <span className="text-red-500">*</span>
        </label>
        <input value={value.name} onChange={set("name")} placeholder="e.g. Rice Water Toner 150ml" className={input} />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 font-hind mb-1">
          Selling Price (৳) <span className="text-red-500">*</span>
        </label>
        <input type="number" min="1" value={value.price} onChange={set("price")} placeholder="990" className={input} />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 font-hind mb-1">Regular Price (৳) (optional)</label>
        <input type="number" min="0" value={value.regularPrice} onChange={set("regularPrice")} placeholder="1500" className={input} />
        <p className="text-[11px] text-gray-500 mt-1">Shown crossed out when higher than the selling price.</p>
      </div>
    </div>
  );
}

/** The big "Edit with Preview" button. */
export function EditWithPreviewButton({ onClick, disabled, hint }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-lg border border-dashed border-secound/60 bg-secound/5">
      <div>
        <p className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
          <MousePointerClick size={16} className="text-secound" /> Edit with Preview
        </p>
        <p className="text-xs text-gray-600 mt-0.5">
          {hint || "See the real landing page and change texts, images and reviews right on it."}
        </p>
      </div>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-secound hover:bg-secound-hover text-white text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <MousePointerClick size={16} /> Open Editor
      </button>
    </div>
  );
}
