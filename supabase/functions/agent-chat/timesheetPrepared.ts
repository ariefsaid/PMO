import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { asLoose, UUID_RE } from './looseClient.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import { validateArgs } from './catalog/validateArgs.ts';

type Obj = Record<string, unknown>;
const action = CATALOG.actions.find((a) => a.name === 'save_timesheet_week')!;
const object = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const uuidOrNull = (v: unknown) => v === null || typeof v === 'string' && UUID_RE.test(v);
const note = (v: unknown) => v === null || typeof v === 'string';
const extra = ['id', 'work_order_id', 'discipline_id', 'original_work_order_id', 'original_discipline_id', 'original_hours', 'original_notes'];
const failure = 'Unable to prepare this timesheet. Open the week in Timesheets, check the cells, and try again.';

export function validateTimesheetPrepared(input: unknown): { ok: true; value: Obj } | { ok: false; error: string } {
  if (!object(input) || !Array.isArray(input.entries)) return { ok: false, error: failure };
  const entries: Obj[] = [];
  const basic: Obj[] = [];
  const seen = new Set<string>();
  for (const item of input.entries) {
    if (!object(item) || Object.keys(item).some((k) => !['project_id', 'entry_date', 'hours', 'notes', ...extra].includes(k))) return { ok: false, error: failure };
    const base = Object.fromEntries(['project_id', 'entry_date', 'hours', 'notes'].filter((k) => k in item).map((k) => [k, item[k]]));
    const key = `${String(item.project_id).toLowerCase()}:${item.entry_date}`;
    if (seen.has(key)) return { ok: false, error: failure };
    seen.add(key);
    const hasExtra = extra.some((k) => k in item);
    if (hasExtra) {
      if (!input.timesheet || extra.some((k) => !(k in item)) || typeof item.id !== 'string' || !UUID_RE.test(item.id) || !uuidOrNull(item.work_order_id) || !uuidOrNull(item.discipline_id) || item.work_order_id !== item.original_work_order_id || item.discipline_id !== item.original_discipline_id || typeof item.original_hours !== 'number' || !Number.isFinite(item.original_hours) || !note(item.original_notes) || !note(item.notes)) return { ok: false, error: failure };
      entries.push({ ...base, ...Object.fromEntries(extra.map((k) => [k, item[k]])) });
    } else entries.push(base);
    const modelBase = { ...base };
    if (hasExtra && modelBase.notes === item.original_notes) delete modelBase.notes;
    basic.push(modelBase);
  }
  const check = validateArgs(action.args, { ...input, entries: basic });
  if (!check.ok) return { ok: false, error: check.problems.join('; ') };
  return { ok: true, value: { ...check.value, entries } };
}

export async function prepareTimesheet(args: Obj, ctx: DeputyContext): Promise<{ ok: true; value: Obj } | { ok: false; error: { error: string } }> {
  const fail = () => ({ ok: false as const, error: { error: failure } });
  const checked = validateTimesheetPrepared(args);
  if (!checked.ok) return fail();
  const entries = args.entries as Obj[];
  if (!args.timesheet) return { ok: true, value: args };
  try {
    const client = asLoose(ctx.supabase);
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
    const matches = new Map<string, Obj>();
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
    const prepared: Obj[] = [];
    for (const entry of entries) {
      const row = matches.get(`${String(entry.project_id).toLowerCase()}:${entry.entry_date}`);
      if (!row) { prepared.push({ ...entry }); continue; }
      prepared.push({ ...entry, notes: entry.notes ?? row.notes, id: row.id, work_order_id: row.work_order_id, discipline_id: row.discipline_id, original_work_order_id: row.work_order_id, original_discipline_id: row.discipline_id, original_hours: row.hours, original_notes: row.notes });
    }
    const validated = validateTimesheetPrepared({ ...args, entries: prepared });
    return validated.ok ? { ok: true, value: validated.value } : fail();
  } catch { return fail(); }
}
