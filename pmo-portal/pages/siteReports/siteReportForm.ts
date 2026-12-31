import type { DsrDraftInput, DsrReportDetail } from '@/src/lib/db/dailySiteReports';
import type { LineColumn } from '@/src/lib/db/dsrLineColumns';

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
   * `subArea`, `scopeOfWork`, `remark` and `extra` (migration 3187) are the standard fields and the values of the organisation's columns, keyed by column
   * id. They are optional: a draft stored before the release has none, and a key a line does not carry is left out of the save, so the stored value stays.
   */
  progress: FormLine[];
  idle: { minutes: string; reasonId: string }[];
  consumables: { stockItemId: string; quantity: string; workOrderLineId?: string }[];
  /** The checker's one reason for the changes of a check (REQ-18). Kept with the device copy so an interruption does not lose it; never part of the report's content. */
  checkReason?: string;
}

export interface FormLine {
  id?: string; workOrderLineId: string; subStage: string; quantity: string; sectionId?: string; description?: string;
  reportedQuantity?: string | null; reportedUnit?: string | null; removed?: boolean; origin?: 'author' | 'checker';
  /** The unit of a line without a contract item that has a quantity (the check step is on). A line with an item takes its unit from the item. */
  unit?: string;
  subArea?: string; scopeOfWork?: string; remark?: string; extra?: Record<string, string>;
  /**
   * Set on a line the checker added, just before the save that sends it goes out. It holds what was SENT (item, words, quantity) and the ids the server held
   * before, so a stored line with that content and an id not in `before` is this line's, whatever the person typed since, and also after a reload (the
   * device copy keeps it). Never sent to the server and never a difference.
   */
  sent?: { item: string; description: string; quantity: string; before: string[] };
}

export type SiteReportFormErrors = Partial<Record<string, string>>;

export const EMPTY_SITE_REPORT_FORM: SiteReportForm = {
  startTime: '', endTime: '', weatherId: '', weatherNote: '', note: '', crewId: '', personId: '', areaId: '', progress: [], idle: [], consumables: [],
};

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : '');

/** The values of the organisation's columns as the form holds them: text, empty values left out. Undefined when the line has none. */
const extraOf = (x: Record<string, string | number | null> | null | undefined): Record<string, string> | undefined => {
  const entries = Object.entries(x ?? {}).filter(([, v]) => v !== null && v !== undefined && String(v) !== '').map(([k, v]) => [k, String(v)] as const);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
};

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
      ...(!l.work_order_line_id && l.unit ? { unit: l.unit } : {}),
      ...(l.reported_at ? { reportedQuantity: l.reported_quantity === null || l.reported_quantity === undefined ? null : String(l.reported_quantity), reportedUnit: l.reported_unit ?? null } : {}),
      ...(l.removed ? { removed: true } : {}),
      ...(l.origin === 'checker' ? { origin: 'checker' as const } : {}),
      ...(l.sub_area ? { subArea: l.sub_area } : {}),
      ...(l.scope_of_work ? { scopeOfWork: l.scope_of_work } : {}),
      ...(l.remark ? { remark: l.remark } : {}),
      ...(extraOf(l.extra) ? { extra: extraOf(l.extra) } : {}),
    })),
    idle: d.idle.map((l) => ({ minutes: String(l.minutes), reasonId: l.reason_id })),
    consumables: d.consumables.map((l) => ({ stockItemId: l.stock_item_id, quantity: String(l.quantity), ...(l.work_order_line_id ? { workOrderLineId: l.work_order_line_id } : {}) })),
  };
}

const QTY = /^\d{1,11}(\.\d{1,3})?$/;
const positive = (v: string) => QTY.test(v.trim()) && Number(v) > 0;

const NUMBER = /^-?\d{1,15}([.,]\d{1,6})?$/;
/** A number typed in a column: "6.5" and "6,5" are the same value, as in the quantity field's two languages. Null when it is no number. */
export const columnNumber = (v: string): string | null => (NUMBER.test(v.trim()) ? v.trim().replace(',', '.') : null);

/**
 * Keys: `progress.<i>.item`, `progress.<i>.quantity`, `idle.<i>.minutes`, `idle.<i>.reason`, `consumables.<i>.item|quantity`, and for the fields of
 * migration 3187 `progress.<i>.subArea|scopeOfWork|remark` and `progress.<i>.extra.<column id>`. The columns are optional: without them
 * only the standard fields are checked, and the database checks the values of the columns.
 */
