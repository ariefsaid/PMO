import * as dal from '@/src/lib/db/paymentRequests';
import type { PaymentRequestRepository } from '@/src/lib/paymentRequests/contract';
import { wrap } from './repositoryErrors';

/** Payment requests (the contract is `src/lib/paymentRequests/contract.ts`). */
export const paymentRequestRepository: PaymentRequestRepository = {
  saveSettings: (input) => wrap(() => dal.saveSettings(input)),
  readSettings: () => wrap(() => dal.readSettings()),
  saveRequiredDocument: (input) => wrap(() => dal.saveRequiredDocument(input)),
  archiveRequiredDocument: (id) => wrap(() => dal.archiveRequiredDocument(id)),
  list: (filter, cursor, limit) => wrap(() => dal.listRequests(filter, cursor, limit)),
  get: (id) => wrap(() => dal.getRequest(id)),
  context: (input) => wrap(() => dal.readContext(input)),
  saveDraft: (fields, ids) => wrap(() => dal.saveDraft(fields, ids)),
  attach: (input) => wrap(() => dal.attachFile(input)),
  upload: (input) => wrap(() => dal.uploadFile(input)),
  fileUrl: (path) => wrap(() => dal.signFileUrl(path)),
  detach: (documentId, fileId) => wrap(() => dal.detachFile(documentId, fileId)),
  send: (id) => wrap(() => dal.sendRequest(id)),
  cancel: (id, reason) => wrap(() => dal.cancelRequest(id, reason)),
  decide: (input) => wrap(() => dal.decideStep(input)),
  recordMatchLines: (requestId, lines, expected) => wrap(() => dal.recordMatchLines(requestId, lines, expected)),
  saveStepPeople: (step, userIds, expectedUserIds) => wrap(() => dal.saveStepPeople(step, userIds, expectedUserIds)),
  refreshHolders: () => wrap(() => dal.refreshHolders()),
  takeOver: (id) => wrap(() => dal.takeOverRequest(id)),
  linkOrder: (id, procurementId) => wrap(() => dal.linkOrder(id, procurementId)),
  moveRoute: (id, handling, reason) => wrap(() => dal.moveRoute(id, handling, reason)),
  setFirstPaymentTax: (invoiceId, type, amount) => wrap(() => dal.setFirstPaymentTax(invoiceId, type, amount)),
  fastTrackBills: () => wrap(() => dal.listFastTrackBills()),
  billFiles: (procurementId) => wrap(() => dal.listBillFiles(procurementId)),
  erpBillFacts: (id) => wrap(() => dal.readErpBillFacts(id)),
  importPreview: (rows) => wrap(() => dal.previewHistoryImport(rows)),
  importSave: (input) => wrap(() => dal.saveHistoryImport(input)),
  importResult: (batchId) => wrap(() => dal.readHistoryImportResult(batchId)),
};
