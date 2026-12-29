"use client";

import { useEffect } from "react";
import useSWR, { useSWRConfig, preload } from "swr";
import { fetcher } from "@/utils/authHeader";
import { apiClient } from "@/lib/apiClient";

// Stable fallbacks: a fresh [] / {} on every render makes effects that depend on
// these values re-run forever ("Maximum update depth exceeded").
const EMPTY_ARRAY = [];
const EMPTY_OBJECT = {};
const DEFAULT_DISTRIBUTION = { mode: "ON_CLICK", restricted: false, canAssign: false };

// Prisma sends Decimal fields as strings; keep the order's payment figures numeric
const MONEY_KEYS = ["totalAmount", "shippingCost", "discount", "grandTotal", "paidAmount", "dueAmount", "advanceAmount"];
function orderPaymentFrom(payment, previous) {
  const next = { ...(previous || {}), ...payment };
  for (const k of MONEY_KEYS) {
    if (next[k] !== null && next[k] !== undefined) next[k] = Number(next[k]);
  }
  return next;
}

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");
const CACHE_KEY = "vg_followups_cache_v2";

function readFollowUpCache() {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    const cached = raw ? JSON.parse(raw) : undefined;
    // with Order Distribution on, each person sees other orders: never show a saved list
    if (cached?.distribution && cached.distribution.mode !== "ON_CLICK") return undefined;
    return cached;
  } catch {
    return undefined;
  }
}

function writeFollowUpCache(payload) {
  if (typeof window === "undefined" || !payload?.tasks) return;
  try {
    if (payload.distribution && payload.distribution.mode !== "ON_CLICK") {
      window.localStorage.removeItem(CACHE_KEY);
      return;
    }
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
  } catch {}
}

function recomputeBucketsAndKpis(tasks, prevKpis = {}) {
  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const tenMinFromNow = new Date(now.getTime() + 10 * 60 * 1000);

  const activeTasks = tasks.filter(
    (t) => !["Converted", "Archived", "Not Interested"].includes(t.status)
  );

  const bucketCounts = {
    ALL: tasks.length,
    FAILED_ORDER: tasks.filter((t) => t.bucket === "FAILED_ORDER").length,
    PENDING_CONFIRMATION: tasks.filter(
      (t) => t.bucket === "PENDING_CONFIRMATION"
    ).length,
    CONFIRMED: tasks.filter((t) => t.bucket === "CONFIRMED").length,
    HOLD: tasks.filter((t) => t.bucket === "HOLD").length,
    CANCELLED: tasks.filter((t) => t.bucket === "CANCELLED").length,
    FAKE: tasks.filter((t) => t.bucket === "FAKE").length,
    REPEAT_REFILL: tasks.filter((t) => t.bucket === "REPEAT_REFILL").length,
    VIP_HIGH_VALUE: tasks.filter((t) => t.bucket === "VIP_HIGH_VALUE").length,
  };

  return {
    bucketCounts,
    kpis: {
      ...prevKpis,
      todayScheduled: activeTasks.filter(
        (t) =>
          t.nextFollowUpAt &&
          new Date(t.nextFollowUpAt) >= startOfToday &&
          new Date(t.nextFollowUpAt) <= endOfToday
      ).length,
      overdue: activeTasks.filter(
        (t) => t.nextFollowUpAt && new Date(t.nextFollowUpAt) < now
      ).length,
      dueSoonCount: activeTasks.filter(
        (t) =>
          t.status === "Call Back Later" &&
          t.nextFollowUpAt &&
          new Date(t.nextFollowUpAt) >= now &&
          new Date(t.nextFollowUpAt) <= tenMinFromNow
      ).length,
      convertedToday: tasks.filter(
        (t) =>
          t.status === "Converted" &&
          t.updatedAt &&
          new Date(t.updatedAt) >= startOfToday
      ).length,
      recoveredRevenue: tasks
        .filter((t) => t.status === "Converted")
        .reduce((sum, t) => sum + Number(t.recoveredRevenue || 0), 0),
      totalActive: activeTasks.length,
    },
  };
}

