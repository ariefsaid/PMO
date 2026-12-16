import type { MaterialRequestDetail, MaterialRequestLine } from '@/src/lib/repositories/materialRequests';

/** The four handovers of a material request, in order. */
export type TraceStage = 'request' | 'approval' | 'send' | 'receive';
/** Where the request is now. `done` and `stopped` hold nobody. */
export type TraceHolder = 'requester' | 'approver' | 'keeper' | 'done' | 'stopped';

/** The request's transfer document, as the stock document read returns it (only the fields the trace needs). */
export interface TraceDocument {
  status: 'Draft' | 'Posted' | 'Cancelled';
  posted_at: string | null;
  lines: Array<{ item_id: string; quantity: string | null }>;
}

export interface RequestTrace {
  holder: TraceHolder;
  /** The stage the request waits at; for `done` the last one, for `stopped` the one it stopped at. */
  stage: TraceStage;
  /** The day the current holder received it (the last recorded event), or null when nothing is recorded. */
  sinceDay: string | null;
  /** Whole days the current holder has had it (0 = since today). Null for `done` and `stopped`. */
  daysWaiting: number | null;
  /** Whole days past the needed-by date while the material is not delivered, else null. */
  lateDays: number | null;
}

const DAY_MS = 86_400_000;
const dayMs = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const daysBetween = (from: string, to: string) => Math.round((dayMs(to) - dayMs(from)) / DAY_MS);

/**
 * Who holds the request now, since when and how late. Reads only what the request page already has: the status, the
 * transfer document's state and the event history. `toDay` turns a timestamp into the organisation's calendar day.
 */
export function traceRequest(
  req: Pick<MaterialRequestDetail, 'status' | 'neededBy' | 'transferDocumentId' | 'transferCancelled' | 'events' | 'createdAt'>,
  doc: TraceDocument | null | undefined,
  today: string,
  toDay: (iso: string) => string,
): RequestTrace {
  const lastEvent = req.events.length ? req.events[req.events.length - 1].createdAt : req.createdAt;
  let holder: TraceHolder;
  let stage: TraceStage;
  let since = lastEvent;
  if (req.status === 'rejected' || req.status === 'cancelled') { holder = 'stopped'; stage = 'approval'; }
  else if (req.status === 'draft') { holder = 'requester'; stage = 'request'; }
  else if (req.status === 'pending') { holder = 'approver'; stage = 'approval'; }
  else if (req.status === 'fulfilled' || doc?.status === 'Posted') { holder = 'done'; stage = 'receive'; since = doc?.posted_at ?? lastEvent; }
  else { holder = 'keeper'; stage = 'send'; }
  const sinceDay = since ? toDay(since) : null;
  const open = holder !== 'done' && holder !== 'stopped';
  const late = open ? daysBetween(req.neededBy.slice(0, 10), today) : 0;
  return {
    holder, stage, sinceDay,
    daysWaiting: open && sinceDay ? Math.max(0, daysBetween(sinceDay, today)) : null,
    lateDays: late >= 1 ? late : null,
  };
}

/** A list row's lateness: whole days past the needed-by date while the request is still open (draft, pending, approved), else null. */
export function lateDaysOf(status: string, neededBy: string, today: string): number | null {
  if (!['draft', 'pending', 'approved'].includes(status)) return null;
  const late = daysBetween(neededBy.slice(0, 10), today);
  return late >= 1 ? late : null;
}

export type LineDeliveryState = 'none' | 'toSend' | 'short' | 'full' | 'over';
export interface LineDelivery {
  /** Quantity on the transfer document for this item (sent once posted, to send while a draft). Null with no live document. */
  onDocument: number | null;
  /** Requested minus posted, never below zero; null until the transfer is posted. */
  outstanding: number | null;
  state: LineDeliveryState;
}

/** Per request line: what the transfer document carries for its item and what is still owed once it is posted. */
export function lineDelivery(line: Pick<MaterialRequestLine, 'itemId' | 'quantity'>, doc: TraceDocument | null | undefined): LineDelivery {
  if (!doc || doc.status === 'Cancelled') return { onDocument: null, outstanding: null, state: 'none' };
  // ponytail: summed as numbers; stock quantities carry at most three decimals, so float error stays below display precision.
  const onDocument = Math.round(doc.lines.filter((l) => l.item_id === line.itemId).reduce((n, l) => n + Number(l.quantity ?? 0), 0) * 1000) / 1000;
  if (doc.status === 'Draft') return { onDocument, outstanding: null, state: 'toSend' };
  const outstanding = Math.max(0, Math.round((line.quantity - onDocument) * 1000) / 1000);
  return { onDocument, outstanding, state: onDocument < line.quantity ? 'short' : onDocument > line.quantity ? 'over' : 'full' };
}
