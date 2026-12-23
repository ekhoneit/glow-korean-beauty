// Stores and warehouses that hold stock (Inventory -> Stores / Warehouses).
// A product names its location in Product.store / Product.warehouse. "Online" is the
// built-in default: it is never a row here, and products without a location count as Online.
const prisma = require("../utils/db.js");
const { successResponse, errorResponse } = require("../utils/responseHandler");

const DEFAULT_LOCATION = "Online";
const TYPES = { STORE: "store", WAREHOUSE: "warehouse" }; // type -> Product column

const typeOf = (v) => {
    const t = String(v || "").trim().toUpperCase();
    return TYPES[t] ? t : null;
};
const clean = (v) => {
    const s = v === undefined || v === null ? "" : String(v).trim();
    return s || null;
};
const sameName = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

// Products and units in stock per location name for one type ("store" or "warehouse").
// A product with variants holds the sum of its variants; one without holds its own quantity.
const stockByLocation = async (column) => {
    const products = await prisma.product.findMany({
        select: {
            [column]: true,
            quantity: true,
            productVariants: { select: { quantity: true } },
        },
    });
    const map = new Map();
    for (const p of products) {
        const name = clean(p[column]) || DEFAULT_LOCATION;
        const key = name.toLowerCase();
        const units = p.productVariants?.length
            ? p.productVariants.reduce((s, v) => s + (Number(v.quantity) || 0), 0)
            : Number(p.quantity) || 0;
        const row = map.get(key) || { name, products: 0, units: 0 };
        row.products += 1;
        row.units += units;
        map.set(key, row);
    }
    return map;
};

// GET /api/stock-locations?type=STORE|WAREHOUSE[&withStock=1]
// Without type: both lists. Each list starts with the built-in "Online".
const listLocations = async (req, res) => {
    try {
        const only = typeOf(req.query.type);
        const withStock = String(req.query.withStock || "") === "1";
        const types = only ? [only] : Object.keys(TYPES);

        const rows = await prisma.stockLocation.findMany({
            where: { type: { in: types } },
            orderBy: [{ name: "asc" }],
        });

        const result = {};
        for (const type of types) {
            const stock = withStock ? await stockByLocation(TYPES[type]) : null;
            const own = rows.filter((r) => r.type === type);
            const take = (name) => {
                if (!stock) return {};
                const s = stock.get(name.toLowerCase());
                return { products: s?.products || 0, units: s?.units || 0 };
            };
            const list = [
                { id: null, type, name: DEFAULT_LOCATION, isDefault: true, isActive: true, ...take(DEFAULT_LOCATION) },
                ...own.map((r) => ({ ...r, isDefault: false, ...take(r.name) })),
            ];
            // Names products still carry that are not in the list (e.g. a location typed in by hand earlier)
            if (stock) {
                const known = new Set(list.map((l) => l.name.toLowerCase()));
                for (const [key, s] of stock) {
                    if (!known.has(key)) list.push({ id: null, type, name: s.name, isDefault: false, isActive: true, unlisted: true, products: s.products, units: s.units });
                }
            }
            result[type] = list;
        }

        return successResponse(res, only ? result[only] : result);
    } catch (error) {
        console.error("List stock locations error:", error);
        return errorResponse(res, "Failed to load locations", 500);
    }
};

const validate = async ({ type, name, id }) => {
    if (!type) return "Type must be STORE or WAREHOUSE";
    if (!name) return "Name is required";
    if (name.length > 80) return "Name is too long (80 characters max)";
    if (sameName(name, DEFAULT_LOCATION)) return `"${DEFAULT_LOCATION}" is the built-in default, choose another name`;
    const clash = await prisma.stockLocation.findFirst({
        where: { type, name: { equals: name, mode: "insensitive" }, ...(id ? { NOT: { id } } : {}) },
        select: { id: true },
    });
    if (clash) return `A ${type === "STORE" ? "store" : "warehouse"} named "${name}" already exists`;
    return null;
};

// POST /api/stock-locations  { type, name, address?, phone?, note? }
const createLocation = async (req, res) => {
    try {
        const type = typeOf(req.body.type);
        const name = clean(req.body.name);
        const error = await validate({ type, name });
        if (error) return errorResponse(res, error, 400);

        const location = await prisma.stockLocation.create({
            data: {
                type,
                name,
                address: clean(req.body.address),
                phone: clean(req.body.phone),
                note: clean(req.body.note),
                isActive: req.body.isActive === undefined ? true : Boolean(req.body.isActive),
            },
        });
        return successResponse(res, "Location created", location, 201);
    } catch (error) {
        console.error("Create stock location error:", error);
        return errorResponse(res, "Failed to create location", 500);
    }
};

// PATCH /api/stock-locations/:id  -- a new name moves its products along with it
const updateLocation = async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const existing = Number.isFinite(id) ? await prisma.stockLocation.findUnique({ where: { id } }) : null;
        if (!existing) return errorResponse(res, "Location not found", 404);

        const name = req.body.name === undefined ? existing.name : clean(req.body.name);
        const error = await validate({ type: existing.type, name, id });
        if (error) return errorResponse(res, error, 400);

        const column = TYPES[existing.type];
        const data = { name };
        for (const k of ["address", "phone", "note"]) if (req.body[k] !== undefined) data[k] = clean(req.body[k]);
        if (req.body.isActive !== undefined) data.isActive = Boolean(req.body.isActive);

        const [location, moved] = await prisma.$transaction([
            prisma.stockLocation.update({ where: { id }, data }),
            prisma.product.updateMany({
                where: { [column]: { equals: existing.name, mode: "insensitive" } },
                data: { [column]: name },
            }),
        ]);
        return successResponse(res, "Location updated", { ...location, productsMoved: moved.count });
    } catch (error) {
        console.error("Update stock location error:", error);
        return errorResponse(res, "Failed to update location", 500);
    }
};

// DELETE /api/stock-locations/:id  -- its products go back to "Online"
const deleteLocation = async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const existing = Number.isFinite(id) ? await prisma.stockLocation.findUnique({ where: { id } }) : null;
        if (!existing) return errorResponse(res, "Location not found", 404);

        const column = TYPES[existing.type];
        const [moved] = await prisma.$transaction([
            prisma.product.updateMany({
                where: { [column]: { equals: existing.name, mode: "insensitive" } },
                data: { [column]: DEFAULT_LOCATION },
            }),
            prisma.stockLocation.delete({ where: { id } }),
        ]);
        return successResponse(res, "Location deleted", { productsMoved: moved.count });
    } catch (error) {
        console.error("Delete stock location error:", error);
        return errorResponse(res, "Failed to delete location", 500);
    }
};

module.exports = { listLocations, createLocation, updateLocation, deleteLocation, DEFAULT_LOCATION };