// Warm the SWR cache early (e.g. from the dashboard layout) so opening Follow-up is instant.
export function prefetchFollowUps() {
  try {
    const p = preload(`${API_URL}/api/follow-ups`, fetcher);
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {}
}

export function useFollowUps() {
  const { mutate: globalMutate } = useSWRConfig();
  const key = `${API_URL}/api/follow-ups`;

  const { data, error, isLoading, mutate } = useSWR(key, fetcher, {
    keepPreviousData: true,
    revalidateOnMount: true,
    revalidateOnFocus: true,
    revalidateOnReconnect: true,
    refreshInterval: 4000,
    dedupingInterval: 1500,
  });

  // Hydrate instant cache on mount so menu switches & page reloads show 0ms data without skeleton
  useEffect(() => {
    if (!data) {
      const cached = readFollowUpCache();
      if (cached?.tasks) {
        mutate(cached, { revalidate: false });
      }
    } else {
      writeFollowUpCache(data);
    }
  }, [data, mutate]);

  const revalidateOrdersAndDashboard = (orderId, newOrderStatus) => {
    globalMutate(
      (k) =>
        typeof k === "string" &&
        (k.includes("/api/order") || k.includes("/api/dashboard/summary")),
      (current) => {
        if (!orderId || !newOrderStatus || !current) return current;
        if (Array.isArray(current)) {
          return current.map((o) =>
            Number(o.id) === Number(orderId)
              ? { ...o, status: newOrderStatus }
              : o
          );
        }
        if (current.orders && Array.isArray(current.orders)) {
          return {
            ...current,
            orders: current.orders.map((o) =>
              Number(o.id) === Number(orderId)
                ? { ...o, status: newOrderStatus }
                : o
            ),
          };
        }
        return current;
      },
      { revalidate: true }
    );
  };

  const applyOptimisticTaskUpdate = (updatedTask) => {
    mutate(
      (current) => {
        if (!current?.tasks) return current;
        const nextTasks = current.tasks.map((t) =>
          t.id === updatedTask.id ? updatedTask : t
        );
        const { bucketCounts, kpis } = recomputeBucketsAndKpis(
          nextTasks,
          current.kpis
        );
        return { ...current, tasks: nextTasks, bucketCounts, kpis };
      },
      { revalidate: false }
    );
  };

  const claimTask = async (task, agentName) => {
    if (!task || task.assignedAgentName) return task;
    const optimistic = { ...task, assignedAgentName: agentName || "Agent" };
    applyOptimisticTaskUpdate(optimistic);
    try {
      const res = await apiClient(`/api/follow-ups/${task.id}/claim`, {
        method: "POST",
      });
      if (res.success && res.task) {
        applyOptimisticTaskUpdate(res.task);
        return res.task;
      }
    } catch {}
    return optimistic;
  };

  const logCall = async (task, { disposition, note, nextFollowUpAt }, agentName) => {
    const newAttemptCount = (task.attemptCount || 0) + 1;
    let nextStatus = task.status;
    if (disposition === "Confirmed") nextStatus = "Converted";
    else if (disposition === "Not Interested") nextStatus = "Archived";
    else if (
      ["No Answer", "Phone Switched Off"].includes(disposition) &&
      newAttemptCount >= (task.maxAttempts || 3)
    ) {
      nextStatus = "Archived";
    } else if (disposition === "Busy - Call Back") nextStatus = "Call Back Later";
    else if (["No Answer", "Phone Switched Off"].includes(disposition))
      nextStatus = "No Answer";
    else nextStatus = "Call Back Later";

    const optimisticLog = {
      id: Date.now(),
      disposition,
      note: note || "",
      agentName: agentName || task.assignedAgentName || "Agent",
      createdAt: new Date().toISOString(),
    };

    const optimisticTask = {
      ...task,
      attemptCount: newAttemptCount,
      status: nextStatus,
      assignedAgentName: task.assignedAgentName || agentName || "Agent",
      lastContactedAt: new Date().toISOString(),
      nextFollowUpAt: nextFollowUpAt || task.nextFollowUpAt,
      notes: note || task.notes,
      logs: [optimisticLog, ...(task.logs || [])],
    };

    applyOptimisticTaskUpdate(optimisticTask);

    const res = await apiClient(`/api/follow-ups/${task.id}/log`, {
      method: "POST",
      body: JSON.stringify({
        disposition,
        note,
        nextFollowUpAt: nextFollowUpAt || null,
      }),
    });
    if (res.success && res.task) {
      applyOptimisticTaskUpdate(res.task);
      mutate();
      return res.task;
    }
    return optimisticTask;
  };

  const convertOrder = async (task, { confirmTotal, ...payload }, agentName) => {
    const optimisticRevenue =
      confirmTotal !== undefined
        ? Number(confirmTotal)
        : Math.max(0, Number(task.totalAmount || 0) - Number(payload.specialDiscount || 0));
    const advancePaid = Number(payload.advanceAmount || 0);
    const optimisticLog = {
      id: Date.now(),
      disposition: "Confirmed",
      note: `Order confirmed (Discount: ৳${payload.specialDiscount || 0}, Free Delivery: ${
        payload.freeDelivery ? "Yes" : "No"
      }). ${payload.note || ""}`,
      agentName: agentName || task.assignedAgentName || "Agent",
      createdAt: new Date().toISOString(),
    };
    const optimisticTask = {
      ...task,
      bucket: "CONFIRMED",
      followUpType: "Confirmed Order",
      status: "Converted",
      recoveredRevenue: optimisticRevenue,
      assignedAgentName: task.assignedAgentName || agentName || "Agent",
      updatedAt: new Date().toISOString(),
      logs: [optimisticLog, ...(task.logs || [])],
      ...(task.orderPayment || advancePaid > 0
        ? {
            orderPayment: {
              ...(task.orderPayment || {}),
              grandTotal: optimisticRevenue,
              advanceAmount: advancePaid,
              advanceMethod: payload.advanceMethod || null,
              advanceReference: payload.advanceReference || null,
              dueAmount: Math.max(0, optimisticRevenue - advancePaid - Math.max(0, Number(task.orderPayment?.paidAmount || 0) - Number(task.orderPayment?.advanceAmount || 0))),
            },
          }
        : {}),
    };

    applyOptimisticTaskUpdate(optimisticTask);
    revalidateOrdersAndDashboard(task.orderId, "Confirmed");

    let res;
    try {
      res = await apiClient(`/api/follow-ups/${task.id}/convert`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    } catch (err) {
      // undo the optimistic row
      applyOptimisticTaskUpdate(task);
      mutate();
      throw err;
    }
    if (res.success && res.task) {
      applyOptimisticTaskUpdate(
        res.payment ? { ...res.task, orderPayment: orderPaymentFrom(res.payment, task.orderPayment) } : res.task
      );
      mutate();
      revalidateOrdersAndDashboard(res.orderId || task.orderId, "Confirmed");
    }
    return res;
  };

  const cancelOrder = async (task, { note }, agentName) => {
    const optimisticLog = {
      id: Date.now(),
      disposition: "Cancelled",
      note: note || "Cancelled by agent during follow-up",
      agentName: agentName || task.assignedAgentName || "Agent",
      createdAt: new Date().toISOString(),
    };
    const optimisticTask = {
      ...task,
      bucket: "CANCELLED",
      followUpType: "Cancelled Order",
      status: "Not Interested",
      assignedAgentName: task.assignedAgentName || agentName || "Agent",
      updatedAt: new Date().toISOString(),
      logs: [optimisticLog, ...(task.logs || [])],
    };

    applyOptimisticTaskUpdate(optimisticTask);
    revalidateOrdersAndDashboard(task.orderId, "Cancelled");

    const res = await apiClient(`/api/follow-ups/${task.id}/cancel`, {
      method: "POST",
      body: JSON.stringify({ note }),
    });
    if (res.success && res.task) {
      applyOptimisticTaskUpdate(res.task);
      mutate();
      revalidateOrdersAndDashboard(task.orderId, "Cancelled");
    }
    return res;
  };

  const markFake = async (task, { note }, agentName) => {
    applyOptimisticTaskUpdate({
      ...task,
      bucket: "FAKE",
      followUpType: "Fake Order",
      status: "Archived",
      assignedAgentName: task.assignedAgentName || agentName || "Agent",
      updatedAt: new Date().toISOString(),
      logs: [{ id: Date.now(), disposition: "Fake", note: note || "Marked fake by agent during follow-up", agentName: agentName || "Agent", createdAt: new Date().toISOString() }, ...(task.logs || [])],
    });
    revalidateOrdersAndDashboard(task.orderId, "Fake");

    const res = await apiClient(`/api/follow-ups/${task.id}/fake`, {
      method: "POST",
      body: JSON.stringify({ note }),
    });
    if (res.success && res.task) applyOptimisticTaskUpdate(res.task);
    mutate();
    revalidateOrdersAndDashboard(task.orderId, "Fake");
    return res;
  };

  // Pending or Hold (optional day to call again). The order changes first (Online Orders update:
  // stock and confirmation are handled there), then the task is moved with the agent's note.
  const moveTask = async (task, { status, holdUntil, note }) => {
    const current = task.orderPayment?.orderStatus;
    if (task.orderId && task.orderPayment && current !== status) {
      await apiClient(`/api/order/${task.orderId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
    }
    const res = await apiClient(`/api/follow-ups/${task.id}/move`, {
      method: "POST",
      body: JSON.stringify({ status, holdUntil: holdUntil || null, note }),
    });
    if (res.success && res.task) {
      applyOptimisticTaskUpdate({
        ...res.task,
        ...(task.orderPayment ? { orderPayment: { ...task.orderPayment, orderStatus: status } } : {}),
      });
    }
    mutate();
    revalidateOrdersAndDashboard(task.orderId, status);
    return res;
  };

  // Order Distribution: give orders to an employee (agentId null takes them back)
  const assignTasks = async (taskIds, agentId) => {
    const res = await apiClient("/api/follow-ups/assign", {
      method: "POST",
      body: JSON.stringify({ taskIds, agentId: agentId || null }),
    });
    if (res.success && Array.isArray(res.tasks)) {
      const byId = new Map(res.tasks.map((t) => [t.id, t]));
      mutate(
        (current) => {
          if (!current?.tasks) return current;
          const nextTasks = current.tasks.map((t) => (byId.has(t.id) ? { ...t, ...byId.get(t.id) } : t));
          return { ...current, tasks: nextTasks };
        },
        { revalidate: true }
      );
    }
    return res;
  };

  const syncFollowUps = async () => {
    const res = await apiClient("/api/follow-ups/sync", { method: "POST" });
    await mutate();
    return res;
  };

  return {
    allTasks: data?.tasks || EMPTY_ARRAY,
    kpis: data?.kpis || {
      todayScheduled: 0,
      overdue: 0,
      convertedToday: 0,
      recoveredRevenue: 0,
      totalActive: 0,
      dueSoonCount: 0,
    },
    bucketCounts: data?.bucketCounts || EMPTY_OBJECT,
    // days after delivery before an order shows in the Follow Up tab
    cycleDays: data?.cycleDays ?? 30,
    // Order Distribution: { mode, restricted (sees only own orders), canAssign }
    distribution: data?.distribution || DEFAULT_DISTRIBUTION,
    isLoading: isLoading && !data,
    error,
    mutate,
    claimTask,
    logCall,
    convertOrder,
    cancelOrder,
    markFake,
    moveTask,
    assignTasks,
    syncFollowUps,
  };
}
