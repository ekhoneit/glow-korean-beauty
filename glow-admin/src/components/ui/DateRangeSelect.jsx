"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarRange, X } from "lucide-react";

const fmt = (d) =>
  d ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";

/** True when `date` falls inside {start, end} (inclusive, local days). */
export const inCustomRange = (date, range) => {
  if (!range?.start && !range?.end) return true;
  const t = new Date(date).getTime();
  if (range.start && t < new Date(range.start + "T00:00:00").getTime()) return false;
  if (range.end && t > new Date(range.end + "T23:59:59.999").getTime()) return false;
  return true;
};

/**
 * Period dropdown with a "Custom Range…" option that opens Start / End calendars.
 * value: period key ("all" | "today" | … | "custom"), range: { start, end } (yyyy-mm-dd)
 */
export default function DateRangeSelect({ value, onChange, range, onRangeChange, options, className = "" }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ start: range?.start || "", end: range?.end || "" });
  const boxRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  const openPicker = () => { setDraft({ start: range?.start || "", end: range?.end || "" }); setOpen(true); };

  const handleSelect = (v) => {
    if (v === "custom") { openPicker(); return; }
    onChange(v);
  };

  const apply = () => {
    if (!draft.start && !draft.end) return;
    onRangeChange({ start: draft.start, end: draft.end });
    onChange("custom");
    setOpen(false);
  };

  const today = new Date().toISOString().slice(0, 10);
  const invalid = draft.start && draft.end && draft.start > draft.end;

  return (
    <div ref={boxRef} className="relative inline-flex flex-col items-end gap-1 shrink-0">
      <select
        value={value === "custom" ? "custom" : value}
        onChange={(e) => handleSelect(e.target.value)}
        className={className}
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        <option value="custom">Custom Range</option>
      </select>
      {value === "custom" && (range?.start || range?.end) && (
        <button
          type="button"
          onClick={openPicker}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-primary/30 bg-primary-light text-primary text-[11px] font-semibold whitespace-nowrap"
          title="Change date range"
        >
          <CalendarRange className="w-3 h-3" />
          {range.start ? fmt(range.start) : "…"} – {range.end ? fmt(range.end) : "…"}
        </button>
      )}

      {open && (
        <div className="absolute right-0 top-full mt-2 z-50 w-[280px] rounded-lg border border-slate-200 bg-white shadow-xl p-3.5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-semibold text-slate-800 flex items-center gap-1.5"><CalendarRange className="w-4 h-4 text-primary" /> Custom range</span>
            <button type="button" onClick={() => setOpen(false)} className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100" aria-label="Close"><X className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Start date</span>
              <input
                type="date"
                value={draft.start}
                max={draft.end || today}
                onChange={(e) => setDraft((d) => ({ ...d, start: e.target.value }))}
                className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">End date</span>
              <input
                type="date"
                value={draft.end}
                min={draft.start || undefined}
                max={today}
                onChange={(e) => setDraft((d) => ({ ...d, end: e.target.value }))}
                className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md"
              />
            </label>
          </div>
          {invalid && <p className="mt-2 text-[11px] text-rose-600">Start date must be before end date.</p>}
          <div className="flex justify-end gap-2 mt-3">
            <button type="button" onClick={() => setOpen(false)} className="px-3 h-8 rounded-md border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-50">Cancel</button>
            <button
              type="button"
              onClick={apply}
              disabled={invalid || (!draft.start && !draft.end)}
              className="px-3 h-8 rounded-md bg-primary text-white text-xs font-semibold hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
