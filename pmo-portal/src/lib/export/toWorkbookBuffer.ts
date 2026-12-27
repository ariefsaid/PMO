/**
 * Serialize an export table to a real `.xlsx` (OOXML) ArrayBuffer.
 *
 * ExcelJS is imported dynamically (`import()`) so it stays out of the initial
 * route chunk (NFR-3) — it is only fetched when the user actually exports.
 *
 * Typed cells (FR-3): numbers get a numeric numFmt; ISO `YYYY-MM-DD` strings
 * become real Excel date cells with a date numFmt; everything else stays text.
 * The header row is bold. No other styling (lean — plan §scope).
 */

import { safeSheetName } from './safeExportLabel';
import { cellType } from './cellType';
import type { ExportTable } from './buildExportRows';

export interface WorkbookInput extends ExportTable {
  /** Worksheet/sheet name (Excel caps sheet names at 31 chars). */
  sheetName: string;
}

const NUMBER_FMT = '#,##0.##';
const DATE_FMT = 'yyyy-mm-dd';
const MILLIS_PER_DAY = 86_400_000;
const EXCEL_UNIX_EPOCH_DAYS = 25_569;

/** Keep a date-only value as a calendar day; a JS Date would add the host timezone's offset. */
function toExcelDateSerial(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / MILLIS_PER_DAY + EXCEL_UNIX_EPOCH_DAYS;
}

export async function toWorkbookBuffer({
  sheetName,
  header,
  body,
  types,
}: WorkbookInput): Promise<ArrayBuffer> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(safeSheetName(sheetName));

  ws.addRow(header).font = { bold: true };

  for (const r of body) {
    const row = ws.addRow(r);
    r.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      const declaredType = types?.[i];
      const t = cellType(v, declaredType);
      if (t === 'number') {
        if (typeof v === 'string') cell.value = Number(v);
        cell.numFmt = NUMBER_FMT;
      } else if (t === 'date') {
        // Excel stores a date-only cell as a day serial. Writing a JS Date would encode the
        // host timezone offset as a fractional day (e.g. 2025-11-30 17:00Z → prior-day serial).
        cell.value = toExcelDateSerial(v as string);
        cell.numFmt = DATE_FMT;
      }
    });
  }

  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
