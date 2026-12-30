import type { DsrDraftInput, DsrReportDetail } from '@/src/lib/db/dailySiteReports';

/**
 * The daily site report form as the screen edits it (#1522). Quantities stay strings (exact decimals, NFR-DSR-003);
 * the server re-checks every rule. `validateSiteReportForm` gives the same field errors before a round trip.
 */
export interface SiteReportForm {
  startTime: string;
  endTime: string;
  weatherId: string;
  weatherNote: string;
  note: string;
  /** Optional links (migrations 2130, 2132): a crew, or a named person when no crew applies; an area that overrides the work order's for the rate. */
  crewId: string;
  personId: string;
  areaId: string;
  /** The foreman (migration 3181). Optional so a draft stored before the release still loads; absent means "leave the stored foreman as it is". */
  foremanPersonId?: string;
  /**
   * `id` is the server id of a saved line: the save sends it so the line keeps its id and its first reported quantity (migration 3184).
   * `description` is the foreman's own words (required without a contract item). An empty quantity with no item is an activity line.
   * `reportedQuantity`, `reportedUnit`, `removed` and `origin` are shown and never sent. A removed line stays in the list, struck, until it is restored.
   */
  progress: FormLine[];
  idle: { minutes: string; reasonId: string }[];
  consumables: { stockItemId: string; quantity: string; workOrderLineId?: string }[];
}

export interface FormLine {
  id?: string; workOrderLineId: string; subStage: string; quantity: string; sectionId?: string; description?: string;
  reportedQuantity?: string | null; reportedUnit?: string | null; removed?: boolean; origin?: 'author' | 'checker';
}

export type SiteReportFormErrors = Partial<Record<string, string>>;

export const EMPTY_SITE_REPORT_FORM: SiteReportForm = {
  startTime: '', endTime: '', weatherId: '', weatherNote: '', note: '', crewId: '', personId: '', areaId: '', progress: [], idle: [], consumables: [],
};

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : '');

export function siteReportFormFromDetail(d: DsrReportDetail): SiteReportForm {
  return {
    startTime: hhmm(d.report.start_time),
    endTime: hhmm(d.report.end_time),
    weatherId: d.report.weather_id ?? '',
    weatherNote: d.report.weather_note ?? '',
    note: d.report.note ?? '',
    crewId: d.report.crew_id ?? '',
    personId: d.report.person_id ?? '',
    areaId: d.report.area_id ?? '',
    // Left out when nobody is named, so a draft stored before the release has the same signature as a fresh read.
    ...(d.report.foreman_person_id ? { foremanPersonId: d.report.foreman_person_id } : {}),
    progress: d.progress.map((l) => ({
      id: l.id, workOrderLineId: l.work_order_line_id ?? '', subStage: l.sub_stage ?? '', quantity: l.quantity === null || l.quantity === undefined ? '' : String(l.quantity),
      ...(l.section_id ? { sectionId: l.section_id } : {}),
      ...(l.description ? { description: l.description } : {}),
      ...(l.reported_at ? { reportedQuantity: l.reported_quantity === null || l.reported_quantity === undefined ? null : String(l.reported_quantity), reportedUnit: l.reported_unit ?? null } : {}),
      ...(l.removed ? { removed: true } : {}),
      ...(l.origin === 'checker' ? { origin: 'checker' as const } : {}),
    })),
    idle: d.idle.map((l) => ({ minutes: String(l.minutes), reasonId: l.reason_id })),
    consumables: d.consumables.map((l) => ({ stockItemId: l.stock_item_id, quantity: String(l.quantity), ...(l.work_order_line_id ? { workOrderLineId: l.work_order_line_id } : {}) })),
  };
}

const QTY = /^\d{1,11}(\.\d{1,3})?$/;
const positive = (v: string) => QTY.test(v.trim()) && Number(v) > 0;

