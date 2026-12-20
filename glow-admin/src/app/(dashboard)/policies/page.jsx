"use client";

// Online Store → Policies: write Terms, Privacy, Return & Refund and Shipping here; the website shows them
// on their own pages and links them in the footer. A policy with no text (or switched off) is hidden on the website.
import { useEffect, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { FileText, Save, ExternalLink, Eye, EyeOff } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { fetcher } from "@/utils/authHeader";
import { apiClient } from "@/lib/apiClient";
import { confirmAction } from "@/lib/confirm";
import TinyEditor from "@/components/TinyEditor/Editor";
import { PageHeader, LoadingBlock, btn, input, label } from "@/components/inventory/InventoryUI";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_FRONTEND_URL || "").replace(/\/$/, "");

const hasText = (html) => String(html || "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim().length > 0;
const when = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : null);

export default function PoliciesPage() {
    const { hasPermission } = usePermission();
    const canEdit = hasPermission(["cms.update", "cms.create"]);
    const { data, isLoading, mutate } = useSWR(`${API_URL}/api/policies/admin/all`, fetcher, { revalidateOnFocus: false });
    const list = data?.data || [];

    const [active, setActive] = useState("terms");
    const [draft, setDraft] = useState(null);
    const [saving, setSaving] = useState(false);
    const current = list.find((p) => p.slug === active);

    useEffect(() => {
        if (current) setDraft({ title: current.title, content: current.content, isPublished: current.isPublished });
    }, [current]);

    const dirty = draft && current && (draft.title !== current.title || draft.content !== current.content || draft.isPublished !== current.isPublished);

    const pick = async (slug) => {
        if (slug === active) return;
        if (dirty && !(await confirmAction({ title: "Leave without saving?", text: "Your changes to this policy will be lost.", confirmText: "Leave" }))) return;
        setActive(slug);
    };

    const save = async () => {
        if (!draft) return;
        setSaving(true);
        try {
            const r = await apiClient(`/api/policies/${active}`, { method: "PUT", body: JSON.stringify(draft) });
            toast.success(r?.message || "Saved");
            await mutate();
        } catch (e) {
            toast.error(e.message || "Could not save");
        } finally {
            setSaving(false);
        }
    };

    return (
        <ProtectedRoute requiredPermission={["cms.view", "cms.update"]}>
            <div className="pb-12 text-gray-800">
                <PageHeader icon={FileText} title="Policies" subtitle="Write your store policies here. The website shows each one on its own page and links it in the footer." />

                {isLoading && !data ? (
                    <LoadingBlock />
                ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 items-start">
                        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                            {list.map((p) => {
                                const live = p.isPublished && hasText(p.content);
                                return (
                                    <button key={p.slug} type="button" onClick={() => pick(p.slug)}
                                        className={`w-full text-left px-4 py-3 border-b border-gray-100 last:border-b-0 cursor-pointer transition-colors ${active === p.slug ? "bg-amber-50 border-l-4 border-l-secound" : "hover:bg-gray-50"}`}>
                                        <p className="text-sm font-semibold text-gray-900">{p.title}</p>
                                        <p className={`text-[11px] mt-0.5 ${live ? "text-emerald-600" : "text-gray-400"}`}>
                                            {live ? "Showing on the website" : !hasText(p.content) ? "Not written yet — hidden" : "Switched off — hidden"}
                                        </p>
                                    </button>
                                );
                            })}
                        </div>

                        {draft && current && (
                            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5 space-y-4">
                                <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-4 items-end">
                                    <div>
                                        <label className={label}>Page title</label>
                                        <input value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} className={input} disabled={!canEdit} />
                                    </div>
                                    <button type="button" disabled={!canEdit} onClick={() => setDraft((d) => ({ ...d, isPublished: !d.isPublished }))}
                                        className={draft.isPublished ? btn.success : btn.ghost}>
                                        {draft.isPublished ? <Eye size={14} /> : <EyeOff size={14} />}
                                        {draft.isPublished ? "Shown on website" : "Hidden from website"}
                                    </button>
                                </div>

                                <div>
                                    <label className={label}>Policy text</label>
                                    <TinyEditor value={draft.content} onChange={(v) => setDraft((d) => ({ ...d, content: v }))} height={560} />
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-100">
                                    <p className="text-[11px] text-gray-500">
                                        Website page: <span className="font-mono">/{current.slug}</span>
                                        {current.updatedAt && <> · last saved {when(current.updatedAt)}{current.updatedBy ? ` by ${current.updatedBy}` : ""}</>}
                                    </p>
                                    <div className="flex gap-2">
                                        {SITE_URL && current.isPublished && hasText(current.content) && (
                                            <a href={`${SITE_URL}/${current.slug}`} target="_blank" rel="noreferrer" className={btn.ghost}><ExternalLink size={14} /> View page</a>
                                        )}
                                        {canEdit && (
                                            <button type="button" onClick={save} disabled={saving || !dirty} className={btn.primary}>
                                                <Save size={14} /> {saving ? "Saving…" : "Save policy"}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </ProtectedRoute>
    );
}
