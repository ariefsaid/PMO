import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { asLoose, UUID_RE } from './looseClient.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import { validateArgs } from './catalog/validateArgs.ts';

type Obj = Record<string, unknown>;
const action = CATALOG.actions.find((a) => a.name === 'save_timesheet_week')!;
const object = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const uuidOrNull = (v: unknown) => v === null || typeof v === 'string' && UUID_RE.test(v);
const note = (v: unknown) => v === null || typeof v === 'string';
const baseKeys = ['project_id', 'entry_date', 'hours', 'notes'];
const extra = ['id', 'work_order_id', 'discipline_id', 'original_work_order_id', 'original_discipline_id', 'original_hours', 'original_notes'];
const preimageOnly = ['id', 'discipline_id', 'original_work_order_id', 'original_discipline_id', 'original_hours', 'original_notes'];
const failure = 'Unable to prepare this timesheet. Open the week in Timesheets, check the cells, and try again.';
const attributionFailure = 'Unable to change an existing timesheet cell work order here. Open the week in Timesheets to change it.';
const lookupFailure = {
  en: 'Unable to confirm this work order. Open Timesheets (/timesheets) to enter it there.',
  id: 'Tidak dapat memastikan SPK ini. Buka Lembar waktu (/timesheets) untuk mengisinya di sana.',
} as const;
const summaryFailure = {
  en: 'The work order choices cannot be shown fully here. Open Timesheets (/timesheets) to enter them there.',
  id: 'Pilihan SPK tidak dapat ditampilkan lengkap di sini. Buka Lembar waktu (/timesheets) untuk mengisinya di sana.',
} as const;
const languageOf = (ctx: DeputyContext): 'en' | 'id' => ctx.language === 'id' ? 'id' : 'en';
const sameId = (a: unknown, b: unknown) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
const cleanLabel = (v: unknown) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';

interface ResolvedWorkOrder { id: string; label: string }
interface AttributedCell { date: string; workOrderId: string; label: string }

async function resolveWorkOrder(client: ReturnType<typeof asLoose>, ctx: DeputyContext, entry: Obj): Promise<ResolvedWorkOrder | null> {
  if (!ctx.orgId || typeof entry.work_order_id !== 'string' || typeof entry.project_id !== 'string') return null;
  try {
    const result = await client.from('work_orders')
      .select('id,org_id,project_id,status,wo_number,title')
      .eq('id', entry.work_order_id)
      .eq('project_id', entry.project_id)
      .eq('org_id', ctx.orgId)
      .maybeSingle();
    if (result.error || !object(result.data)) return null;
    const wo = result.data;
    if (typeof wo.id !== 'string' || !sameId(wo.id, entry.work_order_id)
      || !sameId(wo.project_id, entry.project_id) || !sameId(wo.org_id, ctx.orgId)) return null;
    if (typeof wo.status !== 'string' || !wo.status.trim() || wo.status.trim().toLowerCase() === 'cancelled') return null;
    if (wo.wo_number !== null && wo.wo_number !== undefined && typeof wo.wo_number !== 'string') return null;
    if (wo.title !== null && wo.title !== undefined && typeof wo.title !== 'string') return null;
    const label = cleanLabel(wo.wo_number) || cleanLabel(wo.title);
    if (!label || label.includes(';')) return null;
    return { id: wo.id, label };
  } catch { return null; }
}

function summarizeTimesheet(args: Obj, cells: AttributedCell[], ctx: DeputyContext): string | null {
  const language = languageOf(ctx);
  const base = action.summary[language].replace(/\{([^}]+)\}/g, (_, key: string) => String(args[key] ?? ''));
  if (cells.length === 0) return base;
  const byId = new Map<string, string>();
  for (const cell of cells) {
    const key = cell.workOrderId.toLowerCase();
    const prior = byId.get(key);
    if (prior !== undefined && prior !== cell.label) return null;
    byId.set(key, cell.label);
  }
  if (new Set(byId.values()).size !== byId.size) return null;
  const dateToId = new Map<string, string>();
  for (const cell of cells) {
    const key = cell.workOrderId.toLowerCase();
    const prior = dateToId.get(cell.date);
    if (prior !== undefined && prior !== key) return null;
    dateToId.set(cell.date, key);
  }
  const groups = new Map<string, { label: string; dates: Set<string> }>();
  for (const cell of cells) {
    const key = cell.workOrderId.toLowerCase();
    const group = groups.get(key) ?? { label: cell.label, dates: new Set<string>() };
    group.dates.add(cell.date);
    groups.set(key, group);
  }
  const ordered = [...groups.values()]
    .map((group) => ({ label: group.label, dates: [...group.dates].sort() }))
    .sort((a, b) => a.dates[0].localeCompare(b.dates[0]) || a.label.localeCompare(b.label));
  const summary = `${base} · SPK: ${ordered.map((group) => `${group.label} ${group.dates.join(', ')}`).join('; ')}`;
  return summary.length <= 120 ? summary : null;
}

