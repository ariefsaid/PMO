import React from 'react';
import { useTranslation } from 'react-i18next';
import { useBudgetUsed } from '@/src/hooks/useBudgetUsed';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { HeaderFact } from './HeaderFact';

export const ProjectBudgetFigures: React.FC<{ project: ProjectWithRefs; className?: string; enabled?: boolean; stacked?: boolean }> = ({ project, className, enabled = true, stacked = false }) => {
  const { t } = useTranslation('project');
  const used = useBudgetUsed(project, enabled);
  return <HeaderFact stacked={stacked} tabIndex={0} data-testid="project-budget-figures" className={className} title={t('projectDetail.cost.spentBasis', 'Spent as a share of budget, before tax')}
    label={t('projects:columns.budgetUsed', 'Budget used')}>{used.value ?? '—'}</HeaderFact>;
};
