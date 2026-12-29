"use client";

import { useEffect, useState } from "react";
import { Download, X, Share } from "lucide-react";

const SEEN_KEY = "pwa_install_seen"; // once per visit (sessionStorage), so the next visit shows it again

const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);

/**
 * "Install the app" bar at the top, once per visit.
 * Android / Chrome: shown only when the browser says the app can be installed — so not when it is
 * already installed, and again after it is uninstalled. Never inside the installed app.
 * iPhone (no install event): a short "Share -> Add to Home Screen" hint.
 */
export default function InstallBanner({ appName = "our app" }) {
  const [prompt, setPrompt] = useState(null);
  const [ios, setIos] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (isStandalone()) return;
    let seen = false;
    try { seen = sessionStorage.getItem(SEEN_KEY) === "1"; } catch {}
    if (seen) return;
    const markSeen = () => { try { sessionStorage.setItem(SEEN_KEY, "1"); } catch {} };

    const onPrompt = (e) => {
      e.preventDefault();
      setPrompt(e);
      setOpen(true);
      markSeen();
    };
    const onInstalled = () => { setOpen(false); setPrompt(null); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    let t;
    if (isIos()) {
      t = setTimeout(() => { setIos(true); setOpen(true); markSeen(); }, 2500);
    }
    return () => {
      clearTimeout(t);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!open) return null;

  const install = async () => {
    if (!prompt) return;
    prompt.prompt();
    try { await prompt.userChoice; } catch {}
    setPrompt(null);
    setOpen(false);
  };

  return (
    <div className="fixed top-2 inset-x-2 z-[9999] flex justify-center pointer-events-none" role="dialog" aria-label="Install app">
      <div className="pointer-events-auto w-full max-w-md bg-white border border-gray-200 shadow-lg rounded px-3 py-2.5 flex items-center gap-3">
        <img src="/pwa-192.png" alt="" className="w-9 h-9 rounded shrink-0 border border-gray-100" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-gray-900 leading-tight">Install {appName}</p>
          {ios ? (
            <p className="text-[11px] text-gray-500 leading-snug mt-0.5 flex items-center gap-1 flex-wrap">
              Tap <Share className="w-3 h-3 inline" /> Share, then &quot;Add to Home Screen&quot;
            </p>
          ) : (
            <p className="text-[11px] text-gray-500 leading-snug mt-0.5">Faster, opens like an app from your home screen</p>
          )}
        </div>
        {!ios && (
          <button
            type="button"
            onClick={install}
            className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded bg-secound hover:bg-secound-hover text-white text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Install
          </button>
        )}
        <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="shrink-0 p-1 rounded text-gray-400 hover:text-gray-700 cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
