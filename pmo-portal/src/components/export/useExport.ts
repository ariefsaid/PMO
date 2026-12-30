/**
 * useExport — builds rows into a typed `.xlsx` (lazy exceljs) or a CSV, and triggers a browser download
 * named `<Entity>_<YYYY-MM-DD>.<ext>`.
 *
 * Read-only re-serialization of in-memory rows (NFR-2): no endpoint, query, or `org_id` handling — the
 * export can only contain rows RLS already returned.
 *
 * Resilience (AC-G3D-RESILIENCE): lazy-import/serialization failures are caught and toasted as
 * "Export failed" so the button doesn't appear dead on failure.
 */

import { useCallback, useState } from 'react';
import { useToast } from '@/src/components/blocks/Toast';
import { buildExportRows, exportFilename, toCsv, toWorkbookBuffer, type ExportTable } from '@/src/lib/export';
import { classifyMutationError, isGenericHeadline } from '@/src/lib/classifyMutationError';
import { triggerBlobDownload } from '@/src/lib/download';

import type { Column } from '@/src/components/templates/table';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const CSV_MIME = 'text/csv;charset=utf-8';

export function useExport() {
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const reportFailure = useCallback(
    (err: unknown) => {
      const { headline, detail } = classifyMutationError(err);
      // Re-classify the generic headline for exports so the user understands
      // it is specifically the export that failed (not a data mutation).
      const exportHeadline = isGenericHeadline(headline) ? 'Export failed' : headline;
      toast(exportHeadline, detail, 'warning');
    },
    [toast],
  );

  const exportXlsx = useCallback(
    /** Writes the workbook. Resolves `true` when the file was handed to the browser and `false` when it was not (the person has been told). Callers that ignore the result behave as before. */
    async <Row,>(rows: Row[], columns: Column<Row>[], entity: string): Promise<boolean> => {
      setBusy(true);
      try {
        const { header, body, types } = buildExportRows(rows, columns);
        const buf = await toWorkbookBuffer({ sheetName: entity, header, body, types });
        triggerBlobDownload(new Blob([buf], { type: XLSX_MIME }), exportFilename(entity));
        return true;
      } catch (err) {
        reportFailure(err);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [reportFailure],
  );

  /** #765: export a table the caller already built (e.g. the management pack's long format). */
  const exportTable = useCallback(
    async (table: ExportTable, entity: string, format: 'xlsx' | 'csv') => {
      setBusy(true);
      try {
        const blob =
          format === 'csv'
            ? new Blob([toCsv(table)], { type: CSV_MIME })
            : new Blob([await toWorkbookBuffer({ sheetName: entity, ...table })], { type: XLSX_MIME });
        triggerBlobDownload(blob, exportFilename(entity, new Date(), format));
      } catch (err) {
        reportFailure(err);
      } finally {
        setBusy(false);
      }
    },
    [reportFailure],
  );

  return { exportXlsx, exportTable, busy };
}
