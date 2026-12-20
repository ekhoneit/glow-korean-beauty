"use client";

// Online Store → FAQs: questions and answers for the website's Help & FAQs page.
// The footer links that page only while at least one FAQ is shown.
import { useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { HelpCircle, Plus, Pencil, Trash2, Eye, EyeOff, Search } from "lucide-react";
import { ProtectedRoute } from "@/ProtectedRoute/ProtectedRoute";
import { usePermission } from "@/context/PermissionProvider";
import { fetcher } from "@/utils/authHeader";
import { apiClient } from "@/lib/apiClient";
import { confirmAction } from "@/lib/confirm";
import { PageHeader, Card, LoadingBlock, EmptyState, Modal, Pill, btn, input, label } from "@/components/inventory/InventoryUI";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const blank = { id: null, question: "", answer: "", category: "", sortOrder: "", isActive: true };

export default function FaqsPage() {
    const { hasPermission } = usePermission();
    const canEdit = hasPermission(["cms.create", "cms.update"]);
    const canDelete = hasPermission(["cms.delete", "cms.update"]);
    const { data, isLoading, mutate } = useSWR(`${API_URL}/api/faqs/admin/all`, fetcher, { revalidateOnFocus: false });
    const faqs = useMemo(() => data?.data || [], [data]);

    const [q, setQ] = useState("");
    const [form, setForm] = useState(null);
    const [saving, setSaving] = useState(false);
    const shown = useMemo(() => {
        const t = q.trim().toLowerCase();
        return t ? faqs.filter((f) => `${f.question} ${f.answer} ${f.category || ""}`.toLowerCase().includes(t)) : faqs;
    }, [faqs, q]);
    const categories = useMemo(() => [...new Set(faqs.map((f) => f.category).filter(Boolean))], [faqs]);

    const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

    const save = async (e) => {
        e?.preventDefault();
        if (!form.question.trim()) return toast.error("Write the question");
        if (!form.answer.trim()) return toast.error("Write the answer");
        setSaving(true);
        try {
            const body = JSON.stringify({ ...form, sortOrder: form.sortOrder === "" ? undefined : Number(form.sortOrder) });
            const r = form.id
                ? await apiClient(`/api/faqs/${form.id}`, { method: "PUT", body })
                : await apiClient("/api/faqs", { method: "POST", body });
            toast.success(r?.message || "Saved");
            setForm(null);
            mutate();
        } catch (err) {
            toast.error(err.message || "Could not save");
        } finally {
            setSaving(false);
        }
    };

    const toggle = async (f) => {
        try {
            await apiClient(`/api/faqs/${f.id}`, { method: "PUT", body: JSON.stringify({ ...f, isActive: !f.isActive }) });
            mutate();
        } catch (err) {
            toast.error(err.message || "Could not change");
        }
    };

    const remove = async (f) => {
        if (!(await confirmAction({ title: "Delete this FAQ?", text: f.question, confirmText: "Delete" }))) return;
        try {
            await apiClient(`/api/faqs/${f.id}`, { method: "DELETE" });
            toast.success("FAQ deleted");
            mutate();
        } catch (err) {
            toast.error(err.message || "Could not delete");
        }
    };

    return (
        <ProtectedRoute requiredPermission={["cms.view", "cms.update"]}>
            <div className="pb-12 text-gray-800">
                <PageHeader icon={HelpCircle} title="FAQs" subtitle="Questions and answers for the website's Help & FAQs page. Shown in the order below.">
                    {canEdit && <button type="button" onClick={() => setForm(blank)} className={btn.primary}><Plus size={14} /> Add FAQ</button>}
                </PageHeader>

                <Card title={`All FAQs (${faqs.length})`} subtitle={`${faqs.filter((f) => f.isActive).length} shown on the website`}>
                    <div className="p-4 border-b border-gray-100">
                        <div className="relative max-w-md">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search question, answer, group" className={`${input} pl-9!`} />
                        </div>
                    </div>
                    {isLoading && !data ? <LoadingBlock /> : shown.length === 0 ? (
                        <EmptyState icon={HelpCircle} title={faqs.length ? "No FAQ matches" : "No FAQ yet"} text={faqs.length ? "Try another word." : "Add the questions customers ask most."} />
                    ) : (
                        <ul className="divide-y divide-gray-100">
                            {shown.map((f) => (
                                <li key={f.id} className="px-5 py-4 flex gap-4 items-start hover:bg-gray-50/60">
                                    <span className="text-xs font-bold text-gray-400 tabular-nums w-6 pt-0.5">{f.sortOrder}</span>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <p className="font-semibold text-gray-900">{f.question}</p>
                                            {f.category && <Pill className="bg-amber-50 text-amber-700 border-amber-200">{f.category}</Pill>}
                                            {!f.isActive && <Pill className="bg-gray-100 text-gray-500 border-gray-200">hidden</Pill>}
                                        </div>
                                        <p className="text-sm text-gray-600 mt-1 whitespace-pre-line line-clamp-3">{f.answer}</p>
                                    </div>
                                    <div className="flex gap-1 shrink-0">
                                        {canEdit && (
                                            <>
                                                <button type="button" onClick={() => toggle(f)} className="p-1.5 rounded text-gray-500 hover:text-secound hover:bg-gray-100 cursor-pointer" title={f.isActive ? "Hide on website" : "Show on website"}>
                                                    {f.isActive ? <Eye size={15} /> : <EyeOff size={15} />}
                                                </button>
                                                <button type="button" onClick={() => setForm({ ...f, category: f.category || "", sortOrder: String(f.sortOrder) })} className="p-1.5 rounded text-gray-500 hover:text-secound hover:bg-gray-100 cursor-pointer" title="Edit"><Pencil size={15} /></button>
                                            </>
                                        )}
                                        {canDelete && <button type="button" onClick={() => remove(f)} className="p-1.5 rounded text-gray-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer" title="Delete"><Trash2 size={15} /></button>}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>

                <Modal open={Boolean(form)} onClose={() => setForm(null)} title={form?.id ? "Edit FAQ" : "Add FAQ"} icon={HelpCircle}
                    footer={
                        <>
                            <button type="button" onClick={() => setForm(null)} className={btn.ghost}>Cancel</button>
                            <button type="button" onClick={save} disabled={saving} className={btn.primary}>{saving ? "Saving…" : "Save FAQ"}</button>
                        </>
                    }>
                    {form && (
                        <form onSubmit={save} className="space-y-4">
                            <div>
                                <label className={label}>Question</label>
                                <input value={form.question} onChange={(e) => set("question", e.target.value)} maxLength={300} className={input} placeholder="How long does delivery take?" />
                            </div>
                            <div>
                                <label className={label}>Answer</label>
                                <textarea value={form.answer} onChange={(e) => set("answer", e.target.value)} rows={6} className={`${input} resize-y`} placeholder="Inside Dhaka 1–2 days, outside Dhaka 2–4 days." />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-[1fr_120px] gap-3">
                                <div>
                                    <label className={label}>Group (optional)</label>
                                    <input value={form.category} onChange={(e) => set("category", e.target.value)} list="faq-groups" maxLength={80} className={input} placeholder="Delivery, Payment, Returns…" />
                                    <datalist id="faq-groups">{categories.map((c) => <option key={c} value={c} />)}</datalist>
                                </div>
                                <div>
                                    <label className={label}>Order</label>
                                    <input type="number" value={form.sortOrder} onChange={(e) => set("sortOrder", e.target.value)} className={input} placeholder="auto" />
                                </div>
                            </div>
                            <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                                <input type="checkbox" checked={form.isActive} onChange={(e) => set("isActive", e.target.checked)} className="accent-[#b88348]" />
                                Show on the website
                            </label>
                        </form>
                    )}
                </Modal>
            </div>
        </ProtectedRoute>
    );
}
