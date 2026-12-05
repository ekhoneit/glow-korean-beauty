import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

const variantStatus = (qty, stockStatus) => {
  const s = String(stockStatus || "").toUpperCase();
  if (s === "OUT_OF_STOCK") return "Out of Stock (Manual)";
  if (s === "PRE_ORDER") return "Pre-Order";
  if (qty <= 0) return "Out of Stock";
  if (qty <= 10) return "Low Stock";
  return "In Stock";
};

const variantLabel = (attributes) =>
  Object.entries(attributes || {})
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");

/**
 * One row per simple product and one row per variant.
 * getStatus(product) returns the status text the Manage Stock page shows.
 */
export function buildInventoryRows(products, getStatus) {
  const rows = [];
  for (const p of products) {
    const base = {
      product: p.productName || "",
      mainCategory: p.subCategory?.category?.mainCategory?.name || "",
      category: p.subCategory?.category?.name || "",
      subCategory: p.subCategory?.name || "",
      brand: p.brand?.name || "",
    };
    if (p.productType === "variant" && p.productVariants?.length) {
      for (const v of p.productVariants) {
        const qty = num(v.quantity);
        const price = num(v.price);
        const cost = num(v.costPrice);
        rows.push({
          ...base,
          variant: variantLabel(v.attributes),
          sku: v.sku || "",
          stock: qty,
          status: variantStatus(qty, p.stockStatus),
          price,
          cost,
          costValue: qty * cost,
          saleValue: qty * price,
        });
      }
    } else {
      const qty = num(p.quantity);
      const price = num(p.price);
      const cost = num(p.costPrice);
      rows.push({
        ...base,
        variant: "",
        sku: p.sku || "",
        stock: qty,
        status: getStatus ? getStatus(p) : variantStatus(qty, p.stockStatus),
        price,
        cost,
        costValue: qty * cost,
        saleValue: qty * price,
      });
    }
  }
  return rows;
}

