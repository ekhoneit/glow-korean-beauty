// After a redeploy, a tab opened on the old version may ask for JS/CSS files that no longer exist.
// That error is fixed by loading the page again, so we do it once (not in a loop).
const KEY = "stale_build_reload_at";

export function isStaleBuildError(error) {
  const t = `${error?.name || ""} ${error?.message || ""}`;
  return /ChunkLoadError|Loading (CSS )?chunk [\w-]+ failed|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(t);
}

/** true when a reload was started */
export function reloadOnceForStaleBuild(error) {
  if (typeof window === "undefined" || !isStaleBuildError(error)) return false;
  try {
    const last = Number(sessionStorage.getItem(KEY) || 0);
    if (Date.now() - last < 30000) return false; // just reloaded: show the error instead of looping
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch (_) {}
  window.location.reload();
  return true;
}
