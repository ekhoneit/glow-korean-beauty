/**
 * Ads P&L (Marketing).
 *
 * Ad spend per product comes from the Meta / Google campaigns linked to it (Marketing -> Ad
 * Spend; see services/adSpendSync.js). Manual entries remain for platforms that are not
 * connected (TikTok, other). The P&L puts that next to the store's own orders:
 *
 *   Leads            orders placed for the product (any status except Trash)
 *   Confirmed        orders the team confirmed (Confirmed and every later stage)
 *   Ad cost (BDT)    campaign spend x the dollar rate of each day
 *   Product cost     units x landed cost price (purchase cost incl. carriage, from Inventory)
 *   Sales            product price of confirmed orders, after their order discount share
 *   Delivered        delivered orders: sale (units kept in a partial delivery) + delivery charge
 *                    - courier charge - product cost
 *   Returned         came back from the courier: the product is back in stock, the courier
 *                    charge is lost (less any delivery fee the customer paid)
 *   Lost / Missing   product cost + courier charge lost
 *   Still open       confirmed, not yet delivered or returned: expected at the product's return
 *                    ratio (its last 90 days of finished parcels, all orders incl. non-ad ones;
 *                    the store's ratio when the product has fewer than 5)
 *   Expected profit  delivered + returned + lost + expected open - ad cost
 *   Courier charge   the courier's own bill when known, else the store's average
 *
 * Permissions:
 *   marketing.ad_spend_create  link campaigns / enter spend; sees only own, no money results
 *   marketing.ad_spend_manage  every link and entry, and the dollar rate
 *   marketing.pnl_view         the full P&L dashboard
 */
const prisma = require("../utils/db");
const { helpers } = require("./inventoryController");
const adSync = require("../services/adSpendSync");

const { nextNo, round2, num, int, fail, handle, bdStart, bdEnd, bdToday } = helpers;

