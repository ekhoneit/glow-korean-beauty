"use client";

import { useCallback, useEffect, useState } from "react";

// Admin page language (English default / Bangla). The choice is kept in this browser.
const KEY = "admin_lang";
const EVENT = "admin-lang-change";

const read = () => {
  if (typeof window === "undefined") return "en";
  return localStorage.getItem(KEY) === "bn" ? "bn" : "en";
};

export function useAdminLang() {
  const [lang, setLangState] = useState("en");

  useEffect(() => {
    setLangState(read());
    const sync = () => setLangState(read());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const setLang = useCallback((l) => {
    localStorage.setItem(KEY, l === "bn" ? "bn" : "en");
    window.dispatchEvent(new Event(EVENT));
  }, []);

  return [lang, setLang];
}

/** small EN | বাংলা switch */
export function LangToggle({ lang, setLang }) {
  const btn = (l, label) => (
    <button
      type="button"
      onClick={() => setLang(l)}
      className={`px-2.5 h-8 text-[12px] font-semibold cursor-pointer ${lang === l ? "bg-secound text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
    >
      {label}
    </button>
  );
  return (
    <div className="inline-flex rounded border border-slate-300 overflow-hidden" title="Language / ভাষা">
      {btn("en", "English")}
      {btn("bn", "বাংলা")}
    </div>
  );
}
