import * as dal from '@/src/lib/db/paymentLists';
import type { PaymentListRepository } from '@/src/lib/paymentRequests/contract';
import { wrap } from './repositoryErrors';

/** Payment lists (the contract is `src/lib/paymentRequests/contract.ts`). */
export const paymentListRepository: PaymentListRepository = {
  create: (title, plannedDate) => wrap(() => dal.createList(title, plannedDate)),
  addFromPurchases: (listId, purchaseIds) => wrap(() => dal.addFromPurchases(listId, purchaseIds)),
  addItems: (listId, items) => wrap(() => dal.addItems(listId, items)),
  remove: (lineId, comment) => wrap(() => dal.removeLine(lineId, comment)),
  move: (lineId, position) => wrap(() => dal.moveLine(lineId, position)),
  setDate: (lineId, plannedDate) => wrap(() => dal.setLineDate(lineId, plannedDate)),
  setPlannedDate: (listId, plannedDate) => wrap(() => dal.setListDate(listId, plannedDate)),
  send: (listId, deciderId) => wrap(() => dal.sendList(listId, deciderId)),
  recall: (listId) => wrap(() => dal.recallList(listId)),
  decide: (lineId, decision, comment) => wrap(() => dal.decideLine(lineId, decision, comment)),
  markRestPay: (listId) => wrap(() => dal.markRestPay(listId)),
  recordPayment: (input) => wrap(() => dal.recordListPayment(input)),
  candidates: (listId, search, cursor) => wrap(() => dal.listCandidates(listId, search, cursor)),
  list: (cursor, limit) => wrap(() => dal.listLists(cursor, limit)),
  get: (id) => wrap(() => dal.getList(id)),
};