const PERIODS = ["DAILY", "WEEKLY", "MONTHLY"];
const PLATFORMS = ["Facebook", "Instagram", "TikTok", "Google", "YouTube", "Other"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86400000;
const DEFAULT_RATE = 130; // taka per dollar, filled in on the entry form

// statuses that mean the order was confirmed by the team (or got further)
const CONFIRMED = new Set(["Confirmed", "Processing", "ReadyToShip", "InCourier", "ShipLater", "Hold", "PreOrder", "Shipped", "Delivered", "Returned", "Missing", "Lost"]);
const isConfirmed = (o) => CONFIRMED.has(o.status) || (o.status === "Cancelled" && Boolean(o.shipment));

// ---- dates: entries are Bangladesh calendar days stored as UTC midnight (@db.Date)
const asDate = (d) => new Date(`${d}T00:00:00.000Z`);
const dayStr = (date) => new Date(date).toISOString().slice(0, 10);
const addDays = (d, n) => dayStr(asDate(d).getTime() + n * DAY);
const daysBetween = (a, b) => Math.round((asDate(b) - asDate(a)) / DAY) + 1;
const bdDayOf = (date) => new Date(new Date(date).getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10);
const monthEnd = (d) => {
    const [y, m] = d.split("-").map(Number);
    return dayStr(Date.UTC(y, m, 0));
};

/** start / end of an entry from its period and chosen date */
function periodRange(period, date) {
    if (!DATE_RE.test(date || "")) fail(400, "Choose a date");
    if (period === "WEEKLY") return { start: date, end: addDays(date, 6) };
    if (period === "MONTHLY") {
        const start = `${date.slice(0, 7)}-01`;
        return { start, end: monthEnd(start) };
    }
    return { start: date, end: date };
}

async function whoIs(req) {
    const admin = await prisma.adminUser.findFirst({
        where: { authId: req.user?.id || "__none__" },
        select: { name: true, email: true, role: { select: { permissions: { select: { permission: { select: { slug: true } } } } } } },
    });
    const perms = new Set((admin?.role?.permissions || []).map((p) => p.permission.slug));
    return { name: admin?.name || req.user?.name || req.user?.email || "Admin", perms };
}
const seesAll = (perms) => perms.has("marketing.ad_spend_manage") || perms.has("marketing.pnl_view");

const firstImage = (images) => {
    const list = Array.isArray(images) ? images : [];
    const f = list[0];
    if (!f) return null;
    return typeof f === "string" ? f : f.url || f.secure_url || null;
};

const entryOut = (e) => ({
    id: e.id,
    entryNo: e.entryNo,
    productId: e.productId,
    productName: e.product?.productName || "",
    productImage: firstImage(e.product?.images),
    period: e.period,
    startDate: dayStr(e.startDate),
    endDate: dayStr(e.endDate),
    days: daysBetween(dayStr(e.startDate), dayStr(e.endDate)),
    platform: e.platform,
    usdAmount: num(e.usdAmount),
    usdRate: num(e.usdRate),
    bdtAmount: num(e.bdtAmount),
    note: e.note || "",
    createdBy: e.createdBy,
    updatedBy: e.updatedBy || null,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    mine: undefined,
});

// ------------------------------------------------------------------ products for the picker
const listProducts = async (req, res) => {
    try {
        const search = String(req.query.search || "").trim();
        const products = await prisma.product.findMany({
            where: search ? { OR: [{ productName: { contains: search, mode: "insensitive" } }, { sku: { contains: search, mode: "insensitive" } }] } : {},
            select: { id: true, productName: true, sku: true, images: true, status: true },
            orderBy: [{ status: "desc" }, { productName: "asc" }],
            take: 500,
        });
        return res.json({ success: true, data: products.map((p) => ({ id: p.id, productName: p.productName, sku: p.sku || "", image: firstImage(p.images), active: p.status })) });
    } catch (err) {
        return handle(res, err, "marketing products");
    }
};

// ------------------------------------------------------------------ entries
const listEntries = async (req, res) => {
    try {
        const me = await whoIs(req);
        const all = seesAll(me.perms);
        const start = DATE_RE.test(req.query.start || "") ? req.query.start : null;
        const end = DATE_RE.test(req.query.end || "") ? req.query.end : null;
        const productId = int(req.query.productId);
        const where = {
            ...(all ? {} : { createdByAuthId: req.user?.id || "__none__" }),
            ...(productId ? { productId } : {}),
            ...(start ? { endDate: { gte: asDate(start) } } : {}),
            ...(end ? { startDate: { lte: asDate(end) } } : {}),
        };
        const [rows] = await Promise.all([
            prisma.adSpend.findMany({
                where,
                include: { product: { select: { productName: true, images: true } } },
                orderBy: [{ startDate: "desc" }, { id: "desc" }],
                take: 2000,
            }),
        ]);
        const data = rows.map((e) => ({ ...entryOut(e), mine: e.createdByAuthId === req.user?.id }));
        return res.json({
            success: true,
            data,
            totals: { entries: data.length, usd: round2(data.reduce((t, e) => t + e.usdAmount, 0)), bdt: round2(data.reduce((t, e) => t + e.bdtAmount, 0)) },
            meta: { seesAll: all, lastRate: await adSync.getRate(), today: bdToday(), periods: PERIODS, platforms: PLATFORMS },
        });
    } catch (err) {
        return handle(res, err, "ad spend list");
    }
};

/** Read and check the body of a create / update */
async function readEntry(body, ignoreId) {
    const productId = int(body.productId);
    if (!productId) fail(400, "Choose a product");
    const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
    if (!product) fail(400, "That product does not exist");

    const period = PERIODS.includes(body.period) ? body.period : "DAILY";
    const { start, end } = periodRange(period, String(body.date || ""));
    if (start > bdToday()) fail(400, "The date can not be in the future");

    const platform = PLATFORMS.includes(body.platform) ? body.platform : "Other";
    // Facebook / Instagram (Google / YouTube) spend comes from the connected account itself
    const covering = adSync.COVERED_BY[platform];
    if (covering) {
        const st = (await adSync.syncStatus()).find((x) => x.platform === covering);
        if (st?.connected) fail(400, `${adSync.LABEL[covering]} is connected, so its spend comes automatically. Link the campaign to the product instead of entering it by hand.`);
    }
    const usdAmount = round2(num(body.usdAmount));
    if (!(usdAmount > 0)) fail(400, "Enter the dollar amount spent (more than 0)");
    if (usdAmount > 1000000) fail(400, "That dollar amount is too large");
    const usdRate = round2(num(body.usdRate));
    if (!(usdRate > 0) || usdRate > 1000) fail(400, "Enter the dollar rate in taka (for example 130)");

    // one entry per product, platform and day: a second one would count the money twice
    const clash = await prisma.adSpend.findFirst({
        where: {
            productId, platform,
            startDate: { lte: asDate(end) },
            endDate: { gte: asDate(start) },
            ...(ignoreId ? { id: { not: ignoreId } } : {}),
        },
        select: { entryNo: true, startDate: true, endDate: true, createdBy: true },
    });
    if (clash) {
        const s = dayStr(clash.startDate);
        const e = dayStr(clash.endDate);
        fail(409, `${platform} spend for this product is already entered for ${s === e ? s : `${s} to ${e}`} (${clash.entryNo} by ${clash.createdBy}). Edit that entry instead.`);
    }

    return {
        productId, period, platform, usdAmount, usdRate,
        bdtAmount: round2(usdAmount * usdRate),
        startDate: asDate(start), endDate: asDate(end),
        note: String(body.note || "").trim().slice(0, 300) || null,
    };
}

const createEntry = async (req, res) => {
    try {
        const me = await whoIs(req);
        const data = await readEntry(req.body || {});
        const entry = await prisma.$transaction(async (tx) => tx.adSpend.create({
            data: { ...data, entryNo: await nextNo(tx, "ADS"), createdBy: me.name, createdByAuthId: req.user?.id || null },
            include: { product: { select: { productName: true, images: true } } },
        }));
        await adSync.postAdExpenses(dayStr(entry.startDate), dayStr(entry.endDate)).catch(() => {});
        return res.status(201).json({ success: true, message: "Ad spend saved", data: { ...entryOut(entry), mine: true } });
    } catch (err) {
        return handle(res, err, "ad spend create");
    }
};

async function editable(req, id) {
    const me = await whoIs(req);
    const entry = await prisma.adSpend.findUnique({ where: { id } });
    if (!entry) fail(404, "Entry not found");
    const own = entry.createdByAuthId && entry.createdByAuthId === req.user?.id;
    if (!own && !me.perms.has("marketing.ad_spend_manage")) fail(403, "You can change only the entries you made");
    return { me, entry };
}

const updateEntry = async (req, res) => {
    try {
        const id = int(req.params.id);
        const { me, entry: before } = await editable(req, id);
        const data = await readEntry(req.body || {}, id);
        const entry = await prisma.adSpend.update({
            where: { id },
            data: { ...data, updatedBy: me.name },
            include: { product: { select: { productName: true, images: true } } },
        });
        const s0 = [dayStr(before.startDate), dayStr(entry.startDate)].sort()[0];
        const s1 = [dayStr(before.endDate), dayStr(entry.endDate)].sort()[1];
        await adSync.postAdExpenses(s0, s1).catch(() => {});
        return res.json({ success: true, message: "Ad spend updated", data: { ...entryOut(entry), mine: entry.createdByAuthId === req.user?.id } });
    } catch (err) {
        return handle(res, err, "ad spend update");
    }
};

const deleteEntry = async (req, res) => {
    try {
        const id = int(req.params.id);
        const { entry } = await editable(req, id);
        await prisma.adSpend.delete({ where: { id } });
        await adSync.postAdExpenses(dayStr(entry.startDate), dayStr(entry.endDate)).catch(() => {});
        return res.json({ success: true, message: "Entry deleted" });
    } catch (err) {
        return handle(res, err, "ad spend delete");
    }
};

// ------------------------------------------------------------------ campaigns linked to products
const LINK_PLATFORMS = ["META", "GOOGLE", "TIKTOK"];
const linkOut = (l, myId) => ({
    id: l.id, productId: l.productId, productName: l.product?.productName || "", productImage: firstImage(l.product?.images), sku: l.product?.sku || "",
    platform: l.platform, platformLabel: adSync.LABEL[l.platform] || l.platform, campaignId: l.campaignId, campaignName: l.campaignName,
    fromDate: l.fromDate ? dayStr(l.fromDate) : null, toDate: l.toDate ? dayStr(l.toDate) : null,
    createdBy: l.createdBy, updatedBy: l.updatedBy || null, createdAt: l.createdAt, mine: Boolean(myId && l.createdByAuthId === myId),
});
const optDay = (v, what) => {
    if (v === undefined || v === null || v === "") return null;
    if (!DATE_RE.test(String(v))) fail(400, `${what} must be a date`);
    return asDate(String(v));
};

// GET /marketing/campaigns?platform=META|GOOGLE  campaigns to pick from, with the products they are linked to
const listCampaigns = async (req, res) => {
    try {
        const platform = String(req.query.platform || "META").toUpperCase();
        if (!LINK_PLATFORMS.includes(platform)) fail(400, "Choose Meta, Google or TikTok");
        let list = [];
        try {
            list = platform === "META" ? await adSync.metaCampaigns() : platform === "TIKTOK" ? await adSync.tiktokCampaigns() : await adSync.googleCampaigns();
        } catch (e) {
            fail(e.notConnected ? 400 : e.status || 502, e.message);
        }
        const links = await prisma.adCampaignLink.findMany({ where: { platform }, select: { campaignId: true, product: { select: { productName: true } } } });
        const linked = new Map();
        for (const l of links) linked.set(l.campaignId, [...(linked.get(l.campaignId) || []), l.product?.productName || ""]);
        return res.json({ success: true, data: list.map((c) => ({ ...c, linkedTo: linked.get(c.id) || [] })) });
    } catch (err) {
        return handle(res, err, "ad campaigns");
    }
};

// POST /marketing/links { productId, platform, campaigns: [{ id, name }], fromDate?, toDate? }
const createLinks = async (req, res) => {
    try {
        const me = await whoIs(req);
        const b = req.body || {};
        const productId = int(b.productId);
        if (!productId) fail(400, "Choose a product");
        const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
        if (!product) fail(400, "That product does not exist");
        const platform = String(b.platform || "").toUpperCase();
        if (!LINK_PLATFORMS.includes(platform)) fail(400, "Choose Meta, Google or TikTok");
        const list = (Array.isArray(b.campaigns) ? b.campaigns : [])
            .map((c) => ({ id: String(c?.id || "").trim(), name: String(c?.name || "").trim().slice(0, 250) }))
            .filter((c) => /^[\w-]{3,40}$/.test(c.id));
        if (!list.length) fail(400, "Choose at least one campaign");
        const fromDate = optDay(b.fromDate, "From date");
        const toDate = optDay(b.toDate, "To date");
        if (fromDate && toDate && fromDate > toDate) fail(400, "From date is after the To date");

        let created = 0;
        let updated = 0;
        for (const c of list) {
            const where = { productId_platform_campaignId: { productId, platform, campaignId: c.id } };
            const exists = await prisma.adCampaignLink.findUnique({ where });
            if (exists) {
                await prisma.adCampaignLink.update({ where, data: { campaignName: c.name || exists.campaignName, fromDate, toDate, updatedBy: me.name } });
                updated++;
            } else {
                await prisma.adCampaignLink.create({
                    data: { productId, platform, campaignId: c.id, campaignName: c.name || `Campaign ${c.id}`, fromDate, toDate, createdBy: me.name, createdByAuthId: req.user?.id || null },
                });
                created++;
            }
        }
        await adSync.repostAll().catch((e) => console.error("[ads] repost after link:", e.message));
        return res.status(201).json({ success: true, message: `${created} campaign${created === 1 ? "" : "s"} linked${updated ? `, ${updated} updated` : ""}` });
    } catch (err) {
        return handle(res, err, "link campaigns");
    }
};

async function editableLink(req, id) {
    const me = await whoIs(req);
    const link = await prisma.adCampaignLink.findUnique({ where: { id } });
    if (!link) fail(404, "Link not found");
    const own = link.createdByAuthId && link.createdByAuthId === req.user?.id;
    if (!own && !me.perms.has("marketing.ad_spend_manage")) fail(403, "You can change only the links you made");
    return { me, link };
}

// PATCH /marketing/links/:id { fromDate?, toDate? }
const updateLink = async (req, res) => {
    try {
        const id = int(req.params.id);
        const { me } = await editableLink(req, id);
        const fromDate = optDay(req.body?.fromDate, "From date");
        const toDate = optDay(req.body?.toDate, "To date");
        if (fromDate && toDate && fromDate > toDate) fail(400, "From date is after the To date");
        await prisma.adCampaignLink.update({ where: { id }, data: { fromDate, toDate, updatedBy: me.name } });
        await adSync.repostAll().catch((e) => console.error("[ads] repost after link:", e.message));
        return res.json({ success: true, message: "Dates saved" });
    } catch (err) {
        return handle(res, err, "update link");
    }
};

const deleteLink = async (req, res) => {
    try {
        const id = int(req.params.id);
        await editableLink(req, id);
        await prisma.adCampaignLink.delete({ where: { id } });
        await adSync.repostAll().catch((e) => console.error("[ads] repost after unlink:", e.message));
        return res.json({ success: true, message: "Campaign unlinked" });
    } catch (err) {
        return handle(res, err, "unlink campaign");
    }
};

// POST /marketing/links/unlink { ids: [..] }  unlink many at once (one re-post at the end)
const deleteLinks = async (req, res) => {
    try {
        const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map((x) => parseInt(x)).filter((x) => x > 0))];
        if (!ids.length) fail(400, "Choose the campaigns to unlink");
        if (ids.length > 500) fail(400, "Unlink at most 500 at a time");
        for (const id of ids) await editableLink(req, id); // same rule as one: your own links, or all with manage
        const r = await prisma.adCampaignLink.deleteMany({ where: { id: { in: ids } } });
        await adSync.repostAll().catch((e) => console.error("[ads] repost after unlink:", e.message));
        return res.json({ success: true, message: `${r.count} campaign link${r.count === 1 ? "" : "s"} removed`, data: { count: r.count } });
    } catch (err) {
        return handle(res, err, "unlink campaigns");
    }
};