export function validateSiteReportForm(f: SiteReportForm, columns: LineColumn[] = [], opts: { quantityWithoutItem?: boolean } = {}): SiteReportFormErrors {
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
      if (!opts.quantityWithoutItem) e[`progress.${i}.item`] = 'required';   // a quantity needs a contract item until the check step is on
      else {
        if (!positive(l.quantity)) e[`progress.${i}.quantity`] = 'positive';
        if (!(l.unit ?? '').trim()) e[`progress.${i}.unit`] = 'required';
      }
    }
    if ((l.description ?? '').length > 500) e[`progress.${i}.description`] = 'long';
    if ((l.subArea ?? '').trim().length > 200) e[`progress.${i}.subArea`] = 'long200';
    if ((l.scopeOfWork ?? '').trim().length > 200) e[`progress.${i}.scopeOfWork`] = 'long200';
    if ((l.remark ?? '').trim().length > 500) e[`progress.${i}.remark`] = 'long';
    for (const c of columns) {
      if (c.archived_at) continue;                                   // an archived column is not offered, its value is only carried
      const v = (l.extra?.[c.id] ?? '').trim();
      if (v === '') continue;                                        // every value is optional
      if (c.kind === 'number' && columnNumber(v) === null) e[`progress.${i}.extra.${c.id}`] = 'number';
      else if (c.kind === 'text' && v.length > 200) e[`progress.${i}.extra.${c.id}`] = 'long200';
    }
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
  columns: LineColumn[] = [],
): DsrDraftInput {
  const numberColumns = new Set(columns.filter((c) => c.kind === 'number').map((c) => c.id));
  // A value of a number column goes as a number, with a dot, whichever separator was typed. Any other value goes as typed, trimmed.
  const sendValue = (id: string, v: string): string | number | null => {
    const t = v.trim();
    if (t === '') return null;
    const n = numberColumns.has(id) ? columnNumber(t) : null;
    return n === null ? t : Number(n);
  };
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
      ...(!l.workOrderLineId && l.quantity.trim() && (l.unit ?? '').trim() ? { unit: (l.unit ?? '').trim() } : {}),
      description: (l.description ?? '').trim() || null,   // an empty description is sent as null, so it can be cleared
      ...(l.sectionId !== undefined ? { sectionId: l.sectionId || null } : {}),
      // An empty value is sent as null so it can be cleared. A key the line does not carry is left out, so the stored value stays.
      ...(l.subArea !== undefined ? { subArea: l.subArea.trim() || null } : {}),
      ...(l.scopeOfWork !== undefined ? { scopeOfWork: l.scopeOfWork.trim() || null } : {}),
      ...(l.remark !== undefined ? { remark: l.remark.trim() || null } : {}),
      ...(l.extra !== undefined ? { extra: Object.fromEntries(Object.entries(l.extra).map(([k, v]) => [k, sendValue(k, v)])) } : {}),
    })),
    idle: f.idle.map((l) => ({ minutes: Number(l.minutes), reasonId: l.reasonId })),
    consumables: f.consumables.map((l) => ({ stockItemId: l.stockItemId, quantity: l.quantity.trim(), ...(l.workOrderLineId ? { workOrderLineId: l.workOrderLineId } : {}) })),
  };
}

// ── Comparing two copies of a report (server vs this device) ─────────────────
const num = (v: string) => { const n = Number(v.trim()); return Number.isFinite(n) ? String(n) : v.trim(); };

/** What the server would store from a form: trimmed text, numbers without trailing zeros, one link (a crew wins). */
function canonical(f: SiteReportForm, noId: ReadonlySet<number> = new Set()) {
  return {
    startTime: f.startTime, endTime: f.endTime, weatherId: f.weatherId, weatherNote: f.weatherNote.trim(), note: f.note.trim(),
    crewId: f.crewId, personId: f.crewId ? '' : f.personId, areaId: f.areaId, foremanPersonId: f.foremanPersonId ?? '',
    progress: f.progress.map((l, n) => ({ id: noId.has(n) ? '' : l.id ?? '', i: l.workOrderLineId, s: l.subStage.trim(), q: num(l.quantity), u: (l.unit ?? '').trim(), sec: l.sectionId ?? '', d: (l.description ?? '').trim(), x: l.removed ? 1 : 0,
      sa: (l.subArea ?? '').trim(), sc: (l.scopeOfWork ?? '').trim(), rm: (l.remark ?? '').trim(),
      // A number written 6.0 and the stored 6 are one value, so a save that landed is not mistaken for someone else's.
      ex: Object.entries(l.extra ?? {}).map(([k, v]) => [k, v.trim() === '' ? '' : num(v.trim().replace(/^(-?\d+),(\d+)$/, '$1.$2'))] as const).filter(([, v]) => v !== '').sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) })),
    idle: f.idle.map((l) => ({ m: num(l.minutes), r: l.reasonId })),
    consumables: f.consumables.map((l) => ({ i: l.stockItemId, q: num(l.quantity), w: l.workOrderLineId ?? '' })),
  };
}

/** True when both forms would store the same report. Used to tell "my write landed" from "someone else's write". */
export function sameSiteReportContent(a: SiteReportForm, b: SiteReportForm): boolean {
  const [x, y] = canonicalPair(a, b);
  return JSON.stringify(x) === JSON.stringify(y);
}

/** A line the author just added has no id until the server stores it. At that position the ids are not compared, so a save that landed is not a conflict. */
function canonicalPair(a: SiteReportForm, b: SiteReportForm) {
  const noId = new Set<number>();
  a.progress.forEach((l, n) => { if (l.id === undefined || b.progress[n]?.id === undefined) noId.add(n); });
  return [canonical(a, noId), canonical(b, noId)] as const;
}

export type SiteReportDiffKey = 'startTime' | 'endTime' | 'weatherId' | 'weatherNote' | 'note' | 'crewId' | 'personId' | 'areaId' | 'foremanPersonId' | 'progress' | 'idle' | 'consumables';

/** The parts of the report that differ, in screen order, for the compare list. */
export function siteReportDiff(mine: SiteReportForm, theirs: SiteReportForm): SiteReportDiffKey[] {
  const [cx, cy] = canonicalPair(mine, theirs);
  const x = cx as Record<string, unknown>;
  const y = cy as Record<string, unknown>;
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