/** Keys: `progress.<i>.item`, `progress.<i>.quantity`, `idle.<i>.minutes`, `idle.<i>.reason`, `consumables.<i>.item|quantity`. */
export function validateSiteReportForm(f: SiteReportForm): SiteReportFormErrors {
  const e: SiteReportFormErrors = {};
  f.progress.forEach((l, i) => {
    if (l.removed) return;                                          // a removed line is not sent
    if (l.workOrderLineId) {
      if (!positive(l.quantity)) e[`progress.${i}.quantity`] = 'positive';
    } else if (l.description === undefined) {
      // A line started for a contract item and not finished: the item is missing.
      e[`progress.${i}.item`] = 'required';
      if (!positive(l.quantity)) e[`progress.${i}.quantity`] = 'positive';
    } else if (!(l.description ?? '').trim()) {
      e[`progress.${i}.description`] = 'required';                  // no contract item: the foreman's words are the line
    } else if (l.quantity.trim() !== '') {
      e[`progress.${i}.item`] = 'required';                         // a quantity needs a contract item until the check step is on
    }
    if ((l.description ?? '').length > 500) e[`progress.${i}.description`] = 'long';
  });
  f.idle.forEach((l, i) => {
    const m = Number(l.minutes);
    if (!/^\d+$/.test(l.minutes.trim()) || m < 1 || m > 1440) e[`idle.${i}.minutes`] = 'minutes';
    if (!l.reasonId) e[`idle.${i}.reason`] = 'required';
  });
  f.consumables.forEach((l, i) => {
    if (!l.stockItemId) e[`consumables.${i}.item`] = 'required';
    if (!positive(l.quantity)) e[`consumables.${i}.quantity`] = 'positive';
  });
  return e;
}

/** Working minutes between start and end (an end before the start crosses midnight), as the database computes it. */
export function workingMinutes(start: string, end: string): number | null {
  const m = (t: string) => { const x = /^(\d{2}):(\d{2})$/.exec(t); return x ? Number(x[1]) * 60 + Number(x[2]) : null; };
  const a = m(start); const b = m(end);
  return a === null || b === null ? null : (b - a + 1440) % 1440;
}

export function siteReportDraftInput(
  f: SiteReportForm,
  base: { id?: string | null; expectedRevision?: string | null; clientRequestId?: string | null; workOrderId: string; workDate: string; variantId?: string | null },
): DsrDraftInput {
  return {
    ...base,
    startTime: f.startTime || null,
    endTime: f.endTime || null,
    weatherId: f.weatherId || null,
    weatherNote: f.weatherNote.trim() || null,
    note: f.note.trim() || null,
    // A crew wins: one report carries one link (the database refuses both).
    crewId: f.crewId || null,
    personId: f.crewId ? null : f.personId || null,
    areaId: f.areaId || null,
    ...(f.foremanPersonId !== undefined ? { foremanPersonId: f.foremanPersonId || null } : {}),
    // A line the author removed is left out: the server keeps it removed, with its reported quantity. A restored line goes back in with a quantity.
    progress: f.progress.filter((l) => !l.removed).map((l) => ({
      ...(l.id ? { id: l.id } : {}),
      ...(l.workOrderLineId ? { workOrderLineId: l.workOrderLineId } : {}),
      subStage: l.subStage.trim() || null,
      ...(l.quantity.trim() ? { quantity: l.quantity.trim() } : {}),
      description: (l.description ?? '').trim() || null,   // an empty description is sent as null, so it can be cleared
      ...(l.sectionId !== undefined ? { sectionId: l.sectionId || null } : {}),
    })),
    idle: f.idle.map((l) => ({ minutes: Number(l.minutes), reasonId: l.reasonId })),
    consumables: f.consumables.map((l) => ({ stockItemId: l.stockItemId, quantity: l.quantity.trim(), ...(l.workOrderLineId ? { workOrderLineId: l.workOrderLineId } : {}) })),
  };
}

// ── Comparing two copies of a report (server vs this device) ─────────────────
const num = (v: string) => { const n = Number(v.trim()); return Number.isFinite(n) ? String(n) : v.trim(); };

