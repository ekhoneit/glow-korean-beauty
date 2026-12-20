"use client";

// Live campaign badge + countdown, used on product cards, quick view and the product page.
// Prices already include the campaign (worked out by the server); these only show it.
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Clock, Zap } from "lucide-react";

// one shared 1-second ticker for every countdown on the page
const listeners = new Set();
let timer = null;
let now = 0;
function subscribe(fn) {
  listeners.add(fn);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}
const useNow = () => useSyncExternalStore(subscribe, () => now || Date.now(), () => 0);

function split(ms) {
  const s = Math.floor(ms / 1000);
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}
const two = (n) => String(n).padStart(2, "0");

/** live campaign on a product, or null when there is none / it has ended */
export function liveCampaign(product) {
  const c = product?.campaignInfo;
  if (!c) return null;
  if (c.endAt && new Date(c.endAt).getTime() <= Date.now()) return null;
  return c;
}

export function campaignLabel(c) {
  if (!c) return "";
  if (c.badgeLabel || c.badgeText) return c.badgeLabel || c.badgeText;
  const v = c.offValue ?? c.discountValue;
  return (c.offType || c.discountType) === "Fixed" ? `৳${v} OFF` : `${v}% OFF`;
}

/** small ticking "Ends in 2d 04:12:09" line for cards */
export function CardCountdown({ endAt, className = "" }) {
  const t = useNow();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || !endAt) return null;
  const ms = new Date(endAt).getTime() - t;
  if (!(ms > 0)) return null;
  const x = split(ms);
  return (
    <div className={`flex items-center gap-1.5 text-[10.5px] font-semibold text-[#B4544A] bg-[#FBEFED] border border-[#F2D5D0] rounded-md px-2 py-1 tabular-nums ${className}`}>
      <Clock size={11} className="shrink-0" />
      <span className="truncate">
        Ends in {x.d > 0 ? `${x.d}d ` : ""}
        {two(x.h)}:{two(x.m)}:{two(x.s)}
      </span>
    </div>
  );
}

/** pill shown on the product image */
export function CampaignBadge({ campaign, className = "" }) {
  if (!campaign || campaign.showBadge === false) return null;
  return (
    <div
      className={`inline-flex items-center gap-1 text-white text-[10px] font-bold px-2 py-0.5 rounded-lg shadow-xs pointer-events-none ${className}`}
      style={{ backgroundColor: campaign.badgeColor || "#D48B80" }}
    >
      <Zap size={10} className="fill-white" />
      {campaignLabel(campaign)}
    </div>
  );
}

/** product page / quick view: campaign name, saving and a big countdown */
export function CampaignPanel({ campaign, saving }) {
  const t = useNow();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!campaign) return null;
  const ms = campaign.endAt ? new Date(campaign.endAt).getTime() - (t || Date.now()) : null;
  const x = ms && ms > 0 ? split(ms) : null;
  const box = (v, l) => (
    <div className="flex flex-col items-center min-w-[46px] px-1.5 py-1.5 rounded-lg bg-white text-gray-900 shadow-xs border border-[#F2D5D0]">
      <span className="text-base font-bold tabular-nums leading-none">{two(v)}</span>
      <span className="text-[9px] uppercase tracking-wider text-gray-500 mt-1">{l}</span>
    </div>
  );
  return (
    <div className="rounded-xl border border-[#F2D5D0] bg-linear-to-r from-[#FBEFED] to-[#FDF7F4] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <CampaignBadge campaign={{ ...campaign, showBadge: true }} />
          {campaign.campaignSlug ? (
            <Link href={`/deals/${campaign.campaignSlug}`} className="text-sm font-bold text-gray-900 hover:text-[#D48B80] truncate">
              {campaign.campaignName}
            </Link>
          ) : (
            <span className="text-sm font-bold text-gray-900 truncate">{campaign.campaignName}</span>
          )}
        </div>
        <p className="text-xs text-gray-600 mt-1">
          {saving > 0 ? <>You save <b className="text-[#B4544A]">৳{Math.round(saving).toLocaleString()}</b> with this offer</> : "Offer price applied"}
          {campaign.minOrderAmount ? ` · on orders of ৳${Number(campaign.minOrderAmount).toLocaleString()} or more` : ""}
        </p>
      </div>
      {mounted && campaign.showCountdown !== false && x && (
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#B4544A] mr-1">Ends in</span>
          {x.d > 0 && box(x.d, "days")}
          {box(x.h, "hrs")}
          {box(x.m, "min")}
          {box(x.s, "sec")}
        </div>
      )}
    </div>
  );
}
