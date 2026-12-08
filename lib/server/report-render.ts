import "server-only";
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatDuration } from "@/lib/shared/attendance";
import type { Cell, Column, ReportDoc } from "./reports";

const EMPTY_TEXT = "No records match the selected filters.";
const isNumeric = (column: Column) => column.kind === "number" || column.kind === "duration" || column.kind === "percent";

/* ---------- Excel ---------- */

function sheetName(title: string, index: number, used: Set<string>) {
  let name = title.replace(/[\\/*?:[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 28) || `Sheet ${index + 1}`;
  if (used.has(name.toLowerCase())) name = `${name.slice(0, 24)} ${index + 1}`;
  used.add(name.toLowerCase());
  return name;
}

/** Excel stores durations as decimal hours and percentages as numbers so they can be summed and sorted. */
function excelValue(cell: Cell, column: Column) {
  if (cell == null) return null;
  if (column.kind === "duration" && typeof cell === "number") return Math.round((cell / 60) * 100) / 100;
  return cell;
}

export async function renderXlsx(doc: ReportDoc): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Leave Management System";
  workbook.created = new Date();
  const used = new Set<string>();
  doc.sections.forEach((section, index) => {
    const sheet = workbook.addWorksheet(sheetName(section.title, index, used));
    sheet.columns = section.columns.map((column) => ({ width: column.width + 2 }));
    sheet.addRow([doc.title]).font = { bold: true, size: 14 };
    sheet.addRow([doc.period]).font = { size: 11, color: { argb: "FF475569" } };
    if (index === 0) {
      for (const [label, value] of doc.meta) { const row = sheet.addRow([label, value]); row.getCell(1).font = { color: { argb: "FF64748B" } }; }
      if (doc.summary.length) {
        sheet.addRow([]);
        sheet.addRow(["Summary"]).font = { bold: true };
        for (const [label, value] of doc.summary) { const row = sheet.addRow([label, value]); row.getCell(2).font = { bold: true }; row.getCell(2).alignment = { horizontal: "left" }; }
      }
    }
    sheet.addRow([]);
    sheet.addRow([section.title]).font = { bold: true, size: 12 };
    const header = sheet.addRow(section.columns.map((column) => column.header));
    header.height = 20;
    header.eachCell((cell, columnNumber) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A7D67" } };
      cell.alignment = { vertical: "middle", horizontal: isNumeric(section.columns[columnNumber - 1]) ? "right" : "left" };
    });
    // Keep the column headings visible while scrolling, unless a long summary block sits above them.
    if (header.number <= 8) sheet.views = [{ state: "frozen", ySplit: header.number }];
    if (section.rows.length === 0) sheet.addRow([EMPTY_TEXT]).font = { italic: true, color: { argb: "FF64748B" } };
    for (const values of section.rows) {
      const row = sheet.addRow(values.map((cell, columnIndex) => excelValue(cell, section.columns[columnIndex])));
      section.columns.forEach((column, columnIndex) => {
        const cell = row.getCell(columnIndex + 1);
        if (column.kind === "duration") cell.numFmt = "0.00";
        if (column.kind === "percent") cell.numFmt = '0.0"%"';
        if (isNumeric(column)) cell.alignment = { horizontal: "right" };
        else if (column.width >= 28) cell.alignment = { wrapText: true, vertical: "top" };
      });
    }
    if (section.rows.length > 0) sheet.autoFilter = { from: { row: header.number, column: 1 }, to: { row: header.number, column: section.columns.length } };
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/* ---------- PDF ---------- */

const PAGE = { width: 841.89, height: 595.28, margin: 36 }; // A4 landscape
const INK = rgb(0.08, 0.14, 0.12), MUTED = rgb(0.45, 0.44, 0.4), LINE = rgb(0.89, 0.88, 0.84), BRAND = rgb(0.1, 0.49, 0.4), ZEBRA = rgb(0.97, 0.965, 0.945), WHITE = rgb(1, 1, 1);

function pdfCell(cell: Cell, column: Column) {
  if (cell == null || cell === "") return column.kind ? "—" : "";
  if (column.kind === "duration" && typeof cell === "number") return formatDuration(cell);
  if (column.kind === "percent" && typeof cell === "number") return `${cell}%`;
  return String(cell);
}

export async function renderPdf(doc: ReportDoc): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(doc.title);
  pdf.setCreator("Leave Management System");
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  // The built-in PDF fonts cover Latin text only; anything else is replaced so the report always renders.
  const supported = new Set(regular.getCharacterSet());
  const clean = (value: string) => Array.from(value.replace(/\s+/g, " ")).map((char) => (supported.has(char.codePointAt(0)!) ? char : "?")).join("");
  const fit = (value: string, font: PDFFont, size: number, width: number) => {
    let textValue = clean(value);
    if (font.widthOfTextAtSize(textValue, size) <= width) return textValue;
    while (textValue.length > 1 && font.widthOfTextAtSize(`${textValue}…`, size) > width) textValue = textValue.slice(0, -1);
    return `${textValue}…`;
  };
  const contentWidth = PAGE.width - PAGE.margin * 2;
  let page: PDFPage = pdf.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - PAGE.margin;
  const newPage = () => { page = pdf.addPage([PAGE.width, PAGE.height]); y = PAGE.height - PAGE.margin; };
  const ensure = (height: number) => { if (y - height < PAGE.margin + 16) newPage(); };
  const write = (value: string, x: number, baseline: number, size: number, font: PDFFont, color = INK, maxWidth = contentWidth) =>
    page.drawText(fit(value, font, size, maxWidth), { x, y: baseline, size, font, color });

  // Title block
  write(doc.title, PAGE.margin, y - 16, 17, bold);
  write(doc.period, PAGE.margin, y - 32, 10.5, regular, MUTED);
  y -= 44;
  page.drawLine({ start: { x: PAGE.margin, y }, end: { x: PAGE.width - PAGE.margin, y }, thickness: 1.5, color: BRAND });
  y -= 6;
  doc.meta.forEach(([label, value], index) => {
    const column = index % 2, x = PAGE.margin + column * (contentWidth / 2);
    if (column === 0) y -= 13;
    const labelText = `${clean(label)}: `;
    write(labelText, x, y, 8.5, regular, MUTED);
    write(value, x + regular.widthOfTextAtSize(labelText, 8.5), y, 8.5, bold, INK, contentWidth / 2 - regular.widthOfTextAtSize(labelText, 8.5) - 8);
  });
  y -= 12;

  // Summary tiles
  if (doc.summary.length) {
    const perRow = Math.ceil(doc.summary.length / Math.ceil(doc.summary.length / 6));
    const gap = 8, tileWidth = (contentWidth - gap * (perRow - 1)) / perRow, tileHeight = 36;
    doc.summary.forEach(([label, value], index) => {
      const column = index % perRow;
      if (column === 0) { ensure(tileHeight + gap); y -= tileHeight; }
      const x = PAGE.margin + column * (tileWidth + gap);
      page.drawRectangle({ x, y, width: tileWidth, height: tileHeight, color: ZEBRA, borderColor: LINE, borderWidth: 0.75 });
      write(label, x + 8, y + tileHeight - 13, 7.5, regular, MUTED, tileWidth - 16);
      write(String(value), x + 8, y + 9, 12.5, bold, INK, tileWidth - 16);
      if (column === perRow - 1 || index === doc.summary.length - 1) y -= gap;
    });
    y -= 4;
  }

  // Tables
  const headerHeight = 19, rowHeight = 16, fontSize = 8;
  for (const section of doc.sections) {
    ensure(22 + headerHeight + rowHeight * 2);
    y -= 14;
    write(section.title, PAGE.margin, y, 11, bold);
    y -= 8;
    const totalWidth = section.columns.reduce((sum, column) => sum + column.width, 0);
    const widths = section.columns.map((column) => (column.width / totalWidth) * contentWidth);
    const drawCells = (values: string[], font: PDFFont, color: typeof INK) => {
      let x = PAGE.margin;
      values.forEach((value, index) => {
        const width = widths[index], shown = fit(value, font, fontSize, width - 10);
        const offset = isNumeric(section.columns[index]) ? width - 5 - font.widthOfTextAtSize(shown, fontSize) : 5;
        page.drawText(shown, { x: x + offset, y: y + 5, size: fontSize, font, color });
        x += width;
      });
    };
    const drawHeader = () => {
      y -= headerHeight;
      page.drawRectangle({ x: PAGE.margin, y, width: contentWidth, height: headerHeight, color: BRAND });
      y += 1.5; drawCells(section.columns.map((column) => column.header), bold, WHITE); y -= 1.5;
    };
    drawHeader();
    if (section.rows.length === 0) { y -= rowHeight + 2; write(EMPTY_TEXT, PAGE.margin + 5, y + 5, 8.5, regular, MUTED); }
    section.rows.forEach((row, index) => {
      if (y - rowHeight < PAGE.margin + 16) { newPage(); drawHeader(); }
      y -= rowHeight;
      if (index % 2 === 1) page.drawRectangle({ x: PAGE.margin, y, width: contentWidth, height: rowHeight, color: ZEBRA });
      page.drawLine({ start: { x: PAGE.margin, y }, end: { x: PAGE.width - PAGE.margin, y }, thickness: 0.5, color: LINE });
      drawCells(row.map((cell, columnIndex) => pdfCell(cell, section.columns[columnIndex])), regular, INK);
    });
    y -= 6;
  }

  // Footer on every page
  const pages = pdf.getPages();
  pages.forEach((current, index) => {
    current.drawText(fit(`${doc.title} · ${doc.period} · Leave Management System`, regular, 7.5, contentWidth - 80), { x: PAGE.margin, y: 20, size: 7.5, font: regular, color: MUTED });
    const label = `Page ${index + 1} of ${pages.length}`;
    current.drawText(label, { x: PAGE.width - PAGE.margin - regular.widthOfTextAtSize(label, 7.5), y: 20, size: 7.5, font: regular, color: MUTED });
  });
  return Buffer.from(await pdf.save());
}