export function validateTimesheetPrepared(input: unknown): { ok: true; value: Obj } | { ok: false; error: string } {
  if (!object(input) || !Array.isArray(input.entries)) return { ok: false, error: failure };
  const entries: Obj[] = [];
  const basic: Obj[] = [];
  const seen = new Set<string>();
  for (const item of input.entries) {
    if (!object(item) || Object.keys(item).some((k) => ![...baseKeys, ...extra].includes(k))) return { ok: false, error: failure };
    const base = Object.fromEntries(baseKeys.filter((k) => k in item).map((k) => [k, item[k]]));
    const key = `${String(item.project_id).toLowerCase()}:${item.entry_date}`;
    if (seen.has(key)) return { ok: false, error: failure };
    seen.add(key);
    const hasPreimage = preimageOnly.some((k) => k in item);
    if (hasPreimage) {
      if (!input.timesheet || extra.some((k) => !(k in item)) || typeof item.id !== 'string' || !UUID_RE.test(item.id) || !uuidOrNull(item.work_order_id) || !uuidOrNull(item.discipline_id) || item.work_order_id !== item.original_work_order_id || item.discipline_id !== item.original_discipline_id || typeof item.original_hours !== 'number' || !Number.isFinite(item.original_hours) || !note(item.original_notes) || !note(item.notes)) return { ok: false, error: failure };
      entries.push({ ...base, ...Object.fromEntries(extra.map((k) => [k, item[k]])) });
      const modelBase = { ...base };
      if (modelBase.notes === item.original_notes) delete modelBase.notes;
      basic.push(modelBase);
    } else {
      if ('work_order_id' in item && (typeof item.work_order_id !== 'string' || !UUID_RE.test(item.work_order_id))) return { ok: false, error: failure };
      const entry = { ...base, ...('work_order_id' in item ? { work_order_id: item.work_order_id } : {}) };
      entries.push(entry);
      basic.push(entry);
    }
  }
  const check = validateArgs(action.args, { ...input, entries: basic });
  if (!check.ok) return { ok: false, error: check.problems.join('; ') };
  return { ok: true, value: { ...check.value, entries } };
}

export async function prepareTimesheet(args: Obj, ctx: DeputyContext): Promise<{ ok: true; value: Obj; summary?: string } | { ok: false; error: { error: string } }> {
  const fail = (error = failure) => ({ ok: false as const, error: { error } });
  const checked = validateTimesheetPrepared(args);
  if (!checked.ok) return fail();
  const entries = args.entries as Obj[];
  const language = languageOf(ctx);
  try {
    const client = asLoose(ctx.supabase);
    const matches = new Map<string, Obj>();
    if (args.timesheet) {
      const sheet = await client.from('timesheets').select('id').eq('id', args.timesheet).eq('org_id', ctx.orgId).eq('user_id', ctx.userId).eq('status', 'Draft').eq('week_start_date', args.weekStart).maybeSingle();
      if (sheet.error || !sheet.data || !ctx.orgId || !ctx.userId) return fail();
      // Query only the requested cells. A bounded project list keeps the URL short.
      // One more row than requested is enough to establish ambiguity even if the
      // response is truncated. The largest limit is below the API's 1000-row cap.
      const days = new Map<string, string[]>();
      for (const entry of entries) {
        const day = String(entry.entry_date);
        const projects = days.get(day) ?? [];
        projects.push(String(entry.project_id).toLowerCase());
        days.set(day, projects);
      }
      for (const [day, projects] of days) {
        for (let start = 0; start < projects.length; start += 50) {
          const ids = projects.slice(start, start + 50);
          const query = client.from('timesheet_entries')
            .select('id,project_id,entry_date,hours,notes,work_order_id,discipline_id')
            .eq('timesheet_id', args.timesheet);
          const scope = ids.length === 1 ? query.eq('project_id', ids[0]) : query.in('project_id', ids);
          const result = await scope.eq('entry_date', day).limit(ids.length + 1);
          if (result.error || !Array.isArray(result.data) || result.data.length > ids.length) return fail();
          for (const row of result.data) {
            if (!object(row) || typeof row.project_id !== 'string' || !ids.includes(row.project_id) || row.entry_date !== day) return fail();
            const key = `${row.project_id}:${day}`;
            if (matches.has(key)) return fail();
            matches.set(key, row);
          }
        }
      }
    }
    const prepared: Obj[] = [];
    const attributed: AttributedCell[] = [];
    const resolved = new Map<string, ResolvedWorkOrder | null>();
    for (const entry of entries) {
      const row = matches.get(`${String(entry.project_id).toLowerCase()}:${entry.entry_date}`);
      if (!row) {
        if (entry.work_order_id !== undefined) {
          const key = `${String(entry.project_id).toLowerCase()}:${String(entry.work_order_id).toLowerCase()}`;
          let workOrder = resolved.get(key);
          if (workOrder === undefined) {
            workOrder = await resolveWorkOrder(client, ctx, entry);
            resolved.set(key, workOrder);
          }
          if (!workOrder) return fail(lookupFailure[language]);
          attributed.push({ date: String(entry.entry_date), workOrderId: workOrder.id, label: workOrder.label });
        }
        prepared.push({ ...entry });
        continue;
      }
      if (entry.work_order_id !== undefined && !sameId(entry.work_order_id, row.work_order_id)) return fail(attributionFailure);
      prepared.push({ ...entry, notes: entry.notes ?? row.notes, id: row.id, work_order_id: row.work_order_id, discipline_id: row.discipline_id, original_work_order_id: row.work_order_id, original_discipline_id: row.discipline_id, original_hours: row.hours, original_notes: row.notes });
    }
    const validated = validateTimesheetPrepared({ ...args, entries: prepared });
    if (!validated.ok) return fail();
    if (attributed.length === 0) return { ok: true, value: validated.value };
    const summary = summarizeTimesheet(validated.value, attributed, ctx);
    if (summary === null) return fail(summaryFailure[language]);
    return { ok: true, value: validated.value, summary };
  } catch { return fail(); }
}
