"use client";

// Admin theme: light by default, dark when chosen. The choice is saved on this device only
// (localStorage) and applied before the page paints by the script in app/layout.js.
import { useEffect, useState } from "react";

export const THEME_KEY = "glow-admin-theme";
const EVENT = "glow-admin-theme";

export function currentTheme() {
    if (typeof document === "undefined") return "light";
    return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function setTheme(theme) {
    const dark = theme === "dark";
    // switch in one step: no card or button fades through half-light colours
    const freeze = document.createElement("style");
    freeze.textContent = "*,*::before,*::after{transition:none!important}";
    document.head.appendChild(freeze);
    document.documentElement.classList.toggle("dark", dark);
    void document.body.offsetHeight;
    requestAnimationFrame(() => freeze.remove());
    try {
        localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
    } catch (_) {}
    window.dispatchEvent(new CustomEvent(EVENT, { detail: dark ? "dark" : "light" }));
}

/** [theme, toggle] — re-renders when the theme changes anywhere (other tabs too) */
export function useTheme() {
    const [theme, set] = useState("light");
    useEffect(() => {
        set(currentTheme());
        const onChange = () => set(currentTheme());
        const onStorage = (e) => {
            if (e.key !== THEME_KEY) return;
            document.documentElement.classList.toggle("dark", e.newValue === "dark");
            set(currentTheme());
        };
        window.addEventListener(EVENT, onChange);
        window.addEventListener("storage", onStorage);
        return () => {
            window.removeEventListener(EVENT, onChange);
            window.removeEventListener("storage", onStorage);
        };
    }, []);
    return [theme, () => setTheme(theme === "dark" ? "light" : "dark")];
}
