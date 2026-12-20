// Branded Excel workbook for the Ads P&L: summary cards, grouped product sheet, daily and platform sheets.

const BRAND = "FFB88348"; // --secondary (gold)
const BRAND_DARK = "FF7A5428";
const ROSE = "FFD48B80"; // --primary
const CREAM = "FFFAF7F2"; // --primary-light
const INK = "FF1F2937";
const MUTED = "FF6B7280";
const LINE = "FFE5E7EB";
const GREEN = "FF047857";
const RED = "FFBE123C";

const GROUPS = {
    leads: { label: "LEADS", fill: "FFDBEAFE", font: "FF1E40AF" },
    ads: { label: "AD SPEND", fill: "FFFFEDD5", font: "FF9A3412" },
    cost: { label: "COST", fill: "FFEDE9FE", font: "FF5B21B6" },
    revenue: { label: "REVENUE", fill: "FFE0F2FE", font: "FF075985" },
    outcome: { label: "COURIER RESULT", fill: "FFFFE4E6", font: "FF9F1239" },
    profit: { label: "PROFIT", fill: "FFD1FAE5", font: "FF065F46" },
};
const PLATFORM_COLORS = { Facebook: "FF2563EB", Instagram: "FFDB2777", TikTok: "FF0F172A", Google: "FFF59E0B", YouTube: "FFDC2626", Other: "FF94A3B8" };

const TK = '"৳"#,##0;-"৳"#,##0;"৳"0';
const TK2 = '"৳"#,##0.00;-"৳"#,##0.00;"৳"0.00';
const USD = '"$"#,##0.00';
const PCT = "0.00%";
const INT = "#,##0";

const fill = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin = (argb = LINE) => ({ style: "thin", color: { argb } });
const boxBorder = (argb = LINE) => ({ top: thin(argb), left: thin(argb), bottom: thin(argb), right: thin(argb) });
const n = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
const signColor = (v) => (Number(v) < 0 ? RED : Number(v) > 0 ? GREEN : INK);
const fmtDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

function titleBlock(ws, lastCol, storeName, title, subtitle) {
    ws.mergeCells(1, 1, 1, lastCol);
    const t = ws.getCell(1, 1);
    t.value = `${storeName}  ·  ${title}`;
    t.font = { name: "Calibri", size: 18, bold: true, color: { argb: "FFFFFFFF" } };
    t.fill = fill(BRAND);
    t.alignment = { vertical: "middle", indent: 1 };
    ws.getRow(1).height = 38;

    ws.mergeCells(2, 1, 2, lastCol);
    const s = ws.getCell(2, 1);
    s.value = subtitle;
    s.font = { size: 10, color: { argb: BRAND_DARK }, italic: true };
    s.fill = fill(CREAM);
    s.alignment = { vertical: "middle", indent: 1 };
    ws.getRow(2).height = 20;

    // thin rose accent under the title
    ws.mergeCells(3, 1, 3, lastCol);
    ws.getCell(3, 1).fill = fill(ROSE);
    ws.getRow(3).height = 3;
}

function card(ws, row, c1, c2, label, value, numFmt, sub, valueColor = INK) {
    if (c2 > c1) for (let k = 0; k < 3; k++) ws.mergeCells(row + k, c1, row + k, c2);
    const l = ws.getCell(row, c1);
    l.value = label.toUpperCase();
    l.font = { size: 8.5, bold: true, color: { argb: MUTED } };
    const v = ws.getCell(row + 1, c1);
    v.value = value;
    if (numFmt) v.numFmt = numFmt;
    v.font = { size: 16, bold: true, color: { argb: valueColor } };
    const s = ws.getCell(row + 2, c1);
    s.value = sub || "";
    s.font = { size: 8.5, color: { argb: MUTED } };
    for (let r = row; r <= row + 2; r++) {
        for (let c = c1; c <= c2; c++) {
            const cell = ws.getCell(r, c);
            cell.fill = fill("FFFFFFFF");
            cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
            cell.border = {
                top: r === row ? { style: "medium", color: { argb: BRAND } } : undefined,
                bottom: r === row + 2 ? thin() : undefined,
                left: c === c1 ? thin() : undefined,
                right: c === c2 ? thin() : undefined,
            };
        }
    }
}

