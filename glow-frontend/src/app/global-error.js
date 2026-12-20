"use client";

// Errors in the root layout itself. Same rule: an older deploy reloads once, anything else is shown.
import { useEffect } from "react";
import { reloadOnceForStaleBuild, isStaleBuildError } from "@/lib/staleBuild";

export default function GlobalError({ error }) {
  const stale = isStaleBuildError(error);
  useEffect(() => {
    if (!reloadOnceForStaleBuild(error)) console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif", background: "#f9fafb" }}>
        <title>{stale ? "Updating…" : "This page couldn't load"}</title>
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div style={{ maxWidth: 420, width: "100%", textAlign: "center", background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 32 }}>
            <p style={{ fontSize: 18, fontWeight: 600, color: "#111827", margin: 0 }}>{stale ? "Updating to the new version…" : "This page couldn't load"}</p>
            <p style={{ fontSize: 14, color: "#6b7280", marginTop: 8 }}>
              {stale ? "A new version was just published. Reload to continue." : "Something went wrong. Reload to try again."}
            </p>
            {!stale && error?.message && (
              <p style={{ fontSize: 11, color: "#9ca3af", marginTop: 12, wordBreak: "break-word", fontFamily: "monospace" }}>
                {error.message}{error.digest ? ` (ref ${error.digest})` : ""}
              </p>
            )}
            <button type="button" onClick={() => window.location.reload()}
              style={{ marginTop: 24, padding: "8px 18px", border: 0, borderRadius: 8, background: "#D48B80", color: "#fff", fontWeight: 600, fontSize: 14, cursor: "pointer" }}>
              Reload
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
