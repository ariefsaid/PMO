import * as dal from '@/src/lib/db/accountingReferences';
import type { AccountingReferenceRepository } from '@/src/lib/paymentRequests/contract';
import { wrap } from './repositoryErrors';

/** Accounting references, the payment export and the monthly counts (the contract is `src/lib/paymentRequests/contract.ts`). */
export const accountingReferenceRepository: AccountingReferenceRepository = {
  set: (entity, entityId, reference) => wrap(() => dal.setReference(entity, entityId, reference)),
  importPreview: (rows) => wrap(() => dal.previewReferenceImport(rows)),
  importSave: (rows) => wrap(() => dal.saveReferenceImport(rows)),
  exportRows: (from, to, cursor) => wrap(() => dal.listExportRows(from, to, cursor)),
  krCounts: (month) => wrap(() => dal.readCounts(month)),
};
