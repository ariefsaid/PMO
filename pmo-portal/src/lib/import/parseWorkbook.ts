import { ImportParseError, MAX_IMPORT_ROWS, type ParsedSheet } from './types';
import { readWorkbookGrid, type WorkbookGrid } from './readWorkbookGrid';
import { readCsvGrid } from './readCsvGrid';

/**
 * Parse an `.xlsx` ArrayBuffer into the legacy headers + trimmed string rows contract.
 * The shared raw-cell reader keeps ExcelJS lazy and the compatibility projection below
 * deliberately preserves the original first-row/header, blank-row and size behavior.
 */
export async function parseWorkbook(buf: ArrayBuffer, maxRows: number = MAX_IMPORT_ROWS): Promise<ParsedSheet> {
  // The preflight cap includes the header and follows the descriptor limit.
  const preflightRows = Math.max(2000, maxRows + 1);
  const grid = await readWorkbookGrid(buf, { maxRows: preflightRows, maxColumns: 100 });
  return projectGrid(grid, maxRows);
}

export function parseCsv(buf: ArrayBuffer, maxRows: number = MAX_IMPORT_ROWS): ParsedSheet {
  if (buf.byteLength > 5 * 1024 * 1024) throw new ImportParseError('fileTooLarge', 'File exceeds 5 MiB.');
  const grid = readCsvGrid(new TextDecoder('utf-8', { fatal: true }).decode(buf));
  if (grid.rows.length > Math.max(2000, maxRows + 1)) throw new ImportParseError('too_many_rows', 'Too many worksheet rows.');
  if (grid.rows.some((row) => row.length > 100)) throw new ImportParseError('too_many_columns', 'Too many worksheet columns.');
  return projectGrid(grid, maxRows, true);
}

function projectGrid(grid: WorkbookGrid, maxRows: number, csv = false): ParsedSheet {
  const headers = (grid.rows[0] ?? []).map(cell => cell.text);
  const rows: string[][] = [];
  const textCells: boolean[][] = [];
  for (const row of grid.rows.slice(1)) {
    const cells = headers.map((_, index) => {
      const cell = row[index];
      return cell?.value instanceof Date && !Number.isNaN(cell.value.getTime()) ? cell.value.toISOString().slice(0, 10) : cell?.text ?? '';
    });
    if (cells.some(value => value !== '')) {
      rows.push(cells);
      textCells.push(headers.map((_, index) => csv || row[index]?.isText === true));
    }
  }
  if (rows.length === 0) throw new ImportParseError('empty', 'The sheet has no data rows to import.');
  if (rows.length > maxRows) {
    throw new ImportParseError('too_many_rows', `Too many rows: ${rows.length}. Import at most ${maxRows} rows at a time.`);
  }
  return { headers, rows, textCells, templateMarker: grid.marker ?? null };
}

/**
 * The file's SECOND worksheet as headers + rows (an optional child sheet, e.g. a work order's scope lines).
 * `null` when the file has no second sheet or it holds only a header; a sheet with rows over the cap refuses the file.
 */
export async function parseSecondSheet(buf: ArrayBuffer, maxRows: number = MAX_IMPORT_ROWS * 10): Promise<{ headers: string[]; rows: string[][]; textCells: boolean[][] } | null> {
  let grid;
  try {
    grid = await readWorkbookGrid(buf, { maxRows: maxRows + 1, maxColumns: 100, sheetIndex: 1 });
  } catch (err) {
    if (err instanceof ImportParseError && err.code === 'not_xlsx') return null; // no second worksheet
    throw err;
  }
  const headers = (grid.rows[0] ?? []).map((cell) => cell.text);
  const rows: string[][] = [];
  const textCells: boolean[][] = [];
  for (const row of grid.rows.slice(1)) {
    const cells = headers.map((_, index) => row[index]?.text ?? '');
    if (cells.some((value) => value !== '')) {
      rows.push(cells);
      textCells.push(headers.map((_, index) => row[index]?.isText === true));
    }
  }
  if (rows.length > maxRows) throw new ImportParseError('too_many_rows', `Too many rows on the second sheet: ${rows.length}. At most ${maxRows}.`);
  return rows.length === 0 || headers.length === 0 ? null : { headers, rows, textCells };
}