const PRODUCT_COLS = [
    { key: "name", header: "Product", width: 46 },
    { key: "leads", header: "Fresh Leads", width: 11, fmt: INT, group: "leads" },
    { key: "confirmed", header: "Confirmed", width: 11, fmt: INT, group: "leads" },
    { key: "confirmRate", header: "Confirm %", width: 11, fmt: PCT, pct: true, group: "leads" },
    { key: "perLeadUsd", header: "Per Lead", width: 11, fmt: USD, group: "ads" },
    { key: "perConfirmUsd", header: "Per Confirm", width: 12, fmt: USD, group: "ads" },
    { key: "usd", header: "Ad Cost (USD)", width: 13, fmt: USD, group: "ads" },
    { key: "adBdt", header: "Ad Cost (৳)", width: 14, fmt: TK, group: "ads" },
    { key: "productCost", header: "Product Cost", width: 14, fmt: TK, group: "cost" },
    { key: "totalCost", header: "Total Cost", width: 14, fmt: TK, group: "cost" },
    { key: "sales", header: "Sales", width: 14, fmt: TK, group: "revenue" },
    { key: "deliveryProfit", header: "Delivery Profit", width: 14, fmt: TK, group: "revenue" },
    { key: "delivered", header: "Delivered", width: 11, fmt: INT, group: "outcome" },
    { key: "returned", header: "Returned", width: 11, fmt: INT, group: "outcome" },
    { key: "open", header: "Not Finished", width: 11, fmt: INT, group: "outcome" },
    { key: "returnRate", header: "Return % (these orders)", width: 13, fmt: PCT, pct: true, group: "outcome" },
    { key: "returnRatioUsed", header: "Return % (product, 90 days)", width: 14, fmt: PCT, pct: true, group: "outcome" },
    { key: "returnLoss", header: "Return Courier", width: 14, fmt: TK, group: "outcome" },
    { key: "profit", header: "If All Delivered", width: 14, fmt: TK, group: "profit", signed: true },
    { key: "realizedProfit", header: "Realized So Far", width: 14, fmt: TK, group: "profit", signed: true },
    { key: "expectedProfit", header: "Expected Profit", width: 14, fmt: TK, group: "profit", signed: true },
    { key: "perOrderProfitAfterCancel", header: "Expected / Order", width: 13, fmt: TK2, group: "profit", signed: true },
];

