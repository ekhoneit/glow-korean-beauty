"use client";

// Items (name, variant, quantity, price) and the money of one order, from /api/order/track-status.
import { ShoppingBag } from "lucide-react";

export const formatTk = (v) => `৳${Number(v || 0).toLocaleString("en-BD", { maximumFractionDigits: 2 })}`;

const PAYMENT_LABEL = { COD: "Cash on Delivery", OnlinePayment: "Online payment", MobilePayment: "Mobile payment", BankTransfer: "Bank transfer", Cash: "Cash", EMI: "EMI", Check: "Cheque", Other: "Other" };
export const paymentLabel = (m) => (m ? PAYMENT_LABEL[m] || String(m) : "Cash on Delivery");

export function variantText(attrs) {
  let a = attrs;
  if (typeof a === "string") {
    try { a = JSON.parse(a); } catch { return a; }
  }
  if (a && typeof a === "object") return Object.values(a).filter((v) => v !== null && v !== "" && typeof v !== "object").join(", ");
  return "";
}

export default function OrderItemsSummary({ order }) {
  const items = order?.orderItems || [];
  return (
    <div>
      <p className="text-[10px] font-bold tracking-widest uppercase text-gray-400 mb-3">Items ({items.length})</p>
      <div className="space-y-3">
        {items.map((item, i) => {
          const v = variantText(item.attributes);
          return (
            <div key={item.id || i} className="flex items-center gap-3">
              <div className="w-14 h-14 rounded-xl bg-white border border-gray-200 overflow-hidden flex-shrink-0 flex items-center justify-center">
                {item.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.image} alt="" className="w-full h-full object-cover" />
                ) : (
                  <ShoppingBag className="w-4 h-4 text-[#D48B80]/40" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-gray-800 leading-snug">
                  {item.productName}
                  {v && <span className="ml-1 text-[#D48B80] font-semibold text-[11px]">({v})</span>}
                </p>
                <p className="text-[11px] sm:text-xs text-gray-500 mt-0.5 tabular-nums">
                  {formatTk(item.unitPrice)} × {item.quantity}
                </p>
              </div>
              <p className="text-xs sm:text-sm font-bold text-gray-900 tabular-nums whitespace-nowrap">{formatTk(item.lineTotal || item.unitPrice * item.quantity)}</p>
            </div>
          );
        })}
      </div>

      <div className="mt-5 pt-4 border-t border-gray-200 space-y-2 text-xs sm:text-sm">
        <Row label="Sub Total" value={formatTk(order?.subTotal)} />
        {Number(order?.discount) > 0 && <Row label="Discount" value={`− ${formatTk(order.discount)}`} cls="text-emerald-700" />}
        <Row label="Shipping Charge" value={formatTk(order?.shippingCost)} />
        <div className="flex items-center justify-between pt-2 border-t border-gray-200">
          <span className="font-bold text-gray-900">Grand Total</span>
          <span className="text-lg sm:text-xl font-bold text-[#D48B80] tabular-nums">{formatTk(order?.grandTotal)}</span>
        </div>
        {Number(order?.paidAmount) > 0 && <Row label="Paid in advance" value={formatTk(order.paidAmount)} />}
        {order?.dueAmount !== null && order?.dueAmount !== undefined && Number(order?.paidAmount) > 0 && <Row label="To pay on delivery" value={formatTk(order.dueAmount)} />}
        <Row label="Payment" value={paymentLabel(order?.paymentMethod)} />
      </div>
    </div>
  );
}

function Row({ label, value, cls = "" }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-gray-500">{label}</span>
      <span className={`font-semibold text-gray-900 tabular-nums ${cls}`}>{value}</span>
    </div>
  );
}
