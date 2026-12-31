import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';

/**
 * The check step of the daily site report (migration 3186). Every write is a server function that decides who may call it and in which state.
 * A screen reads the settings through `get_daily_report_steps` and writes them only through `set_daily_report_steps`, never to the table.
 */
export interface DsrSteps {
  checkStep: boolean;
  enterRoles: string[];
  checkRoles: string[];
  validateRoles: string[];
  checkerSeesRevenue: boolean;
  builtInRolesEnabled: boolean;
}
export type DsrStepsInput = Pick<DsrSteps, 'checkStep' | 'enterRoles' | 'checkRoles' | 'checkerSeesRevenue'>;

/** The organisation's settings before an Admin changes any of them: the step is off. */
export const DSR_STEPS_OFF: DsrSteps = { checkStep: false, enterRoles: [], checkRoles: [], validateRoles: [], checkerSeesRevenue: false, builtInRolesEnabled: false };

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** A malformed answer is an error and never "step off": a screen that shows the step as off for a wrong reason would hide a waiting report. */
export function parseDsrSteps(data: unknown): DsrSteps {
  const o = data as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || typeof o.check_step !== 'boolean') throw toAppError({ message: 'The check step settings could not be read.' });
  return {
    checkStep: o.check_step,
    enterRoles: list(o.enter_roles),
    checkRoles: list(o.check_roles),
    validateRoles: list(o.validate_roles),
    checkerSeesRevenue: o.checker_sees_revenue === true,
    builtInRolesEnabled: o.built_in_roles_enabled === true,
  };
}

export async function getDailyReportSteps(): Promise<DsrSteps> {
  const { data, error } = await supabase.rpc('get_daily_report_steps');
  if (error) throw toAppError(error);
  return parseDsrSteps(data);
}

/** The lists are ignored while built-in roles are off, and the database then wants empty lists: this function sends them empty in that case. */
export async function setDailyReportSteps(input: DsrStepsInput, builtInRolesEnabled: boolean): Promise<DsrSteps> {
  const { data, error } = await supabase.rpc('set_daily_report_steps', {
    p_check_step: input.checkStep,
    p_enter_roles: builtInRolesEnabled ? input.enterRoles : [],
    p_check_roles: builtInRolesEnabled ? input.checkRoles : [],
    p_checker_sees_revenue: input.checkerSeesRevenue,
  });
  if (error) throw toAppError(error);
  return parseDsrSteps(data);
}

/**
 * One line the checker changes. `id` names a saved line: the keys given change it, the keys left out keep their value (`removed: true` removes it,
 * `removed: false` restores it). No `id` adds a line, with a contract item or with a description, a unit and a quantity.
 */
export interface DsrCheckLine {
  id?: string;
  workOrderLineId?: string | null;
  subStage?: string | null;
  quantity?: string | null;
  unit?: string | null;
  description?: string | null;
  removed?: boolean;
}

const wire = (l: DsrCheckLine) => ({
  ...(l.id ? { id: l.id } : {}),
  ...(l.workOrderLineId !== undefined ? { work_order_line_id: l.workOrderLineId } : {}),
  ...(l.subStage !== undefined ? { sub_stage: l.subStage } : {}),
  ...(l.quantity !== undefined ? { quantity: l.quantity } : {}),
  ...(l.unit !== undefined ? { unit: l.unit } : {}),
  ...(l.description !== undefined ? { description: l.description } : {}),
  ...(l.removed !== undefined ? { removed: l.removed } : {}),
});

/** The checker's changes, based on the revision the screen last read. Answers the new revision. A stale revision is refused with code DS002. */
export async function saveCheck(reportId: string, expectedRevision: string, lines: DsrCheckLine[]): Promise<string> {
  const { data, error } = await supabase.rpc('dsr_save_check', { p_report: reportId, p_expected_revision: expectedRevision, p_lines: lines.map(wire) });
  if (error) throw toAppError(error);
  return String(data);
}

export async function markReportChecked(reportId: string, expectedRevision: string, reason: string | null): Promise<void> {
  const { error } = await supabase.rpc('dsr_mark_checked', { p_report: reportId, p_expected_revision: expectedRevision, ...(reason ? { p_reason: reason } : {}) });
  if (error) throw toAppError(error);
}
