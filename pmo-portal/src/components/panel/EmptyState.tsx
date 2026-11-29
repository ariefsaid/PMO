/**
 * EmptyState — shown when the transcript has no messages yet.
 * Includes heading, descriptor, capability copy, and example questions.
 * FR-AP-020; AC-AP-017/018.
 * Clicking a question sends it immediately.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { useAgentContext, useAgentContextChange } from '@/src/lib/agent/context/useAgentContext';
import { EXAMPLE_QUESTIONS } from './emptyState.constants';
import { SUGGESTION_CHIPS } from './suggestionChips.constants';

interface EmptyStateProps {
  /** Called with the selected question text when a chip is clicked. */
  onPick: (question: string) => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ onPick }) => {
  const { getContext } = useAgentContext();
  useAgentContextChange(); // re-render when the route or published entity changes
  const { t } = useTranslation('assistantPanel');
  const entityType = getContext().entity?.type;
  const examples = [
    t('examples.projectSchedule', EXAMPLE_QUESTIONS[0]),
    t('examples.openOpportunities', EXAMPLE_QUESTIONS[1]),
    t('examples.companiesWithoutProjects', EXAMPLE_QUESTIONS[2]),
  ];
  const translatedSuggestions: Record<string, readonly string[]> = {
    project: [
      t('suggestions.projectStatus', SUGGESTION_CHIPS.project[0]),
      t('suggestions.projectOverdueTasks', SUGGESTION_CHIPS.project[1]),
      t('suggestions.projectBudget', SUGGESTION_CHIPS.project[2]),
    ],
    procurement_case: [
      t('suggestions.procurementSummary', SUGGESTION_CHIPS.procurement_case[0]),
      t('suggestions.procurementNextStep', SUGGESTION_CHIPS.procurement_case[1]),
      t('suggestions.procurementOpenItems', SUGGESTION_CHIPS.procurement_case[2]),
    ],
    company: [
      t('suggestions.companyActiveWork', SUGGESTION_CHIPS.company[0]),
      t('suggestions.companyOpportunities', SUGGESTION_CHIPS.company[1]),
      t('suggestions.companyProjects', SUGGESTION_CHIPS.company[2]),
    ],
    contact: [
      t('suggestions.contactActivity', SUGGESTION_CHIPS.contact[0]),
      t('suggestions.contactOpenItems', SUGGESTION_CHIPS.contact[1]),
    ],
  };
  const chips = (entityType && translatedSuggestions[entityType]) || examples;

  return (
    <div className="flex flex-col items-start gap-4 py-2">
      <div>
        <h2 className="text-base font-semibold text-foreground">{t('title', 'Ask your agent')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('visibility', 'I only see what you can see.')}
        </p>
      </div>

      <div className="w-full divide-y divide-border border-y border-border">
        {chips.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => onPick(q)}
            className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left text-sm [text-wrap:pretty] text-foreground hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {q}
            <span aria-hidden="true" className="shrink-0 text-muted-foreground">↵</span>
          </button>
        ))}
      </div>

      <p className="text-sm text-muted-foreground">{t('capability', 'I can find and read your data, draft requests, and submit them after you confirm.')}</p>
    </div>
  );
};
