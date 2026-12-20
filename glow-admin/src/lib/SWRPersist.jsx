"use client";

// Persists the admin's SWR API cache in this browser so returning to the panel
// shows the last data instantly, while SWR refreshes it in the background.
// Safety: the cache is tagged with the signed-in account and is ignored/cleared
// for any other account, on logout, and on every new sign-in.
import { useEffect } from "react";
import { useSWRConfig } from "swr";
import { currentSessionOwner } from "@/lib/auth-helpers";

const STORAGE_KEY = "vg_swr_cache_v1";
// saved data belongs to one build: a new deploy may change what the API sends, so old data is dropped
const BUILD = process.env.NEXT_PUBLIC_BUILD_ID || "dev";
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000; // 3 days
const MAX_ENTRY_CHARS = 1_500_000;          // skip unusually large responses
const MAX_TOTAL_CHARS = 4_000_000;          // stay well inside localStorage quota

export default function SWRPersist() {
  const { cache, mutate } = useSWRConfig();

  useEffect(() => {
    // ---- restore ----
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      const owner = currentSessionOwner();
      if (raw && owner && raw.owner === owner && raw.build === BUILD && Date.now() - raw.savedAt < MAX_AGE_MS && Array.isArray(raw.entries)) {
        for (const [key, data] of raw.entries) {
          if (cache.get(key)?.data === undefined) mutate(key, data, { revalidate: false });
        }
      } else if (raw) {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      try { localStorage.removeItem(STORAGE_KEY); } catch {}
    }

    // ---- save ----
    const save = () => {
      const owner = currentSessionOwner();
      if (!owner || !localStorage.getItem("supabase_access_token")) return;
      const entries = [];
      let total = 0;
      for (const key of cache.keys()) {
        if (typeof key !== "string" || !key.includes("/api/")) continue;
        const state = cache.get(key);
        if (!state || state.error || state.data === undefined) continue;
        let str;
        try { str = JSON.stringify(state.data); } catch { continue; }
        if (str.length > MAX_ENTRY_CHARS || total + str.length > MAX_TOTAL_CHARS) continue;
        total += str.length;
        entries.push([key, state.data]);
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ owner, build: BUILD, savedAt: Date.now(), entries }));
      } catch {
        try { localStorage.removeItem(STORAGE_KEY); } catch {}
      }
    };

    const interval = setInterval(save, 15000);
    const onHide = () => { if (document.visibilityState === "hidden") save(); };
    // Another account signed in / signed out: drop everything held in memory too
    const onPurge = () => { mutate(() => true, undefined, { revalidate: false }); };

    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", save);
    window.addEventListener("vg-cache-purge", onPurge);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", save);
      window.removeEventListener("vg-cache-purge", onPurge);
    };
  }, [cache, mutate]);

  return null;
}
