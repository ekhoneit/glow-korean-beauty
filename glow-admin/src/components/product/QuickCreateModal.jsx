"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import { mutate } from "swr";
import BaseModal from "@/components/modal/BaseModal";
import CloudinaryImageInput from "@/components/ui/CloudinaryImageInput";
import { apiClient } from "@/lib/apiClient";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

// Value of the extra "+ Create ..." option at the end of a dropdown
export const CREATE_OPTION = "__create__";

// What each quick-create popup makes. `parent` names the field the new item hangs under.
const KINDS = {
    mainCategory: { title: "Create Main Category", label: "Main category name", endpoint: "/api/main-categories", lists: ["/api/main-categories"], image: true },
    category: { title: "Create Category", label: "Category name", endpoint: "/api/categories", lists: ["/api/main-categories", "/api/categories"], image: true, parent: { key: "mainCategoryId", label: "Main Category" } },
    subCategory: { title: "Create Subcategory", label: "Subcategory name", endpoint: "/api/sub-categories", lists: ["/api/main-categories", "/api/sub-categories"], parent: { key: "categoryId", label: "Category" } },
    brand: { title: "Create Brand", label: "Brand name", endpoint: "/api/brands", lists: ["/api/brands"], image: true },
    unit: { title: "Create Unit", label: "Unit name", endpoint: "/api/unit", lists: ["/api/unit"], shortName: true },
};

export const CREATE_LABELS = {
    mainCategory: "+ Create main category",
    category: "+ Create category",
    subCategory: "+ Create subcategory",
    brand: "+ Create brand",
    unit: "+ Create unit",
};

/**
 * Small popup to create a main category, category, subcategory, brand or unit without leaving the product form.
 * kind: one of KINDS; parent: { id, name } for category / subcategory; onCreated(item) gets the saved row.
 */
export default function QuickCreateModal({ kind, parent, onClose, onCreated }) {
    const conf = KINDS[kind];
    const [name, setName] = useState("");
    const [shortName, setShortName] = useState("");
    const [image, setImage] = useState("");
    const [saving, setSaving] = useState(false);
    const [mounted, setMounted] = useState(false);

    useEffect(() => setMounted(true), []);
    useEffect(() => { setName(""); setShortName(""); setImage(""); }, [kind]);

    if (!conf || !mounted) return null;

    const save = async () => {
        const n = name.trim();
        if (n.length < 2) return toast.error("Name must be at least 2 characters");
        if (conf.parent && !parent?.id) return toast.error(`Select a ${conf.parent.label.toLowerCase()} first`);
        const body = { name: n, status: true };
        if (conf.image) body.image = image;
        if (conf.shortName) body.shortName = shortName.trim() || n;
        if (conf.parent) body[conf.parent.key] = parent.id;
        try {
            setSaving(true);
            const res = await apiClient(conf.endpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            const item = res?.data || res;
            await Promise.all(conf.lists.map((path) => mutate(`${API_URL}${path}`)));
            toast.success(`${n} created`);
            onCreated?.(item);
        } catch (error) {
            toast.error(error.message || "Could not create. Please try again.");
        } finally {
            setSaving(false);
        }
    };

    // Enter saves this popup only, never the product form behind it
    const onKey = (e) => {
        if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); if (!saving) save(); }
    };

    const input = "w-full p-2.5 rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary";

    return createPortal(
        <BaseModal isOpen onClose={saving ? () => {} : onClose} title={conf.title} size="md" zIndex="z-[10000]">
            <div className="space-y-4">
                {conf.parent && (
                    <div className="text-sm rounded border border-gray-200 bg-gray-50 px-3 py-2">
                        <span className="text-gray-500">{conf.parent.label}: </span>
                        <span className="font-semibold text-gray-800">{parent?.name}</span>
                    </div>
                )}
                <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">
                        {conf.label} <span className="text-rose-500">*</span>
                    </label>
                    <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={onKey} className={input} placeholder={conf.label} maxLength={80} />
                </div>
                {conf.shortName && (
                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1.5">Short name</label>
                        <input value={shortName} onChange={(e) => setShortName(e.target.value)} onKeyDown={onKey} className={input} placeholder="e.g. pcs, ml, g (optional)" maxLength={20} />
                    </div>
                )}
                {conf.image && (
                    <div>
                        <CloudinaryImageInput label="Image (optional)" onUpload={setImage} />
                        <p className="text-xs text-gray-500 mt-1">
                            {kind === "brand" ? "Without an image the brand name is shown." : "Without an image the shop shows the name."}
                        </p>
                    </div>
                )}
                <div className="flex justify-end gap-3 pt-4 border-t border-gray-200">
                    <button type="button" onClick={onClose} disabled={saving} className="px-4 py-2 border border-gray-300 rounded bg-white text-gray-700 font-medium hover:bg-gray-50 disabled:opacity-50 cursor-pointer">
                        Cancel
                    </button>
                    <button type="button" onClick={save} disabled={saving || name.trim().length < 2} className="px-4 py-2 rounded font-medium bg-secound hover:bg-secound-hover text-white disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed cursor-pointer">
                        {saving ? "Creating..." : "Create"}
                    </button>
                </div>
            </div>
        </BaseModal>,
        document.body
    );
}
