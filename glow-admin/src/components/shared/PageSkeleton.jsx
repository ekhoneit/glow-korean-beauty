"use client";

// Neutral page placeholder shown while a page checks auth / loads its first data.
// Mirrors the common admin layout (title, KPI cards, table) so nothing jumps.
const Bar = ({ className = "", style }) => <div style={style} className={`bg-slate-200/70 rounded animate-pulse ${className}`} />;

export default function PageSkeleton({ cards = 4, rows = 6 }) {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Bar className="h-6 w-56" />
          <Bar className="h-3.5 w-80 max-w-[70vw]" />
        </div>
        <Bar className="hidden sm:block h-9 w-32 rounded-md" />
      </div>

      {cards > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {Array.from({ length: cards }).map((_, i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <Bar className="h-3 w-24" />
                <Bar className="h-8 w-8 rounded-md" />
              </div>
              <Bar className="h-6 w-20" />
            </div>
          ))}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="flex items-center gap-3 p-4 border-b border-slate-100">
          <Bar className="h-9 flex-1 rounded-md" />
          <Bar className="h-9 w-28 rounded-md" />
        </div>
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex gap-6">
          {[20, 28, 24, 16, 20].map((w, i) => <Bar key={i} className="h-3" style={{ width: `${w * 4}px` }} />)}
        </div>
        <div className="divide-y divide-slate-100">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-3.5">
              <Bar className="h-9 w-9 rounded-md shrink-0" />
              <div className="flex-1 space-y-2">
                <Bar className="h-3.5 w-2/5" />
                <Bar className="h-3 w-1/4" />
              </div>
              <Bar className="hidden sm:block h-6 w-20 rounded-full" />
              <Bar className="h-3.5 w-16" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
