import { supabase } from '@/src/lib/supabase/client';
import { nullableArg } from './nullableArg';
import { toAppError } from '@/src/lib/appError';
import { wireValidator } from '@/src/lib/wireDoc';
import type { DisciplineRevenueRow } from '@/src/lib/disciplineProfit';

/**
 * Profit per discipline (#2669, migrations 1265/1266). Data access only: the figures are joined in
 * `src/lib/disciplineProfit.ts`. org_id is never sent; the RPCs scope everything to the caller's organisation.
 */
const SCALE_TWO = /^-?\d+\.\d{2}$/;
const v = wireValidator('Discipline revenue read');

export async function getDisciplineProfitEnabled(): Promise<boolean> {
  const { data, error } = await supabase.rpc('get_org_discipline_profit_enabled');
  if (error) throw toAppError(error);
  return data === true;
}

/** Admin only (the server enforces it). */
export async function setDisciplineProfitEnabled(enabled: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_org_discipline_profit_enabled', { p_enabled: enabled });
  if (error) throw toAppError(error);
}

/**
 * Validated revenue per discipline. A caller who may not see revenue is refused by the server (42501): that is
 * returned as `'restricted'`, never as an empty list.
 */
export async function listDisciplineRevenue(projectId: string): Promise<DisciplineRevenueRow[] | 'restricted'> {
  const { data, error } = await supabase.rpc('project_discipline_revenue', { p_project: projectId });
  if (error) {
    if (error.code === '42501') return 'restricted';
    throw toAppError(error);
  }
  return parseDisciplineRevenueRows(data ?? []);
}

/** The one parser for the read's rows (the bundle read hands it the same shape, #3249). */
export function parseDisciplineRevenueRows(rows: ReadonlyArray<Record<string, unknown>>): DisciplineRevenueRow[] {
  return rows.map((r, i) => {
    const p = `rows[${i}]`;
    // A blank or non-number figure is a refusal, never 0.00.
    const n = v.num(r.revenue, `${p}.revenue`);
    const revenue = String(r.revenue);
    return {
      basis: v.text(r.basis, `${p}.basis`), disciplineId: v.strOrNull(r.discipline_id, `${p}.discipline_id`),
      currency: v.text(r.currency, `${p}.currency`), revenue: SCALE_TWO.test(revenue) ? revenue : n.toFixed(2),
      validatedLines: v.int(r.validated_lines, `${p}.validated_lines`, { min: 0 }),
      unratedLines: v.int(r.unrated_lines, `${p}.unrated_lines`, { min: 0 }),
    };
  });
}

export async function setBoqItemDiscipline(itemId: string, disciplineId: string | null): Promise<void> {
  const { error } = await supabase.rpc('set_boq_item_discipline', { p_item: itemId, p_discipline: nullableArg(disciplineId) });
  if (error) throw toAppError(error);
}