// GET /marketing/spend-overview?start&end  links, spend per product and campaign, account totals, unlinked spend
const getSpendOverview = async (req, res) => {
    try {
        const me = await whoIs(req);
        const all = seesAll(me.perms);
        const today = bdToday();
        const end = DATE_RE.test(req.query.end || "") ? req.query.end : addDays(today, -1);
        const start = DATE_RE.test(req.query.start || "") ? req.query.start : end;
        if (start > end) fail(400, "The start date is after the end date");
        if (daysBetween(start, end) > 1200) fail(400, "Choose a shorter period");

        const sync = await adSync.ensureSynced(start, end, { force: req.query.refresh === "1" }).catch((e) => ({ errors: [{ message: e.message }] }));
        const mineOnly = all ? null : req.user?.id || "__none__";
        const [links, spend, account, status, rate] = await Promise.all([
            prisma.adCampaignLink.findMany({
                where: mineOnly ? { createdByAuthId: mineOnly } : {},
                include: { product: { select: { productName: true, images: true, sku: true } } },
                orderBy: [{ productId: "asc" }, { platform: "asc" }, { campaignName: "asc" }],
            }),
            adSync.productSpend(start, end, { createdByAuthId: mineOnly }),
            all ? adSync.accountDaily(start, end) : Promise.resolve([]),
            adSync.syncStatus(),
            adSync.getRate(),
        ]);

        // spend per product, and per link (campaign on that product)
        const perProduct = new Map();
        const perLink = new Map();
        const days = new Map();
        for (const r of spend.rows) {
            const p = perProduct.get(r.productId) || { productId: r.productId, name: r.product?.productName || `#${r.productId}`, image: firstImage(r.product?.images), usd: 0, bdt: 0, auto: 0, manual: 0 };
            p.usd += r.usd;
            p.bdt += r.bdt;
            p[r.source] += r.usd;
            perProduct.set(r.productId, p);
            if (r.linkId) {
                const l = perLink.get(r.linkId) || { usd: 0, bdt: 0, days: new Set(), split: 1 };
                l.usd += r.usd;
                l.bdt += r.bdt;
                l.days.add(r.date);
                l.split = Math.max(l.split, r.split || 1);
                perLink.set(r.linkId, l);
            }
            const d = days.get(r.date) || { date: r.date, usd: 0, bdt: 0 };
            d.usd += r.usd;
            d.bdt += r.bdt;
            days.set(r.date, d);
        }
        const accountTotals = {};
        for (const a of account) {
            const t = accountTotals[a.platform] || { platform: a.platform, label: adSync.LABEL[a.platform], usd: 0, bdt: 0, spend: 0, currency: a.currency };
            t.usd += a.usd;
            t.bdt += a.bdt;
            t.spend += a.spend;
            accountTotals[a.platform] = t;
        }
        const round = (o) => ({ ...o, usd: round2(o.usd), bdt: round2(o.bdt), ...(o.auto !== undefined ? { auto: round2(o.auto), manual: round2(o.manual) } : {}) });
        const products = [...perProduct.values()].map(round).sort((a, b) => b.bdt - a.bdt);
        const linkedUsd = products.reduce((t, p) => t + p.auto, 0);

        // lists come a page at a time (?linksPage=1&linksSize=5, unlinked…, products…); totals cover everything
        const paged = (list, pageParam) => {
            const sizeParam = pageParam.replace(/Page$/, "Size");
            const pageSize = Math.min(Math.max(parseInt(req.query[sizeParam]) || parseInt(req.query.pageSize) || 5, 1), 500);
            const total = list.length;
            const pages = Math.max(1, Math.ceil(total / pageSize));
            const page = Math.min(Math.max(parseInt(req.query[pageParam]) || 1, 1), pages);
            return { rows: list.slice((page - 1) * pageSize, page * pageSize), meta: { page, pages, total, pageSize } };
        };
        const linkRows = links
            .map((l) => {
                const s = perLink.get(l.id);
                return { ...linkOut(l, req.user?.id), spentUsd: round2(s?.usd || 0), spentBdt: round2(s?.bdt || 0), daysWithSpend: s ? s.days.size : 0, sharedWith: s && s.split > 1 ? s.split : 1 };
            })
            .sort((a, b) => b.spentUsd - a.spentUsd);
        const linkPage = paged(linkRows, "linksPage");
        const unlinkedAll = all ? [...(spend.unlinked || [])].sort((a, b) => (b.usd || 0) - (a.usd || 0)) : [];
        const unlinkedPage = paged(unlinkedAll, "unlinkedPage");
        const productPage = paged(products, "productsPage");

        return res.json({
            success: true,
            data: {
                range: { start, end, days: daysBetween(start, end) },
                rate,
                seesAll: all,
                status,
                syncErrors: sync.errors || [],
                links: linkPage.rows,
                products: productPage.rows,
                pages: { links: linkPage.meta, unlinked: unlinkedPage.meta, products: productPage.meta },
                totals: { usd: round2(products.reduce((t, p) => t + p.usd, 0)), bdt: round2(products.reduce((t, p) => t + p.bdt, 0)), linkedUsd: round2(linkedUsd), manualUsd: round2(products.reduce((t, p) => t + p.manual, 0)) },
                accounts: Object.values(accountTotals).map((t) => ({ ...t, usd: round2(t.usd), bdt: round2(t.bdt), spend: round2(t.spend) })),
                unlinked: unlinkedPage.rows,
                daily: [...days.values()].map(round).sort((a, b) => a.date.localeCompare(b.date)),
            },
        });
    } catch (err) {
        return handle(res, err, "ad spend overview");
    }
};

