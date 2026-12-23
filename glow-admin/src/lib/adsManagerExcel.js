// Excel workbook for Ads Manager: summary, campaigns and day-by-day sheets for Meta and/or Google.

const BRAND = "FFB88348"; // --secondary (gold)
const CREAM = "FFFAF7F2";
const INK = "FF1F2937";
const MUTED = "FF6B7280";
const LINE = "FFE5E7EB";

const fill = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin = { style: "thin", color: { argb: LINE } };

const moneyFmt = (cur) => (cur === "BDT" ? '"৳"#,##0' : cur === "USD" ? '"$"#,##0.00' : `"${cur} "#,##0.00`);
const TK = '"৳"#,##0';
const INT = "#,##0";
const DEC = "0.00";

function header(ws, title, sub, cols) {
    ws.mergeCells(1, 1, 1, cols);
    const t = ws.getCell(1, 1);
    t.value = title;
    t.font = { size: 16, bold: true, color: { argb: "FFFFFFFF" } };
    t.fill = fill(BRAND);
    t.alignment = { vertical: "middle", indent: 1 };
    ws.getRow(1).height = 30;
    ws.mergeCells(2, 1, 2, cols);
    const s = ws.getCell(2, 1);
    s.value = sub;
    s.font = { size: 10, color: { argb: MUTED } };
    s.fill = fill(CREAM);
    s.alignment = { indent: 1 };
    ws.getRow(2).height = 18;
}

/** columns: [{ header, key, width, fmt }]; rows: objects */
function table(ws, startRow, columns, rows, totals) {
    columns.forEach((c, i) => {
        ws.getColumn(i + 1).width = c.width || 14;
        const cell = ws.getCell(startRow, i + 1);
        cell.value = c.header;
        cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
        cell.fill = fill("FF374151");
        cell.alignment = { vertical: "middle", horizontal: i === 0 ? "left" : "center", wrapText: true };
        cell.border = { top: thin, bottom: thin, left: thin, right: thin };
    });
    ws.getRow(startRow).height = 28;
    rows.forEach((r, ri) => {
        columns.forEach((c, ci) => {
            const cell = ws.getCell(startRow + 1 + ri, ci + 1);
            const v = typeof c.key === "function" ? c.key(r) : r[c.key];
            cell.value = v === undefined || v === "" ? null : v;
            if (c.fmt) cell.numFmt = c.fmt;
            cell.font = { size: 10, color: { argb: INK } };
            cell.border = { bottom: { style: "thin", color: { argb: "FFF1F2F4" } } };
            if (ri % 2) cell.fill = fill("FFFCFCFD");
        });
    });
    if (totals) {
        const tr = startRow + 1 + rows.length;
        columns.forEach((c, ci) => {
            const cell = ws.getCell(tr, ci + 1);
            const v = ci === 0 ? "TOTAL" : totals[typeof c.key === "string" ? c.key : ""];
            cell.value = v === undefined ? null : v;
            if (c.fmt && ci) cell.numFmt = c.fmt;
            cell.font = { size: 10, bold: true, color: { argb: INK } };
            cell.fill = fill(CREAM);
            cell.border = { top: { style: "double", color: { argb: BRAND } } };
        });
    }
    ws.views = [{ state: "frozen", ySplit: startRow, xSplit: 1 }];
}

function summary(ws, startRow, items) {
    ws.getColumn(1).width = 30;
    ws.getColumn(2).width = 22;
    ws.getColumn(3).width = 18;
    items.forEach(([label, value, fmt, extra, extraFmt], i) => {
        const r = startRow + i;
        ws.getCell(r, 1).value = label;
        ws.getCell(r, 1).font = { size: 10, color: { argb: MUTED } };
        const v = ws.getCell(r, 2);
        v.value = value;
        if (fmt) v.numFmt = fmt;
        v.font = { size: 11, bold: true, color: { argb: INK } };
        if (extra !== undefined && extra !== null) {
            ws.getCell(r, 3).value = extra;
            if (extraFmt) ws.getCell(r, 3).numFmt = extraFmt;
            ws.getCell(r, 3).font = { size: 10, color: { argb: MUTED } };
        }
        for (let c = 1; c <= 3; c++) ws.getCell(r, c).border = { bottom: { style: "thin", color: { argb: "FFF1F2F4" } } };
    });
}

