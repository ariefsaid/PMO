/** repositories/labourRateImport.ts: the seam over the import of cost rates (ADR-0017). */
import { importLabourRates, type LabourRateImportRow } from '@/src/lib/db/labourRateImport';
import { wrap } from './repositoryErrors';

export const labourRateImportRepository = {
  check: (rows: LabourRateImportRow[]) => wrap(() => importLabourRates(rows, false)),
  save: (rows: LabourRateImportRow[]) => wrap(() => importLabourRates(rows, true)),
};
