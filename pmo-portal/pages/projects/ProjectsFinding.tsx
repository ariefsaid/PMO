import React from 'react';
import type { TFunction } from 'i18next';
import type { StatusFilter } from './useProjectListModel';
import { ListFigureBand } from '@/src/components/templates/ListFigureBand';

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
  overBudgetAmount?: string;
  overBudgetExact?: string;
}> = ({ health, filter, onFilter, t, overBudgetAmount, overBudgetExact }) => {
  const clauses: { key: StatusFilter; text: string; label: string; value: string | number; sub: React.ReactNode }[] = [];
  if (health.atRisk > 0) {
    clauses.push({ key: 'at-risk', label: t('projects:health.atRiskLabel', 'Budget at risk'), value: health.atRisk, sub: t('projects:health.ofProjects', { count: health.total, defaultValue_one: 'of {{count}} project', defaultValue_other: 'of {{count}} projects' }), text: t('projects:health.atRisk', '{{count}} of {{total}} at risk', { count: health.atRisk, total: health.total }) });
  }
  if (health.overBudget > 0) {
    clauses.push({ key: 'over-budget', label: t('projects:health.overBudgetFilter', 'Over budget'), value: health.overBudget, sub: overBudgetAmount ? <span title={overBudgetExact}>{overBudgetAmount}</span> : t('projects:health.ofProjects', { count: health.total, defaultValue_one: 'of {{count}} project', defaultValue_other: 'of {{count}} projects' }), text: t('projects:health.overBudget', '{{count}} over budget', { count: health.overBudget }) });
  }
  if (health.late > 0) {
    clauses.push({ key: 'late', label: t('projects:health.lateFilter', 'Late'), value: health.late, sub: t('projects:health.ofProjects', { count: health.total, defaultValue_one: 'of {{count}} project', defaultValue_other: 'of {{count}} projects' }), text: t('projects:health.late', '{{count}} late', { count: health.late }) });
  }
  if (clauses.length === 0) return null;
  return <div data-testid="projects-finding"><ListFigureBand className="border-b-0" items={clauses.map((clause) => ({
    key: clause.key, iconName: clause.key === 'late' ? 'clock' : 'alert', iconTone: clause.key === 'at-risk' ? 'warning' : 'danger', label: clause.label, value: clause.value, sub: clause.sub, ariaLabel: clause.text,
    active: filter === clause.key, onClick: () => onFilter(filter === clause.key ? 'All' : clause.key),
  }))} /></div>;
};
