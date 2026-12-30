"use client";

import { FaWhatsapp } from "react-icons/fa";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import React, { useState, useMemo, useEffect, Suspense } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useFollowUps } from "@/hooks/useFollowUps";
import { usePermission } from "@/context/PermissionProvider";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { FOLLOW_UP_BUCKETS, followUpTabLabel } from "@/lib/followUp";
import FollowUpCycleModal from "@/components/followUp/FollowUpCycleModal";
import UpdateStatusBar from "@/components/followUp/UpdateStatusBar";
import { AssignBar, AssignSelect, useTeam } from "@/components/followUp/AssignBar";
import { AdvancePaymentFields, AdvanceBadge } from "@/components/shared/AdvancePayment";
import { advanceSummary, emptyAdvance, round2 } from "@/lib/advance";
import Link from "next/link";
import { useStoreSetting } from "@/hooks/useStoreSetting";
import OrderUpsellPanel from "@/components/modal/OrderModal/OrderUpsellPanel";
import { FraudBadge, FraudCheckModal, useFraudSummaries, localPhone } from "@/components/shared/FraudCheck";
import toast from "react-hot-toast";
import { markTaskOpened } from "@/lib/agentActivity";
import {
  PhoneCall,
  MessageSquare,
  Clock,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Search,
  X,
  ShoppingBag,
  Calendar,
  TrendingUp,
  FileSpreadsheet,
  BarChart3,
} from "lucide-react";
import { confirmAction } from "@/lib/confirm";
import OrderCustomerCard from "@/components/modal/OrderModal/OrderCustomerCard";

// REPEAT_REFILL's tab name carries the cycle days (see BUCKETS inside the page)

const EXCEL_BUCKET_COLORS = {
  FAILED_ORDER: { fill: "FFFFEDD5", font: "FF9A3412", label: "Failed Order" },
  PENDING_CONFIRMATION: { fill: "FFFEF3C7", font: "FF92400E", label: "Pending / Unconfirmed" },
  CONFIRMED: { fill: "FFD1FAE5", font: "FF065F46", label: "Confirmed" },
  HOLD: { fill: "FFCFFAFE", font: "FF155E75", label: "On Hold" },
  CANCELLED: { fill: "FFFEE2E2", font: "FF991B1B", label: "Cancelled" },
  FAKE: { fill: "FFE5E7EB", font: "FF374151", label: "Fake" },
  REPEAT_REFILL: { fill: "FFE0E7FF", font: "FF3730A3", label: "Follow Up (Repeat)" },
  VIP_HIGH_VALUE: { fill: "FFF3E8FF", font: "FF6B21A8", label: "VIP / High-Value" },
};

const EXCEL_STATUS_COLORS = {
  Pending: { fill: "FFFEF3C7", font: "FF92400E" },
  "No Answer": { fill: "FFFFEDD5", font: "FF9A3412" },
  "Call Back Later": { fill: "FFE0F2FE", font: "FF075985" },
  Converted: { fill: "FFD1FAE5", font: "FF065F46" },
  "On Hold": { fill: "FFCFFAFE", font: "FF155E75" },
  "Not Interested": { fill: "FFFEE2E2", font: "FF991B1B" },
  Archived: { fill: "FFF1F5F9", font: "FF475569" },
};

const DISPOSITIONS = [
  "Busy - Call Back",
  "Phone Switched Off",
  "No Answer",
  "Price Issue",
  "Delivery Charge Issue",
  "Confirmed",
  "Not Interested",
  "Other",
];

const STATUS_BADGE = {
  Pending: "bg-amber-50 text-amber-800 border-amber-200",
  "No Answer": "bg-orange-50 text-orange-800 border-orange-200",
  "Call Back Later": "bg-blue-50 text-blue-800 border-blue-200",
  Converted: "bg-emerald-50 text-emerald-800 border-emerald-200",
  "On Hold": "bg-cyan-50 text-cyan-800 border-cyan-200",
  "Not Interested": "bg-rose-50 text-rose-800 border-rose-200",
  Archived: "bg-gray-100 text-gray-600 border-gray-200",
};

const HISTORY_BADGE = {
  New: "bg-sky-50 text-sky-700 border-sky-200",
  Repeat: "bg-indigo-50 text-indigo-700 border-indigo-200",
  VIP: "bg-purple-50 text-purple-700 border-purple-200",
  "High Return Risk": "bg-rose-50 text-rose-700 border-rose-200",
};

function FollowUpContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { hasPermission, user } = usePermission();
  const agentDisplayName = user?.name || user?.email || "Agent";
  // store name for messages and exports (Branding settings)
  const { settings: storeSettings } = useStoreSetting();
  const storeName = storeSettings?.siteTitle || "our store";
  const canLog = hasPermission("all_orders.log");
  const canConvert = hasPermission("all_orders.convert");
  const canCancel =
    hasPermission("all_orders.cancel") || hasPermission("all_orders.manage");
  const canExport = hasPermission("all_orders.export_excel");
  const canMarkFake = hasPermission("all_orders.mark_fake");
  const canViewPerformance = hasPermission("all_orders.performance_own") || hasPermission("all_orders.performance_all");
  const canSync =
    hasPermission("all_orders.create") || hasPermission("all_orders.manage");

  const {
    allTasks,
    kpis,
    bucketCounts,
    cycleDays,
    isLoading: loading,
    claimTask,
    logCall,
    convertOrder,
    cancelOrder,
    markFake,
    moveTask,
    assignTasks,
    distribution,
    syncFollowUps,
    mutate: mutateFollowUps,
  } = useFollowUps();

  // Order Distribution (General Settings): a manager assigns orders; an employee sees only theirs
  const assignMode = distribution.canAssign && distribution.mode !== "ON_CLICK";
  const { team, mutateTeam } = useTeam(assignMode);
  const [agentFilter, setAgentFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState([]);
  const handleAssign = async (ids, agentId) => {
    const res = await assignTasks(ids, agentId);
    mutateTeam();
    if (Array.isArray(res?.tasks)) {
      const mine = res.tasks.find((t) => t.id === selectedTask?.id);
      if (mine) setSelectedTask((cur) => (cur ? { ...cur, ...mine } : cur));
    }
    return res;
  };

  const [syncing, setSyncing] = useState(false);
  const [cycleOpen, setCycleOpen] = useState(false);
  const canSetCycle = hasPermission("all_orders.manage");
  const BUCKETS = useMemo(
    () => FOLLOW_UP_BUCKETS.map((b) => (b.id === "REPEAT_REFILL" ? { ...b, label: followUpTabLabel(cycleDays) } : b)),
    [cycleDays]
  );
  const [exportingExcel, setExportingExcel] = useState(false);

  // Filters (tab persisted in URL ?tab=... so browser reload keeps the active tab)
  const urlTab = searchParams.get("tab");
  // agents start on the orders that still need a call
  const validInitialTab = BUCKETS.some((b) => b.id === urlTab) ? urlTab : "PENDING_CONFIRMATION";
  const [activeBucket, setActiveBucket] = useState(validInitialTab);

  useEffect(() => {
    const paramTab = searchParams.get("tab");
    if (paramTab && BUCKETS.some((b) => b.id === paramTab)) {
      setActiveBucket(paramTab);
    }
  }, [searchParams]);

  const handleSelectBucket = (bucketId) => {
    setActiveBucket(bucketId);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", bucketId);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [minAmount, setMinAmount] = useState("");
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  // Drawer state
  const [selectedTask, setSelectedTask] = useState(null);
  const [disposition, setDisposition] = useState("Busy - Call Back");
  const [callNote, setCallNote] = useState("");
  const [nextFollowUpAt, setNextFollowUpAt] = useState("");
  const [submittingLog, setSubmittingLog] = useState(false);

  // Direct order conversion state
  const [specialDiscount, setSpecialDiscount] = useState(0);
  const [freeDelivery, setFreeDelivery] = useState(false);
  const [convertAddress, setConvertAddress] = useState("Dhaka, Bangladesh");
  const [advance, setAdvance] = useState(emptyAdvance());
  const [converting, setConverting] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Instant 0ms client-side filtering across tabs, status, search, amount, and dates
  const tasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minAmt = minAmount ? Number(minAmount) : 0;
    const startTs = startDate ? new Date(startDate).setHours(0, 0, 0, 0) : null;
    const endTs = endDate ? new Date(endDate).setHours(23, 59, 59, 999) : null;

    return allTasks.filter((t) => {
      if (activeBucket !== "ALL" && t.bucket !== activeBucket) return false;
      if (statusFilter !== "ALL" && t.status !== statusFilter) return false;
      if (agentFilter === "UNASSIGNED" && t.assignedAgentId) return false;
      if (agentFilter !== "ALL" && agentFilter !== "UNASSIGNED" && t.assignedAgentId !== agentFilter) return false;
      if (minAmt > 0 && Number(t.totalAmount || 0) < minAmt) return false;
      if (q) {
        const match =
          t.customerName?.toLowerCase().includes(q) ||
          t.customerPhone?.toLowerCase().includes(q) ||
          t.orderNumber?.toLowerCase().includes(q) ||
          t.taskCode?.toLowerCase().includes(q);
        if (!match) return false;
      }
      if (startTs || endTs) {
        const ts = new Date(t.createdAt).getTime();
        if (startTs && ts < startTs) return false;
        if (endTs && ts > endTs) return false;
      }
      return true;
    });
  }, [allTasks, activeBucket, statusFilter, agentFilter, minAmount, search, startDate, endDate]);

  // Courier fraud check: delivery history of each number across all connected couriers
  const [fraudSummaries, setFraudSummary] = useFraudSummaries(tasks.map((t) => t.customerPhone));
  const [fraudTask, setFraudTask] = useState(null);

  const handleAutoSync = async () => {
    try {
      setSyncing(true);
      const res = await syncFollowUps();
      toast.success(res.message || "Follow-up rules synced!");
    } catch (err) {
      toast.error(err.message || "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const handleExportExcel = async () => {
    if (!canExport) {
      toast.error("You do not have permission to export follow-ups");
      return;
    }
    if (!tasks || tasks.length === 0) {
      toast.error("No follow-up records to export");
      return;
    }
    try {
      setExportingExcel(true);
      const ExcelJS = (await import("exceljs")).default;
      const workbook = new ExcelJS.Workbook();
      workbook.creator = `${storeName} Admin`;
      workbook.created = new Date();

      const sheetName =
        BUCKETS.find((b) => b.id === activeBucket)?.label.replace(/[\\/?*[\]]/g, "-") ||
        "Follow-ups";
      const ws = workbook.addWorksheet(sheetName, {
        views: [{ state: "frozen", ySplit: 1 }],
      });

      const columns = [
        { header: "#", key: "sl", width: 6 },
        { header: "Task Code", key: "taskCode", width: 16 },
        { header: "Customer Name", key: "customerName", width: 22 },
        { header: "Phone", key: "customerPhone", width: 16 },
        { header: "History", key: "history", width: 15 },
        { header: "Delivery Rate", key: "deliveryRate", width: 14 },
        { header: "Product / Cart Items", key: "products", width: 36 },
        { header: "Amount (BDT)", key: "amount", width: 15 },
        { header: "Order #", key: "orderNumber", width: 18 },
        { header: "Category / Bucket", key: "bucket", width: 22 },
        { header: "Follow-up Type", key: "followUpType", width: 20 },
        { header: "Handled By Agent", key: "agent", width: 20 },
        { header: "Status", key: "status", width: 18 },
        { header: "Attempts", key: "attempts", width: 11 },
        { header: "Next Follow-up", key: "nextFollowUp", width: 20 },
        { header: "Order Date", key: "orderDate", width: 20 },
        { header: "Notes / Address", key: "notes", width: 32 },
        { header: "Agent History (oldest first)", key: "agentHistory", width: 80 },
        { header: "Advance Paid (BDT)", key: "advance", width: 18 },
        { header: "COD Due (BDT)", key: "codDue", width: 15 },
      ];
      ws.columns = columns;

      // Freeze top header row & add auto-filter
      ws.autoFilter = { from: "A1", to: "T1" };

      // Style Header Row (Royal Blue with white bold text)
      const headerRow = ws.getRow(1);
      headerRow.height = 28;
      headerRow.eachCell((cell) => {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF1D4ED8" },
        };
        cell.font = {
          bold: true,
          color: { argb: "FFFFFFFF" },
          size: 11,
        };
        cell.alignment = { vertical: "middle", horizontal: "center", wrapText: false };
        cell.border = {
          top: { style: "thin", color: { argb: "FF1E40AF" } },
          bottom: { style: "medium", color: { argb: "FF1E3A8A" } },
          left: { style: "thin", color: { argb: "FF3B82F6" } },
          right: { style: "thin", color: { argb: "FF3B82F6" } },
        };
      });

      tasks.forEach((task, idx) => {
        const items = Array.isArray(task.cartItems) ? task.cartItems : [];
        const productText =
          items.map((i) => `${i.productName || "Product"} x${i.quantity || 1}`).join(", ") ||
          "Order";
        const bucketMeta = EXCEL_BUCKET_COLORS[task.bucket] || {
          fill: "FFF1F5F9",
          font: "FF334155",
          label: task.bucket,
        };
        const statusMeta = EXCEL_STATUS_COLORS[task.status] || {
          fill: "FFF1F5F9",
          font: "FF334155",
        };

        const row = ws.addRow({
          sl: idx + 1,
          taskCode: task.taskCode || "—",
          customerName: task.customerName || "Guest",
          customerPhone: task.customerPhone || "—",
          history: task.customerHistoryBadge || "New",
          deliveryRate: `${task.deliverySuccessRate ?? 100}%`,
          products: productText,
          amount: Number(task.totalAmount || 0),
          orderNumber: task.orderNumber || "—",
          bucket: bucketMeta.label,
          followUpType: task.followUpType || "—",
          agent: task.assignedAgentName || "Unassigned",
          status: task.status || "Pending",
          attempts: `${task.attemptCount || 0}/${task.maxAttempts || 3}`,
          nextFollowUp: task.nextFollowUpAt
            ? new Date(task.nextFollowUpAt).toLocaleString()
            : "—",
          orderDate: task.orderDate ? new Date(task.orderDate).toLocaleString() : "—",
          notes: task.notes || "—",
          // every agent who worked on it and what they did: "Name – Result (time) || Name – Result (time)"
          agentHistory:
            [...(task.logs || [])]
              .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
              .map((lg) => `${lg.agentName || "Agent"} – ${lg.disposition} (${new Date(lg.createdAt).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true })})`)
              .join(" || ") || "—",
          advance: task.orderPayment ? Number(task.orderPayment.advanceAmount || 0) : 0,
          codDue: task.orderPayment ? Number(task.orderPayment.dueAmount || 0) : Number(task.totalAmount || 0),
        });

        row.height = 22;
        const zebraFill = idx % 2 === 0 ? "FFFFFFFF" : "FFF8FAFC";

        row.eachCell((cell, colNumber) => {
          cell.font = { size: 10, color: { argb: "FF1E293B" } };
          cell.alignment = { vertical: "middle", horizontal: colNumber === 1 || colNumber === 6 || colNumber === 14 ? "center" : "left" };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: zebraFill },
          };
          cell.border = {
            top: { style: "thin", color: { argb: "FFE2E8F0" } },
            bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
            left: { style: "thin", color: { argb: "FFE2E8F0" } },
            right: { style: "thin", color: { argb: "FFE2E8F0" } },
          };

          // Amount column formatting
          if (colNumber === 8 || colNumber === 19 || colNumber === 20) {
            cell.numFmt = "#,##0";
            cell.font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
            cell.alignment = { vertical: "middle", horizontal: "right" };
          }

          // Bucket badge coloring
          if (colNumber === 10) {
            cell.fill = {
              type: "pattern",
              pattern: "solid",
              fgColor: { argb: bucketMeta.fill },
            };
            cell.font = { bold: true, size: 10, color: { argb: bucketMeta.font } };
            cell.alignment = { vertical: "middle", horizontal: "center" };
          }

          // Status badge coloring
          if (colNumber === 13) {
            cell.fill = {
              type: "pattern",
              pattern: "solid",
              fgColor: { argb: statusMeta.fill },
            };
            cell.font = { bold: true, size: 10, color: { argb: statusMeta.font } };
            cell.alignment = { vertical: "middle", horizontal: "center" };
          }
        });
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `${storeName.replace(/[^A-Za-z0-9]+/g, "_")}_FollowUps_${activeBucket}_${dateStr}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(`Exported ${tasks.length} follow-ups to Excel!`);
    } catch (err) {
      console.error("Excel export error:", err);
      toast.error("Failed to export Excel sheet");
    } finally {
      setExportingExcel(false);
    }
  };

  // Instant optimistic Handled By Agent claim when an agent clicks Manage
  const openDrawer = (task) => {
    // On Click: opening an order takes it. On Assign / Auto: orders are given out, opening does not take one.
    const claimOnOpen = distribution.mode === "ON_CLICK";
    const claimed = task.assignedAgentName || !claimOnOpen
      ? task
      : { ...task, assignedAgentName: agentDisplayName };
    setSelectedTask(claimed);
    markTaskOpened(task.id); // Agent Performance: time from opening to the status change
    setDisposition("Busy - Call Back");
    setCallNote("");
    const defaultNext = new Date(Date.now() + 2 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 16);
    setNextFollowUpAt(defaultNext);
    setSpecialDiscount(0);
    setFreeDelivery(false);
    setAdvance(emptyAdvance(task.orderPayment));
    setConvertAddress(
      task.notes?.replace(/^Address:\s*/i, "") || "Dhaka, Bangladesh"
    );

    if (!task.assignedAgentName && claimOnOpen) {
      claimTask(task, agentDisplayName).then((updated) => {
        if (updated) setSelectedTask((cur) => (cur?.id === updated.id ? updated : cur));
      });
    }
  };

  const handleLogCall = async (e) => {
    e.preventDefault();
    if (!selectedTask) return;
    setSubmittingLog(true);
    try {
      const updated = await logCall(
        selectedTask,
        {
          disposition,
          note: callNote,
          nextFollowUpAt: nextFollowUpAt || null,
        },
        agentDisplayName
      );
      setSelectedTask(updated);
      setCallNote("");
      toast.success(
        updated?.status === "Archived"
          ? "Attempt limit reached / Not Interested — Task Archived"
          : "Call log saved!"
      );
    } catch (err) {
      toast.error(err.message || "Failed to save call log");
    } finally {
      setSubmittingLog(false);
    }
  };

  // what the order will cost once confirmed (same sum as the server's convert)
  const confirmTotals = useMemo(() => {
    if (!selectedTask) return { total: 0, otherPaid: 0 };
    const discount = Math.max(0, Number(specialDiscount || 0));
    const op = selectedTask.orderPayment;
    if (selectedTask.orderId && op) {
      const shipping = freeDelivery ? 0 : Number(op.shippingCost ?? 80);
      return {
        total: Math.max(0, round2(Number(op.itemsNet ?? Math.max(0, Number(op.grandTotal || 0) - Number(op.shippingCost || 0))) + shipping - discount)),
        otherPaid: Math.max(0, round2(Number(op.paidAmount || 0) - Number(op.advanceAmount || 0))),
      };
    }
    const items = Array.isArray(selectedTask.cartItems) ? selectedTask.cartItems : [];
    const subtotal =
      items.reduce((sum, it) => sum + Number(it.price || it.unitPrice || 0) * Number(it.quantity || 1), 0) ||
      Number(selectedTask.totalAmount || 0);
    return { total: Math.max(0, round2(subtotal + (freeDelivery ? 0 : 80) - discount)), otherPaid: 0 };
  }, [selectedTask, specialDiscount, freeDelivery]);

  const handleConvertOrder = async () => {
    if (!selectedTask) return;
    const pay = advanceSummary(confirmTotals.total, advance.amount, confirmTotals.otherPaid);
    if (pay.tooMuch) {
      toast.error(`Advance can not be more than ৳${pay.maxAdvance}`);
      return;
    }
    setConverting(true);
    // Close drawer immediately for 0ms instant UX
    const targetTask = selectedTask;
    setSelectedTask(null);
    toast.success("Order confirmed & synced!");
    try {
      await convertOrder(
        targetTask,
        {
          specialDiscount: Number(specialDiscount || 0),
          freeDelivery,
          note: callNote,
          address: convertAddress,
          advanceAmount: pay.advance,
          advanceMethod: pay.advance > 0 ? advance.method : null,
          advanceReference: pay.advance > 0 ? advance.reference.trim() : null,
          confirmTotal: pay.total,
        },
        agentDisplayName
      );
    } catch (err) {
      toast.error(err.message || "Failed to convert order");
    } finally {
      setConverting(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!selectedTask) return;
    setCancelling(true);
    const targetTask = selectedTask;
    setSelectedTask(null);
    toast.success("Order cancelled & synced!");
    try {
      await cancelOrder(
        targetTask,
        { note: callNote || "Cancelled by agent during follow-up" },
        agentDisplayName
      );
    } catch (err) {
      toast.error(err.message || "Failed to cancel order");
    } finally {
      setCancelling(false);
    }
  };

  const handleMarkFake = async () => {
    if (!selectedTask) return;
    if (!(await confirmAction({ title: "Mark as Fake?", text: `${selectedTask.customerName || "This customer"}'s order will be marked Fake. It leaves the call list and moves to the Fake tab.`, confirmText: "Mark as Fake" }))) return;
    const targetTask = selectedTask;
    setCancelling(true);
    setSelectedTask(null);
    try {
      await markFake(targetTask, { note: callNote || "Marked fake by agent during follow-up" }, agentDisplayName);
      toast.success("Marked as fake — moved to the Fake tab");
    } catch (err) {
      toast.error(err.message || "Failed to mark as fake");
      mutateFollowUps();
    } finally {
      setCancelling(false);
    }
  };

  // Update Status (top of Manage): Confirmed / Cancelled / Fake use their own actions,
  // Pending and On Hold change the order and move the task
  const [statusBusy, setStatusBusy] = useState(false);
  const handleApplyStatus = async (status, { holdUntil }) => {
    if (!selectedTask) return;
    if (status === "Confirmed") return handleConvertOrder();
    if (status === "Fake") return handleMarkFake();
    if (status === "Cancelled") {
      if (!(await confirmAction({ title: "Cancel this order?", text: `${selectedTask.customerName || "This customer"}'s order will be cancelled and its items go back to stock.`, confirmText: "Cancel Order" }))) return;
      return handleCancelOrder();
    }
    const task = selectedTask;
    setStatusBusy(true);
    try {
      const res = await moveTask(task, {
        status,
        holdUntil: status === "Hold" && holdUntil ? new Date(holdUntil).toISOString() : null,
        note: callNote,
      });
      if (res?.task) {
        setSelectedTask((cur) =>
          cur?.id === task.id
            ? {
                ...res.task,
                orderPayment: task.orderPayment ? { ...task.orderPayment, orderStatus: status } : task.orderPayment,
                duplicateOrders: task.duplicateOrders,
              }
            : cur
        );
      }
      setCallNote("");
      toast.success(status === "Hold" ? "Moved to On Hold" : "Moved back to Pending");
    } catch (err) {
      toast.error(err.message || "Could not update the status");
      mutateFollowUps();
    } finally {
      setStatusBusy(false);
    }
  };

  const getWhatsAppUrl = (task) => {
    const cleanPhone = String(task.customerPhone || "").replace(/\D/g, "");
    const bdPhone = cleanPhone.startsWith("88")
      ? cleanPhone
      : `88${cleanPhone.replace(/^0+/, "0")}`;
    const firstProd =
      Array.isArray(task.cartItems) && task.cartItems[0]?.productName
        ? task.cartItems[0].productName
        : "আপনার পছন্দের প্রোডাক্ট";
    const msg = `আসসালামু আলাইকুম ${task.customerName}, আপনি ${storeName} ওয়েবসাইটে "${firstProd}" অর্ডার করতে চেয়েছিলেন। অর্ডারটি কনফার্ম করতে বা কোনো তথ্য জানতে চাইলে রিপ্লাই করুন—আমরা স্পেশাল ডেলিভারি সাপোর্ট দিচ্ছি!`;
    return `https://wa.me/${bdPhone}?text=${encodeURIComponent(msg)}`;
  };

  const dueSoonTasks = useMemo(() => {
    const now = Date.now();
    const tenMin = now + 10 * 60 * 1000;
    return tasks.filter(
      (t) =>
        t.status === "Call Back Later" &&
        t.nextFollowUpAt &&
        new Date(t.nextFollowUpAt).getTime() >= now &&
        new Date(t.nextFollowUpAt).getTime() <= tenMin
    );
  }, [tasks]);

  const tablePg = usePagination(tasks || []);
  return (
    <div className="space-y-5 pb-12">
      {/* Header matching Online Orders style */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-2">
            <PhoneCall className="w-5 h-5 text-primary" />
            Sales Follow-up &amp; Retention
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Live failed orders, pending confirmations, confirmed &amp; cancelled recovery queue (auto-updates live)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Live Sync
          </span>
          {canViewPerformance && (
            <Link
              href="/agent-performance"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-semibold shadow-2xs transition"
            >
              <BarChart3 className="w-3.5 h-3.5 text-primary" />
              <span>Agent Performance</span>
            </Link>
          )}
          {canSetCycle && (
            <button
              onClick={() => setCycleOpen(true)}
              title="How many days after delivery an order comes to the Follow Up tab"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-semibold shadow-2xs cursor-pointer transition"
            >
              <RefreshCw className="w-3.5 h-3.5 text-primary" />
              <span>Follow Up Cycle: {cycleDays} days</span>
            </button>
          )}
          {canExport && (
            <button
              onClick={handleExportExcel}
              disabled={exportingExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs cursor-pointer disabled:opacity-60 transition"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{exportingExcel ? "Exporting..." : "Export Excel"}</span>
            </button>
          )}
          {canSync && (
            <button
              onClick={handleAutoSync}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-secound hover:bg-secound-hover text-white text-xs font-semibold shadow-2xs cursor-pointer disabled:opacity-60 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
              <span>{syncing ? "Syncing..." : "Sync Existing Orders"}</span>
            </button>
          )}
        </div>
      </div>

      {/* 10-Minute Callback Reminder */}
      {(kpis.dueSoonCount > 0 || dueSoonTasks.length > 0) && (
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <div className="text-xs text-amber-900">
              <span className="font-bold">Callback Reminder:</span>{" "}
              {dueSoonTasks.length || kpis.dueSoonCount} customer(s) scheduled for{" "}
              <b>Call Back Later</b> within the next 10 minutes.
            </div>
          </div>
          {dueSoonTasks[0] && (
            <button
              onClick={() => openDrawer(dueSoonTasks[0])}
              className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
            >
              Call {dueSoonTasks[0].customerName}
            </button>
          )}
        </div>
      )}

      {/* Top KPI Cards (matching admin dashboard/online-order clean card style) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
              Today&apos;s Scheduled
            </p>
            <h3 className="text-2xl font-bold text-gray-900 mt-1">
              {kpis.todayScheduled || 0}
            </h3>
            <p className="text-[11px] text-primary font-medium mt-0.5">
              Active queue: {kpis.totalActive || 0}
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-primary-light text-primary">
            <Calendar className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
              Overdue Follow-ups
            </p>
            <h3 className="text-2xl font-bold text-rose-600 mt-1">
              {kpis.overdue || 0}
            </h3>
            <p className="text-[11px] text-rose-500 font-medium mt-0.5">
              Needs immediate attention
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-rose-50 text-rose-600">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
              Converted Today
            </p>
            <h3 className="text-2xl font-bold text-emerald-600 mt-1">
              {kpis.convertedToday || 0}
            </h3>
            <p className="text-[11px] text-emerald-600 font-medium mt-0.5">
              Orders confirmed via follow-up
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-600">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-lg border border-gray-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
              Recovered Revenue
            </p>
            <h3 className="text-2xl font-bold text-gray-900 mt-1">
              ৳{Number(kpis.recoveredRevenue || 0).toLocaleString()}
            </h3>
            <p className="text-[11px] text-gray-500 font-medium mt-0.5">
              Total saved &amp; repeat sales
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-blue-50 text-primary">
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Bucket Tabs */}
      <div className="flex sm:flex-wrap gap-1.5 bg-white p-2 rounded-lg border border-gray-200 shadow-2xs overflow-x-auto">
        {BUCKETS.map((b) => {
          const active = activeBucket === b.id;
          return (
            <button
              key={b.id}
              onClick={() => handleSelectBucket(b.id)}
              className={`px-2.5 h-7 rounded text-[12px] font-semibold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                active
                  ? "bg-secound text-white shadow-2xs"
                  : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              }`}
            >
              <span>{b.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${b.badgeClass}`}
              >
                {bucketCounts[b.id] ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters Bar (matching Online Orders inputs) */}
      <div className={`bg-white p-3.5 rounded-lg border border-gray-200 shadow-2xs grid grid-cols-2 ${assignMode ? "lg:grid-cols-7" : "lg:grid-cols-6"} gap-2.5`}>
        <div className="col-span-2 relative">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, order #..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded border border-gray-300 bg-white focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs rounded border border-gray-300 bg-white text-gray-700 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
        >
          <option value="ALL">All Statuses</option>
          <option value="Pending">Pending</option>
          <option value="No Answer">No Answer</option>
          <option value="Call Back Later">Call Back Later</option>
          <option value="Converted">Converted</option>
          <option value="On Hold">On Hold</option>
          <option value="Not Interested">Not Interested</option>
          <option value="Archived">Archived</option>
        </select>

        {assignMode && (
          <select
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded border border-gray-300 bg-white text-gray-700 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
            title="Orders of one employee"
          >
            <option value="ALL">All Employees</option>
            <option value="UNASSIGNED">Not Assigned</option>
            {team.map((e) => (
              <option key={e.id} value={e.id}>{e.name}</option>
            ))}
          </select>
        )}

        <select
          value={minAmount}
          onChange={(e) => setMinAmount(e.target.value)}
          className="px-3 py-2 text-xs rounded border border-gray-300 bg-white text-gray-700 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
        >
          <option value="">Any Order Value</option>
          <option value="2000">৳2,000+ Orders</option>
          <option value="10000">৳10,000+ Orders</option>
          <option value="25000">৳25,000+ VIP</option>
        </select>

        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="px-3 py-2 text-xs rounded border border-gray-300 bg-white text-gray-700 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
          title="From Date"
        />

        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          className="px-3 py-2 text-xs rounded border border-gray-300 bg-white text-gray-700 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
          title="To Date"
        />
      </div>

      {distribution.restricted && (
        <div className="px-4 py-2.5 rounded-lg border border-secound/30 bg-secound/5 text-xs text-gray-700">
          {distribution.mode === "AUTO" ? "Orders are shared out automatically." : "Orders are assigned by your manager."} You see only the orders given to you.
        </div>
      )}

      {/* Main Follow-up Table (matching Online Orders / Product table horizontal scroll) */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden">
        {assignMode && (
          <AssignBar selectedIds={selectedIds} team={team} onAssign={handleAssign} onClear={() => setSelectedIds([])} />
        )}
        <Pagination placement="top" currentPage={tablePg.currentPage} totalPages={tablePg.totalPages} onPageChange={tablePg.setCurrentPage} totalRecords={tablePg.totalRecords} indexOfFirstRecord={tablePg.indexOfFirstRecord} indexOfLastRecord={tablePg.indexOfLastRecord} pageSize={tablePg.pageSize} onPageSizeChange={tablePg.setPageSize} label="tasks" className="border-b border-gray-100" />
        <div className="overflow-x-auto relative">
          <table className="w-full min-w-[1050px] text-left text-xs">
            <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
              <tr>
                {assignMode && (
                  <th className="py-3 pl-4 pr-0 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all on this page"
                      className="w-4 h-4 accent-secound cursor-pointer align-middle"
                      checked={tablePg.currentRecords.length > 0 && tablePg.currentRecords.every((t) => selectedIds.includes(t.id))}
                      onChange={(e) => {
                        const ids = tablePg.currentRecords.map((t) => t.id);
                        setSelectedIds((cur) => (e.target.checked ? [...new Set([...cur, ...ids])] : cur.filter((id) => !ids.includes(id))));
                      }}
                    />
                  </th>
                )}
                <th className="py-3 px-4 whitespace-nowrap">Customer Info</th>
                <th className="py-3 px-4 whitespace-nowrap">Order / Cart Details</th>
                <th className="py-3 px-4 whitespace-nowrap">Follow-up Type</th>
                <th className="py-3 px-4 whitespace-nowrap">Handled By Agent</th>
                <th className="py-3 px-4 whitespace-nowrap">Status &amp; Attempts</th>
                <th className="py-3 px-4 whitespace-nowrap">Next Follow-up</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading && allTasks.length === 0 ? (
                <tr>
                  <td colSpan={assignMode ? 8 : 7} className="py-8 px-4">
                    <div className="space-y-3 animate-pulse">
                      <div className="h-10 bg-gray-100 rounded w-full" />
                      <div className="h-10 bg-gray-100 rounded w-full" />
                    </div>
                  </td>
                </tr>
              ) : tasks.length === 0 ? (
                <tr>
                  <td colSpan={assignMode ? 8 : 7} className="py-12 text-center text-gray-400">
                    No follow-up tasks yet. Incomplete checkouts &amp; new orders will appear here live!
                  </td>
                </tr>
              ) : (
                tablePg.currentRecords.map((task) => {
                  const items = Array.isArray(task.cartItems) ? task.cartItems : [];
                  const isOverdue =
                    task.nextFollowUpAt &&
                    new Date(task.nextFollowUpAt) < new Date() &&
                    !["Converted", "Archived", "Not Interested"].includes(task.status);
                  // same IP + same device as another order (checked on the server)
                  const duplicateOrders = Array.isArray(task.duplicateOrders) ? task.duplicateOrders : [];
                  const isDuplicate = duplicateOrders.length > 0;

                  return (
                    <tr
                      key={task.id}
                      className={`transition-colors ${isDuplicate ? "bg-amber-50 hover:bg-amber-100/70" : "hover:bg-gray-50/70"}`}
                      title={isDuplicate ? `Possible duplicate: same IP and device as ${duplicateOrders.map((d) => "#" + d.orderNumber).join(", ")}` : undefined}
                    >
                      {assignMode && (
                        <td className="py-3 pl-4 pr-0 w-8">
                          <input
                            type="checkbox"
                            aria-label={`Select ${task.customerName}`}
                            className="w-4 h-4 accent-secound cursor-pointer align-middle"
                            checked={selectedIds.includes(task.id)}
                            onChange={(e) =>
                              setSelectedIds((cur) => (e.target.checked ? [...cur, task.id] : cur.filter((id) => id !== task.id)))
                            }
                          />
                        </td>
                      )}
                      {/* Customer Info */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openDrawer(task)}
                          className="font-semibold text-gray-900 text-left underline decoration-gray-500 decoration-[1.5px] underline-offset-[3px] hover:text-secound hover:decoration-secound cursor-pointer"
                          title="Open Manage"
                        >
                          {task.customerName}
                        </button>
                        <div className="flex items-center gap-2 mt-1">
                          <a
                            href={`tel:${task.customerPhone}`}
                            className="text-primary font-mono font-semibold hover:underline"
                          >
                            {task.customerPhone}
                          </a>
                          <a
                            href={getWhatsAppUrl(task)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#25D366]/10 text-[#25D366] hover:bg-[#25D366] hover:text-white transition-colors"
                            title="WhatsApp Template"
                            aria-label="Send WhatsApp message"
                          >
                            <FaWhatsapp className="w-3.5 h-3.5" />
                          </a>
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${
                              HISTORY_BADGE[task.customerHistoryBadge] || HISTORY_BADGE.New
                            }`}
                          >
                            {task.customerHistoryBadge}
                          </span>
                          <FraudBadge
                            phone={task.customerPhone}
                            summary={fraudSummaries[localPhone(task.customerPhone)]}
                            onClick={() => setFraudTask(task)}
                          />
                        </div>
                        {isDuplicate && (
                          <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-300 bg-amber-100 text-[10px] font-semibold text-amber-800 whitespace-nowrap">
                            Same IP + device: {duplicateOrders.slice(0, 2).map((d) => `#${d.orderNumber}`).join(", ")}
                            {duplicateOrders.length > 2 ? ` +${duplicateOrders.length - 2}` : ""}
                          </div>
                        )}
                      </td>

                      {/* Order / Cart Details */}
                      <td className="py-3 px-4 min-w-[210px] max-w-[260px]">
                        <div className="font-semibold text-gray-800 truncate">
                          {items[0]?.productName || "Order"}
                          {items.length > 1 ? ` (+${items.length - 1} more)` : ""}
                        </div>
                        <div className="font-bold text-gray-900 mt-0.5 whitespace-nowrap">
                          ৳{Number(task.totalAmount || 0).toLocaleString()}
                          {task.orderNumber && (
                            <span className="ml-2 text-[10px] font-mono text-gray-500">
                              #{task.orderNumber}
                            </span>
                          )}
                        </div>
                        {task.orderPayment && <AdvanceBadge order={task.orderPayment} className="mt-1" />}
                        <div className="text-[11px] text-gray-400 mt-0.5 whitespace-nowrap">
                          {task.orderDate
                            ? new Date(task.orderDate).toLocaleString([], {
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "—"}
                        </div>
                      </td>

                      {/* Follow-up Type */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="inline-flex px-2.5 py-1 rounded bg-gray-100 text-gray-700 font-semibold text-[11px] border border-gray-200 whitespace-nowrap">
                          {task.followUpType}
                        </span>
                      </td>

                      {/* Handled By Agent (initially blank until clicked) */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        {task.assignedAgentName ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded bg-blue-50 text-blue-800 border border-blue-200 font-semibold text-[11px] whitespace-nowrap">
                            {task.assignedAgentName}
                          </span>
                        ) : (
                          <span className="text-gray-400 font-mono">—</span>
                        )}
                      </td>

                      {/* Status & Attempts */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${
                            STATUS_BADGE[task.status] || STATUS_BADGE.Pending
                          }`}
                        >
                          {task.status}
                        </span>
                        <div className="text-[10px] text-gray-400 mt-1 whitespace-nowrap">
                          Attempts: {task.attemptCount}/{task.maxAttempts}
                        </div>
                      </td>

                      {/* Next Follow-up Date */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        {task.nextFollowUpAt ? (
                          <span
                            className={`text-xs font-medium whitespace-nowrap ${
                              isOverdue ? "text-rose-600 font-bold" : "text-gray-600"
                            }`}
                          >
                            {new Date(task.nextFollowUpAt).toLocaleString([], {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                            {isOverdue && " (Overdue)"}
                          </span>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>

                      {/* Action */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => openDrawer(task)}
                          className="px-3 py-1.5 rounded bg-secound hover:bg-secound-hover text-white text-xs font-semibold cursor-pointer transition shadow-2xs whitespace-nowrap"
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination
            currentPage={tablePg.currentPage}
            totalPages={tablePg.totalPages}
            onPageChange={tablePg.setCurrentPage}
            totalRecords={tablePg.totalRecords}
            indexOfFirstRecord={tablePg.indexOfFirstRecord}
            indexOfLastRecord={tablePg.indexOfLastRecord}
            pageSize={tablePg.pageSize}
            onPageSizeChange={tablePg.setPageSize}
            label="tasks"
            className="border-t border-gray-100 px-4 py-3"
            hideSize
        />
      </div>

      {/* Agent Workflow Side Drawer */}
      {selectedTask && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs">
          <div className="w-full max-w-xl lg:max-w-5xl bg-white h-full overflow-y-auto shadow-2xl flex flex-col">
            {/* Drawer Header */}
            <div className="px-4 sm:px-5 py-3 sm:py-4 border-b border-gray-200 flex flex-wrap-reverse sm:flex-nowrap items-start justify-between gap-2 sm:gap-3 sticky top-0 bg-white z-10">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono font-bold text-primary">
                    {selectedTask.taskCode}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      HISTORY_BADGE[selectedTask.customerHistoryBadge] ||
                      HISTORY_BADGE.New
                    }`}
                  >
                    {selectedTask.customerHistoryBadge}
                  </span>
                  <FraudBadge
                    phone={selectedTask.customerPhone}
                    summary={fraudSummaries[localPhone(selectedTask.customerPhone)]}
                    onClick={() => setFraudTask(selectedTask)}
                  />
                  {selectedTask.assignedAgentName && (
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-semibold">
                      Handled by: {selectedTask.assignedAgentName}
                    </span>
                  )}
                </div>
                <h2 className="text-lg font-bold text-gray-900 mt-1">
                  {selectedTask.customerName} ({selectedTask.customerPhone})
                </h2>
                {assignMode && (
                  <div className="mt-2">
                    <AssignSelect task={selectedTask} team={team} onAssign={handleAssign} />
                  </div>
                )}
              </div>
              <div className="flex items-start gap-2 shrink-0">
                <UpdateStatusBar
                  task={selectedTask}
                  busy={statusBusy || converting || cancelling}
                  allowed={{
                    Pending: canLog || canConvert || canSetCycle,
                    Hold: canLog || canConvert || canSetCycle,
                    Confirmed: canConvert,
                    Cancelled: canCancel,
                    Fake: canMarkFake,
                  }}
                  onApply={handleApplyStatus}
                />
                <button
                  onClick={() => setSelectedTask(null)}
                  className="p-1.5 rounded hover:bg-gray-100 text-gray-500 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* two columns on a wide screen, so nothing needs scrolling */}
            <div className="p-5 flex-1 grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              <div className="space-y-5 min-w-0">
              {/* Customer name / mobile / address, editable */}
              <OrderCustomerCard
                task={selectedTask}
                onSaved={(t, next) => {
                  setSelectedTask((cur) => cur && ({
                    ...cur,
                    customerName: next.name,
                    customerPhone: next.phone,
                    ...(t?.notes !== undefined ? { notes: t.notes } : {}),
                    ...(cur.orderPayment ? { orderPayment: { ...cur.orderPayment, address: { recipientName: next.name, phoneNumber: next.phone, address: next.address, upazila: next.upazila, district: next.district } } } : {}),
                  }));
                  // Confirm Order of a failed checkout uses this address
                  if (!selectedTask?.orderId) setConvertAddress(next.address);
                  mutateFollowUps?.();
                }}
              />

              {/* 1. Quick Communication Buttons */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  1. Quick Communication
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={`tel:${selectedTask.customerPhone}`}
                    className="py-2 px-3 rounded bg-blue-50 hover:bg-blue-100 text-primary text-xs font-semibold flex items-center justify-center gap-1.5 border border-blue-200"
                  >
                    <PhoneCall className="w-4 h-4" />
                    <span>Call Now</span>
                  </a>
                  <a
                    href={getWhatsAppUrl(selectedTask)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-2 px-3 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold flex items-center justify-center gap-1.5 border border-emerald-200"
                  >
                    <FaWhatsapp className="w-4 h-4 text-[#25D366]" />
                    <span>WhatsApp</span>
                  </a>
                </div>
              </div>

              {/* Order / Cart Snapshot */}
              <div className="p-4 rounded-lg bg-gray-50 border border-gray-200 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-gray-700">
                  <span>{selectedTask.followUpType}</span>
                  <span className="text-sm text-gray-900">
                    ৳{Number(selectedTask.totalAmount || 0).toLocaleString()}
                  </span>
                </div>
                {Number(selectedTask.orderPayment?.advanceAmount || 0) > 0 && (
                  <div className="flex items-center justify-between text-xs">
                    <AdvanceBadge order={selectedTask.orderPayment} />
                    <span className="font-semibold text-rose-600">
                      Due (COD): ৳{Number(selectedTask.orderPayment.dueAmount || 0).toLocaleString()}
                    </span>
                  </div>
                )}
                {(Array.isArray(selectedTask.cartItems)
                  ? selectedTask.cartItems
                  : []
                ).map((it, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between text-xs text-gray-600"
                  >
                    <span className="truncate pr-2">
                      {it.productName} × {it.quantity || 1}
                    </span>
                    <span className="font-semibold">
                      ৳{Number(it.price || 0).toLocaleString()}
                    </span>
                  </div>
                ))}
                {selectedTask.notes && (
                  <div className="text-[11px] text-gray-500 pt-1 border-t border-gray-200">
                    {selectedTask.notes}
                  </div>
                )}
              </div>

              {/* Upsell: add more products to the customer's order during the call */}
              {selectedTask.orderId && (
                <OrderUpsellPanel
                  key={selectedTask.orderId}
                  orderId={selectedTask.orderId}
                  compact
                  onAdded={(order) => {
                    if (order?.grandTotal !== undefined) {
                      setSelectedTask((cur) => {
                        if (!cur) return cur;
                        // show the order's lines right away, upsold products included
                        const before = new Map((Array.isArray(cur.cartItems) ? cur.cartItems : []).map((i) => [`${i.productId}:${i.productVariantId || ""}`, i]));
                        const cartItems = Array.isArray(order.orderItems)
                          ? order.orderItems.map((it) => {
                              const old = before.get(`${it.productId}:${it.productVariantId || ""}`) || {};
                              return { ...old, productId: it.productId, productVariantId: it.productVariantId || null, productName: it.product?.productName || old.productName || "Product", quantity: it.quantity, price: Number(it.unitPrice) || 0 };
                            })
                          : cur.cartItems;
                        const orderPayment = cur.orderPayment
                          ? {
                              ...cur.orderPayment,
                              totalAmount: Number(order.totalAmount ?? cur.orderPayment.totalAmount),
                              shippingCost: order.shippingCost === undefined || order.shippingCost === null ? cur.orderPayment.shippingCost : Number(order.shippingCost),
                              grandTotal: Number(order.grandTotal),
                              paidAmount: Number(order.paidAmount ?? cur.orderPayment.paidAmount),
                              dueAmount: Number(order.dueAmount ?? cur.orderPayment.dueAmount),
                            }
                          : cur.orderPayment;
                        return { ...cur, totalAmount: Number(order.grandTotal), cartItems, orderPayment };
                      });
                    }
                    mutateFollowUps?.();
                  }}
                />
              )}

              </div>

              <div className="space-y-5 min-w-0">
              {/* 2. Call Log & Disposition */}
              {canLog && (
                <form
                  onSubmit={handleLogCall}
                  className="p-4 rounded-lg border border-gray-200 space-y-3"
                >
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                    2. Log Call Outcome &amp; Schedule Next
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                        Disposition / Outcome
                      </label>
                      <select
                        value={disposition}
                        onChange={(e) => setDisposition(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded border border-gray-300 bg-white"
                      >
                        {DISPOSITIONS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                        Next Follow-up Date/Time
                      </label>
                      <input
                        type="datetime-local"
                        value={nextFollowUpAt}
                        onChange={(e) => setNextFollowUpAt(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded border border-gray-300"
                      />
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    value={callNote}
                    onChange={(e) => setCallNote(e.target.value)}
                    placeholder="Write short note from customer conversation..."
                    className="w-full px-3 py-2 text-xs rounded border border-gray-300"
                  />
                  <button
                    type="submit"
                    disabled={submittingLog}
                    className="w-full py-2 rounded bg-secound hover:bg-secound-hover text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {submittingLog ? "Saving..." : "Save Call Log"}
                  </button>
                </form>
              )}

              {/* 3. Direct Order Creation / Modification */}
              {(canConvert || canCancel) && selectedTask.status !== "Converted" && (
                <div className="p-4 rounded-lg bg-blue-50/70 border border-blue-200 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-blue-900 flex items-center gap-1.5">
                    <ShoppingBag className="w-4 h-4 text-primary" />
                    3. Direct Order Confirmation (Special Offer)
                  </h3>
                  {canConvert && (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                            Special Discount (৳)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={specialDiscount}
                            onChange={(e) => setSpecialDiscount(e.target.value)}
                            className="w-full px-3 py-2 text-xs rounded border border-blue-200 bg-white"
                          />
                        </div>
                        <div className="flex items-end pb-2">
                          <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={freeDelivery}
                              onChange={(e) => setFreeDelivery(e.target.checked)}
                              className="rounded border-blue-300"
                            />
                            <span>Apply Free Delivery</span>
                          </label>
                        </div>
                      </div>
                      <AdvancePaymentFields
                        value={advance}
                        onChange={setAdvance}
                        total={confirmTotals.total}
                        otherPaid={confirmTotals.otherPaid}
                        disabled={converting}
                      />
                      {!selectedTask.orderId && (
                        <input
                          type="text"
                          value={convertAddress}
                          onChange={(e) => setConvertAddress(e.target.value)}
                          placeholder="Delivery Address"
                          className="w-full px-3 py-2 text-xs rounded border border-blue-200 bg-white"
                        />
                      )}
                    </>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {canConvert && (
                      <button
                        type="button"
                        onClick={handleConvertOrder}
                        disabled={converting || cancelling}
                        className="py-2 px-3 rounded bg-secound hover:bg-secound-hover text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {converting ? "Confirming..." : "Confirm Order"}
                      </button>
                    )}
                    {canCancel && selectedTask.bucket !== "CANCELLED" && (
                      <button
                        type="button"
                        onClick={handleCancelOrder}
                        disabled={converting || cancelling}
                        className="py-2 px-3 rounded bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {cancelling ? "Cancelling..." : "Cancel Order"}
                      </button>
                    )}
                    {canMarkFake && selectedTask.bucket !== "FAKE" && (
                      <button
                        type="button"
                        onClick={handleMarkFake}
                        disabled={converting || cancelling}
                        className="py-2 px-3 rounded bg-gray-700 hover:bg-gray-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        Mark as Fake
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Activity Timeline */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Activity Timeline ({selectedTask.logs?.length || 0})
                </h3>
                {selectedTask.logs?.length ? (
                  <div className="space-y-2">
                    {selectedTask.logs.map((lg) => (
                      <div
                        key={lg.id}
                        className="p-3 rounded-lg bg-gray-50 border border-gray-200 text-xs"
                      >
                        <div className="flex items-center justify-between font-bold text-gray-800">
                          <span>{lg.disposition}</span>
                          <span className="text-[10px] font-normal text-gray-400">
                            {new Date(lg.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {lg.note && (
                          <p className="text-gray-600 mt-1">{lg.note}</p>
                        )}
                        <p className="text-[10px] text-gray-400 mt-1">
                          Handled by: {lg.agentName}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400">No call logs recorded yet.</p>
                )}
              </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <FraudCheckModal
        open={Boolean(fraudTask)}
        phone={fraudTask?.customerPhone}
        orderId={fraudTask?.orderId}
        customerName={fraudTask?.customerName}
        onClose={() => setFraudTask(null)}
        onResult={setFraudSummary}
      />
      {cycleOpen && (
        <FollowUpCycleModal
          days={cycleDays}
          onClose={() => setCycleOpen(false)}
          onSaved={() => { setCycleOpen(false); mutateFollowUps(); }}
        />
      )}
    </div>
  );
}

export default function FollowUpPage() {
  return (
    <ProtectedRoute requiredPermission="all_orders.view">
      <Suspense fallback={null}>
        <FollowUpContent />
      </Suspense>
    </ProtectedRoute>
  );
}
