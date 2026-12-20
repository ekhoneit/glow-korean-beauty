"use client";

// Home page: one section per running discount campaign (made in admin → Discounts).
// Order, products, prices and end times all come from the server; a section hides itself when its campaign ends.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, Zap } from "lucide-react";
import Container from "@/components/Shared/Container";
import ProductCard from "@/components/Shared/ProductCard";
import QuickViewModal from "@/components/Shared/QuickViewModal";

// one 1-second clock for every section on the page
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
// 0 on the server and during hydration, so the first render matches the HTML
const useNow = () => useSyncExternalStore(subscribe, () => now || Date.now(), () => 0);

const two = (n) => String(n).padStart(2, "0");
const offText = (c) => (c.discountType === "Fixed" ? `৳${Number(c.discountValue).toLocaleString()} OFF` : `${Number(c.discountValue)}% OFF`);

function TimeBox({ value, label }) {
  return (
    <div className="flex flex-col items-center justify-center w-12 sm:w-14 h-12 sm:h-14 rounded-xl bg-white/95 text-slate-900 shadow-sm">
      <span className="text-lg sm:text-xl font-bold tabular-nums leading-none">{two(value)}</span>
      <span className="text-[9px] uppercase tracking-wider text-slate-500 mt-1">{label}</span>
    </div>
  );
}

function Countdown({ ms }) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  return (
    <div className="flex items-center gap-1.5 sm:gap-2">
      {d > 0 && <TimeBox value={d} label="days" />}
      <TimeBox value={Math.floor((s % 86400) / 3600)} label="hrs" />
      <TimeBox value={Math.floor((s % 3600) / 60)} label="min" />
      <TimeBox value={s % 60} label="sec" />
    </div>
  );
}

function CampaignSection({ campaign, products, onQuickView }) {
  const t = useNow();
  const rowRef = useRef(null);
  const [edges, setEdges] = useState({ left: false, right: true });

  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    const check = () => setEdges({ left: el.scrollLeft > 10, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 10 });
    check();
    el.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      el.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [products.length]);

  const end = campaign.endAt ? new Date(campaign.endAt).getTime() : null;
  const left = end && t ? end - t : null;
  if (left !== null && left <= 0) return null; // ended while the page was open

  const accent = campaign.badgeColor || null;
  const scroll = (dir) => rowRef.current?.scrollBy({ left: dir * 300, behavior: "smooth" });
  const href = campaign.slug ? `/deals/${campaign.slug}` : null;

  return (
    <section className="py-8 sm:py-10 bg-white border-b border-slate-100">
      <Container>
        {/* banner */}
        <div
          className={`relative overflow-hidden rounded-2xl text-white px-5 py-6 sm:px-8 sm:py-7 ${accent ? "" : "bg-primary"}`}
          style={accent ? { backgroundColor: accent } : undefined}
        >
          {campaign.bannerImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={campaign.bannerImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-25" />
          )}
          <div className="absolute -right-16 -top-16 w-56 h-56 rounded-full bg-white/10" aria-hidden />
          <div className="absolute right-24 -bottom-20 w-40 h-40 rounded-full bg-white/10" aria-hidden />

          <div className="relative flex flex-col md:flex-row md:items-center md:justify-between gap-5">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.2em] opacity-95">
                <Zap size={13} className="fill-white" />
                <span>{campaign.label}</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mt-1.5">{campaign.name}</h2>
              {campaign.description && <p className="text-sm opacity-90 mt-1.5 max-w-xl line-clamp-2">{campaign.description}</p>}
              <div className="flex flex-wrap items-center gap-2 mt-3.5">
                <span className="px-3 py-1 rounded-full bg-white text-slate-900 text-xs font-bold shadow-sm">
                  {campaign.badgeText || offText(campaign)}
                </span>
                {campaign.maxDiscountAmount ? (
                  <span className="px-3 py-1 rounded-full bg-white/20 text-xs font-semibold">Up to ৳{Number(campaign.maxDiscountAmount).toLocaleString()} off</span>
                ) : null}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row md:flex-col lg:flex-row items-start sm:items-center md:items-end lg:items-center gap-4 shrink-0">
              {campaign.showCountdown && left !== null && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider opacity-90 mb-1.5">Ends in</p>
                  <Countdown ms={left} />
                </div>
              )}
              {href && (
                <Link
                  href={href}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white text-slate-900 text-sm font-semibold shadow-sm hover:bg-slate-50 transition-colors"
                >
                  View all <ArrowRight size={15} />
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* products */}
        <div className="relative mt-5">
          <div ref={rowRef} className="flex items-stretch gap-3.5 sm:gap-4 overflow-x-auto scroll-smooth hide-scrollbar py-2" style={{ scrollbarWidth: "none" }}>
            {products.map((p) => (
              <div key={p.id} className="w-[200px] sm:w-[230px] md:w-[245px] shrink-0 flex flex-col">
                <ProductCard product={p} onOpenQuickView={onQuickView} />
              </div>
            ))}
          </div>
          {edges.left && (
            <button
              type="button"
              onClick={() => scroll(-1)}
              aria-label="Previous products"
              className="hidden sm:flex absolute -left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white border border-[#E8DFD8] shadow-md items-center justify-center text-slate-800 hover:border-primary cursor-pointer"
            >
              <ChevronLeft size={18} />
            </button>
          )}
          {edges.right && products.length > 4 && (
            <button
              type="button"
              onClick={() => scroll(1)}
              aria-label="Next products"
              className="hidden sm:flex absolute -right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white border border-[#E8DFD8] shadow-md items-center justify-center text-slate-800 hover:border-primary cursor-pointer"
            >
              <ChevronRight size={18} />
            </button>
          )}
        </div>
      </Container>
    </section>
  );
}

/** sections: [{ campaign, products }] in the server's order */
export default function CampaignSections({ sections = [] }) {
  const [quick, setQuick] = useState(null);
  if (!sections.length) return null;
  return (
    <>
      {sections.map((s) => (
        <CampaignSection key={s.campaign.id} campaign={s.campaign} products={s.products} onQuickView={setQuick} />
      ))}
      <QuickViewModal product={quick} isOpen={Boolean(quick)} onClose={() => setQuick(null)} />
    </>
  );
}
