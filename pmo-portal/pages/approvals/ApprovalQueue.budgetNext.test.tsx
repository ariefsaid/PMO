import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { ApprovalPopulationEntry, ApprovalScope } from '@/src/lib/selectors/approvals';
import { WAITING_KINDS, WAITING_KIND_META } from '@/src/lib/approvals/waitingKinds';
import { DecisionQueueRow } from './ApprovalQueue';
import { DecisionEvidenceHeader } from './DecisionEvidence';
import { mapEntryToDecisionQueueItem, type DecisionQueueItem } from './decisionQueueItems';

const t = (_key: string, fallback: string, options?: Record<string, unknown>) => fallback.replace(/{{(\w+)}}/g, (_m, name) => String(options?.[name] ?? ''));
const scopeLabels = { all: 'All', ...Object.fromEntries(WAITING_KINDS.map((kind) => [kind, WAITING_KIND_META[kind].scopeLabel])) } as Record<ApprovalScope, string>;
const nextNames = { orderRoles: ['Buyer'] as string[] | undefined, stepRole: () => 'Finance' };

const map = (entry: Partial<ApprovalPopulationEntry>, names: typeof nextNames | undefined = nextNames) =>
  mapEntryToDecisionQueueItem({ key: `${entry.kind}:1`, createdAt: '2026-12-01T08:00:00Z', ...entry } as ApprovalPopulationEntry, { scopeLabels, t, nextNames: names })!;
const purchase = (over: object = {}, names?: typeof nextNames) => map({
  kind: 'procurement',
  row: { id: 'p1', title: 'Steel', project_id: 'pr1', project: { name: 'Riverside Depot' }, requested_by: { full_name: 'Rina' }, budget_category: 'Materials', total_value: 10, currency: 'USD', ...over },
}, names);
const claim = (over: object = {}) => map({
  kind: 'expense',
  row: { route: null, claim: { id: 'c1', title: 'Fuel', project_id: 'pr1', project: { name: 'Harbour Shed' }, budget_category: 'Equipment', amount: 5, currency: 'USD', imprest_float_id: null, ...over } },
});
const leave = () => map({ kind: 'leave', row: { id: 'l1', person_name: 'Dewi', type_name: 'Annual', start_date: '2026-12-01', end_date: '2026-12-02' } });

const row = (item: DecisionQueueItem) => render(<DecisionQueueRow item={item} selected={false} onSelect={vi.fn()} emphasizeWait={false} />);
const pane = (item: DecisionQueueItem) => {
  render(<MemoryRouter><DecisionEvidenceHeader item={item} /></MemoryRouter>);
  return screen.getByRole('list', { name: 'Decision facts' });
};
const labels = (facts: HTMLElement) => within(facts).getAllByRole('listitem').map((fact) => fact.firstElementChild?.textContent);

describe('#3568 the approvals row names the budget and the next recipient', () => {
  it('adds one quiet line under the code and age, inside the same button', () => {
    row(purchase());
    const line = screen.getByTestId('queue-row-next');
    expect(within(line).getByTestId('queue-row-budget')).toHaveTextContent('Budget: Materials · Riverside Depot');
    expect(within(line).getByTestId('queue-row-goes-to')).toHaveTextContent('Goes to Buyer');
    expect(line).toHaveClass('text-xs', 'text-muted-foreground', 'mt-0.5', 'flex-wrap', 'justify-between', 'gap-x-3');
    expect(screen.getByTestId('queue-row-meta').nextElementSibling).toBe(line);
    expect(screen.getByRole('button')).toContainElement(line);
  });

  it('may cut the budget part, whose full text is its title, and never the recipient', () => {
    row(purchase());
    expect(screen.getByTestId('queue-row-budget')).toHaveClass('truncate');
    expect(screen.getByTestId('queue-row-budget')).toHaveAttribute('title', 'Budget: Materials · Riverside Depot');
    expect(screen.getByTestId('queue-row-goes-to')).not.toHaveClass('truncate');
  });

  it.each([
    ['no category', purchase({ budget_category: null }), 'No budget category · Riverside Depot'],
    ['no active budget', purchase({ approvalRoute: { reason: 'no_active_budget' } }), 'No active budget · Riverside Depot'],
    ['no project', purchase({ project_id: null, project: null }), 'No project budget'],
    ['an expense claim', claim(), 'Budget: Equipment · Harbour Shed'],
  ])('states the budget for %s', (_name, item, text) => {
    row(item);
    expect(screen.getByTestId('queue-row-budget').textContent).toBe(text);
  });

  it('draws no third line when neither fact is there, and only the budget while the recipient is not known', () => {
    const { unmount } = row(leave());
    expect(screen.queryByTestId('queue-row-next')).toBeNull();
    unmount();
    row(purchase({}, { ...nextNames, orderRoles: undefined }));
    expect(screen.getByTestId('queue-row-budget')).toBeInTheDocument();
    expect(screen.queryByTestId('queue-row-goes-to')).toBeNull();
  });
});

describe('#3568 the decision pane names the budget and what follows the approval', () => {
  it('lists the facts in the approved order in one grid', () => {
    const facts = pane(purchase());
    expect(labels(facts)).toEqual(['Requested by', 'Amount', 'Waiting', 'Project', 'Budget', 'After approval']);
    expect(facts).toHaveClass('grid-cols-2', 'sm:grid-cols-3');
    expect(within(facts).getByTestId('decision-evidence-project')).toHaveTextContent('Riverside Depot');
    expect(within(facts).getByTestId('decision-evidence-budget').textContent).toBe('Materials');
    expect(within(facts).getByTestId('decision-evidence-next').textContent).toBe('Goes to Buyer');
  });

  it.each([
    [purchase({ budget_category: null }), 'No budget category'],
    [purchase({ approvalRoute: { reason: 'no_active_budget' } }), 'No active budget'],
    [purchase({ project_id: null, project: null }), 'No project budget'],
  ])('states a missing budget in the pane', (item, text) => {
    pane(item);
    expect(screen.getByTestId('decision-evidence-budget').textContent).toBe(text);
  });

  it('says Last approval for a kind with nobody after it, and shows no budget fact', () => {
    const facts = pane(leave());
    expect(within(facts).getByTestId('decision-evidence-next').textContent).toBe('Last approval');
    expect(within(facts).queryByText('Budget')).toBeNull();
  });

  it('leaves the fact out, with no dash, while the recipient is not known', () => {
    const facts = pane(purchase({}, { ...nextNames, orderRoles: undefined }));
    expect(labels(facts)).not.toContain('After approval');
    expect(facts).not.toHaveTextContent('—');
  });

  it('still hides a project that repeats the requester', () => {
    pane({ ...purchase(), requester: 'Riverside Depot' });
    expect(screen.queryByTestId('decision-evidence-project')).toBeNull();
  });
});