// GET / PUT /marketing/ad-rate  the taka rate for 1 US dollar
const getAdRate = async (req, res) => {
    try {
        const { start, end, platform } = req.query;
        const range = DATE_RE.test(start || "") && DATE_RE.test(end || "") && start <= end;
        const [rate, history, forRange] = await Promise.all([
            adSync.getRate(),
            adSync.rateHistory(),
            range ? adSync.rangeRate(start, end, ["META", "GOOGLE", "TIKTOK"].includes(platform) ? platform : null) : null,
        ]);
        return res.json({ success: true, data: { rate, history: [...history].reverse(), rangeRate: forRange } });
    } catch (err) {
        return handle(res, err, "ad rate");
    }
};
const setAdRate = async (req, res) => {
    try {
        const from = DATE_RE.test(req.body?.from || "") ? req.body.from : null;
        const r = await adSync.setRate(req.body?.rate, from, req.user?.name || req.user?.email || null);
        const until = r.until ? ` to ${r.until}` : " on";
        return res.json({ success: true, message: `$1 = ৳${r.rate} from ${r.from}${until}. Days before ${r.from} keep their own rate.`, data: r });
    } catch (err) {
        return handle(res, err, "ad rate");
    }
};

// DELETE /marketing/ad-rate/:fromDay  take a rate change back
const deleteAdRate = async (req, res) => {
    try {
        const r = await adSync.removeRate(String(req.params.fromDay || ""));
        return res.json({ success: true, message: "Rate change removed", data: r });
    } catch (err) {
        return handle(res, err, "ad rate");
    }
};

// POST /marketing/sync { start, end }  read these days again from Meta / Google
const syncNow = async (req, res) => {
    try {
        const today = bdToday();
        const end = DATE_RE.test(req.body?.end || "") ? req.body.end : today;
        const start = DATE_RE.test(req.body?.start || "") ? req.body.start : addDays(end, -6);
        if (start > end) fail(400, "The start date is after the end date");
        if (daysBetween(start, end) > 1200) fail(400, "Choose a shorter period");
        const r = await adSync.ensureSynced(start, end, { force: true });
        if (r.errors?.length && !r.synced?.length) fail(502, r.errors.map((e) => e.message).join(" · "));
        return res.json({ success: true, message: r.synced?.length ? `Updated from ${r.synced.map((p) => adSync.LABEL[p]).join(" and ")}` : "No ad account is connected", data: r });
    } catch (err) {
        return handle(res, err, "ad sync");
    }
};

