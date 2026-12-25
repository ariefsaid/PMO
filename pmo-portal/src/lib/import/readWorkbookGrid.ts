/** `isText`: the cell holds text, also when a formula or a formatted cell gives it (`value` is null for those). */
export type WorkbookCell = { text: string; value: string | number | Date | null; formula: boolean; isText?: boolean };
export type WorkbookGrid = { rows: WorkbookCell[][]; date1904: boolean; marker?: string | null };

/**
 * Read a worksheet as bounded, untrusted raw cells. The XML parser (saxes) and ExcelJS load only when a file is
 * read, so a list page that offers an import does not carry them.
 */
export async function readWorkbookGrid(
  buf: ArrayBuffer,
  limits?: { maxRows: number; maxColumns: number; sheetIndex?: number },
): Promise<WorkbookGrid> {
  return (await import('./readWorkbookGridImpl')).readWorkbookGridImpl(buf, limits);
}
