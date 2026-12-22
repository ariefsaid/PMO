import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

vi.mock('@/src/hooks/useMilestones', () => ({ useMilestones: () => ({ data: [{ weight: 1, effective_pct: 78 }], isPending: false }) }));
vi.mock('@/src/hooks/useProjectMoneyScope', async (orig) => ({ ...(await orig<object>()), useMayViewProjectMoney: () => true }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-09-01' }));
vi.mock('../ProjectBudgetFigures', () => ({ ProjectBudgetFigures: ({ stacked }: { stacked?: boolean }) => <span data-testid="project-budget-figures" data-stacked={String(Boolean(stacked))}>Budget used 104%</span> }));

import { ProjectHeaderFacts } from '../ProjectDetail';

const project = { id: 'p1', status: 'Ongoing', start_date: '2025-06-01', end_date: '2026-07-31', last_update: null, pm: { full_name: 'Diego' } } as unknown as ProjectWithRefs;

describe('ProjectHeaderFacts', () => {
  it('shows four labelled facts, each label over its value', () => {
    render(<ProjectHeaderFacts project={project} showBudgetFigures />);
    const facts = screen.getByTestId('project-facts-line');
    for (const label of ['Project manager', 'Dates', 'Progress']) expect(within(facts).getByText(label)).toBeInTheDocument();
    expect(within(facts).getByText('Diego')).toBeInTheDocument();
    expect(within(facts).getByTestId('project-budget-figures')).toHaveAttribute('data-stacked', 'true');
  });

  it('puts the days past the end date under the dates, not in a second status pill', () => {
    render(<ProjectHeaderFacts project={project} showBudgetFigures />);
    const dates = screen.getByText('Dates').parentElement!;
    expect(within(dates).getByText('32 days past end date')).toBeInTheDocument();
  });

  it('names no late days for a project that is not late', () => {
    render(<ProjectHeaderFacts project={{ ...project, end_date: '2027-01-01' } as ProjectWithRefs} showBudgetFigures />);
    expect(screen.queryByText(/past end date/)).not.toBeInTheDocument();
  });
});
