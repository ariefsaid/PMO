/** Expense receipt repository implementation (#775). */
import {
  listExpenseReceipts,
  prepareExpenseReceiptUpload,
  confirmExpenseReceiptUpload,
  archiveExpenseReceipt,
  getExpenseReceiptUrl,
  cleanupExpenseReceiptObject,
} from '@/src/lib/db/expenseReceipts';
import { wrap } from './repositoryErrors';
import type { ExpenseReceiptRepository } from './contracts/expenses';


export const expenseReceiptsRepository: ExpenseReceiptRepository = {
  list: (claimId) => wrap(() => listExpenseReceipts(claimId)),
  prepareUpload: (claimId, fileName) => wrap(() => prepareExpenseReceiptUpload(claimId, fileName)),
  confirmUpload: (claimId, path, title) => wrap(() => confirmExpenseReceiptUpload(claimId, path, title)),
  archive: (id) => wrap(() => archiveExpenseReceipt(id)),
  getSignedUrl: (path, opts) => wrap(() => getExpenseReceiptUrl(path, opts)),
  cleanupObject: (path) => wrap(() => cleanupExpenseReceiptObject(path)),
};
