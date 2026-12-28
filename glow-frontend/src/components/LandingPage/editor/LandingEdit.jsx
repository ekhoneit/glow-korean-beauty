"use client";

// "Edit with Preview": the admin panel shows the real landing page in an iframe (/landing-editor) and the
// client edits right on the design. Outside the editor every helper here renders plain content.
// All changes go to the admin page (the one copy of the data), which sends the updated page back.

import { createContext, useContext, useEffect, useRef } from "react";
import { ImagePlus, Trash2, ArrowUp, ArrowDown, Plus, RefreshCw } from "lucide-react";

const EditCtx = createContext(null);
export const LandingEditProvider = EditCtx.Provider;
export const useLandingEdit = () => useContext(EditCtx);

// Shown where an image is still missing while editing (custom product or empty highlight)
export const EDITOR_PLACEHOLDER = "editor:placeholder";

/** Text the client can click and type into. `html`: keeps simple formatting (highlight descriptions). */
export function EditableText({ path, value, as: Tag = "span", className = "", multiline = false, html = false, placeholder = "এখানে লিখুন..." }) {
    const ed = useLandingEdit();
    const ref = useRef(null);
    const text = value ?? "";

    // Fill the box from the data, but never while the client is typing in it
    useEffect(() => {
        const el = ref.current;
        if (!el || document.activeElement === el) return;
        if (html) { if (el.innerHTML !== text) el.innerHTML = text; }
        else if (el.innerText !== text) el.innerText = text;
    }, [text, html]);

    if (!ed) {
        if (html) return <Tag className={className} dangerouslySetInnerHTML={{ __html: text }} />;
        return <Tag className={className}>{text}</Tag>;
    }

    const send = () => {
        const el = ref.current;
        if (!el) return;
        ed.set(path, html ? el.innerHTML : el.innerText.replace(/\n{3,}/g, "\n\n"));
    };

    return (
        <Tag
            ref={ref}
            contentEditable
            suppressContentEditableWarning
            data-lp-edit=""
            data-placeholder={placeholder}
            className={`${className} ${multiline ? "whitespace-pre-line" : ""}`}
            onInput={send}
            onBlur={send}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
                if (e.key === "Enter" && !multiline && !html) { e.preventDefault(); e.currentTarget.blur(); }
            }}
            onPaste={(e) => {
                // paste as plain text, so no outside styles come in
                e.preventDefault();
                const t = e.clipboardData.getData("text/plain");
                document.execCommand("insertText", false, t);
            }}
        />
    );
}

/** Wraps an image: in the editor a click (or the button) asks the admin for a new picture at `path`. */
export function EditableImage({ path, children, className = "", label = "ছবি পরিবর্তন" }) {
    const ed = useLandingEdit();
    if (!ed) return children;
    return (
        <div className={`relative group/lpimg ${className}`} data-lp-image="">
            {children}
            <button
                type="button"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); ed.pickImage(path); }}
                className="absolute inset-0 z-30 flex items-center justify-center bg-black/0 group-hover/lpimg:bg-black/35 transition cursor-pointer"
            >
                <span className="opacity-0 group-hover/lpimg:opacity-100 transition inline-flex items-center gap-1.5 rounded-full bg-white text-slate-900 text-xs font-bold px-3 py-1.5 shadow">
                    <RefreshCw size={13} /> {label}
                </span>
            </button>
        </div>
    );
}

/** The "replace this image" box used where no image is uploaded yet. */
export function ImagePlaceholder({ path, className = "", text = "Image replacement here" }) {
    const ed = useLandingEdit();
    return (
        <button
            type="button"
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); ed?.pickImage(path); }}
            className={`w-full h-full min-h-[220px] flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-primary/50 bg-rose-50/60 text-primary cursor-pointer hover:bg-rose-50 transition ${className}`}
        >
            <ImagePlus size={34} />
            <span className="text-sm font-bold">{text}</span>
            <span className="text-[11px] text-slate-500">ক্লিক করে ছবি আপলোড করুন</span>
        </button>
    );
}

/** Move up / down / remove for one item of a list (features, reviews...). Editor only. */
export function ItemControls({ path, index, count, className = "" }) {
    const ed = useLandingEdit();
    if (!ed) return null;
    const btn = "w-7 h-7 rounded-full bg-white border border-slate-200 shadow-sm flex items-center justify-center text-slate-600 hover:text-primary hover:border-primary disabled:opacity-30 cursor-pointer";
    return (
        <div className={`absolute -top-3 right-2 z-40 flex items-center gap-1 ${className}`} onClick={(e) => e.stopPropagation()}>
            <button type="button" title="Move up" className={btn} disabled={index === 0} onClick={() => ed.list(path, "up", index)}><ArrowUp size={13} /></button>
            <button type="button" title="Move down" className={btn} disabled={index >= count - 1} onClick={() => ed.list(path, "down", index)}><ArrowDown size={13} /></button>
            <button type="button" title="Remove" className={`${btn} hover:!text-red-600 hover:!border-red-400`} onClick={() => ed.list(path, "remove", index)}><Trash2 size={13} /></button>
        </div>
    );
}

/** "+ Add" button at the end of a list. Editor only. */
export function AddItemButton({ path, item, label, className = "" }) {
    const ed = useLandingEdit();
    if (!ed) return null;
    return (
        <button
            type="button"
            onClick={() => ed.list(path, "add", -1, item)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-primary/50 text-primary font-bold text-sm px-4 py-3 hover:bg-rose-50 cursor-pointer transition ${className}`}
        >
            <Plus size={16} /> {label}
        </button>
    );
}

// Look of editable parts inside the editor
export const EDITOR_CSS = `
[data-lp-edit]{outline:1.5px dashed transparent;outline-offset:3px;border-radius:4px;cursor:text;transition:outline-color .15s, background-color .15s;min-width:2ch}
[data-lp-edit]:hover{outline-color:rgba(212,139,128,.75);background:rgba(255,241,242,.55)}
[data-lp-edit]:focus{outline:2px solid #D48B80;background:#fff}
[data-lp-edit]:empty:before{content:attr(data-placeholder);color:#94a3b8;font-weight:400}
`;