/** What the server would store from a form: trimmed text, numbers without trailing zeros, one link (a crew wins). */
function canonical(f: SiteReportForm) {
  return {
    startTime: f.startTime, endTime: f.endTime, weatherId: f.weatherId, weatherNote: f.weatherNote.trim(), note: f.note.trim(),
    crewId: f.crewId, personId: f.crewId ? '' : f.personId, areaId: f.areaId, foremanPersonId: f.foremanPersonId ?? '',
    progress: f.progress.map((l) => ({ id: l.id ?? '', i: l.workOrderLineId, s: l.subStage.trim(), q: num(l.quantity), sec: l.sectionId ?? '', d: (l.description ?? '').trim(), x: l.removed ? 1 : 0 })),
    idle: f.idle.map((l) => ({ m: num(l.minutes), r: l.reasonId })),
    consumables: f.consumables.map((l) => ({ i: l.stockItemId, q: num(l.quantity), w: l.workOrderLineId ?? '' })),
  };
}

/** True when both forms would store the same report. Used to tell "my write landed" from "someone else's write". */
export function sameSiteReportContent(a: SiteReportForm, b: SiteReportForm): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

export type SiteReportDiffKey = 'startTime' | 'endTime' | 'weatherId' | 'weatherNote' | 'note' | 'crewId' | 'personId' | 'areaId' | 'foremanPersonId' | 'progress' | 'idle' | 'consumables';

/** The parts of the report that differ, in screen order, for the compare list. */
export function siteReportDiff(mine: SiteReportForm, theirs: SiteReportForm): SiteReportDiffKey[] {
  const x = canonical(mine) as Record<string, unknown>;
  const y = canonical(theirs) as Record<string, unknown>;
  return (['startTime', 'endTime', 'weatherId', 'weatherNote', 'note', 'crewId', 'personId', 'areaId', 'foremanPersonId', 'progress', 'idle', 'consumables'] as const)
    .filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]));
}

/** What a stored line is matched on: the contract item and the stage, or for a line without an item its description. */
const lineMatchKey = (l: FormLine) => (l.workOrderLineId ? `i|${l.workOrderLineId}|${l.subStage.trim()}` : `d|${(l.description ?? '').trim()}`);

/**
 * A draft stored on this device before the release has no line ids. A position alone never gives an id. A stored line takes the id of a line the
 * server holds now (not removed) with the same contract item and stage, or for a line without an item the same description. When several lines share
 * the key they match in order, but only when both sides hold the same number of them. Otherwise they get none and stay new lines: the database then
 * refuses the save, and the draft stays on the device. A stored line that already has an id keeps it.
 */
export function attachLineIds(stored: SiteReportForm, server: SiteReportForm): SiteReportForm {
  if (stored.progress.every((l) => l.id !== undefined) || stored.progress.length === 0) return stored;
  const taken = new Set(stored.progress.map((l) => l.id).filter((id): id is string => id !== undefined));
  const serverByKey = new Map<string, string[]>();
  for (const l of server.progress) {
    if (l.removed || l.id === undefined || taken.has(l.id)) continue;
    const key = lineMatchKey(l);
    serverByKey.set(key, [...(serverByKey.get(key) ?? []), l.id]);
  }
  const storedCount = new Map<string, number>();
  for (const l of stored.progress) if (l.id === undefined) storedCount.set(lineMatchKey(l), (storedCount.get(lineMatchKey(l)) ?? 0) + 1);
  const used = new Map<string, number>();
  return {
    ...stored,
    progress: stored.progress.map((l) => {
      if (l.id !== undefined) return l;
      const key = lineMatchKey(l);
      const candidates = serverByKey.get(key) ?? [];
      if (candidates.length === 0 || candidates.length !== storedCount.get(key)) return l;
      const n = used.get(key) ?? 0;
      used.set(key, n + 1);
      return { ...l, id: candidates[n] };
    }),
  };
}
