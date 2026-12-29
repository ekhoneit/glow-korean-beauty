"use client";

import React, { useMemo, useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import toast from "react-hot-toast";
import {
  Boxes, PackageCheck, PackageOpen, Truck, Send, Search, Printer, FileText,
  Lock, RotateCcw, Phone, MapPin, Clock, CheckSquare, Square, Loader2, Undo2,
  ChevronDown, Download, Tag, Package,
} from "lucide-react";
import Swal from "sweetalert2";
import Pagination from "@/components/shared/pagination";
import { usePagination } from "@/hooks/usePagination";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { useOrders } from "@/lib/dataFetch";
import { apiClient } from "@/lib/apiClient";
import { getProductThumbnail } from "@/utils/productImage";
import { clientPDFGenerator, printPDFBlob } from "@/lib/invoicePDF";
import DispatchModal from "@/components/modal/CourierModal/DispatchModal";
import { normalizeOrderStatus, isOrderWithCourier, isStatusLocked } from "@/app/(dashboard)/online-order/page";
import { courierStatusInfo, courierName } from "@/lib/courierStatuses";
import { getSettlement } from "@/components/modal/OrderModal/CourierSettlementPanel";

// Packaging starts at Confirmed. Team moves orders Confirmed → Packing → Ready to Ship,
// then submits to a courier. Everything after that is driven by the courier API.
const TABS = [
  { value: "Confirmed", label: "To Pack", hint: "Confirmed orders waiting to be packed" },
  { value: "Processing", label: "Packing", hint: "Currently being packed" },
  { value: "ReadyToShip", label: "Ready to Ship", hint: "Packed — submit to Steadfast or Pathao" },
  { value: "InCourier", label: "Courier Submitted", hint: "Waiting for courier pickup · auto-updated", auto: true },
  { value: "Shipped", label: "In Transit", hint: "On the way to the customer · auto-updated", auto: true },
  { value: "Hold", label: "On Hold", hint: "Held by courier · auto-updated", auto: true },
  { value: "Delivered", label: "Delivered", hint: "Delivered · auto-updated", auto: true },
  { value: "PartialDelivered", label: "Partial Delivered", hint: "Courier marked partial: customer kept some items, or paid only the delivery fee · auto-updated", auto: true },
  { value: "Returned", label: "Returned", hint: "Came back from courier — check & restock", auto: true },
  { value: "CourierCancelled", label: "Courier Cancelled", hint: "Courier could not deliver (customer refused or unreachable) — parcel is coming back · auto-updated", auto: true },
];

// Which packaging tab an order belongs to. Courier outcomes follow the
// courier's own status so the team sees exactly what Steadfast / Pathao show.
const tabOf = (o) => {
  const s = normalizeOrderStatus(o.status);
  if (o.shipment?.status === "PartialDelivered") return "PartialDelivered";
  if (s === "Cancelled" && o.shipment) return "CourierCancelled";
  return s;
};
const TAB_VALUES = new Set(TABS.map((t) => t.value));

const STATUS_STYLE = {
  Confirmed: "bg-sky-50 text-sky-700 border-sky-200",
  Processing: "bg-amber-50 text-amber-700 border-amber-200",
  ReadyToShip: "bg-teal-50 text-teal-700 border-teal-200",
  InCourier: "bg-indigo-50 text-indigo-700 border-indigo-200",
  Shipped: "bg-violet-50 text-violet-700 border-violet-200",
  Hold: "bg-orange-50 text-orange-700 border-orange-200",
  Delivered: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Returned: "bg-rose-50 text-rose-700 border-rose-200",
  PartialDelivered: "bg-teal-50 text-teal-700 border-teal-200",
  CourierCancelled: "bg-rose-50 text-rose-700 border-rose-200",
};
const STATUS_LABEL = Object.fromEntries(TABS.map((t) => [t.value, t.label]));

const timeAgo = (d) => {
  if (!d) return "";
  const m = Math.floor((Date.now() - new Date(d).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
};

// Bulk documents: what each format is called and how its file is named
const DOC_FORMATS = {
  standard: { title: "Invoices", file: "Invoices" },
  label: { title: "Shipping Labels", file: "Shipping-Labels" },
  pos: { title: "POS Receipts", file: "POS-Receipts" },
};

// COD the courier collects: what the customer still owes (same as the single dispatch form)
const codOf = (o) => {
  if (o.paymentMethod === "COD") {
    return o.dueAmount !== null && o.dueAmount !== undefined ? Number(o.dueAmount) : Number(o.grandTotal || 0);
  }
  return o.dueAmount ? Number(o.dueAmount) : 0;
};

const COURIER_LABEL = { STEADFAST: "Steadfast", PATHAO: "Pathao" };

const variantLabel = (item) => {
  const v = item.productVariant;
  if (!v) return "";
  const attrs = v.attributes || v.variantAttributes;
  if (attrs && typeof attrs === "object") return Object.values(attrs).filter(Boolean).join(" / ");
  return v.title || v.name || v.sku || "";
};

function PackagingContent() {
  const { hasPermission } = usePermission();
  const canUpdate = hasPermission("packaging.update_status");
  const canDispatch = hasPermission("packaging.dispatch");
  const canPrint = hasPermission("packaging.print");

  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tabParam = searchParams?.get("tab");
  const activeTab = TAB_VALUES.has(tabParam) ? tabParam : "Confirmed";

  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy] = useState(() => new Set());
  const [dispatchOrder, setDispatchOrder] = useState(null);
  const [dispatchCourier, setDispatchCourier] = useState("STEADFAST");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkWorking, setBulkWorking] = useState(false);
  const [sending, setSending] = useState(null); // { courier, done, total } while a bulk courier send runs
  const bulkMenuRef = useRef(null);

  useEffect(() => {
    if (!bulkOpen) return;
    const close = (e) => { if (bulkMenuRef.current && !bulkMenuRef.current.contains(e.target)) setBulkOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [bulkOpen]);

  const { data: serverOrders, isLoading, mutate } = useOrders(1, 10000);

  // Pending optimistic moves survive background polling until the server confirms them,
  // so an order never flickers back into its old tab while the save is in flight.
  const [pendingStatus, setPendingStatus] = useState(() => new Map());
  const orders = useMemo(() => (
    pendingStatus.size === 0
      ? serverOrders
      : serverOrders.map((o) => (pendingStatus.has(o.id) ? { ...o, status: pendingStatus.get(o.id) } : o))
  ), [serverOrders, pendingStatus]);

  // Keep the active tab visible on narrow screens
  const activeTabRef = useRef(null);
  useEffect(() => {
    activeTabRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [activeTab]);

  // No data yet (first visit, nothing cached): show placeholders, never a misleading 0
  const firstLoad = isLoading && serverOrders.length === 0;

  const counts = useMemo(() => {
    const c = {};
    for (const o of orders) {
      const s = tabOf(o);
      c[s] = (c[s] || 0) + 1;
    }
    return c;
  }, [orders]);

  const tabOrders = useMemo(() => {
    const term = search.trim().toLowerCase();
    return orders
      .filter((o) => tabOf(o) === activeTab)
      .filter((o) => !term || [o.orderNumber, o.customer?.fullName, o.customer?.phone, o.shippingAddress?.phoneNumber, o.shipment?.trackingCode]
        .some((f) => f && String(f).toLowerCase().includes(term)))
      // Oldest first for the packing queue (first in, first out)
      .sort((a, b) => new Date(a.orderDate || a.createdAt) - new Date(b.orderDate || b.createdAt));
  }, [orders, activeTab, search]);

  const {
    currentRecords: pageOrders,
    currentPage,
    setCurrentPage,
    totalPages,
    totalRecords,
    indexOfFirstRecord,
    indexOfLastRecord,
    pageSize,
    setPageSize,
    resetToFirstPage,
  } = usePagination(tabOrders);

  useEffect(() => { resetToFirstPage(); }, [activeTab, search, resetToFirstPage]);

  const switchTab = (value) => {
    setSelected(new Set());
    router.replace(`${pathname}?tab=${value}`, { scroll: false });
  };

  // ---------- optimistic status change ----------
  const setStatus = async (ordersToMove, nextStatus) => {
    const ids = new Set(ordersToMove.map((o) => o.id));
    const patch = (cur) => {
      if (!cur?.orders) return cur;
      return { ...cur, orders: cur.orders.map((o) => (ids.has(o.id) ? { ...o, status: nextStatus } : o)) };
    };
    const snapshot = new Map(ordersToMove.map((o) => [o.id, o.status]));
    setPendingStatus((m) => { const n = new Map(m); ids.forEach((id) => n.set(id, nextStatus)); return n; });
    mutate(patch, { revalidate: false });
    setBusy((b) => new Set([...b, ...ids]));
    setSelected(new Set());

    const results = await Promise.allSettled(
      ordersToMove.map((o) =>
        apiClient(`/api/order/${o.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        })
      )
    );
    const failed = ordersToMove.filter((_, i) => results[i].status === "rejected");
    if (failed.length) {
      const failedIds = new Set(failed.map((o) => o.id));
      setPendingStatus((m) => { const n = new Map(m); failedIds.forEach((id) => n.delete(id)); return n; });
      mutate((cur) => (cur?.orders
        ? { ...cur, orders: cur.orders.map((o) => (failedIds.has(o.id) ? { ...o, status: snapshot.get(o.id) } : o)) }
        : cur), { revalidate: false });
      toast.error(results.find((r) => r.status === "rejected")?.reason?.message || `${failed.length} order(s) could not be updated`);
    }
    const okCount = ordersToMove.length - failed.length;
    if (okCount) toast.success(`${okCount} order(s) moved to ${STATUS_LABEL[nextStatus] || nextStatus}`);
    setBusy((b) => { const n = new Set(b); ids.forEach((id) => n.delete(id)); return n; });
    // Fetch fresh data first, then drop the overrides — no flash of the old status
    await mutate();
    setPendingStatus((m) => { const n = new Map(m); ids.forEach((id) => n.delete(id)); return n; });
  };

  // ---------- printing ----------
  const printDocs = async (list, kind) => {
    if (!list.length) return;
    const t = toast.loading(`Preparing ${kind === "label" ? "labels" : "invoices"}…`);
    try {
      let blob;
      if (list.length === 1) {
        blob = kind === "label"
          ? await clientPDFGenerator.generateShippingLabel(list[0])
          : await clientPDFGenerator.generateInvoice(list[0]);
      } else {
        blob = kind === "label"
          ? await clientPDFGenerator.generateAllShippingLabels(list)
          : await clientPDFGenerator.generateAllInvoices(list);
      }
      printPDFBlob(blob);
      toast.success("Ready to print", { id: t });
    } catch (e) {
      toast.error(e?.message || "Could not generate PDF", { id: t });
    }
  };

  // ---------- bulk documents (selected rows, or every row in this tab) ----------
  const runBulkDocs = async (format, action) => {
    setBulkOpen(false);
    const list = selected.size ? tabOrders.filter((o) => selected.has(o.id)) : tabOrders;
    if (!list.length) {
      toast.error("No orders in this tab");
      return;
    }
    const f = DOC_FORMATS[format];
    setBulkWorking(true);
    const t = toast.loading(`${action === "print" ? "Preparing" : "Generating"} ${list.length} ${f.title}…`);
    try {
      const blob = format === "pos"
        ? await clientPDFGenerator.generateAllPOSReceipts(list)
        : format === "label"
          ? await clientPDFGenerator.generateAllShippingLabels(list)
          : await clientPDFGenerator.generateAllInvoices(list);
      if (action === "print") {
        printPDFBlob(blob);
        toast.success(`Print dialog opened for ${list.length} ${f.title}`, { id: t });
      } else {
        const d = new Date();
        const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const tab = (STATUS_LABEL[activeTab] || activeTab).replace(/\s+/g, "-");
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${tab}-${f.file}-${list.length}-Orders-${date}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        toast.success(`Downloaded ${list.length} ${f.title} in one PDF`, { id: t });
      }
    } catch (e) {
      toast.error(e?.message || "Could not generate PDF", { id: t });
    } finally {
      setBulkWorking(false);
    }
  };

  // ---------- bulk send to courier (Ready to Ship only) ----------
  const sendToCourier = async (courier) => {
    const name = COURIER_LABEL[courier];
    const list = tabOrders.filter((o) => selected.has(o.id) && tabOf(o) === "ReadyToShip" && !o.shipment);
    if (!list.length) {
      toast.error("Select Ready to Ship orders first");
      return;
    }
    const codTotal = list.reduce((t, o) => t + codOf(o), 0);
    const ok = await Swal.fire({
      title: `Send ${list.length} order(s) to ${name}?`,
      html: `Each parcel is booked with the customer's due amount as COD (৳${codTotal.toLocaleString()} in total).<br/>Orders are sent one by one; any that fail stay in Ready to Ship.`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: `Send to ${name}`,
      cancelButtonText: "Cancel",
    });
    if (!ok.isConfirmed) return;

    const ids = new Set(list.map((o) => o.id));
    setBusy((b) => new Set([...b, ...ids]));
    setSending({ courier, done: 0, total: list.length });
    const failed = [];
    let sent = 0;
    for (const o of list) {
      const phone = o.shippingAddress?.phoneNumber || o.customer?.phone || "";
      const address = [o.shippingAddress?.address, o.shippingAddress?.upazila, o.shippingAddress?.district].filter(Boolean).join(", ");
      if (String(phone).trim().length < 11) {
        failed.push({ o, reason: "No valid 11-digit mobile number" });
      } else if (address.trim().length < 5) {
        failed.push({ o, reason: "Delivery address is incomplete" });
      } else {
        try {
          await apiClient("/api/shipments/create", {
            method: "POST",
            body: JSON.stringify({
              orderId: o.id,
              courier,
              deliveryType: courier === "PATHAO" ? 48 : 0,
              note: "", // the order note is internal and never goes to the courier
              codAmountOverride: codOf(o),
              ...(courier === "PATHAO" ? { itemWeight: 0.5 } : {}),
            }),
          });
          sent += 1;
        } catch (e) {
          failed.push({ o, reason: e?.message || "Courier rejected the order" });
        }
      }
      setSending((cur) => (cur ? { ...cur, done: cur.done + 1 } : cur));
    }
    setSending(null);
    setBusy((b) => { const n = new Set(b); ids.forEach((id) => n.delete(id)); return n; });
    setSelected((cur) => { const n = new Set(cur); list.forEach((o) => { if (!failed.some((f) => f.o.id === o.id)) n.delete(o.id); }); return n; });
    await mutate();

    if (sent) toast.success(`${sent} order(s) sent to ${name} — status will now update automatically`);
    if (failed.length) {
      const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
      Swal.fire({
        title: `${failed.length} order(s) not sent`,
        icon: "warning",
        html: `<div style="text-align:left;font-size:13px;max-height:260px;overflow:auto">${failed
          .map((f) => `<div style="padding:4px 0;border-bottom:1px solid #eee"><b>#${esc(f.o.orderNumber)}</b> — ${esc(f.reason)}</div>`)
          .join("")}</div>`,
      });
    }
  };

  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allSelected = tabOrders.length > 0 && tabOrders.every((o) => selected.has(o.id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(tabOrders.map((o) => o.id)));
  const selectedOrders = tabOrders.filter((o) => selected.has(o.id));
  const tabInfo = TABS.find((t) => t.value === activeTab);
  const manualTab = ["Confirmed", "Processing", "ReadyToShip"].includes(activeTab);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-slate-900"><Boxes className="w-6 h-6 text-primary" /> Packaging</h1>
          <p className="text-sm text-slate-500 mt-0.5">Pack confirmed orders, then hand them to Steadfast or Pathao. Courier stages update automatically.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {canPrint && (
              <div className="relative" ref={bulkMenuRef}>
                <button
                  type="button"
                  onClick={() => setBulkOpen((v) => !v)}
                  disabled={bulkWorking || tabOrders.length === 0}
                  className={`inline-flex items-center justify-center gap-1.5 px-3.5 h-9 rounded-md text-xs font-semibold text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${selectedOrders.length ? "bg-amber-600 hover:bg-amber-700" : "bg-secound hover:bg-secound-hover"}`}
                >
                  {bulkWorking ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                  {bulkWorking ? "Processing…" : selectedOrders.length ? `Bulk (${selectedOrders.length})` : `Bulk Invoices (${tabOrders.length})`}
                  {!bulkWorking && <ChevronDown className={`w-3.5 h-3.5 transition-transform ${bulkOpen ? "rotate-180" : ""}`} />}
                </button>
                {bulkOpen && (
                  <div className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] bg-white rounded-xl shadow-2xl border border-slate-200 z-50 py-2 text-xs divide-y divide-slate-100">
                    <div className="px-3.5 py-2 bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[10px] flex items-center justify-between gap-2">
                      <span>{selectedOrders.length ? `${selectedOrders.length} selected order(s)` : `All ${tabOrders.length} in ${tabInfo?.label}`}</span>
                      {selectedOrders.length > 0 && (
                        <button type="button" onClick={() => { setSelected(new Set()); setBulkOpen(false); }} className="text-[10px] text-rose-600 hover:underline cursor-pointer normal-case">
                          Clear selection
                        </button>
                      )}
                    </div>
                    {[
                      { action: "download", head: "Download (combined PDF)", headIcon: Download, headCls: "text-slate-400", rowCls: "hover:bg-slate-100" },
                      { action: "print", head: "Direct print", headIcon: Printer, headCls: "text-emerald-700", rowCls: "hover:bg-emerald-50" },
                    ].map(({ action, head, headIcon: HeadIcon, headCls, rowCls }) => (
                      <div key={action} className={`py-1.5 ${action === "print" ? "bg-emerald-50/20" : ""}`}>
                        <div className={`px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${headCls}`}>
                          <HeadIcon className="w-3 h-3" /> {head}
                        </div>
                        {[
                          { format: "standard", icon: FileText, cls: "text-secound", title: "Standard Invoices (A4)", sub: "Full invoice pages with items & totals" },
                          { format: "label", icon: Tag, cls: "text-amber-600", title: "Shipping Labels", sub: "3×4 inch labels with items, COD & QR" },
                          { format: "pos", icon: Package, cls: "text-indigo-600", title: "POS Receipts", sub: "80mm thermal receipt slips" },
                        ].map(({ format, icon: Icon, cls, title, sub }) => (
                          <button
                            key={format}
                            type="button"
                            onClick={() => runBulkDocs(format, action)}
                            className={`w-full text-left px-4 py-2 text-slate-700 flex items-center gap-2.5 cursor-pointer ${rowCls}`}
                          >
                            {action === "print" ? <Printer className={`w-4 h-4 shrink-0 ${cls}`} /> : <Icon className={`w-4 h-4 shrink-0 ${cls}`} />}
                            <div>
                              <p className="font-semibold text-slate-900 text-xs">{action === "print" ? `Print ${title}` : title}</p>
                              <p className="text-[10px] text-slate-500">{sub}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-semibold">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> Live
          </span>
        </div>
      </div>

      {/* Workflow strip */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {[
          { v: "Confirmed", icon: PackageOpen, title: "To Pack" },
          { v: "Processing", icon: Boxes, title: "Packing" },
          { v: "ReadyToShip", icon: PackageCheck, title: "Ready to Ship" },
        ].map(({ v, icon: Icon, title }) => (
          <button
            key={v}
            type="button"
            onClick={() => switchTab(v)}
            className={`text-left rounded-lg border bg-white p-3 sm:p-4 transition-colors ${activeTab === v ? "border-primary ring-1 ring-primary/30" : "border-slate-200 hover:border-slate-300"}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</span>
              <Icon className={`w-4 h-4 ${activeTab === v ? "text-primary" : "text-slate-400"}`} />
            </div>
            {firstLoad
              ? <div className="mt-2 h-6 w-10 rounded bg-slate-200/70 animate-pulse" />
              : <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">{counts[v] || 0}</div>}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-lg border border-slate-200">
        {/* Tabs: row 1 = packing work, row 2 = courier stages (auto from the courier API).
            Two wrapping rows so every tab stays visible on small screens. */}
        <div className="border-b border-slate-200 px-2 sm:px-3 py-2 space-y-1.5">
          {[
            { title: "Packing", tabs: TABS.filter((t) => !t.auto) },
            { title: "Courier (auto)", tabs: TABS.filter((t) => t.auto) },
          ].map((group) => (
            <div key={group.title} className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
              <span className="shrink-0 sm:w-24 px-1 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider text-slate-400">{group.title}</span>
              <div className="flex flex-wrap items-center gap-1">
                {group.tabs.map((t) => {
                  const active = t.value === activeTab;
                  return (
                    <button
                      key={t.value}
                      ref={active ? activeTabRef : undefined}
                      type="button"
                      onClick={() => switchTab(t.value)}
                      className={`flex items-center gap-1.5 px-2.5 h-8 rounded-md text-[13px] font-medium whitespace-nowrap border transition-colors ${active ? "border-primary bg-primary/5 text-primary" : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"}`}
                    >
                      {t.auto && <Lock className="w-3 h-3 opacity-60" />}
                      {t.label}
                      <span className={`min-w-[20px] px-1.5 rounded text-[11px] font-semibold tabular-nums ${active ? "bg-secound text-white" : "bg-slate-100 text-slate-600"}`}>
                        {firstLoad ? "·" : counts[t.value] || 0}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Toolbar */}
        <div className="flex flex-col lg:flex-row lg:items-center gap-3 p-3 sm:p-4 border-b border-slate-100">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order no, customer, phone, tracking…"
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            />
          </div>
          <p className="text-xs text-slate-500 lg:max-w-xs">{tabInfo?.hint}</p>
        </div>

        {/* Bulk bar */}
        {selectedOrders.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-2.5 bg-primary-light border-b border-slate-200 text-sm">
            <span className="font-semibold text-slate-800 mr-1">{selectedOrders.length} selected</span>
            {canUpdate && activeTab === "Confirmed" && (
              <button onClick={() => setStatus(selectedOrders, "Processing")} className="inline-flex items-center gap-1.5 px-3 h-8 rounded-md bg-secound text-white text-xs font-semibold hover:bg-secound-hover">
                <Boxes className="w-3.5 h-3.5" /> Start Packing
              </button>
            )}
            {canUpdate && activeTab === "Processing" && (
              <button onClick={() => setStatus(selectedOrders, "ReadyToShip")} className="inline-flex items-center gap-1.5 px-3 h-8 rounded-md bg-secound text-white text-xs font-semibold hover:bg-secound-hover">
                <PackageCheck className="w-3.5 h-3.5" /> Mark Ready to Ship
              </button>
            )}
            {canDispatch && activeTab === "ReadyToShip" && (
              sending ? (
                <span className="inline-flex items-center gap-1.5 px-3 h-8 rounded-md bg-white border border-slate-300 text-xs font-semibold text-slate-700">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                  Sending to {COURIER_LABEL[sending.courier]} {sending.done}/{sending.total}
                </span>
              ) : (
                <>
                  <button onClick={() => sendToCourier("STEADFAST")} className="inline-flex items-center gap-1.5 px-3 h-8 rounded-md bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700">
                    <Truck className="w-3.5 h-3.5" /> Send {selectedOrders.length} to Steadfast
                  </button>
                  <button onClick={() => sendToCourier("PATHAO")} className="inline-flex items-center gap-1.5 px-3 h-8 rounded-md bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700">
                    <Send className="w-3.5 h-3.5" /> Send {selectedOrders.length} to Pathao
                  </button>
                </>
              )
            )}
            <span className="text-xs text-slate-500">Use Bulk ▾ above for invoices, labels and receipts</span>
            <button onClick={() => setSelected(new Set())} disabled={Boolean(sending)} className="ml-auto text-xs text-slate-500 hover:text-slate-800 disabled:opacity-40">Clear</button>
          </div>
        )}

        {/* List */}
        {isLoading && orders.length === 0 ? (
          <div className="p-4 space-y-3">
            {[0, 1, 2].map((i) => <div key={i} className="h-24 rounded-md bg-slate-100 animate-pulse" />)}
          </div>
        ) : tabOrders.length === 0 ? (
          <div className="py-16 text-center">
            <PackageCheck className="w-10 h-10 mx-auto text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">Nothing here</p>
            <p className="text-xs text-slate-500">{search ? "No orders match your search." : `No orders in “${tabInfo?.label}”.`}</p>
          </div>
        ) : (
          <div>
            <Pagination
              placement="top"
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              totalRecords={totalRecords}
              indexOfFirstRecord={indexOfFirstRecord}
              indexOfLastRecord={indexOfLastRecord}
              pageSize={pageSize}
              onPageSizeChange={setPageSize}
              label="orders"
              className="border-b border-slate-100"
            />
            <div className="hidden md:flex items-center gap-3 px-4 py-2 bg-slate-50 border-b border-slate-200 text-[11.5px] font-semibold uppercase tracking-wide text-slate-500">
              {(manualTab || canPrint) && (
                <button onClick={toggleAll} className="text-slate-500 hover:text-primary" aria-label={`Select all ${tabOrders.length} in this tab`} title={`Select all ${tabOrders.length} in this tab`}>
                  {allSelected ? <CheckSquare className="w-4 h-4 text-primary" /> : <Square className="w-4 h-4" />}
                </button>
              )}
              <span className="w-44">Order</span>
              <span className="flex-1">Items to pack</span>
              <span className="w-56">Ship to</span>
              <span className="w-60 text-right">Action</span>
            </div>
            <ul className="divide-y divide-slate-100">
              {pageOrders.map((o) => {
                const st = tabOf(o);
                const isBusy = busy.has(o.id);
                const items = o.orderItems || [];
                const totalQty = items.reduce((s, i) => s + Number(i.quantity || 0), 0);
                const addr = o.shippingAddress || {};
                return (
                  <li key={o.id} className={`flex flex-col md:flex-row md:items-start gap-3 px-3 sm:px-4 py-3.5 ${selected.has(o.id) ? "bg-primary-light/60" : "hover:bg-slate-50/60"} ${isBusy ? "opacity-60" : ""}`}>
                    {/* select + order */}
                    <div className="flex items-start gap-3 md:w-auto">
                      {(manualTab || canPrint) && (
                        <button onClick={() => toggle(o.id)} className="mt-0.5 text-slate-400 hover:text-primary" aria-label="Select order">
                          {selected.has(o.id) ? <CheckSquare className="w-4 h-4 text-primary" /> : <Square className="w-4 h-4" />}
                        </button>
                      )}
                      <div className="w-44 min-w-0">
                        <div className="font-mono text-[13px] font-semibold text-slate-900 truncate">{o.orderNumber}</div>
                        <div className="flex items-center gap-1 text-[11px] text-slate-500 mt-0.5"><Clock className="w-3 h-3" /> {timeAgo(o.orderDate || o.createdAt)}</div>
                        <span className={`inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${STATUS_STYLE[st] || "bg-slate-50 text-slate-600 border-slate-200"}`}>
                          {isStatusLocked(o) && <Lock className="w-3 h-3 opacity-70" />}
                          {STATUS_LABEL[st] || st}
                        </span>
                        {o.shipment && (() => {
                          const info = courierStatusInfo(o.shipment.courier, o.shipment.courierStatus || o.shipment.status);
                          return (
                            <span title={`${courierName(o.shipment.courier)} status`} className={`flex w-fit items-center gap-1 mt-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${info.className}`}>
                              {courierName(o.shipment.courier)}: {info.label}
                            </span>
                          );
                        })()}
                      </div>
                    </div>

                    {/* items */}
                    <div className="flex-1 min-w-0 space-y-1.5">
                      {items.map((it) => {
                        const img = getProductThumbnail(it.product);
                        const vl = variantLabel(it);
                        return (
                          <div key={it.id} className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-md border border-slate-200 bg-slate-50 overflow-hidden shrink-0">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              {img ? <img src={img} alt="" className="w-full h-full object-cover" /> : null}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[13px] text-slate-800 font-medium truncate">{it.product?.productName || "Product"}</div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {it.productVariant?.sku || it.sku || it.product?.sku || ""}{vl ? ` · ${vl}` : ""}
                              </div>
                            </div>
                            <span className="shrink-0 text-[13px] font-bold text-slate-900 tabular-nums">× {it.quantity}</span>
                          </div>
                        );
                      })}
                      {items.length > 1 && <div className="text-[11px] text-slate-500">{totalQty} pcs total</div>}
                      {o.note && <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1 line-clamp-2">Note: {o.note}</div>}
                    </div>

                    {/* ship to */}
                    <div className="md:w-56 min-w-0 text-[12.5px] text-slate-600 space-y-0.5">
                      <div className="font-semibold text-slate-800 truncate">{addr.recipientName || o.customer?.fullName}</div>
                      <a href={`tel:${addr.phoneNumber || o.customer?.phone}`} className="flex items-center gap-1 text-primary font-mono"><Phone className="w-3 h-3" />{addr.phoneNumber || o.customer?.phone}</a>
                      <div className="flex items-start gap-1"><MapPin className="w-3 h-3 mt-0.5 shrink-0" /><span className="line-clamp-2">{[addr.address, addr.upazila, addr.district].filter(Boolean).join(", ")}</span></div>
                      <div className="pt-0.5 text-[12px]">
                        <span className="text-slate-500">{o.paymentMethod === "COD" ? "COD" : "Paid online"}: </span>
                        <span className="font-semibold text-slate-900">৳{Number(o.paymentMethod === "COD" ? o.dueAmount ?? o.grandTotal : o.grandTotal).toLocaleString()}</span>
                      </div>
                    </div>

                    {/* actions */}
                    <div className="md:w-60 flex flex-wrap md:flex-col md:items-end gap-1.5">
                      {isBusy && <Loader2 className="w-4 h-4 animate-spin text-primary" />}

                      {!isBusy && st === "Confirmed" && canUpdate && (
                        <button onClick={() => setStatus([o], "Processing")} className="inline-flex items-center justify-center gap-1.5 px-3 h-8 rounded-md bg-secound text-white text-xs font-semibold hover:bg-secound-hover">
                          <Boxes className="w-3.5 h-3.5" /> Start Packing
                        </button>
                      )}

                      {!isBusy && st === "Processing" && canUpdate && (
                        <>
                          <button onClick={() => setStatus([o], "ReadyToShip")} className="inline-flex items-center justify-center gap-1.5 px-3 h-8 rounded-md bg-secound text-white text-xs font-semibold hover:bg-secound-hover">
                            <PackageCheck className="w-3.5 h-3.5" /> Mark Ready to Ship
                          </button>
                          <button onClick={() => setStatus([o], "Confirmed")} className="inline-flex items-center gap-1 px-2 h-7 text-[11px] text-slate-500 hover:text-slate-800">
                            <Undo2 className="w-3 h-3" /> Back to To Pack
                          </button>
                        </>
                      )}

                      {!isBusy && st === "ReadyToShip" && (
                        <>
                          {canDispatch ? (
                            <div className="flex gap-1.5">
                              <button onClick={() => { setDispatchCourier("STEADFAST"); setDispatchOrder(o); }} className="inline-flex items-center gap-1.5 px-3 h-8 rounded-md bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700">
                                <Truck className="w-3.5 h-3.5" /> Steadfast
                              </button>
                              <button onClick={() => { setDispatchCourier("PATHAO"); setDispatchOrder(o); }} className="inline-flex items-center gap-1.5 px-3 h-8 rounded-md bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700">
                                <Send className="w-3.5 h-3.5" /> Pathao
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-500">Waiting for courier submission</span>
                          )}
                          {canUpdate && (
                            <button onClick={() => setStatus([o], "Processing")} className="inline-flex items-center gap-1 px-2 h-7 text-[11px] text-slate-500 hover:text-slate-800">
                              <Undo2 className="w-3 h-3" /> Back to Packing
                            </button>
                          )}
                        </>
                      )}

                      {o.shipment && !manualTab && (
                        <div className="text-right text-[11px] text-slate-500">
                          <div className="font-semibold text-slate-700">{o.shipment.courier === "PATHAO" ? "Pathao" : "Steadfast"}</div>
                          <div className="font-mono">{o.shipment.trackingCode || o.shipment.consignmentId}</div>
                          {(() => {
                            const settle = getSettlement(o.shipment);
                            const note = settle?.outcome === "PAID_RETURN" ? `Paid return · ৳${Number(settle.collectedAmount || 0).toLocaleString()}`
                              : settle?.outcome === "PARTIAL" ? `Collected ৳${Number(settle.collectedAmount || 0).toLocaleString()}`
                              : settle?.outcome === "UNPAID_RETURN" ? "Unpaid return" : "";
                            return note ? <div className="mt-0.5 text-slate-600">{note}</div> : null;
                          })()}
                          {["Returned", "PartialDelivered", "CourierCancelled"].includes(st) && <div className="mt-1 inline-flex items-center gap-1 text-rose-700"><RotateCcw className="w-3 h-3" /> Check items & restock</div>}
                        </div>
                      )}

                      {canPrint && (
                        <div className="flex gap-1">
                          <button onClick={() => printDocs([o], "invoice")} title="Print invoice" className="inline-flex items-center gap-1 px-2 h-7 rounded-md border border-slate-200 text-[11px] text-slate-600 hover:bg-slate-50">
                            <FileText className="w-3 h-3" /> Invoice
                          </button>
                          <button onClick={() => printDocs([o], "label")} title="Print shipping label" className="inline-flex items-center gap-1 px-2 h-7 rounded-md border border-slate-200 text-[11px] text-slate-600 hover:bg-slate-50">
                            <Printer className="w-3 h-3" /> Label
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              totalRecords={totalRecords}
              indexOfFirstRecord={indexOfFirstRecord}
              indexOfLastRecord={indexOfLastRecord}
              pageSize={pageSize}
              onPageSizeChange={setPageSize}
              label="orders"
              hideSize
              className="border-t border-slate-100 px-4 py-3"
            />
          </div>
        )}
      </div>

      <DispatchModal
        isOpen={Boolean(dispatchOrder)}
        onClose={() => setDispatchOrder(null)}
        order={dispatchOrder}
        defaultCourier={dispatchCourier}
        onDispatchSuccess={() => {
          setDispatchOrder(null);
          toast.success("Submitted to courier — status will now update automatically");
          mutate();
        }}
      />
    </div>
  );
}

export default function PackagingPage() {
  return (
    <ProtectedRoute requiredPermission="packaging.view">
      <Suspense fallback={null}>
        <PackagingContent />
      </Suspense>
    </ProtectedRoute>
  );
}