// ------------------------------------------------------------------ P&L
const blank = () => ({
    usd: 0, adBdt: 0, leads: 0, confirmed: 0, units: 0, sales: 0, productCost: 0,
    deliveryCharged: 0, courierCharge: 0, deliveryProfit: 0, deliveryKnown: 0, deliveryPending: 0,
    delivered: 0, returned: 0, lost: 0, open: 0, shipped: 0, pending: 0, cancelled: 0, fake: 0,
    // what really happened to the confirmed orders
    deliveredSales: 0, realized: 0, returnLoss: 0, returnFee: 0, lostLoss: 0, openValue: 0, openExpected: 0, ratioOpenSum: 0,
});
const add = (a, b) => { for (const k of Object.keys(a)) a[k] += b[k] || 0; };

function finish(row) {
    const r = { ...row };
    for (const k of ["usd", "adBdt", "sales", "productCost", "deliveryCharged", "courierCharge", "deliveryProfit", "deliveredSales", "realized", "returnLoss", "returnFee", "lostLoss", "openValue", "openExpected"]) r[k] = round2(r[k]);
    r.totalCost = round2(r.adBdt + r.productCost);
    // if every confirmed order were delivered
    r.profit = round2(r.sales + r.deliveryProfit - r.totalCost);
    r.orderMargin = round2(r.sales + r.deliveryProfit - r.productCost);
    // delivered orders earned, returned / lost ones cost, open ones are expected at the product's return ratio
    r.realizedProfit = round2(r.realized - r.adBdt);
    r.expectedProfit = round2(r.realized + r.openExpected - r.adBdt);
    r.profitAfterCancel = r.expectedProfit;
    r.returnRate = r.delivered + r.returned ? round2((r.returned / (r.delivered + r.returned)) * 100) : null;
    r.returnRateUsed = r.open ? round2((r.ratioOpenSum / r.open) * 100) : null;
    r.confirmRate = r.leads ? round2((r.confirmed / r.leads) * 100) : 0;
    r.deliveryRate = r.confirmed ? round2((r.delivered / r.confirmed) * 100) : null;
    r.perLeadUsd = r.leads ? round2(r.usd / r.leads) : null;
    r.perConfirmUsd = r.confirmed ? round2(r.usd / r.confirmed) : null;
    r.perDeliveredUsd = r.delivered ? round2(r.usd / r.delivered) : null;
    r.perOrderProfit = r.confirmed ? round2(r.profit / r.confirmed) : null;
    r.perOrderProfitAfterCancel = r.confirmed ? round2(r.expectedProfit / r.confirmed) : null;
    r.roas = r.adBdt ? round2(r.sales / r.adBdt) : null;
    r.realRoas = r.adBdt ? round2(r.deliveredSales / r.adBdt) : null;
    r.aov = r.confirmed ? round2(r.sales / r.confirmed) : null;
    r.margin = r.sales ? round2((r.profit / r.sales) * 100) : null;
    const rate = r.usd ? r.adBdt / r.usd : DEFAULT_RATE;
    r.marginPerOrder = r.confirmed ? round2(r.orderMargin / r.confirmed) : null;
    r.breakEvenCpaUsd = r.confirmed ? round2(r.orderMargin / r.confirmed / rate) : null;
    r.breakEvenRoas = r.orderMargin > 0 ? round2(r.sales / r.orderMargin) : null;
    delete r.ratioOpenSum;
    return r;
}

const SHIPPED = new Set(["InCourier", "Shipped", "Delivered", "Returned", "Missing", "Lost"]);
const bdHourOf = (date) => new Date(new Date(date).getTime() + 6 * 3600 * 1000).getUTCHours();
const returnRatios = require("../services/returnRatios");
const isReturned = (o) => o.status === "Returned" || (o.status === "Cancelled" && Boolean(o.shipment));
const RATIO_DAYS = 90; // return ratio of a product = its last 90 days of finished parcels
const RATIO_MIN = 5; // fewer finished parcels than this: use the whole store's ratio
const knownCharge = (o) => {
    const info = o.shipment?.metadata?.chargeInfo || null;
    return o.shipment && o.shipment.courierCharge !== null && ["courier", "manual", "booking"].includes(info?.source) && num(o.shipment.courierCharge) > 0
        ? num(o.shipment.courierCharge) : null;
};

/**
 * Return ratio per product (and the whole store) from the last 90 days of parcels that
 * finished (delivered or came back), every order of the product: ads, website, follow-up.
 * Also the average courier charge, to estimate parcels the courier has not billed yet.
 */
async function returnStats(productIds, end) {
    const from = addDays(end, -(RATIO_DAYS - 1));
    const finished = await prisma.onlineOrder.findMany({
        where: {
            orderDate: { gte: bdStart(from), lte: bdEnd(end) },
            OR: [{ status: { in: ["Delivered", "Returned"] } }, { status: "Cancelled", shipment: { isNot: null } }],
        },
        select: { status: true, shipment: { select: { id: true, courierCharge: true, metadata: true } }, orderItems: { select: { productId: true } } },
    });
    const store = { delivered: 0, returned: 0 };
    const per = new Map(productIds.map((id) => [id, { delivered: 0, returned: 0 }]));
    let chargeSum = 0;
    let chargeN = 0;
    for (const o of finished) {
        const ret = isReturned(o);
        store[ret ? "returned" : "delivered"] += 1;
        const c = knownCharge(o);
        if (c !== null) { chargeSum += c; chargeN += 1; }
        const seen = new Set();
        for (const i of o.orderItems) {
            if (!per.has(i.productId) || seen.has(i.productId)) continue;
            seen.add(i.productId);
            per.get(i.productId)[ret ? "returned" : "delivered"] += 1;
        }
    }
    const ratio = (x) => (x.delivered + x.returned ? x.returned / (x.delivered + x.returned) : 0);
    const storeRatio = ratio(store);
    const out = new Map();
    for (const [id, x] of per) {
        const n = x.delivered + x.returned;
        const own = n >= RATIO_MIN;
        out.set(id, { ...x, finished: n, ratio: own ? ratio(x) : storeRatio, source: own ? "product" : "store" });
    }
    return {
        window: { start: from, end, days: RATIO_DAYS },
        store: { ...store, ratio: storeRatio },
        perProduct: out,
        avgCharge: chargeN ? chargeSum / chargeN : null,
    };
}

