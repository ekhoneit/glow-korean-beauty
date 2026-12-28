"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import { Monitor, Tablet, Smartphone, X, Loader2, MousePointerClick } from "lucide-react";
import { useCloudinaryUpload } from "@/hooks/useCloudinaryUpload";

const FROM_EDITOR = "glow-landing-editor";
const TO_EDITOR = "glow-admin-landing";

const DEVICES = [
    { id: "desktop", label: "Desktop", icon: Monitor, width: "100%" },
    { id: "tablet", label: "Tablet", icon: Tablet, width: "820px" },
    { id: "mobile", label: "Mobile", icon: Smartphone, width: "390px" },
];

/**
 * "Edit with Preview": the real landing page (shop site, /landing-editor) in a full-screen frame.
 * Text is typed right on the page, images are changed by clicking them; every change comes back here
 * through onSet / onList and goes into the form, which is saved with the page's own Save button.
 * doc: the landing page as the shop reads it (texts, images, product...).
 */
export default function LandingVisualEditor({ doc, onSet, onList, onClose }) {
    const frontend = (process.env.NEXT_PUBLIC_FRONTEND_URL || "").replace(/\/$/, "");
    const frontOrigin = useMemo(() => { try { return new URL(frontend).origin; } catch { return ""; } }, [frontend]);
    const frameRef = useRef(null);
    const [ready, setReady] = useState(false);
    const [device, setDevice] = useState("desktop");
    const [mounted, setMounted] = useState(false);
    const fileRef = useRef(null);
    const pickPath = useRef(null);
    const { uploadImage, uploading } = useCloudinaryUpload();
    const handlers = useRef({ onSet, onList });
    handlers.current = { onSet, onList };

    useEffect(() => setMounted(true), []);

    // messages from the page in the frame (only that frame, only from the shop's address)
    useEffect(() => {
        const onMessage = (e) => {
            if (e.origin !== frontOrigin || e.source !== frameRef.current?.contentWindow) return;
            const m = e.data;
            if (!m || m.source !== FROM_EDITOR) return;
            if (m.type === "ready") setReady(true);
            else if (m.type === "set") handlers.current.onSet(m.path, m.value);
            else if (m.type === "list") handlers.current.onList(m.path, m.op, m.index, m.item);
            else if (m.type === "pickImage") { pickPath.current = m.path; fileRef.current?.click(); }
        };
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, [frontOrigin]);

    // send the current page to the frame on every change
    useEffect(() => {
        if (!ready || !frontOrigin) return;
        frameRef.current?.contentWindow?.postMessage({ source: TO_EDITOR, type: "data", landingPage: doc }, frontOrigin);
    }, [doc, ready, frontOrigin]);

    // Esc closes; the page behind does not scroll
    useEffect(() => {
        const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
        window.addEventListener("keydown", onKey);
        const old = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = old; };
    }, [onClose]);

    const onFile = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        const path = pickPath.current;
        if (!file || !path) return;
        if (!/^image\/(jpeg|png|jpg|webp)$/.test(file.type)) return toast.error("Only JPG, PNG or WebP images");
        if (file.size > 5 * 1024 * 1024) return toast.error("Image must be under 5MB");
        const t = toast.loading("Uploading image...");
        try {
            const url = await uploadImage(file);
            if (!url) throw new Error("Upload failed");
            handlers.current.onSet(path, url);
            toast.success("Image updated", { id: t });
        } catch (err) {
            toast.error(err.message || "Upload failed", { id: t });
        }
    };

    if (!mounted) return null;
    const width = DEVICES.find((d) => d.id === device)?.width || "100%";

    return createPortal(
        <div className="fixed inset-0 z-[9000] flex flex-col bg-slate-200">
            {/* top bar */}
            <div className="h-14 shrink-0 bg-white border-b border-gray-200 px-4 flex items-center gap-3 shadow-sm">
                <div className="flex items-center gap-2 min-w-0">
                    <MousePointerClick className="w-5 h-5 text-secound shrink-0" />
                    <div className="min-w-0">
                        <p className="text-sm font-bold text-gray-900 leading-tight">Edit with Preview</p>
                        <p className="text-[11px] text-gray-500 leading-tight truncate">Click any text to type · click an image to change it · press the page&apos;s Save button when done</p>
                    </div>
                </div>
                <div className="mx-auto flex items-center gap-1 rounded border border-gray-200 p-0.5 bg-gray-50">
                    {DEVICES.map((d) => (
                        <button
                            key={d.id}
                            type="button"
                            title={d.label}
                            onClick={() => setDevice(d.id)}
                            className={`px-2.5 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${device === d.id ? "bg-secound text-white" : "text-gray-600 hover:bg-white"}`}
                        >
                            <d.icon className="w-4 h-4" /> <span className="hidden sm:inline">{d.label}</span>
                        </button>
                    ))}
                </div>
                {uploading && <span className="text-xs text-gray-500 inline-flex items-center gap-1"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading</span>}
                <button type="button" onClick={onClose} className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-secound hover:bg-secound-hover text-white text-sm font-semibold cursor-pointer">
                    <X className="w-4 h-4" /> Done
                </button>
            </div>

            {/* the page */}
            <div className="flex-1 min-h-0 overflow-auto flex justify-center p-3">
                {frontOrigin ? (
                    <div className="h-full bg-white shadow-xl rounded overflow-hidden transition-all duration-300 relative" style={{ width, maxWidth: "100%" }}>
                        {!ready && (
                            <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-500 gap-2 bg-white">
                                <Loader2 className="w-4 h-4 animate-spin" /> Loading the landing page...
                            </div>
                        )}
                        <iframe ref={frameRef} src={`${frontend}/landing-editor`} title="Landing page editor" className="w-full h-full border-0" />
                    </div>
                ) : (
                    <p className="m-auto text-sm text-red-600">The shop address (NEXT_PUBLIC_FRONTEND_URL) is not set for the admin panel.</p>
                )}
            </div>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onFile} />
        </div>,
        document.body
    );
}
