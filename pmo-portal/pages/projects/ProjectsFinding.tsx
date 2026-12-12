import React from 'react';
import type { TFunction } from 'i18next';
import type { StatusFilter } from './useProjectListModel';

export interface ProjectsHealth {
  total: number;
  atRisk: number;
  overBudget: number;
  late: number;
}

/**
 * The list's one finding line (screen rules "Words"): today's off-track facts, each clause filtering
 * the list to its rows. Omitted when nothing is off track.
 */
export const ProjectsFinding: React.FC<{
  health: ProjectsHealth;
  filter: StatusFilter;
  onFilter: (filter: StatusFilter) => void;
  t: TFunction;
}> = ({ health, filter, onFilter, t }) => {
  const clauses: { key: StatusFilter; text: string; label: string; value: string | number }[] = [];
  if (health.atRisk > 0) {
    clauses.push({ key: 'at-risk', label: t('projects:health.atRiskLabel', 'Budget at risk'), value: `${health.atRisk} / ${health.total}`, text: t('projects:health.atRisk', '{{count}} of {{total}} at risk', { count: health.atRisk, total: health.total }) });
  }
  if (health.overBudget > 0) {
    clauses.push({ key: 'over-budget', label: t('projects:health.overBudgetFilter', 'Over budget'), value: health.overBudget, text: t('projects:health.overBudget', '{{count}} over budget', { count: health.overBudget }) });
  }
  if (health.late > 0) {
    clauses.push({ key: 'late', label: t('projects:health.lateFilter', 'Late'), value: health.late, text: t('projects:health.late', '{{count}} late', { count: health.late }) });
  }
  if (clauses.length === 0) return null;
  return (
    <div data-testid="projects-finding" className="flex min-w-0 overflow-x-auto text-control text-foreground">
      {clauses.map((clause) => (
        <React.Fragment key={clause.key}>
          <button
            type="button"
            aria-label={clause.text}
            aria-pressed={filter === clause.key}
            onClick={() => onFilter(filter === clause.key ? 'All' : clause.key)}
            className="flex min-h-11 flex-1 shrink-0 flex-col justify-center border-r px-3 py-1 text-left last:border-r-0 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted"
          >
            <span className="text-muted-foreground">{clause.label}</span>
            <span className="font-semibold tabular-nums">{clause.value}</span>
          </button>
        </React.Fragment>
      ))}
    </div>
  );
};
