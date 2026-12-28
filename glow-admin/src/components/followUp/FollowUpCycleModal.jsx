"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import BaseModal from "@/components/modal/BaseModal";
import { apiClient } from "@/lib/apiClient";

const PRESETS = [7, 15, 30, 45, 60, 90];

// Follow Up Cycle: how many days after delivery an order shows in the Follow Up tab for a repeat-sale call
export default function FollowUpCycleModal({ days, onClose, onSaved }) {
    const [value, setValue] = useState(String(days || 30));
    const [saving, setSaving] = useState(false);
    const n = Number(value);
    const valid = Number.isInteger(n) && n >= 1 && n <= 365;

    const save = async () => {
        if (!valid) return toast.error("Enter days from 1 to 365");
        try {
            setSaving(true);
            const r = await apiClient("/api/follow-up/cycle", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ days: n }),
            });
            const parts = [];
            if (r?.added) parts.push(`${r.added} added`);
            if (r?.moved) parts.push(`${r.moved} moved in`);
            if (r?.movedBack) parts.push(`${r.movedBack} not due yet, taken out`);
            toast.success(`Follow Up cycle set to ${n} days${parts.length ? ` (${parts.join(", ")})` : ""}`);
            onSaved?.(n);
        } catch (e) {
            toast.error(e.message || "Could not save");
        } finally {
            setSaving(false);
        }
    };

    return (
        <BaseModal isOpen onClose={saving ? () => {} : onClose} title="Follow Up Cycle" size="md">
            <div className="space-y-4">
                <p className="text-sm text-gray-600">
                    A delivered order comes to the <b>Follow Up</b> tab this many days after delivery, so an agent can call for a repeat order.
                </p>
                <div className="flex flex-wrap gap-2">
                    {PRESETS.map((d) => (
                        <button
                            key={d}
                            type="button"
                            onClick={() => setValue(String(d))}
                            className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition ${n === d ? "bg-secound text-white border-secound" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"}`}
                        >
                            {d} days
                        </button>
                    ))}
                </div>
                <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">Or enter days</label>
                    <input
                        type="number"
                        min={1}
                        max={365}
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") save(); }}
                        className="w-40 p-2.5 rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary"
                    />
                    {!valid && <p className="text-xs text-red-600 mt-1">1 to 365 days</p>}
                </div>
                <div className="flex justify-end gap-3 pt-4 border-t border-gray-200">
                    <button type="button" onClick={onClose} disabled={saving} className="px-4 py-2 border border-gray-300 rounded bg-white text-gray-700 font-medium hover:bg-gray-50 disabled:opacity-50 cursor-pointer">
                        Cancel
                    </button>
                    <button type="button" onClick={save} disabled={saving || !valid} className="px-4 py-2 rounded font-medium bg-secound hover:bg-secound-hover text-white disabled:bg-gray-300 disabled:text-gray-500 cursor-pointer">
                        {saving ? "Saving..." : "Save"}
                    </button>
                </div>
            </div>
        </BaseModal>
    );
}