async function computePnl({ start, end, onlyProduct }) {
        const today = bdToday();

        // ---- ad spend per product per day: linked Meta / Google campaigns + manual entries
        const { rows: spendRows, unlinked } = await adSync.productSpend(start, end, { productId: onlyProduct });

        const days = [];
        for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
        const byDay = new Map(days.map((d) => [d, blank()]));
        const byProduct = new Map();
        const productInfo = new Map();
        const rowOf = (pid) => {
            if (!byProduct.has(pid)) byProduct.set(pid, blank());
            return byProduct.get(pid);
        };
        const platforms = new Map();
        const campaigns = new Map(); // productId -> Map(campaign -> usd)

        for (const s of spendRows) {
            productInfo.set(s.productId, { name: s.product?.productName || `#${s.productId}`, sku: s.product?.sku || "", image: firstImage(s.product?.images) });
            const p = rowOf(s.productId);
            p.usd += s.usd;
            p.adBdt += s.bdt;
            platforms.set(s.platform, (platforms.get(s.platform) || 0) + s.bdt);
            const day = byDay.get(s.date);
            if (day) { day.usd += s.usd; day.adBdt += s.bdt; }
            if (!campaigns.has(s.productId)) campaigns.set(s.productId, new Map());
            const ck = s.source === "auto" ? `${s.platform}: ${s.campaignName || s.campaignId}` : `${s.platform} (manual)`;
            campaigns.get(s.productId).set(ck, (campaigns.get(s.productId).get(ck) || 0) + s.usd);
        }

        const productIds = [...byProduct.keys()];
        let orders = [];
        let ratios = { perProduct: new Map(), store: { ratio: 0, delivered: 0, returned: 0 }, avgCharge: null, window: null };
        // return ratio of each day (saved day by day): an open order uses the ratio of the day it was placed
        let daily = null;
        if (productIds.length) {
            [orders, ratios, daily] = await Promise.all([
                prisma.onlineOrder.findMany({
                    where: {
                        orderDate: { gte: bdStart(start), lte: bdEnd(end) },
                        status: { not: "Trash" },
                        orderItems: { some: { productId: { in: productIds } } },
                    },
                    select: {
                        id: true, orderDate: true, status: true, discount: true, voucher_promo: true, shippingCost: true,
                        shipment: { select: { id: true, status: true, courierCharge: true, metadata: true } },
                        orderItems: {
                            select: {
                                productId: true, quantity: true, returnedQty: true, lineTotal: true,
                                product: { select: { costPrice: true } },
                                productVariant: { select: { costPrice: true } },
                            },
                        },
                    },
                }),
                returnStats(productIds, end),
                returnRatios.dailyRatios(start, end, productIds),
            ]);
        }

        const scope = new Set(productIds);
        const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, leads: 0, confirmed: 0 }));
        for (const o of orders) {
            const day = byDay.get(bdDayOf(o.orderDate));
            const confirmed = isConfirmed(o);
            const hr = hours[bdHourOf(o.orderDate)];
            hr.leads += 1;
            if (confirmed) hr.confirmed += 1;
            const items = o.orderItems || [];
            const itemsValue = items.reduce((t, i) => t + num(i.lineTotal), 0);
            const orderDiscount = num(o.discount) + num(o.voucher_promo);
            const shipping = num(o.shippingCost);
            const charge = knownCharge(o);
            const estCharge = charge !== null ? charge : ratios.avgCharge !== null ? ratios.avgCharge : shipping;
            const settlement = o.shipment?.metadata?.settlement || null;
            const delivered = o.status === "Delivered";
            const returned = isReturned(o);
            const lost = o.status === "Missing" || o.status === "Lost";
            const returnFee = returned && settlement?.outcome === "PAID_RETURN" ? num(settlement.collectedAmount) : 0;

            // the order's value per advertised product (an order can hold more than one)
            const perProduct = new Map();
            for (const i of items) {
                if (!scope.has(i.productId)) continue;
                const cur = perProduct.get(i.productId) || { value: 0, soldValue: 0, qty: 0, soldQty: 0, cost: 0, soldCost: 0 };
                const unitCost = num(i.productVariant?.costPrice) || num(i.product?.costPrice);
                const q = int(i.quantity) || 0;
                const sold = Math.max(0, q - (int(i.returnedQty) || 0)); // units kept in a partial delivery
                cur.value += num(i.lineTotal);
                cur.soldValue += q ? (num(i.lineTotal) * sold) / q : 0;
                cur.qty += q;
                cur.soldQty += sold;
                cur.cost += unitCost * q;
                cur.soldCost += unitCost * sold;
                perProduct.set(i.productId, cur);
            }

            for (const [pid, v] of perProduct) {
                const share = itemsValue > 0 ? v.value / itemsValue : 1 / Math.max(1, perProduct.size);
                const add1 = blank();
                add1.leads = 1;
                if (!confirmed) {
                    if (o.status === "Pending") add1.pending = 1;
                    else if (o.status === "Fake") add1.fake = 1;
                    else add1.cancelled = 1;
                }
                if (confirmed && (o.shipment || SHIPPED.has(o.status))) add1.shipped = 1;
                if (confirmed) {
                    const sale = v.value - orderDiscount * share;
                    const ship = shipping * share;
                    const ch = estCharge * share;
                    add1.confirmed = 1;
                    add1.units = v.qty;
                    add1.sales = sale;
                    add1.productCost = v.cost;
                    add1.deliveryCharged = ship;
                    if (charge !== null) {
                        add1.courierCharge = charge * share;
                        add1.deliveryProfit = (shipping - charge) * share;
                        add1.deliveryKnown = 1;
                    } else {
                        add1.deliveryPending = 1;
                    }
                    if (delivered) {
                        const soldSale = v.value ? sale * (v.soldValue / v.value) : 0;
                        add1.delivered = 1;
                        add1.deliveredSales = soldSale;
                        add1.realized = soldSale + ship - ch - v.soldCost;
                    } else if (returned) {
                        // the product came back to stock; the courier still billed the trip
                        add1.returned = 1;
                        add1.returnFee = returnFee * share;
                        add1.returnLoss = ch - returnFee * share;
                        add1.realized = -(ch - returnFee * share);
                    } else if (lost) {
                        add1.lost = 1;
                        add1.lostLoss = v.cost + ch;
                        add1.realized = -(v.cost + ch);
                    } else {
                        // still with us or the courier: expected at the product's return ratio
                        const r = daily ? daily.on(pid, bdDayOf(o.orderDate)).ratio : (ratios.perProduct.get(pid)?.ratio ?? ratios.store.ratio ?? 0);
                        const margin = sale + ship - ch - v.cost;
                        add1.open = 1;
                        add1.openValue = sale;
                        add1.openExpected = (1 - r) * margin - r * ch;
                        add1.ratioOpenSum = r;
                    }
                }
                add(rowOf(pid), add1);
                if (day) add(day, add1);
            }
        }

        const products = [...byProduct.entries()]
            .map(([pid, row]) => {
                const rs = ratios.perProduct.get(pid);
                return {
                    productId: pid,
                    ...(productInfo.get(pid) || { name: `#${pid}` }),
                    ...finish(row),
                    returnRatio: rs
                        ? {
                              // ratio on the last day of the range (each open order used the ratio of its own day)
                              used: daily ? round2(daily.on(pid, end).ratio * 100) : round2(rs.ratio * 100),
                              source: daily ? daily.on(pid, end).source : rs.source,
                              delivered: rs.delivered, returned: rs.returned, finished: rs.finished,
                              byDay: true,
                          }
                        : null,
                    campaigns: [...(campaigns.get(pid) || new Map()).entries()].map(([name, usd]) => ({ name, usd: round2(usd) })).sort((a, b) => b.usd - a.usd),
                };
            })
            .sort((a, b) => b.adBdt - a.adBdt);
        const totalRow = blank();
        for (const r of byProduct.values()) add(totalRow, r);
        const series = days.map((d) => ({ date: d, ...finish(byDay.get(d)) }));

        return {
            range: { start, end, days: days.length },
            totals: finish(totalRow),
            products,
            series,
            hours,
            returnWindow: ratios.window,
            storeReturnRatio: daily ? round2(daily.store(end).ratio * 100) : ratios.store ? round2((ratios.store.ratio || 0) * 100) : null,
            // finished days with no ad spend at all (campaign not linked, or entry missed?)
            missingDays: days.filter((d) => d < today && !(byDay.get(d).usd > 0)),
            platforms: [...platforms.entries()].map(([name, bdt]) => ({ name, bdt: round2(bdt) })).sort((a, b) => b.bdt - a.bdt),
            unlinked,
            entries: spendRows.length,
        };
}

