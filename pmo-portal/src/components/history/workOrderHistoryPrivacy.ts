import type { HistoryEvent } from '@/src/lib/repositories/types';
import { FIELD_KINDS } from './historyFields';

const statuses = new Set(['Draft', 'Issued', 'Closed', 'Cancelled']);

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
/** The values this viewer already reads on the work order page: its status, its short name and its type (#3952). */
const readable: Record<string, (value: unknown) => boolean> = {
  status: (value) => typeof value === 'string' && statuses.has(value),
  short_name: (value) => typeof value === 'string',
  work_order_type_id: (value) => typeof value === 'string' && UUID.test(value),
};

/** Fail closed on unrecognised fields and unrecognised status values. */
export function redactWorkOrderHistory(event: HistoryEvent): HistoryEvent {
  const known = FIELD_KINDS.work_order ?? {};
  const changes: HistoryEvent['changes'] = {};
  let otherChanged = false;
  for (const [column, change] of Object.entries(event.changes)) {
    if (!Object.prototype.hasOwnProperty.call(known, column)) {
      otherChanged = true;
    } else if (Object.prototype.hasOwnProperty.call(readable, column) && [change.old, change.new].every((value) => value == null || readable[column](value))) {
      changes[column] = { old: change.old, new: change.new };
    } else {
      changes[column] = { changed: true };
    }
  }
  if (otherChanged) changes.other = { changed: true };
  return { id: event.id, source: event.source, seq: event.seq, entityType: event.entityType, entityId: event.entityId, op: event.op, action: null, actorId: event.actorId, changes, detail: null, currency: null, createdAt: event.createdAt };
}