function groupedHeader(ws, row, cols) {
    // group band
    let c = 1;
    while (c <= cols.length) {
        const g = cols[c - 1].group;
        let end = c;
        while (end < cols.length && cols[end].group === g) end++;
        if (g) {
            if (end > c) ws.mergeCells(row, c, row, end);
            const cell = ws.getCell(row, c);
            cell.value = GROUPS[g].label;
            cell.font = { size: 9, bold: true, color: { argb: GROUPS[g].font } };
            cell.fill = fill(GROUPS[g].fill);
            cell.alignment = { horizontal: "center", vertical: "middle" };
            for (let k = c; k <= end; k++) ws.getCell(row, k).border = { top: thin(), left: k === c ? thin() : undefined, right: k === end ? thin() : undefined };
        }
        c = end + 1;
    }
    ws.getRow(row).height = 18;
    // column header
    cols.forEach((col, i) => {
        const cell = ws.getCell(row + 1, i + 1);
        cell.value = col.header;
        cell.font = { size: 10, bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = fill(i === 0 ? BRAND_DARK : BRAND);
        cell.alignment = { horizontal: i === 0 ? "left" : "center", vertical: "middle", wrapText: true, indent: i === 0 ? 1 : 0 };
        cell.border = boxBorder("FFFFFFFF");
    });
    if (!cols[0].group) {
        ws.mergeCells(row, 1, row + 1, 1);
        ws.getCell(row, 1).alignment = { vertical: "middle", indent: 1 };
    }
    ws.getRow(row + 1).height = 30;
}

function dataRow(ws, rowNo, cols, rec, { zebra, total }) {
    const row = ws.getRow(rowNo);
    cols.forEach((col, i) => {
        const cell = row.getCell(i + 1);
        let v = col.key === "name" ? rec.name : n(rec[col.key]);
        if (col.pct && v !== null) v = col.key === "confirmRate" && !rec.leads ? null : v / 100; // no leads → no rate
        const idle = !total && !rec.leads && !n(rec.usd);
        cell.value = v;
        if (col.fmt) cell.numFmt = col.fmt;
        cell.font = {
            size: 10,
            bold: total || col.key === "expectedProfit",
            color: { argb: idle ? "FFB0B5BD" : col.signed && v !== null ? signColor(v) : INK },
        };
        cell.alignment = { vertical: "middle", horizontal: i === 0 ? "left" : "right", indent: i === 0 ? 1 : 0, wrapText: i === 0 };
        if (v === null && i > 0) cell.value = "—";
        cell.border = total
            ? { top: { style: "double", color: { argb: BRAND } }, bottom: { style: "medium", color: { argb: BRAND } } }
            : { bottom: thin("FFF1F2F4") };
        if (total) cell.fill = fill(CREAM);
        else if (zebra) cell.fill = fill("FFFCFBF8");
        // confirm % badge
        if (col.key === "confirmRate" && v !== null && !total && !idle) {
            const r = v * 100;
            const [bg, fg] = r >= 70 ? ["FFD1FAE5", "FF065F46"] : r >= 40 ? ["FFFEF3C7", "FF92400E"] : ["FFFFE4E6", "FF9F1239"];
            cell.fill = fill(bg);
            cell.font = { size: 10, bold: true, color: { argb: fg } };
            cell.alignment = { horizontal: "center", vertical: "middle" };
        }
    });
    row.height = total ? 24 : String(rec.name || "").length > 50 ? 32 : 20;
}

function noteBlock(ws, startRow, lastCol, lines) {
    ws.mergeCells(startRow, 1, startRow, lastCol);
    const h = ws.getCell(startRow, 1);
    h.value = "HOW THE NUMBERS ARE WORKED OUT";
    h.font = { size: 9, bold: true, color: { argb: BRAND_DARK } };
    lines.forEach((text, i) => {
        const r = startRow + 1 + i;
        ws.mergeCells(r, 1, r, lastCol);
        const c = ws.getCell(r, 1);
        c.value = text;
        c.font = { size: 9, color: { argb: MUTED } };
        c.alignment = { wrapText: true, vertical: "top" };
        ws.getRow(r).height = 16;
    });
}

export async function downloadAdsPnlExcel({ storeName = "Glow Korean Beauty", pnl, rangeText = "" }) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = `${storeName} Admin`;
    wb.created = new Date();
    const t = pnl.totals || {};
    const products = (pnl.products || []).map((p) => ({ ...p, returnRatioUsed: p.returnRatio?.used ?? null }));
    const generated = new Date().toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
    const period = rangeText || `${fmtDate(pnl.range.start)} – ${fmtDate(pnl.range.end)}`;
    const sub = `Period: ${period}   ·   Store return ratio (last 90 days): ${pnl.storeReturnRatio ?? 0}%   ·   Generated: ${generated}`;

    // ---------------------------------------------------------------- 1. summary + products
    const cols = PRODUCT_COLS;
    const last = cols.length;
    const ws = wb.addWorksheet("Ads P&L", {
        views: [{ state: "frozen", ySplit: 10, xSplit: 1, showGridLines: false }],
        pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
        headerFooter: { oddFooter: `&L${storeName.replace(/&/g, "&&")} · Ads P&&L&RPage &P of &N` },
    });
    cols.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));
    titleBlock(ws, last, storeName, "Ads Profit & Loss", sub);

    // KPI cards (rows 5-7)
    ws.getRow(4).height = 10;
    const cards = [
        [1, 1, "Ad spend", n(t.usd), USD, `৳${Math.round(t.adBdt || 0).toLocaleString("en-US")} · ${pnl.entries} entr${pnl.entries === 1 ? "y" : "ies"}`],
        [2, 4, "Leads → Confirmed", `${t.leads || 0} → ${t.confirmed || 0}`, null, `${t.confirmRate || 0}% confirm rate`],
        [5, 8, "Cost per confirmed order", n(t.perConfirmUsd), USD, `Per lead ${t.perLeadUsd != null ? `$${Number(t.perLeadUsd).toFixed(2)}` : "—"}`],
        [9, 11, "Sales (confirmed)", n(t.sales), TK, t.roas != null ? `${Number(t.roas).toFixed(2)}x return on ad spend` : ""],
        [12, 15, "Delivered / Returned", `${t.delivered || 0} / ${t.returned || 0}`, null, `Return ${t.returnRate != null ? `${t.returnRate}%` : "—"} · ${t.open || 0} not finished yet`],
        [16, 18, "Realized so far", n(t.realizedProfit), TK, "Delivered − returned − lost − ad cost", signColor(t.realizedProfit)],
        [19, 22, "Expected profit", n(t.expectedProfit), TK, `Open orders at each product's return ratio${t.returnRateUsed != null ? ` (avg ${t.returnRateUsed}%)` : ""}`, signColor(t.expectedProfit)],
    ];
    cards.forEach(([c1, c2, label, value, fmt, subText, color]) => card(ws, 5, c1, c2, label, value, fmt, subText, color));
    ws.getRow(5).height = 16;
    ws.getRow(6).height = 26;
    ws.getRow(7).height = 16;
    ws.getRow(8).height = 12;

    groupedHeader(ws, 9, cols); // rows 9-10
    let r = 11;
    products.forEach((p, i) => dataRow(ws, r++, cols, p, { zebra: i % 2 === 1 }));
    dataRow(ws, r, cols, { ...t, name: `TOTAL  (${products.length} product${products.length === 1 ? "" : "s"})` }, { total: true });
    ws.autoFilter = { from: { row: 10, column: 1 }, to: { row: 10 + products.length, column: last } };

    noteBlock(ws, r + 2, last, [
        "Fresh leads: orders placed for the product in the period (every status except Trash).  Confirmed: those orders that the team confirmed or that went further.",
        "Ad cost: dollars × the dollar rate of each entry; weekly and monthly entries are spread evenly over their days.  Per lead / per confirm are in US dollars.",
        "Product cost: units × landed cost price from Inventory (purchase price incl. carriage).  Sales: product price of confirmed orders after discount.",
        "Delivery profit: delivery charge the customer pays − what the courier billed (parcels the courier has reported).",
        "Ad cost: daily spend of the Meta / Google campaigns linked to the product (a campaign on several products is split equally), plus manual entries for other platforms.",
        "If all delivered = sales + delivery profit − ad cost − product cost.",
        "Realized so far: delivered orders (sale kept + delivery charge − courier charge − product cost), returned orders (− courier charge + paid-return fee), lost parcels (− product cost − courier charge), minus all ad cost.",
        "Expected profit = realized + each order not finished yet × (1 − product's return ratio) × its margin − return ratio × courier charge. Return ratio = returned ÷ finished parcels of the product (all orders, ads and website) in the last 90 days; under 5 parcels uses the store's ratio.",
        "A courier charge not billed yet uses the store's average known courier charge.",
    ]);

    // ---------------------------------------------------------------- 2. daily
    const dcols = [
        { key: "name", header: "Date", width: 16 },
        { key: "usd", header: "Ad Cost (USD)", width: 13, fmt: USD, group: "ads" },
        { key: "adBdt", header: "Ad Cost (৳)", width: 14, fmt: TK, group: "ads" },
        { key: "leads", header: "Fresh Leads", width: 12, fmt: INT, group: "leads" },
        { key: "confirmed", header: "Confirmed", width: 12, fmt: INT, group: "leads" },
        { key: "confirmRate", header: "Confirm %", width: 11, fmt: PCT, pct: true, group: "leads" },
        { key: "sales", header: "Sales", width: 14, fmt: TK, group: "revenue" },
        { key: "productCost", header: "Product Cost", width: 14, fmt: TK, group: "cost" },
        { key: "delivered", header: "Delivered", width: 11, fmt: INT, group: "outcome" },
        { key: "returned", header: "Returned", width: 11, fmt: INT, group: "outcome" },
        { key: "realizedProfit", header: "Realized", width: 14, fmt: TK, group: "profit", signed: true },
        { key: "expectedProfit", header: "Expected Profit", width: 14, fmt: TK, group: "profit", signed: true },
    ];
    const ds = wb.addWorksheet("Daily", {
        views: [{ state: "frozen", ySplit: 5, showGridLines: false }],
        pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
    });
    dcols.forEach((c, i) => (ds.getColumn(i + 1).width = c.width));
    titleBlock(ds, dcols.length, storeName, "Day by day", sub);
    groupedHeader(ds, 4, dcols.map((c) => ({ ...c, group: c.group || undefined })));
    let dr = 6;
    (pnl.series || []).forEach((d, i) => dataRow(ds, dr++, dcols, { ...d, name: fmtDate(d.date) }, { zebra: i % 2 === 1 }));
    dataRow(ds, dr, dcols, { ...t, name: "TOTAL" }, { total: true });

    // ---------------------------------------------------------------- 3. platforms
    const ps = wb.addWorksheet("Platforms", { views: [{ showGridLines: false }] });
    [4, 24, 18, 12, 26, 26].forEach((w, i) => (ps.getColumn(i + 1).width = w));
    titleBlock(ps, 6, storeName, "Spend by platform", sub);
    ["", "Platform", "Ad Cost (৳)", "Share"].forEach((h, i) => {
        const c = ps.getCell(5, i + 1);
        c.value = h;
        c.font = { size: 10, bold: true, color: { argb: "FFFFFFFF" } };
        c.fill = fill(BRAND);
        c.alignment = { horizontal: i >= 2 ? "right" : "left", vertical: "middle", indent: 1 };
    });
    ps.getRow(5).height = 24;
    let pr = 6;
    (pnl.platforms || []).forEach((p) => {
        ps.getCell(pr, 1).fill = fill(PLATFORM_COLORS[p.name] || PLATFORM_COLORS.Other);
        ps.getCell(pr, 2).value = p.name;
        ps.getCell(pr, 3).value = n(p.bdt);
        ps.getCell(pr, 3).numFmt = TK;
        ps.getCell(pr, 4).value = t.adBdt ? p.bdt / t.adBdt : 0;
        ps.getCell(pr, 4).numFmt = "0.0%";
        for (let c = 2; c <= 4; c++) {
            ps.getCell(pr, c).font = { size: 10, color: { argb: INK } };
            ps.getCell(pr, c).border = { bottom: thin("FFF1F2F4") };
            ps.getCell(pr, c).alignment = { vertical: "middle", horizontal: c >= 3 ? "right" : "left", indent: 1 };
        }
        ps.getRow(pr).height = 20;
        pr++;
    });
    ["", "TOTAL", n(t.adBdt), 1].forEach((v, i) => {
        const c = ps.getCell(pr, i + 1);
        c.value = v;
        if (i === 2) c.numFmt = TK;
        if (i === 3) c.numFmt = "0.0%";
        c.font = { size: 10, bold: true, color: { argb: INK } };
        c.fill = fill(CREAM);
        c.border = { top: { style: "double", color: { argb: BRAND } } };
        c.alignment = { horizontal: i >= 2 ? "right" : "left", indent: 1 };
    });

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${storeName.replace(/[^A-Za-z0-9]+/g, "_")}_Ads_PnL_${pnl.range.start}_to_${pnl.range.end}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}