const getPnl = async (req, res) => {
    try {
        const today = bdToday();
        const end = DATE_RE.test(req.query.end || "") ? req.query.end : addDays(today, -1);
        const start = DATE_RE.test(req.query.start || "") ? req.query.start : end;
        if (start > end) fail(400, "The start date is after the end date");
        if (daysBetween(start, end) > 366) fail(400, "Choose at most one year");
        const onlyProduct = int(req.query.productId);

        // the same number of days just before, for the "vs previous period" change
        const len = daysBetween(start, end);
        const prevEnd = addDays(start, -1);
        const prevStart = addDays(prevEnd, -(len - 1));
        // read any missing days from Meta / Google first (a failure keeps the saved numbers)
        const sync = await adSync.ensureSynced(prevStart, end, { force: req.query.refresh === "1" }).catch((e) => ({ errors: [{ message: e.message }] }));
        const [current, previous, status] = await Promise.all([
            computePnl({ start, end, onlyProduct }),
            computePnl({ start: prevStart, end: prevEnd, onlyProduct }),
            adSync.syncStatus(),
        ]);
        return res.json({ success: true, data: { ...current, previous: { range: previous.range, totals: previous.totals, entries: previous.entries }, sync: { status, errors: sync.errors || [] } } });
    } catch (err) {
        return handle(res, err, "ads pnl");
    }
};

// ------------------------------------------------------------------ who confirmed a product's leads
const VIA_LABEL = { ONLINE_ORDERS: "Online Orders", FOLLOW_UP: "Follow-up call" };

const getConfirmations = async (req, res) => {
    try {
        const productId = int(req.query.productId); // none = every product advertised in the range
        const today = bdToday();
        const end = DATE_RE.test(req.query.end || "") ? req.query.end : addDays(today, -1);
        const start = DATE_RE.test(req.query.start || "") ? req.query.start : end;
        if (start > end) fail(400, "The start date is after the end date");
        if (daysBetween(start, end) > 366) fail(400, "Choose at most one year");

        let product = null;
        let scope;
        if (productId) {
            product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, productName: true, sku: true, images: true } });
            if (!product) fail(404, "Product not found");
            scope = new Set([productId]);
        } else {
            await adSync.ensureSynced(start, end).catch(() => {});
            const { rows: advertised } = await adSync.productSpend(start, end);
            scope = new Set(advertised.map((a) => a.productId));
        }

        const orders = !scope.size ? [] : await prisma.onlineOrder.findMany({
            where: {
                orderDate: { gte: bdStart(start), lte: bdEnd(end) },
                status: { not: "Trash" },
                orderItems: { some: { productId: { in: [...scope] } } },
            },
            orderBy: { orderDate: "desc" },
            select: {
                id: true, orderNumber: true, orderDate: true, status: true, discount: true, voucher_promo: true,
                confirmedAt: true, confirmedBy: true, confirmedVia: true,
                customer: { select: { fullName: true, phone: true } },
                shipment: { select: { id: true } },
                orderItems: { select: { productId: true, quantity: true, lineTotal: true } },
            },
        });
        const ids = orders.map((o) => o.id);

        // follow-up calls on these orders: who confirmed (older orders) and how many calls each agent made
        const logs = ids.length
            ? await prisma.followUpLog.findMany({
                where: { followUpTask: { OR: [{ orderId: { in: ids } }, { convertedOrderId: { in: ids } }] } },
                select: { agentName: true, disposition: true, createdAt: true, followUpTask: { select: { orderId: true, convertedOrderId: true } } },
                orderBy: { createdAt: "asc" },
            })
            : [];
        const confirmLog = new Map();
        const calls = new Map();
        for (const l of logs) {
            const oid = l.followUpTask?.convertedOrderId || l.followUpTask?.orderId;
            calls.set(l.agentName, (calls.get(l.agentName) || 0) + 1);
            if (l.disposition === "Confirmed" && !confirmLog.has(oid)) confirmLog.set(oid, l);
        }

        const agents = new Map();
        const via = new Map();
        const totals = { leads: 0, confirmed: 0, pending: 0, cancelled: 0, fake: 0, recorded: 0, units: 0, sales: 0 };
        let hoursSum = 0;
        let hoursN = 0;
        const rows = orders.map((o) => {
            const items = o.orderItems || [];
            const itemsValue = items.reduce((t, i) => t + num(i.lineTotal), 0);
            const mine = items.filter((i) => scope.has(i.productId));
            const value = mine.reduce((t, i) => t + num(i.lineTotal), 0);
            const share = itemsValue > 0 ? value / itemsValue : 1;
            const qty = mine.reduce((t, i) => t + (int(i.quantity) || 0), 0);
            const sale = round2(value - (num(o.discount) + num(o.voucher_promo)) * share);
            const confirmed = isConfirmed(o);
            totals.leads += 1;

            let by = null;
            let at = null;
            let how = null;
            if (confirmed) {
                totals.confirmed += 1;
                totals.units += qty;
                totals.sales += sale;
                if (o.confirmedBy) {
                    by = o.confirmedBy; at = o.confirmedAt; how = VIA_LABEL[o.confirmedVia] || o.confirmedVia || "Online Orders";
                } else if (confirmLog.has(o.id)) {
                    const l = confirmLog.get(o.id);
                    by = l.agentName; at = l.createdAt; how = VIA_LABEL.FOLLOW_UP;
                }
                const key = by || "Not recorded";
                const a = agents.get(key) || { name: key, recorded: Boolean(by), confirmed: 0, units: 0, sales: 0, delivered: 0, returned: 0, calls: 0 };
                a.confirmed += 1;
                a.units += qty;
                a.sales += sale;
                if (o.status === "Delivered") a.delivered += 1;
                if (o.status === "Returned" || (o.status === "Cancelled" && o.shipment)) a.returned += 1;
                agents.set(key, a);
                via.set(how || "Not recorded", (via.get(how || "Not recorded") || 0) + 1);
                if (by) totals.recorded += 1;
                if (at) {
                    hoursSum += Math.max(0, (new Date(at) - new Date(o.orderDate)) / 3600000);
                    hoursN += 1;
                }
            } else if (o.status === "Pending") totals.pending += 1;
            else if (o.status === "Fake") totals.fake += 1;
            else totals.cancelled += 1;

            return {
                id: o.id, orderNumber: o.orderNumber, orderDate: o.orderDate, status: o.status, confirmed,
                customer: o.customer?.fullName || "", phone: o.customer?.phone || "",
                qty, sale, confirmedBy: by, confirmedAt: at, via: how,
                hoursToConfirm: at ? round2(Math.max(0, (new Date(at) - new Date(o.orderDate)) / 3600000)) : null,
            };
        });
        for (const [name, n] of calls) if (agents.has(name)) agents.get(name).calls = n;

        totals.sales = round2(totals.sales);
        totals.confirmRate = totals.leads ? round2((totals.confirmed / totals.leads) * 100) : 0;
        totals.avgHoursToConfirm = hoursN ? round2(hoursSum / hoursN) : null;

        return res.json({
            success: true,
            data: {
                product: product ? { id: product.id, name: product.productName, sku: product.sku || "", image: firstImage(product.images) } : null,
                products: scope.size,
                range: { start, end },
                totals,
                agents: [...agents.values()]
                    .map((a) => ({ ...a, sales: round2(a.sales), share: totals.confirmed ? round2((a.confirmed / totals.confirmed) * 100) : 0 }))
                    .sort((a, b) => Number(b.recorded) - Number(a.recorded) || b.confirmed - a.confirmed),
                via: [...via.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
                orders: rows,
            },
        });
    } catch (err) {
        return handle(res, err, "ads confirmations");
    }
};

