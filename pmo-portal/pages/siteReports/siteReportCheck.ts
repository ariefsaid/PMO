import type { DsrEvent, DsrLineChange } from '@/src/lib/db/dailySiteReports';
import type { DsrCheckLine } from '@/src/lib/db/dsrCheckStep';
import type { FormLine } from './siteReportForm';

/**
 * What the checker changed against the lines the server holds (REQ-16). Only the keys that changed are sent, so a key left out keeps its stored value.
 * `changed` holds the index of every line of `current` that carries a change, for the count and the label of the line.
 */
export interface CheckDiff { lines: DsrCheckLine[]; changed: Map<number, 'added' | 'removed' | 'restored' | 'changed'> }

const same = (a: string, b: string) => (a.trim() === '' || b.trim() === '' ? a.trim() === b.trim() : Number(a) === Number(b));

/** The marker a line carries from the moment the save that sends it goes out: what was sent, and the ids the server held before. */
export const sentMark = (l: FormLine, before: Iterable<string>): NonNullable<FormLine['sent']> => ({
  item: l.workOrderLineId, description: (l.description ?? '').trim(), quantity: l.quantity.trim(), before: [...before],
});

/**
 * Lines the checker added that the server already holds because a save of THIS form landed and its reply was lost (or the person typed on while it ran).
 * A typed line that carries the marker of a send takes the id of a stored checker line that matches what was SENT (the same contract item or the same words,
 * and the same quantity) and whose id was not on the server before that send and is not claimed. It keeps what is typed now, so the next save changes the
 * stored line. A line without the marker, such as a second checker's own equal line, is never taken for a stored one.
 */
export function adoptStored(server: FormLine[], typed: FormLine[]): FormLine[] {
  const claimed = new Set(typed.filter((l) => l.id).map((l) => l.id as string));
  const free = server.filter((l) => l.id && !claimed.has(l.id as string) && l.origin === 'checker' && !l.removed);
  return typed.map((l) => {
    // A removed line that carries the marker is looked for too: the stored line it stands for must be removed by the next save.
    if (l.id || !l.sent) return l;
    const sent = l.sent;
    const at = free.findIndex((s) => !sent.before.includes(s.id as string) && s.workOrderLineId === sent.item
      && (sent.item ? true : (s.description ?? '').trim() === sent.description)
      && same(s.quantity, sent.quantity));
    if (at < 0) return l;
    const [hit] = free.splice(at, 1);
    const { sent: _sent, ...rest } = l;
    return { ...rest, id: hit.id };
  });
}

const sameStored = (a: FormLine, b: FormLine) => a.id === b.id && a.workOrderLineId === b.workOrderLineId && a.subStage.trim() === b.subStage.trim()
  && same(a.quantity, b.quantity) && Boolean(a.removed) === Boolean(b.removed) && (a.description ?? '').trim() === (b.description ?? '').trim();

/**
 * The stored lines nobody here can explain after a re-read: not equal to the line this form started from, not equal to what this form holds now,
 * and not one of the lines this form added (they carry an id after adoption and `typed` holds them). Another checker's change shows up here.
 * `typed` is the form after adoption. Any line returned means the report moved under us: ask the conflict question, send nothing.
 */
export function unexplainedStored(start: FormLine[], typed: FormLine[], stored: FormLine[]): FormLine[] {
  const adoptedIds = new Set(typed.filter((l) => l.id && !start.some((b) => b.id === l.id)).map((l) => l.id as string));
  return stored.filter((s) => s.id && !adoptedIds.has(s.id as string)
    && !start.some((b) => sameStored(b, s)) && !typed.some((t) => sameStored(t, s)));
}

/**
 * Why a checker lost the report while typing, from the report alone. A submitted report with nobody marked as its checker was moved by the setting
 * (switching the step off clears the mark, the list of earlier checkers stays); with a checker it was marked by that person. The settings read is not asked: it may not have answered yet.
 */
export function lostCause(status: string, checkedBy: string | null): 'withdrawn' | 'stepOff' | 'checked' | 'other' {
  if (status === 'draft') return 'withdrawn';
  if (status === 'submitted') return checkedBy ? 'checked' : 'stepOff';
  return 'other';
}

/** A line added with "Add line" that has neither a contract item nor words: it stops the mark with a message and is never sent. */
export const isBlankNewLine = (l: FormLine): boolean => !l.id && !l.removed && !l.workOrderLineId && l.description === undefined;
export function blankNewLines(lines: FormLine[]): number[] {
  return lines.flatMap((l, i) => (isBlankNewLine(l) ? [i] : []));
}

