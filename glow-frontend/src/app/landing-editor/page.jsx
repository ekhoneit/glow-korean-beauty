"use client";

// The canvas of the admin's "Edit with Preview": it shows the real landing page design and lets the
// client edit it in place. It only takes data from the store's admin panel (checked by origin) and sends
// every change back there; the admin page keeps the data and saves it.

import { useEffect, useMemo, useRef, useState } from "react";
import DynamicLandingClient from "@/components/LandingPage/DynamicLandingClient";
import { EDITOR_CSS } from "@/components/LandingPage/editor/LandingEdit";
import { apiClient } from "@/lib/apiClient";

const FROM_ADMIN = "glow-admin-landing";
const TO_ADMIN = "glow-landing-editor";

// The admin panel's address: NEXT_PUBLIC_ADMIN_URL when set, else admin.<this site's domain>; localhost while developing
function isAdminOrigin(origin) {
    if (!origin) return false;
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
    const allowed = [];
    try { if (process.env.NEXT_PUBLIC_ADMIN_URL) allowed.push(new URL(process.env.NEXT_PUBLIC_ADMIN_URL).origin); } catch { }
    const { protocol, hostname, port } = window.location;
    allowed.push(`${protocol}//admin.${hostname.replace(/^www\./, "")}${port ? `:${port}` : ""}`);
    return allowed.includes(origin);
}

export default function LandingEditorPage() {
    const [landingPage, setLandingPage] = useState(null);
    const [contact, setContact] = useState(null);
    const adminOrigin = useRef(null);

    useEffect(() => {
        const onMessage = (e) => {
            if (e.source !== window.parent || !isAdminOrigin(e.origin)) return;
            const m = e.data;
            if (!m || m.source !== FROM_ADMIN) return;
            adminOrigin.current = e.origin;
            if (m.type === "data" && m.landingPage) setLandingPage(m.landingPage);
        };
        window.addEventListener("message", onMessage);
        // tell the admin panel the canvas is ready (no data in this message)
        if (window.parent !== window) window.parent.postMessage({ source: TO_ADMIN, type: "ready" }, "*");
        apiClient("/api/contact").then((r) => setContact(r?.data || r || null)).catch(() => { });
        return () => window.removeEventListener("message", onMessage);
    }, []);

    const editor = useMemo(() => {
        const send = (msg) => {
            if (adminOrigin.current) window.parent.postMessage({ source: TO_ADMIN, ...msg }, adminOrigin.current);
        };
        return {
            set: (path, value) => send({ type: "set", path, value }),
            list: (path, op, index, item) => send({ type: "list", path, op, index, item }),
            pickImage: (path) => send({ type: "pickImage", path }),
        };
    }, []);

    if (!landingPage) {
        return (
            <div className="min-h-screen flex items-center justify-center text-slate-500 text-sm font-hind">
                প্রিভিউ লোড হচ্ছে...
            </div>
        );
    }

    return (
        <>
            <style>{EDITOR_CSS}</style>
            <DynamicLandingClient landingPage={landingPage} contactData={contact} editor={editor} />
        </>
    );
}
