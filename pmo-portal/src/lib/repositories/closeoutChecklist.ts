import {
  assignCloseoutItemOwner, attachCloseoutItemDocument, completeCloseoutItem, getCloseoutTemplate, getWaitingCloseoutItems,
  getWorkOrderCloser, listOpenCloseoutDue, listWorkOrderCloseoutItems, setCloseoutTemplate,
} from '@/src/lib/db/closeoutChecklist';
import { wrap } from './repositoryErrors';
import type { CloseoutChecklistRepository } from './contracts/closeoutChecklist';

/** Work-order close-out checklist (#2593). Every rule, the order, the documents and the close guard, lives in the database (1400–1402). */
export const closeoutChecklistRepository: CloseoutChecklistRepository = {
  assignOwner: (itemId, ownerRole) => wrap(() => assignCloseoutItemOwner(itemId, ownerRole)),
  getTemplate: () => wrap(() => getCloseoutTemplate()),
  setTemplate: (items, openedItemIds) => wrap(() => setCloseoutTemplate(items, openedItemIds)),
  listItems: (workOrderId) => wrap(() => listWorkOrderCloseoutItems(workOrderId)),
  listOpenDue: () => wrap(() => listOpenCloseoutDue()),
  waitingItems: () => wrap(() => getWaitingCloseoutItems()),
  getCloser: (workOrderId) => wrap(() => getWorkOrderCloser(workOrderId)),
  attachDocument: (itemId, documentId) => wrap(() => attachCloseoutItemDocument(itemId, documentId)),
  completeItem: (itemId, doneOn) => wrap(() => completeCloseoutItem(itemId, doneOn)),
};