// ------------------------------------------------------------------ marketer's own results (counts only, no taka)
// Leads and confirmations for the products the marketer advertised, next to the dollars they entered.
// Sales, costs and profit are never sent from here.
const getMyResults = async (req, res) => {
    try {
        const today = bdToday();
        const end = DATE_RE.test(req.query.end || "") ? req.query.end : addDays(today, -1);
        const start = DATE_RE.test(req.query.start || "") ? req.query.start : end;
        if (start > end) fail(400, "The start date is after the end date");
        if (daysBetween(start, end) > 366) fail(400, "Choose at most one year");
        const me = await whoIs(req);
        const all = seesAll(me.perms);
        const onlyProduct = int(req.query.productId);

        await adSync.ensureSynced(start, end).catch(() => {});
        // linked campaigns + manual entries; a marketer sees the ones they linked / entered
        const { rows: spends } = await adSync.productSpend(start, end, { productId: onlyProduct, createdByAuthId: all ? null : req.user?.id || "__none__" });

        const days = [];
        for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
        const byDay = new Map(days.map((d) => [d, { date: d, usd: 0, leads: 0, confirmed: 0 }]));
        const rows = new Map();
        const rowOf = (pid, s) => {
            if (!rows.has(pid)) rows.set(pid, { productId: pid, name: s?.product?.productName || `#${pid}`, image: firstImage(s?.product?.images), usd: 0, leads: 0, confirmed: 0, pending: 0, cancelled: 0, fake: 0 });
            return rows.get(pid);
        };
        for (const s of spends) {
            rowOf(s.productId, s).usd += s.usd;
            if (byDay.has(s.date)) byDay.get(s.date).usd += s.usd;
        }

        const ids = [...rows.keys()];
        const orders = ids.length
            ? await prisma.onlineOrder.findMany({
                where: { orderDate: { gte: bdStart(start), lte: bdEnd(end) }, status: { not: "Trash" }, orderItems: { some: { productId: { in: ids } } } },
                select: { orderDate: true, status: true, shipment: { select: { id: true } }, orderItems: { select: { productId: true } } },
            })
            : [];
        for (const o of orders) {
            const confirmed = isConfirmed(o);
            const day = byDay.get(bdDayOf(o.orderDate));
            const seen = new Set();
            for (const i of o.orderItems) {
                if (!rows.has(i.productId) || seen.has(i.productId)) continue;
                seen.add(i.productId);
                const r = rows.get(i.productId);
                r.leads += 1;
                if (day) day.leads += 1;
                if (confirmed) {
                    r.confirmed += 1;
                    if (day) day.confirmed += 1;
                } else if (o.status === "Pending") r.pending += 1;
                else if (o.status === "Fake") r.fake += 1;
                else r.cancelled += 1;
            }
        }

        const shape = (r) => ({
            ...r,
            usd: round2(r.usd),
            confirmRate: r.leads ? round2((r.confirmed / r.leads) * 100) : 0,
            perLeadUsd: r.leads ? round2(r.usd / r.leads) : null,
            perConfirmUsd: r.confirmed ? round2(r.usd / r.confirmed) : null,
        });
        const products = [...rows.values()].map(shape).sort((a, b) => b.leads - a.leads || b.usd - a.usd);
        const totals = shape(products.reduce((t, r) => {
            for (const k of ["usd", "leads", "confirmed", "pending", "cancelled", "fake"]) t[k] += r[k];
            return t;
        }, { usd: 0, leads: 0, confirmed: 0, pending: 0, cancelled: 0, fake: 0 }));

        return res.json({
            success: true,
            data: {
                range: { start, end },
                mine: !all,
                totals,
                products,
                series: [...byDay.values()].map((d) => ({ ...d, usd: round2(d.usd) })),
            },
        });
    } catch (err) {
        return handle(res, err, "marketer results");
    }
};

module.exports = {
    listProducts, listEntries, createEntry, updateEntry, deleteEntry, getPnl, getConfirmations, getMyResults,
    listCampaigns, createLinks, updateLink, deleteLink, deleteLinks, getSpendOverview, getAdRate, setAdRate, deleteAdRate, syncNow,
    _test: { periodRange, isConfirmed, finish, bdDayOf, returnStats, computePnl },
};
