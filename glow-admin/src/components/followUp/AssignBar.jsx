"use client";

import { useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import toast from "react-hot-toast";
import { UserCheck, UserX, X, Users } from "lucide-react";
import { fetcher } from "@/utils/authHeader";

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");

/** Employees of Order Distribution (with their open orders), for a manager. */
export function useTeam(enabled) {
  const { data, mutate } = useSWR(enabled ? `${API_URL}/api/follow-ups/team` : null, fetcher, {
    revalidateOnFocus: true,
    dedupingInterval: 10000,
  });
  return { team: Array.isArray(data?.employees) ? data.employees : [], mutateTeam: mutate };
}

/** Bar over the table when orders are ticked: assign them to an employee, or take them back. */
export function AssignBar({ selectedIds, team, onAssign, onClear }) {
  const [agentId, setAgentId] = useState("");
  const [busy, setBusy] = useState(false);
  const count = selectedIds.length;
  if (!count) return null;

  const run = async (id) => {
    setBusy(true);
    try {
      const res = await onAssign(selectedIds, id);
      toast.success(res?.message || "Done");
      setAgentId("");
      onClear();
    } catch (err) {
      toast.error(err.message || "Could not assign");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2.5 px-4 py-3 bg-secound/5 border-b border-secound/30">
      <span className="text-xs font-bold text-gray-800">{count} order{count > 1 ? "s" : ""} selected</span>
      <select
        value={agentId}
        onChange={(e) => setAgentId(e.target.value)}
        disabled={busy}
        className="min-w-[200px] px-3 py-1.5 text-xs rounded border border-gray-300 bg-white"
      >
        <option value="">Choose employee...</option>
        {team.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name} ({e.open} open)
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={busy || !agentId}
        onClick={() => run(agentId)}
        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-secound hover:bg-secound-hover text-white text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <UserCheck className="w-3.5 h-3.5" /> Assign
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => run(null)}
        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
      >
        <UserX className="w-3.5 h-3.5" /> Unassign
      </button>
      <button type="button" onClick={onClear} className="ml-auto p-1.5 rounded hover:bg-white text-gray-500 cursor-pointer" title="Clear selection">
        <X className="w-4 h-4" />
      </button>
      {!team.length && (
        <p className="w-full text-[11px] text-rose-600">
          No employee in the team yet. Add their roles in{" "}
          <Link href="/general-settings" className="underline font-semibold">General Settings → Order Distribution</Link>.
        </p>
      )}
    </div>
  );
}

/** One order's employee, in Manage. */
export function AssignSelect({ task, team, onAssign }) {
  const [busy, setBusy] = useState(false);
  const change = async (e) => {
    const id = e.target.value || null;
    setBusy(true);
    try {
      const res = await onAssign([task.id], id);
      toast.success(res?.message || "Saved");
    } catch (err) {
      toast.error(err.message || "Could not assign");
    } finally {
      setBusy(false);
    }
  };
  const known = team.some((e) => e.id === task.assignedAgentId);
  return (
    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-gray-600">
      <Users className="w-3.5 h-3.5 text-secound" />
      Assigned to
      <select
        value={task.assignedAgentId || ""}
        onChange={change}
        disabled={busy}
        className="px-2 py-1 text-[11px] rounded border border-gray-300 bg-white font-semibold text-gray-800"
      >
        <option value="">Not assigned</option>
        {!known && task.assignedAgentId && <option value={task.assignedAgentId}>{task.assignedAgentName || "Other"}</option>}
        {team.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </select>
    </label>
  );
}
