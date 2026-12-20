"use client";

// Agent Performance tracking from the admin panel: active minutes and "opened an order to work on it"
import { useEffect } from "react";
import { apiClient } from "@/lib/apiClient";

const IDLE_AFTER = 2 * 60 * 1000; // no mouse / key / touch for 2 minutes = not active
const EVERY = 60 * 1000;

// counts a minute only while the tab is visible and the person used it recently
export function useActivityPing() {
    useEffect(() => {
        if (typeof window === "undefined") return;
        let lastInput = Date.now();
        const touch = () => { lastInput = Date.now(); };
        const events = ["mousemove", "mousedown", "keydown", "touchstart", "scroll"];
        events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
        const tick = () => {
            if (document.visibilityState !== "visible" || Date.now() - lastInput > IDLE_AFTER) return;
            if (!localStorage.getItem("supabase_access_token")) return;
            apiClient("/api/agent-activity/ping", { method: "POST" }).catch(() => {});
        };
        const first = setTimeout(tick, 5000);
        const id = setInterval(tick, EVERY);
        return () => {
            clearTimeout(first);
            clearInterval(id);
            events.forEach((e) => window.removeEventListener(e, touch));
        };
    }, []);
}

// the agent opened an order to work on it; the server stops the timer when they change its status
export function markOrderOpened(orderId, source = "MANAGE") {
    if (!orderId) return;
    apiClient("/api/agent-activity/open", { method: "POST", body: JSON.stringify({ orderId, source }) }).catch(() => {});
}

// a follow-up task was opened (Manage) to work on: same timer, keyed to its order when it has one
export function markTaskOpened(taskId) {
    if (!taskId) return;
    apiClient("/api/agent-activity/open", { method: "POST", body: JSON.stringify({ taskId, source: "FOLLOW_UP" }) }).catch(() => {});
}
