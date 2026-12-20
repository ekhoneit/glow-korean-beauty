import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { buildPnlStatement, dayDisplay } from "./pnlStatement";

// the PDF font has no −, ·, →, curly quotes or ৳: write their plain versions (otherwise the text breaks apart)
const pdfText = (t) => String(t ?? "")
  .replace(/[\u2212\u2013\u2014]/g, "-")
  .replace(/\u2022/g, "·")
  .replace(/\u2192/g, "->")
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/[\u201c\u201d]/g, '"')
  .replace(/\u09f3/g, "Tk. ")
  .replace(/\u2026/g, "...")
  .replace(/[^\x00-\xff\n]/g, "");

/**
 * Format a number as currency string for PDF (using "Tk. " for standard font compatibility)
 */
function formatCurrency(amount) {
  const num = parseFloat(amount || 0);
  const isNeg = num < 0;
  const absVal = Math.abs(num).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return isNeg ? `(Tk. ${absVal})` : `Tk. ${absVal}`;
}

export function generatePnLPDF({
  pnlData = {},
  filter = {},
  companyInfo = {
    name: "Glow Korean Beauty",
    address: "Jigatola, Dhaka, Bangladesh",
    phone: "+880 1700000000",
    email: "support@glowkoreanbeautybd.com",
  },
}) {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pw = doc.internal.pageSize.getWidth(); // 210mm
  const ph = doc.internal.pageSize.getHeight(); // 297mm
  const mx = 14;
  const cw = pw - mx * 2; // 182mm

  const isYearly =
    filter?.period === "this_year" || filter?.period === "last_year";
  const title = isYearly
    ? "YEARLY PROFIT AND LOSS STATEMENT"
    : "PROFIT AND LOSS STATEMENT";

  // 1. Title Banner
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(24, 24, 27); // slate-900
  doc.text(title, pw / 2, 18, { align: "center" });

  // Divider under Title
  doc.setDrawColor(220, 220, 225);
  doc.setLineWidth(0.4);
  doc.line(mx, 22, pw - mx, 22);

  // 2. Company Info & Metadata Section
  const blockTop = 27;

  // Left: Company & Address
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(40, 40, 40);
  doc.text("COMPANY NAME:", mx, blockTop);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(70, 70, 70);
  doc.text(companyInfo.name || "Glow Korean Beauty", mx, blockTop + 5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(40, 40, 40);
  doc.text("ADDRESS:", mx, blockTop + 11);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(70, 70, 70);
  const addrLines = doc.splitTextToSize(
    companyInfo.address || "Dhaka, Bangladesh",
    55,
  );
  doc.text(addrLines, mx, blockTop + 16);

  // Middle: Contacts
  const midX = 76;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(40, 40, 40);
  doc.text("CONTACTS:", midX, blockTop);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(70, 70, 70);
  // the contacts column ends where the date box starts: a long email wraps instead of running into it
  let cy = blockTop + 5;
  if (companyInfo.phone) {
    doc.text(`Phone: ${companyInfo.phone}`, midX, cy);
    cy += 5;
  }
  if (companyInfo.email) {
    doc.text("Email:", midX, cy);
    doc.text(doc.splitTextToSize(String(companyInfo.email), 136 - midX - 4), midX, cy + 4);
  }

  // Right: Date Table Box
  const boxX = 136;
  const boxW = 60;
  const boxY = blockTop - 1;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(80, 80, 80);
  doc.text(title, boxX + boxW, boxY - 1.5, { align: "right" });

  // Table rows for metadata
  
  // Bangladesh calendar days, never the browser's own time zone
  const todayBd = dayDisplay(new Date(Date.now() + 6 * 3600 * 1000).toISOString());
  const startStr = dayDisplay(pnlData?.period?.startDay) || "Beginning";
  const endStr = dayDisplay(pnlData?.period?.endDay) || todayBd;

  const metaRows = [
    ["DATE PREPARED", todayBd],
    [isYearly ? "START YEAR" : "START DATE", startStr],
    [isYearly ? "END YEAR" : "END DATE", endStr],
  ];

  autoTable(doc, {
    body: metaRows,
    startY: boxY,
    margin: { left: boxX },
    tableWidth: boxW,
    theme: "plain",
    styles: {
      fontSize: 7.5,
      cellPadding: 1.5,
      lineColor: [220, 220, 225],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { fontStyle: "bold", textColor: [60, 60, 60], cellWidth: 32 },
      1: {
        halign: "center",
        fontStyle: "bold",
        textColor: [20, 20, 20],
        fillColor: [245, 245, 245],
        cellWidth: 28,
      },
    },
  });

  const afterHeaderY = 48;
  doc.setDrawColor(220, 220, 225);
  doc.setLineWidth(0.4);
  doc.line(mx, afterHeaderY, pw - mx, afterHeaderY);

  // 3. Body: the same lines as the page (lib/pnlStatement.js)
  const st = buildPnlStatement(pnlData || {});
  const totalRev = st.totalRevenue;
  const calcPercent = (val) => (totalRev ? `${((Math.abs(parseFloat(val || 0)) / totalRev) * 100).toFixed(1)}%` : "");
  const HEAD = { fontStyle: "bold", fillColor: [240, 240, 242], textColor: [20, 20, 20] };
  const label = (r) => pdfText(r.note ? `${r.label}${r.auto ? "  [AUTO]" : ""}\n${r.note}` : `${r.label}${r.auto ? "  [AUTO]" : ""}`);
  const rowStyle = (r) =>
    r.kind === "grand" ? { fontStyle: "bold", textColor: [180, 83, 9], fillColor: [255, 251, 235] }
      : r.kind === "total" ? { fontStyle: "bold", textColor: [15, 23, 42], fillColor: [248, 248, 250] }
        : r.kind === "subtotal" ? { fontStyle: "bold", textColor: [15, 23, 42] }
          : r.empty ? { fontStyle: "italic", textColor: [150, 150, 150] } : {};
  const space = () => tableBody.push([{ content: "", colSpan: 3, styles: { cellPadding: 1, minCellHeight: 2 } }]);

  const tableBody = [];
  st.sections.forEach((sec) => {
    tableBody.push([{ content: pdfText(sec.title.toUpperCase()), colSpan: 2, styles: HEAD }, { content: "% REV", styles: { ...HEAD, textColor: [80, 80, 80], halign: "right" } }]);
    sec.rows.forEach((r) => {
      const style = rowStyle(r);
      tableBody.push([
        { content: label(r), styles: style },
        { content: r.empty ? "-" : formatCurrency(r.amount), styles: style },
        { content: r.empty ? "" : calcPercent(r.amount), styles: style },
      ]);
    });
    space();
  });

  const netProfitAmt = st.net.amount;
  const isProfitable = netProfitAmt >= 0;
  const netStyle = { fontStyle: "bold", fontSize: 9.5, fillColor: isProfitable ? [240, 253, 244] : [254, 242, 242], textColor: isProfitable ? [22, 101, 52] : [153, 27, 27] };
  tableBody.push([
    { content: pdfText(`${st.net.label.toUpperCase()}\n${st.net.note}`), styles: netStyle },
    { content: formatCurrency(netProfitAmt), styles: netStyle },
    { content: calcPercent(netProfitAmt), styles: netStyle },
  ]);
  space();

  const ownPage = (x) => x.title.startsWith("Orders") || x.title.startsWith("Money with couriers");
  st.info.filter((x) => !ownPage(x)).forEach((sec) => {
    tableBody.push([{ content: pdfText(sec.title.toUpperCase()), colSpan: 3, styles: { ...HEAD, fillColor: [248, 248, 250], textColor: [90, 90, 90] } }]);
    sec.rows.forEach((r) => {
      const style = rowStyle(r);
      tableBody.push([
        { content: label(r), styles: style },
        { content: r.value !== undefined ? pdfText(String(r.value)) : formatCurrency(r.amount), styles: r.negative ? { ...style, textColor: [190, 18, 60] } : style },
        { content: "", styles: style },
      ]);
    });
    tableBody.push([{ content: "", colSpan: 3, styles: { cellPadding: 1, minCellHeight: 2 } }]);
  });

  autoTable(doc, {
    body: tableBody,
    startY: afterHeaderY + 4,
    margin: { left: mx, right: mx },
    theme: "plain",
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      cellPadding: { top: 2.2, bottom: 2.2, left: 3, right: 3 },
      textColor: [51, 65, 85],
      lineColor: [235, 235, 240],
      lineWidth: 0.1,
    },
    columnStyles: {
      0: { cellWidth: cw - 65, halign: "left" },
      1: { cellWidth: 42, halign: "right" },
      2: { cellWidth: 23, halign: "right" },
    },
    didDrawPage: (data) => {
      // Footer
      const str = `Page ${doc.internal.getNumberOfPages()}`;
      doc.setFontSize(7.5);
      doc.setTextColor(140, 140, 140);
      doc.setFont("helvetica", "normal");
      doc.text(
        `Generated by Glow Korean Beauty Accounting System  |  Confidential Financial Record`,
        mx,
        ph - 8,
      );
      doc.text(str, pw - mx, ph - 8, { align: "right" });
    },
  });

  // orders / returns / money to come: always on a page of its own after the statement
  const infoBody = [];
  st.info.filter(ownPage).forEach((sec) => {
    infoBody.push([{ content: pdfText(sec.title.toUpperCase()), colSpan: 3, styles: { ...HEAD, fillColor: [248, 248, 250], textColor: [90, 90, 90] } }]);
    sec.rows.forEach((r) => {
      const style = rowStyle(r);
      infoBody.push([
        { content: label(r), styles: style },
        { content: r.value !== undefined ? pdfText(String(r.value)) : formatCurrency(r.amount), styles: r.negative ? { ...style, textColor: [190, 18, 60] } : style },
        { content: "", styles: style },
      ]);
    });
    infoBody.push([{ content: "", colSpan: 3, styles: { cellPadding: 1, minCellHeight: 2 } }]);
  });

  if (infoBody.length) {
    doc.addPage();
    autoTable(doc, {
      body: infoBody,
      startY: 16,
      margin: { left: mx, right: mx },
      theme: "plain",
      styles: { font: "helvetica", fontSize: 8.5, cellPadding: { top: 2.2, bottom: 2.2, left: 3, right: 3 }, textColor: [51, 65, 85], lineColor: [235, 235, 240], lineWidth: 0.1 },
      columnStyles: { 0: { cellWidth: cw - 65, halign: "left" }, 1: { cellWidth: 42, halign: "right" }, 2: { cellWidth: 23, halign: "right" } },
      didDrawPage: () => {
        doc.setFontSize(7.5);
        doc.setTextColor(140, 140, 140);
        doc.setFont("helvetica", "normal");
        doc.text(`Generated by ${companyInfo.name || "Glow Korean Beauty"} Accounting System  |  Confidential Financial Record`, mx, ph - 8);
        doc.text(`Page ${doc.internal.getNumberOfPages()}`, pw - mx, ph - 8, { align: "right" });
      },
    });
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  doc.save(`Profit-and-Loss-Statement-${dateStamp}.pdf`);
}
