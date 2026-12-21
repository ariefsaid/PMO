import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { AttentionProject } from '@/src/lib/db/dashboard';
import { ProjectHealthCard } from './ProjectHealthCard';

const project = (over: Partial<AttentionProject> = {}) => ({
  id: 'p1', name: 'River project', short_name: null, client_name: null, contract_value: 2_000_000, currency: 'USD', budget: 1_500_000, spent: 900_000,
  actual_complete: true, actual_currency: 'USD', budget_currency: 'USD', status: 'Ongoing Project', attention_signals: 1, overdue_items: 1, overdue_tasks: 0,
  overdue_milestones: 1, overdue_invoices: 0, waiting_approvals: 0, over_budget: false, budget_used_ratio: 0.6, ...over,
}) as AttentionProject;

// The home draws this list below 900px (the table in ProjectHealthTable takes over from there).
describe('ProjectHealthCard (the phone list of Project health)', () => {
  it('a project is one link that carries its needs, budget against spending, share delivered and contract', () => {
    render(<MemoryRouter><ProjectHealthCard rows={[project()]} delivery={{ p1: 51 }} pending={false} error={false} retry={() => {}} /></MemoryRouter>);
    const row = within(screen.getByTestId('project-health')).getByRole('link', { name: /River project/ });
    expect(row).toHaveAttribute('href', '/projects/p1');
    expect(row).toHaveTextContent('1 phase late');
    expect(row).toHaveTextContent('$900K of $1.5M · 51% delivered');
    expect(row).toHaveTextContent('Contract $2M');
    expect(within(row).getByTestId('health-bullet')).toHaveAttribute('data-tone', 'ahead');
  });

  it('the head actions (margin figure and All projects link) stay inside the card inset: they may shrink and wrap', () => {
    render(<MemoryRouter><ProjectHealthCard rows={[project()]} delivery={{ p1: 51 }} pending={false} error={false} retry={() => {}} headerFigure={<span>Known margin on billed work: $3.46M</span>} /></MemoryRouter>);
    const actions = screen.getByRole('link', { name: 'All projects' }).parentElement!.parentElement!;
    expect(actions.className).toContain('max-w-full');
    expect(actions.className).toContain('min-w-0');
  });
});
