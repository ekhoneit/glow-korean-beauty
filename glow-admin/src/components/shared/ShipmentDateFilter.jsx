"use client";

import { useEffect, useState } from "react";
import { Calendar, ChevronDown } from "lucide-react";
import { DATE_PRESETS, presetRange, rangeLabel } from "@/lib/inventory";

// Literal class names so Tailwind keeps them
const ACCENTS = {
    emerald: { ring: "focus:ring-emerald-500", button: "bg-emerald-600 hover:bg-emerald-700" },
    rose: { ring: "focus:ring-rose-500", button: "bg-rose-600 hover:bg-rose-700" },
    primary: { ring: "focus:ring-primary/25 focus:border-primary", button: "bg-primary hover:bg-primary-hover" },
};

const field = "text-xs py-2 border border-slate-300 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2";

export const initialShipmentRange = (preset = "all") => ({ preset, ...presetRange(preset) });

/** Date filter sized like the courier pages' search box; custom dates sit on the same line. */
export default function ShipmentDateFilter({ value, onChange, accent = "emerald" }) {
    const a = ACCENTS[accent] || ACCENTS.emerald;
    const [custom, setCustom] = useState({ start: value.start, end: value.end });
    useEffect(() => setCustom({ start: value.start, end: value.end }), [value.start, value.end]);

    const changed = custom.start !== value.start || custom.end !== value.end;

    return (
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <div className="relative w-full sm:w-40" title={rangeLabel(value)}>
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-2 pointer-events-none" />
                <select
                    value={value.preset}
                    onChange={(e) => {
                        const preset = e.target.value;
                        onChange(preset === "custom" ? { preset, ...custom } : { preset, ...presetRange(preset) });
                    }}
                    className={`${field} ${a.ring} w-full pl-9 pr-8 appearance-none cursor-pointer`}
                >
                    {DATE_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-2 pointer-events-none" />
            </div>

            {value.preset === "custom" && (
                <div className="flex items-center gap-2">
                    <input
                        type="date"
                        value={custom.start}
                        max={custom.end || undefined}
                        onChange={(e) => setCustom((c) => ({ ...c, start: e.target.value }))}
                        className={`${field} ${a.ring} px-2.5`}
                        aria-label="From date"
                    />
                    <span className="text-xs text-slate-400">to</span>
                    <input
                        type="date"
                        value={custom.end}
                        min={custom.start || undefined}
                        onChange={(e) => setCustom((c) => ({ ...c, end: e.target.value }))}
                        className={`${field} ${a.ring} px-2.5`}
                        aria-label="To date"
                    />
                    <button
                        type="button"
                        disabled={!changed}
                        onClick={() => onChange({ preset: "custom", ...custom })}
                        className={`px-3 py-2 text-xs font-semibold rounded-lg text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default ${a.button}`}
                    >
                        Apply
                    </button>
                </div>
            )}
        </div>
    );
}
