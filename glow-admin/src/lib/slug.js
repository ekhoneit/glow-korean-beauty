// Turns any text (a typed or pasted product name) into a URL slug: "Snail Mucin 96%" -> "snail-mucin-96".
// While typing, `typing` keeps a trailing "-" so the next word can follow it.
export function toSlug(value, { typing = false } = {}) {
    const s = String(value || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-");
    return typing ? s.replace(/^-+/, "") : s.replace(/^-+|-+$/g, "");
}