export async function downloadAdsManagerExcel({ storeName, rangeText, meta, google, tiktok, usdRate }) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = storeName;
    wb.created = new Date();

    if (meta) {
        const cur = meta.account?.currency || "USD";
        const MF = moneyFmt(cur);
        const rate = cur === "BDT" ? 1 : cur === "USD" ? Number(usdRate) || 0 : 0;
        const tkOf = (v) => (rate ? Number(v || 0) * rate : null);
        const t = meta.totals;

        const s = wb.addWorksheet("Meta summary", { properties: { tabColor: { argb: BRAND } } });
        header(s, `${storeName} · Meta Ads (Facebook & Instagram)`, `${meta.account?.name || ""} · ${rangeText} · ${cur}${rate && cur !== "BDT" ? ` · ৳${rate} per $1` : ""}`, 3);
        summary(s, 4, [
            ["Total ad spend", t.spend, MF, tkOf(t.spend), TK],
            ["Purchases", t.purchases, INT],
            ["Cost per purchase", t.costPerPurchase || null, MF, t.purchases ? tkOf(t.costPerPurchase) : null, TK],
            ["Purchase value", t.purchaseValue, MF, tkOf(t.purchaseValue), TK],
            ["ROAS (sales ÷ spend)", t.roas, '0.00"x"'],
            ["Messages started", t.messages, INT],
            ["Cost per message", t.costPerMessage || null, MF],
            ["Leads", t.leads, INT],
            ["Reach (people)", t.reach, INT],
            ["Impressions", t.impressions, INT],
            ["Frequency", t.frequency, DEC],
            ["Link clicks", t.linkClicks, INT],
            ["CTR (link) %", t.ctr, DEC],
            ["Cost per click", t.cpc, MF],
            ["CPM", t.cpm, MF],
            ["Landing page views", t.landingViews, INT],
            ["Add to cart", t.addToCart, INT],
            ["Checkouts", t.checkouts, INT],
        ]);

        const c = wb.addWorksheet("Meta campaigns");
        const cols = [
            { header: "Campaign", key: "name", width: 40 },
            { header: "Status", key: "status", width: 16 },
            { header: "Goal", key: "objective", width: 14 },
            { header: "Daily budget", key: "dailyBudget", width: 12, fmt: MF },
            { header: "Start", key: (r) => (r.startTime ? r.startTime.slice(0, 10) : ""), width: 12 },
            { header: "End", key: (r) => (r.stopTime ? r.stopTime.slice(0, 10) : ""), width: 12 },
            { header: `Spend (${cur})`, key: "spend", width: 13, fmt: MF },
            ...(rate && cur !== "BDT" ? [{ header: "Spend (৳)", key: (r) => tkOf(r.spend), width: 13, fmt: TK }] : []),
            { header: "Result type", key: (r) => r.result?.type, width: 13 },
            { header: "Results", key: (r) => r.result?.count || 0, width: 10, fmt: INT },
            { header: "Cost / result", key: (r) => r.result?.cost || null, width: 12, fmt: MF },
            { header: "Purchases", key: "purchases", width: 10, fmt: INT },
            { header: "Purchase value", key: "purchaseValue", width: 13, fmt: MF },
            { header: "ROAS", key: "roas", width: 8, fmt: DEC },
            { header: "Messages", key: "messages", width: 10, fmt: INT },
            { header: "Reach", key: "reach", width: 11, fmt: INT },
            { header: "Impressions", key: "impressions", width: 12, fmt: INT },
            { header: "Link clicks", key: "linkClicks", width: 11, fmt: INT },
            { header: "CTR %", key: "ctr", width: 8, fmt: DEC },
            { header: "CPC", key: "cpc", width: 9, fmt: MF },
        ];
        header(c, `${storeName} · Meta campaigns`, rangeText, cols.length);
        table(c, 4, cols, meta.campaigns || [], { spend: t.spend, purchases: t.purchases, purchaseValue: t.purchaseValue, messages: t.messages, impressions: t.impressions, linkClicks: t.linkClicks });

        const d = wb.addWorksheet("Meta daily");
        header(d, `${storeName} · Meta spend per day`, rangeText, 7);
        table(d, 4, [
            { header: "Date", key: "date", width: 12 },
            { header: `Spend (${cur})`, key: "spend", width: 13, fmt: MF },
            { header: "Purchases", key: "purchases", width: 11, fmt: INT },
            { header: "Purchase value", key: "purchaseValue", width: 14, fmt: MF },
            { header: "Messages", key: "messages", width: 10, fmt: INT },
            { header: "Link clicks", key: "linkClicks", width: 11, fmt: INT },
            { header: "Impressions", key: "impressions", width: 12, fmt: INT },
        ], meta.daily || [], { spend: t.spend, purchases: t.purchases, purchaseValue: t.purchaseValue, messages: t.messages, linkClicks: t.linkClicks, impressions: t.impressions });
    }

    if (google?.linked) {
        const cur = google.currency || "USD";
        const MF = moneyFmt(cur);
        const t = google.totals;
        const g = wb.addWorksheet("Google campaigns", { properties: { tabColor: { argb: "FF2563EB" } } });
        header(g, `${storeName} · Google Ads (via Google Analytics)`, `${rangeText} · ${cur}`, 11);
        table(g, 4, [
            { header: "Campaign", key: "name", width: 40 },
            { header: "Type", key: "type", width: 16 },
            { header: `Cost (${cur})`, key: "cost", width: 13, fmt: MF },
            { header: "Clicks", key: "clicks", width: 10, fmt: INT },
            { header: "Impressions", key: "impressions", width: 12, fmt: INT },
            { header: "CTR %", key: "ctr", width: 8, fmt: DEC },
            { header: "CPC", key: "cpc", width: 9, fmt: MF },
            { header: "Visits", key: "sessions", width: 10, fmt: INT },
            { header: "Purchases", key: "purchases", width: 10, fmt: INT },
            { header: "Sales value", key: "revenue", width: 13, fmt: MF },
            { header: "ROAS", key: "roas", width: 8, fmt: DEC },
        ], google.campaigns || [], { cost: t.cost, clicks: t.clicks, impressions: t.impressions, sessions: t.sessions, purchases: t.purchases, revenue: t.revenue });
    }

    if (tiktok?.campaigns) {
        const cur = tiktok.currency || "USD";
        const MF = moneyFmt(cur);
        const rows = tiktok.campaigns.map((c) => ({ ...c, status: c.status ? c.status[0].toUpperCase() + c.status.slice(1) : "" }));
        const sum = (k) => rows.reduce((a, c) => a + (Number(c[k]) || 0), 0);
        const ws = wb.addWorksheet("TikTok campaigns", { properties: { tabColor: { argb: "FF111827" } } });
        header(ws, `${storeName} · TikTok Ads`, `${rangeText} · ${cur}`, 9);
        table(ws, 4, [
            { header: "Campaign", key: "name", width: 40 },
            { header: "Status", key: "status", width: 10 },
            { header: `Daily budget (${cur})`, key: "dailyBudget", width: 14, fmt: MF },
            { header: `Spend (${cur})`, key: "spend", width: 13, fmt: MF },
            { header: "Results", key: "results", width: 10, fmt: INT },
            { header: "Result type", key: "resultType", width: 13 },
            { header: "Cost / result", key: "costPerResult", width: 12, fmt: MF },
            { header: "Clicks", key: "clicks", width: 10, fmt: INT },
            { header: "Impressions", key: "impressions", width: 12, fmt: INT },
        ], rows, { spend: sum("spend"), results: sum("results"), clicks: sum("clicks"), impressions: sum("impressions") });
    }

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${storeName.replace(/[^A-Za-z0-9]+/g, "_")}_Ads_Manager_${rangeText.replace(/[^A-Za-z0-9]+/g, "_")}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}
