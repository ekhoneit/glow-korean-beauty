// Applies a change from the landing page editor (the live design in an iframe) to the admin page's state.
// path: "pageTitle", "features.2.title", "bannerImages.+" (+ = add at the end).

const MAX_TEXT = 10000;

function setIn(obj, keys, value) {
    if (!keys.length) return value;
    const [k, ...rest] = keys;
    if (Array.isArray(obj) || /^\d+$/.test(k) || k === "+") {
        const arr = Array.isArray(obj) ? [...obj] : [];
        const i = k === "+" ? arr.length : Number(k);
        if (i > arr.length) return arr; // no gaps
        arr[i] = setIn(arr[i], rest, value);
        return arr;
    }
    return { ...(obj && typeof obj === "object" ? obj : {}), [k]: setIn(obj?.[k], rest, value) };
}

function getIn(obj, keys) {
    return keys.reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function cleanValue(value) {
    if (typeof value === "string") return value.slice(0, MAX_TEXT);
    if (typeof value === "number" && Number.isFinite(value)) return value;
    return undefined;
}

/** A product's images as a list of urls (images may be an array, a JSON string or one url). */
export function productImageList(product) {
    if (!product) return [];
    let imgs = product.images;
    if (typeof imgs === "string") {
        try { imgs = JSON.parse(imgs); } catch { imgs = imgs.trim() ? [imgs.trim()] : []; }
    }
    if (typeof imgs === "string") imgs = [imgs];
    const list = (Array.isArray(imgs) ? imgs : [])
        .map((i) => (typeof i === "string" ? i.trim() : i?.url || i?.secure_url || ""))
        .filter(Boolean);
    if (!list.length && typeof product.image === "string" && product.image.trim()) list.push(product.image.trim());
    return [...new Set(list)];
}

/**
 * The product the editor shows. The shop shows the product's own images and then the page's extra
 * images (bannerImages), so the editor does the same; the extra images are the ones the client adds,
 * replaces or removes. A custom product (not on the website) is made from the typed name and prices.
 */
export function editorProduct({ product, custom }) {
    if (custom) {
        return {
            id: 0,
            productName: custom.name || "",
            price: Number(custom.price) || 0,
            salePrice: Number(custom.price) || 0,
            regularPrice: Number(custom.regularPrice) || Number(custom.price) || 0,
            images: [],
            productVariants: [],
        };
    }
    return product || null;
}

/** The page's extra images: its saved images without the product's own (the shop adds those anyway). */
export function extraImages(bannerImages, product) {
    const own = new Set(productImageList(product));
    return productImageList({ images: bannerImages }).filter((u) => !own.has(u));
}

/**
 * setters: { pageTitle: setPageTitle, features: setFeatures, ... } — only these top-level fields can change.
 * Returns { set(path, value), list(path, op, index, item) } for LandingVisualEditor.
 */
export function makeLandingEditHandlers(setters) {
    const split = (path) => String(path || "").split(".").filter(Boolean);
    return {
        set(path, raw) {
            const keys = split(path);
            const setter = setters[keys[0]];
            const value = cleanValue(raw);
            if (!setter || value === undefined) return;
            // star rating stays 1..5
            if (keys[keys.length - 1] === "rating") {
                const n = Math.round(Number(value));
                if (!(n >= 1 && n <= 5)) return;
                setter((prev) => setIn(prev, keys.slice(1), n));
                return;
            }
            setter((prev) => (keys.length === 1 ? value : setIn(prev, keys.slice(1), value)));
        },
        list(path, op, index, item) {
            const keys = split(path);
            const setter = setters[keys[0]];
            if (!setter) return;
            setter((prev) => {
                const arr = keys.length === 1 ? prev : getIn(prev, keys.slice(1));
                const list = Array.isArray(arr) ? [...arr] : [];
                const i = Number(index);
                if (op === "add" && item && typeof item === "object") list.push(item);
                else if (op === "remove" && i >= 0 && i < list.length) list.splice(i, 1);
                else if (op === "up" && i > 0 && i < list.length) [list[i - 1], list[i]] = [list[i], list[i - 1]];
                else if (op === "down" && i >= 0 && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
                else return prev;
                return keys.length === 1 ? list : setIn(prev, keys.slice(1), list);
            });
        },
    };
}
