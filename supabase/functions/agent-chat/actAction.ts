import type { AgentAction, DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import { actionVisible } from './catalog/visible.ts';
import { validateArgs } from './catalog/validateArgs.ts';
import { runCatalogAction } from './catalog/actRunner.ts';
import { writeRefusal } from './featureSwitches.ts';
import { asLoose, readOne, type RpcClient } from './looseClient.ts';
import { BASE_ACTION_BY_NAME } from './actionCatalog.ts';
import { dispatchActionForced } from './confirmedAction.ts';
import { runStockDraft } from './catalog/customs/stockDraft.ts';
import { runExpenseClaim } from './catalog/customs/expenseClaim.ts';
import { removedLinesSentence, withStoredLineIds, type StoredLine } from './catalog/siteLines.ts';
import { prepareTimesheet, validateTimesheetPrepared } from './timesheetPrepared.ts';

type ActInput = { name: string; args: Record<string, unknown> };
const lookup = (name: string) => CATALOG.actions.find((action) => action.name === name);
type ExistingAction = AgentAction & { validate: (input: unknown) => { ok: true; value: unknown } | { ok: false; error: string }; summarize?: (input: never) => string };
const existing = (target: string) => BASE_ACTION_BY_NAME.get(target) as ExistingAction | undefined;
/** The app's `routeTaskWrite` rule, server side: the same DB predicate RLS and adapter-dispatch use (`task_domain_externally_owned`). Fails closed. */
const EXTERNAL_TASKS_REFUSAL = 'Tasks for this project are managed in the connected task tool. Create the task in the app, on the project page.';
async function tasksMasteredExternally(supabase: unknown, projectId: unknown): Promise<'external' | 'pmo' | 'unknown'> {
  if (typeof projectId !== 'string') return 'unknown';
  try {
    const { data, error } = await (supabase as RpcClient).rpc('task_domain_externally_owned', { p_project_id: projectId });
    if (error || typeof data !== 'boolean') return 'unknown';
    return data ? 'external' : 'pmo';
  } catch { return 'unknown'; }
}
const legacyTarget = (target: string) => ['create_activity', 'update_task_status', 'draft_invoice', 'remind_overdue', 'create_automation'].includes(target);
function validate(input: unknown): { ok: true; value: ActInput } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'Invalid action request.' };
  const record = input as Record<string, unknown>;
  if (Object.keys(record).some((key) => key !== 'name' && key !== 'args') || typeof record.name !== 'string') return { ok: false, error: 'Invalid action request.' };
  const action = lookup(record.name);
  if (!action) return { ok: false, error: 'Unknown action.' };
  const result = validateArgs(action.args, record.args);
  if (!result.ok) return { ok: false, error: result.problems.join('; ') };
  if (action.kind === 'custom' && legacyTarget(action.target)) {
    const target = existing(action.target);
    if (!target) return { ok: false, error: 'Action unavailable.' };
    const checked = target.validate(result.value);
    if (!checked.ok) return checked;
    return { ok: true, value: { name: action.name, args: checked.value as Record<string, unknown> } };
  }
  return { ok: true, value: { name: action.name, args: result.value } };
}

function validatePrepared(input: unknown): { ok: true; value: ActInput } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'Invalid action request.' };
  const record = input as Record<string, unknown>;
  if (Object.keys(record).some((key) => key !== 'name' && key !== 'args') || typeof record.name !== 'string') return { ok: false, error: 'Invalid action request.' };
  const action = lookup(record.name);
  if (action?.name === 'save_timesheet_week') {
    const checked = validateTimesheetPrepared(record.args);
    return checked.ok ? { ok: true, value: { name: action.name, args: checked.value } } : checked;
  }
  if (!action || action.kind !== 'custom' || !legacyTarget(action.target)) return validate(input);
  const target = existing(action.target);
  if (!target) return { ok: false, error: 'Action unavailable.' };
  const checked = target.validatePrepared ? target.validatePrepared(record.args) : target.validate(record.args);
  return checked.ok ? { ok: true, value: { name: action.name, args: checked.value as Record<string, unknown> } } : checked;
}