export function inventoryTotals(rows) {
  return rows.reduce(
    (t, r) => ({
      stock: t.stock + r.stock,
      costValue: t.costValue + r.costValue,
      saleValue: t.saleValue + r.saleValue,
      outOfStock: t.outOfStock + (r.status.startsWith("Out of Stock") ? 1 : 0),
      lowStock: t.lowStock + (r.status === "Low Stock" ? 1 : 0),
    }),
    { stock: 0, costValue: 0, saleValue: 0, outOfStock: 0, lowStock: 0 }
  );
}

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export function exportInventoryExcel(rows, { filterLabel = "" } = {}) {
  const t = inventoryTotals(rows);
  const data = rows.map((r, i) => ({
    "#": i + 1,
    Product: r.product,
    Variant: r.variant,
    SKU: r.sku,
    "Main Category": r.mainCategory,
    Category: r.category,
    "Sub Category": r.subCategory,
    Brand: r.brand,
    Stock: r.stock,
    Status: r.status,
    "Sale Price": r.price,
    "Cost Price": r.cost,
    "Stock Value (Cost)": r.costValue,
    "Stock Value (Sale)": r.saleValue,
  }));
  data.push({});
  data.push({
    Product: "TOTAL",
    Stock: t.stock,
    "Stock Value (Cost)": t.costValue,
    "Stock Value (Sale)": t.saleValue,
  });

  const ws = XLSX.utils.json_to_sheet(data);
  ws["!cols"] = [
    { wch: 5 }, { wch: 40 }, { wch: 24 }, { wch: 20 }, { wch: 18 }, { wch: 18 },
    { wch: 18 }, { wch: 16 }, { wch: 8 }, { wch: 20 }, { wch: 11 }, { wch: 11 },
    { wch: 17 }, { wch: 17 },
  ];

  const info = XLSX.utils.aoa_to_sheet([
    ["Inventory Report"],
    ["Generated", new Date().toLocaleString("en-GB")],
    ["Filter", filterLabel || "All products"],
    [],
    ["Stock lines", rows.length],
    ["Total units", t.stock],
    ["Out of stock lines", t.outOfStock],
    ["Low stock lines", t.lowStock],
    ["Stock value (cost)", t.costValue],
    ["Stock value (sale)", t.saleValue],
  ]);
  info["!cols"] = [{ wch: 22 }, { wch: 30 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Inventory");
  XLSX.utils.book_append_sheet(wb, info, "Summary");
  XLSX.writeFile(wb, `inventory-${stamp()}.xlsx`);
}

const tk = (n) =>
  `Tk. ${num(n).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

// jsPDF's built-in fonts only cover Latin text
const pdfText = (s) => String(s ?? "").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim();

export function exportInventoryPDF(rows, { filterLabel = "", storeName = "Glow Korean Beauty" } = {}) {
  const t = inventoryTotals(rows);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pw = doc.internal.pageSize.getWidth();
  const mx = 10;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(24, 24, 27);
  doc.text("INVENTORY REPORT", mx, 15);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(90, 90, 90);
  doc.text(storeName, mx, 21);
  doc.text(`Generated: ${new Date().toLocaleString("en-GB")}`, pw - mx, 15, { align: "right" });
  doc.text(`Filter: ${pdfText(filterLabel) || "All products"}`, pw - mx, 21, { align: "right" });

  autoTable(doc, {
    startY: 26,
    margin: { left: mx, right: mx },
    theme: "grid",
    styles: { fontSize: 8, cellPadding: 1.8, textColor: [40, 40, 40] },
    headStyles: { fillColor: [39, 39, 42], textColor: 255, fontStyle: "bold" },
    body: [
      ["Stock lines", "Total units", "Out of stock", "Low stock", "Value (cost)", "Value (sale)"],
      [rows.length, t.stock, t.outOfStock, t.lowStock, tk(t.costValue), tk(t.saleValue)],
    ],
    didParseCell: (d) => {
      if (d.row.index === 0) {
        d.cell.styles.fillColor = [244, 244, 245];
        d.cell.styles.fontStyle = "bold";
      }
    },
  });

  autoTable(doc, {
    startY: doc.lastAutoTable.finalY + 5,
    margin: { left: mx, right: mx },
    theme: "striped",
    styles: { fontSize: 7.5, cellPadding: 1.6, textColor: [40, 40, 40], overflow: "linebreak" },
    headStyles: { fillColor: [39, 39, 42], textColor: 255, fontStyle: "bold" },
    head: [["#", "Product", "Variant", "SKU", "Category", "Brand", "Stock", "Status", "Price", "Cost", "Value (cost)", "Value (sale)"]],
    body: rows.map((r, i) => [
      i + 1,
      pdfText(r.product),
      pdfText(r.variant),
      pdfText(r.sku),
      pdfText(r.subCategory || r.category),
      pdfText(r.brand),
      r.stock,
      r.status,
      tk(r.price),
      tk(r.cost),
      tk(r.costValue),
      tk(r.saleValue),
    ]),
    foot: [["", "TOTAL", "", "", "", "", t.stock, "", "", "", tk(t.costValue), tk(t.saleValue)]],
    footStyles: { fillColor: [244, 244, 245], textColor: [24, 24, 27], fontStyle: "bold" },
    showFoot: "lastPage",
    columnStyles: {
      0: { cellWidth: 8 },
      1: { cellWidth: 60 },
      2: { cellWidth: 30 },
      6: { halign: "right" },
      8: { halign: "right" },
      9: { halign: "right" },
      10: { halign: "right" },
      11: { halign: "right" },
    },
    didParseCell: (d) => {
      if (d.section === "body" && d.column.index === 7) {
        const s = String(d.cell.raw);
        if (s.startsWith("Out of Stock")) d.cell.styles.textColor = [185, 28, 28];
        else if (s === "Low Stock") d.cell.styles.textColor = [161, 98, 7];
      }
    },
    didDrawPage: () => {
      const ph = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 120);
      doc.text(`Page ${doc.internal.getNumberOfPages()}`, pw - mx, ph - 6, { align: "right" });
    },
  });

  doc.save(`inventory-${stamp()}.pdf`);
}
