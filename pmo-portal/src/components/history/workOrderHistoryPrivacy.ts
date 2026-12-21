import type { HistoryEvent } from '@/src/lib/repositories/types';
import { FIELD_KINDS } from './historyFields';

const statuses = new Set(['Draft', 'Issued', 'Closed', 'Cancelled']);

/** Fail closed on unrecognised fields and unrecognised status values. */
export function redactWorkOrderHistory(event: HistoryEvent): HistoryEvent {
  const known = FIELD_KINDS.work_order ?? {};
  const changes: HistoryEvent['changes'] = {};
  let otherChanged = false;
  for (const [column, change] of Object.entries(event.changes)) {
    if (!Object.prototype.hasOwnProperty.call(known, column)) {
      otherChanged = true;
    } else if (column === 'status' && [change.old, change.new].every((value) => value == null || (typeof value === 'string' && statuses.has(value)))) {
      changes.status = { old: change.old, new: change.new };
    } else {
      changes[column] = { changed: true };
    }
  }
  if (otherChanged) changes.other = { changed: true };
  return { id: event.id, source: event.source, seq: event.seq, entityType: event.entityType, entityId: event.entityId, op: event.op, action: null, actorId: event.actorId, changes, detail: null, currency: null, createdAt: event.createdAt };
}
