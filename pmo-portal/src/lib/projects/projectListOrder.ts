import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { listProjectHealth } from '@/src/lib/repositories/projectMoney';
import { projectLateDays } from './projectHealth';

export type ProjectListHealth = Awaited<ReturnType<typeof listProjectHealth>>;

/** A project's two list flags. They hold only when the project, its spending and its budget share one currency. */
export function projectListFlags(project: ProjectWithRefs, health: ProjectListHealth | undefined): { atRisk: boolean; overBudget: boolean } {
  const fact = health?.[project.id];
  if (!fact || fact.currency !== project.currency || fact.budgetCurrency !== project.currency) return { atRisk: false, overBudget: false };
  return { atRisk: Boolean(fact.atRisk), overBudget: Boolean(fact.overBudget) };
}

/**
 * AC-IXD-DASH-W5-C2C N18 + #design-1115: worst first, so at risk, then over budget, then late (longest late first).
 * Stable: rows with no exception keep their order. The early read uses this same order to know the first page.
 */
export function orderProjectList(rows: ProjectWithRefs[], health: ProjectListHealth | undefined, today: string): ProjectWithRefs[] {
  // Dates and flags are read once per row, not on every sort comparison.
  return rows.map((project) => {
    const flags = projectListFlags(project, health);
    return { project, risk: flags.atRisk ? 0 : 1, over: flags.overBudget ? 0 : 1, late: -(projectLateDays(project, today) ?? 0) };
  }).sort((a, b) => a.risk - b.risk || a.over - b.over || a.late - b.late).map(({ project }) => project);
}
