"use client";

import { useState } from "react";
import useSWR from "swr";
import { Undo2, PackageCheck, PackageX, Percent, Loader2 } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import AccountingNavTabs from "@/components/accounting/AccountingNavTabs";
import { PageHeader, Card, DateRangePicker, initialRange, EmptyState, StatCard, UnitThumb, th, td } from "@/components/inventory/InventoryUI";
import { fetcher } from "@/utils/authHeader";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const dayText = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const tone = (r) => (r == null ? "text-gray-400" : r <= 10 ? "text-emerald-600" : r <= 20 ? "text-amber-600" : "text-rose-600");
const pctText = (r) => (r == null ? "—" : `${r}%`);

function Bar({ ratio }) {
  if (ratio == null) return <div className="h-1.5 rounded-full bg-gray-100" />;
  return (
    <div className="h-1.5 rounded-full bg-emerald-100 overflow-hidden">
      <div className="h-full bg-rose-500 rounded-full" style={{ width: `${Math.min(100, ratio)}%` }} />
    </div>
  );
}

function ReturnRatio() {
  const [range, setRange] = useState(initialRange("last_30"));
  const [onlyFinished, setOnlyFinished] = useState(true);
  const { data, isLoading } = useSWR(`${API_URL}/api/accounting/return-ratio?start=${range.start}&end=${range.end}`, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: true,
  });
  const r = data?.data;
  const days = (r?.days || []).filter((d) => !onlyFinished || d.finished > 0).reverse();
  const products = r?.products || [];
  const t = r?.total || {};

  return (
    <div className="space-y-5 pb-12">
      <AccountingNavTabs />
      <PageHeader icon={Undo2} title="Return Ratio" subtitle="Day by day and product by product, from the orders placed on each day">
        <DateRangePicker value={range} onChange={setRange} />
      </PageHeader>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Return ratio" value={pctText(t.ratio)} hint={r?.range ? `${dayText(r.range.start)} – ${dayText(r.range.end)}` : ""} icon={Percent} tone={t.ratio > 20 ? "red" : t.ratio > 10 ? "amber" : "green"} />
        <StatCard title="Finished parcels" value={t.finished ?? 0} hint="Delivered or came back" icon={Undo2} tone="slate" />
        <StatCard title="Delivered" value={t.delivered ?? 0} icon={PackageCheck} tone="green" />
        <StatCard title="Returned" value={t.returned ?? 0} hint="Returned, or cancelled after it was shipped" icon={PackageX} tone="red" />
      </div>

      <p className="text-xs text-gray-500 bg-white border border-gray-200 rounded-lg px-4 py-3">
        Every day is saved on its own: the parcels of the orders placed that day that have finished. A parcel that comes back later
        updates the day its order was placed. A range adds its days up. Ads P&amp;L uses the ratio of each order&apos;s own day
        (the {90} days up to it) for orders that have not finished yet.
      </p>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <Card
          title="Day by day"
          subtitle="Orders placed on the day"
          actions={
            <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
              <input type="checkbox" checked={onlyFinished} onChange={(e) => setOnlyFinished(e.target.checked)} className="accent-secound" />
              Only days with finished parcels
            </label>
          }
          bodyClass="p-0"
        >
          {isLoading && !r ? (
            <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-secound" /></div>
          ) : days.length === 0 ? (
            <EmptyState title="No finished parcels" text="No order from these days has been delivered or returned yet." />
          ) : (
            <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-200 sticky top-0">
                  <tr>
                    <th className={th}>Day</th>
                    <th className={`${th} text-right`}>Delivered</th>
                    <th className={`${th} text-right`}>Returned</th>
                    <th className={`${th} text-right`}>Ratio</th>
                    <th className={`${th} w-32`} />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {days.map((d) => (
                    <tr key={d.day} className="hover:bg-gray-50">
                      <td className={`${td} whitespace-nowrap`}>{dayText(d.day)}</td>
                      <td className={`${td} text-right tabular-nums`}>{d.delivered}</td>
                      <td className={`${td} text-right tabular-nums`}>{d.returned}</td>
                      <td className={`${td} text-right font-bold tabular-nums ${tone(d.ratio)}`}>{pctText(d.ratio)}</td>
                      <td className={td}><Bar ratio={d.ratio} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Product by product" subtitle="Each product's parcels in these days" bodyClass="p-0">
          {isLoading && !r ? (
            <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-secound" /></div>
          ) : products.length === 0 ? (
            <EmptyState title="No finished parcels" text="Products show here once their parcels are delivered or returned." />
          ) : (
            <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-200 sticky top-0">
                  <tr>
                    <th className={th}>Product</th>
                    <th className={`${th} text-right`}>Delivered</th>
                    <th className={`${th} text-right`}>Returned</th>
                    <th className={`${th} text-right`}>Ratio</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {products.map((p) => (
                    <tr key={p.productId} className="hover:bg-gray-50">
                      <td className={td}>
                        <div className="flex items-center gap-2.5 min-w-0">
                          <UnitThumb src={p.image} size={32} />
                          <div className="min-w-0">
                            <p className="font-medium text-gray-900 truncate max-w-[240px]">{p.name}</p>
                            <p className="text-[11px] text-gray-500">{p.sku}</p>
                          </div>
                        </div>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{p.delivered}</td>
                      <td className={`${td} text-right tabular-nums`}>{p.returned}</td>
                      <td className={`${td} text-right font-bold tabular-nums ${tone(p.ratio)}`}>{pctText(p.ratio)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function ReturnRatioPage() {
  return (
    <ProtectedRoute requiredPermission="accounting.view">
      <ReturnRatio />
    </ProtectedRoute>
  );
}