export const actAction: AgentAction & { validate: typeof validate; summarize: (input: unknown) => string } = {
  name: 'act',
  description: 'Prepare a supported draft or submission for confirmation.',
  inputSchema: { type: 'object', properties: { name: { type: 'string' }, args: { type: 'object' } }, required: ['name', 'args'], additionalProperties: false },
  surfaces: ['agent'],
  confirm: true,
  validate,
  validatePrepared,
  needsApproval: (input) => !lookup((input as ActInput).name)?.autoApprove,
  summarize: () => 'Prepare this change.',
  prepare: async (input, ctx) => {
    const result = validate(input);
    if (!result.ok) return { ok: false, error: { error: result.error } };
    const action = lookup(result.value.name)!;
    if (!actionVisible(action, { role: ctx.role ?? null, switches: ctx.featureSwitches })) return { ok: false, error: { error: 'Action unavailable.' } };
    if (action.kind === 'custom' && legacyTarget(action.target)) {
      const target = existing(action.target);
      if (!target) return { ok: false, error: { error: 'Action unavailable.' } };
      if (target.prepare) {
        const prepared = await target.prepare(result.value.args, ctx);
        return prepared.ok ? { ok: true, value: { name: action.name, args: prepared.value }, summary: prepared.summary } : prepared;
      }
      return { ok: true, value: result.value, summary: target.summarize?.(result.value.args as never) ?? action.summary.en };
    }
    if (action.name === 'save_timesheet_week') {
      const prepared = await prepareTimesheet(result.value.args, ctx);
      if (!prepared.ok) return prepared;
      result.value.args = prepared.value;
      if (prepared.summary) return { ok: true, value: result.value, summary: prepared.summary };
    }
    if (action.name === 'create_task') {
      const route = await tasksMasteredExternally(ctx.supabase, result.value.args.project);
      if (route === 'external') return { ok: false, error: { error: EXTERNAL_TASKS_REFUSAL } };
      if (route === 'unknown') return { ok: false, error: { error: 'Unable to resolve the request.' } };
    }
    let removedLines: StoredLine[] = [];
    if (action.name === 'save_site_report_draft') {
      // The revision the approval is based on is read here, from the stored report, never taken from the model. Changing an existing report without one is refused by the database.
      const { expectedRevision: _ignored, ...rest } = result.value.args;
      if (typeof rest.report === 'string') {
        let revision: unknown = null;
        try {
          const row = await readOne<Record<string, unknown>>(asLoose(ctx.supabase).from('daily_site_reports').select('updated_at').eq('id', rest.report).maybeSingle());
          revision = row?.updated_at;
        } catch { revision = null; }
        if (typeof revision !== 'string' || !revision) return { ok: false, error: { error: 'Unable to resolve the request.' } };
        let progress = (Array.isArray(rest.progress) ? rest.progress : []) as Record<string, unknown>[];
        try {
          const stored = await (asLoose(ctx.supabase).from('dsr_progress_lines').select('id, position, work_order_line_id, description, removed, sub_stage, section_id, work_order_lines(boq_items(item_code, description))').eq('report_id', rest.report).order('position').limit(500) as unknown as Promise<{ data: StoredLine[] | null; error: unknown }>);   // bounded: the lines of one report; a report holds far fewer than 500
          if (!stored.error && Array.isArray(stored.data)) {
            const named = stored.data.map((line) => {
              const item = (line as { work_order_lines?: { boq_items?: { item_code?: string; description?: string } | null } | null }).work_order_lines?.boq_items;
              return { ...line, name: item?.description ? [item.item_code, item.description].filter(Boolean).join(' · ') : null };
            });
            const merged = withStoredLineIds(progress, named);
            if (!merged) return { ok: false, error: { error: 'Each new progress line needs a contract item and a quantity.' } };
            progress = merged.lines;
            removedLines = merged.removed;
          }
        } catch { /* the database refuses a save that would drop a reported quantity */ }
        result.value.args = { ...rest, progress, expectedRevision: revision };
      } else {
        if (Array.isArray(rest.progress) && (rest.progress as Record<string, unknown>[]).some((line) => typeof line.workOrderLineId !== 'string' || !line.quantity)) {
          return { ok: false, error: { error: 'Each new progress line needs a contract item and a quantity.' } };
        }
        result.value.args = rest;
      }
    }
    const labels: Record<string, string> = {};
    const lookups = [ ['project', 'projects', 'name'], ['workOrder', 'work_orders', 'title'], ['item', 'stock_items', 'name'] ] as const;
    try {
      for (const [key, table, column] of lookups) {
        const id = result.value.args[key];
        if (typeof id !== 'string') continue;
        const row = await readOne<Record<string, unknown>>(asLoose(ctx.supabase).from(table).select(column).eq('id', id).maybeSingle());
        if (!row || typeof row[column] !== 'string') return { ok: false, error: { error: `Unable to resolve ${key}.` } };
        labels[key] = row[column] as string;
      }
    } catch { return { ok: false, error: { error: 'Unable to resolve the request.' } }; }
    const language = (ctx as DeputyContext & { language?: string }).language === 'id' ? 'id' : 'en';
    const summary = action.summary[language].replace(/\{([^}]+)\}/g, (_, key: string) => labels[key] ?? String(result.value.args[key] ?? '')) + removedLinesSentence(removedLines, language);
    return { ok: true, value: result.value, summary };
  },
  run: async (input, ctx: DeputyContext) => {
    const result = validatePrepared(input);
    if (!result.ok) return { error: result.error };
    const action = lookup(result.value.name)!;
    if (action.planKey) {
      const refusal = writeRefusal(action.planKey, ctx.featureSwitches);
      if (refusal) return refusal;
    }
    if (!actionVisible(action, { role: ctx.role ?? null, switches: ctx.featureSwitches })) return { error: 'Action unavailable.' };
    if (action.kind === 'custom' && legacyTarget(action.target)) {
      const target = existing(action.target);
      return target ? await dispatchActionForced(target, result.value.args, ctx) : { error: 'Action unavailable.' };
    }
    if ((action.clientRequestParam || ['stockDraft', 'dsr_save_draft'].includes(action.target)) && !ctx.approvalId) return { error: 'Approval reference is required.' };
    if (action.target === 'stockDraft') return await runStockDraft(result.value.args, ctx, ctx.approvalId!);
    if (action.target === 'expenseClaim') return await runExpenseClaim(result.value.args, ctx);
    return await runCatalogAction(action, result.value.args, ctx, ctx.approvalId ?? '');
  },
};
