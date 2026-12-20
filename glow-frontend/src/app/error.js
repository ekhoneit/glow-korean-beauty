"use client";

// Errors inside a page: a page from an older deploy reloads itself once; anything else shows
// what went wrong (so it can be reported) with Try again / Reload.
import { useEffect } from "react";
import { reloadOnceForStaleBuild, isStaleBuildError } from "@/lib/staleBuild";

export default function Error({ error, retry, reset }) {
  const stale = isStaleBuildError(error);
  useEffect(() => {
    if (!reloadOnceForStaleBuild(error)) console.error(error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full text-center bg-white border border-gray-200 rounded-xl shadow-sm p-8">
        <p className="text-lg font-semibold text-gray-900">{stale ? "Updating to the new version…" : "This page couldn't load"}</p>
        <p className="text-sm text-gray-500 mt-2">
          {stale ? "A new version was just published. Reload to continue." : "Something went wrong while showing this page."}
        </p>
        {!stale && error?.message && (
          <p className="mt-3 text-[11px] text-gray-400 break-words font-mono">{error.message}{error.digest ? ` (ref ${error.digest})` : ""}</p>
        )}
        <div className="flex justify-center gap-2 mt-6">
          {!stale && (
            <button type="button" onClick={() => (retry || reset)?.()} className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">
              Try again
            </button>
          )}
          <button type="button" onClick={() => window.location.reload()} className="px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-white text-sm font-semibold cursor-pointer">
            Reload
          </button>
        </div>
      </div>
    </div>
  );
}