export function checkDiff(server: FormLine[], current: FormLine[]): CheckDiff {
  const byId = new Map(server.filter((l) => l.id).map((l) => [l.id as string, l]));
  const lines: DsrCheckLine[] = [];
  const changed: CheckDiff['changed'] = new Map();
  current.forEach((l, i) => {
    if (!l.id) {
      if (l.removed || isBlankNewLine(l)) return;                                                  // a line the checker added and removed again was never saved
      // Work written without an item is an activity: the words only. A quantity needs a contract item, so the checker adds such a line with an item.
      if (!l.workOrderLineId && l.description !== undefined) {
        if (l.description.trim() === '') return;                               // an empty new line is nothing yet
        lines.push({ description: l.description.trim() });
      } else lines.push({ workOrderLineId: l.workOrderLineId, subStage: l.subStage.trim() || null, ...(l.quantity.trim() ? { quantity: l.quantity.trim() } : {}) });
      changed.set(i, 'added');
      return;
    }
    const s = byId.get(l.id);
    if (!s) return;
    if (l.removed && !s.removed) { lines.push({ id: l.id, removed: true }); changed.set(i, 'removed'); return; }
    if (l.removed) return;
    const p: DsrCheckLine = { id: l.id };
    if (s.removed) {
      // Restored: the line goes back with the quantity on the screen, so what the checker sees is what is saved.
      p.removed = false;
      if (l.quantity.trim()) p.quantity = l.quantity.trim();
      if (l.workOrderLineId !== s.workOrderLineId) p.workOrderLineId = l.workOrderLineId || null;
      lines.push(p);
      changed.set(i, 'restored');
      return;
    }
    if (l.workOrderLineId !== s.workOrderLineId) p.workOrderLineId = l.workOrderLineId || null;
    if (l.subStage.trim() !== s.subStage.trim()) p.subStage = l.subStage.trim() || null;
    if (!same(l.quantity, s.quantity) && l.quantity.trim() !== '') p.quantity = l.quantity.trim();
    if (Object.keys(p).length > 1) { lines.push(p); changed.set(i, 'changed'); }
  });
  return { lines, changed };
}

/** REQ-43: a line that stays with a quantity above 0 needs its contract item before the report is marked as checked. The answer lists their indexes. */
export function linesWithoutItem(lines: FormLine[]): number[] {
  return lines.flatMap((l, i) => (!l.removed && !l.workOrderLineId && Number(l.quantity) > 0 ? [i] : []));
}

/** The checked quantity of a line with a contract item must be a positive number with at most 3 decimals. Lines without an item and removed lines are not checked here. */
const QTY = /^\d{1,11}(\.\d{1,3})?$/;
export function badCheckQuantities(lines: FormLine[]): number[] {
  return lines.flatMap((l, i) => {
    if (l.removed || !l.workOrderLineId) return [];
    const q = l.quantity.trim();
    return QTY.test(q) && Number(q) > 0 ? [] : [i];
  });
}

export interface CheckerNotice { actorId: string | null; actorName: string | null; at: string; reason: string | null; changed: number; total: number }

/**
 * The one notice of the checker's changes for the validator and for the author after a return: who, when, how many lines and the checker's own reason.
 * It reads the checker's changes after the last send. When several checks happened (the validator returned the report to the check), the latest check counts.
 */
export function checkerNotice(events: DsrEvent[], changes: DsrLineChange[], total: number): CheckerNotice | null {
  const lastSend = [...events].reverse().find((e) => e.action === 'submitted')?.at ?? '';
  const checked = [...events].reverse().find((e) => e.action === 'checked' && e.at > lastSend) ?? null;
  const mine = changes.filter((c) => c.party === 'checker' && c.changed_at > lastSend && (!checked || c.changed_at <= checked.at));
  if (!checked && mine.length === 0) return null;
  const round = mine.reduce((m, c) => Math.max(m, c.round), -1);
  const ofRound = mine.filter((c) => c.round === round);
  const last = ofRound.reduce<DsrLineChange | null>((a, c) => (a === null || c.changed_at >= a.changed_at ? c : a), null);
  return {
    actorId: checked?.actor_id ?? last?.changed_by ?? null,
    actorName: checked?.actor?.full_name ?? null,
    at: checked?.at ?? last?.changed_at ?? lastSend,
    reason: checked?.reason?.trim() || null,
    changed: new Set(ofRound.map((c) => c.line_id)).size,
    total,
  };
}
