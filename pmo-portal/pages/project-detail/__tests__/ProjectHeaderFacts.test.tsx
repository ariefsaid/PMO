import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

vi.mock('@/src/hooks/useMilestones', () => ({ useMilestones: () => ({ data: [{ weight: 1, effective_pct: 78 }], isPending: false }) }));
vi.mock('@/src/hooks/useProjectMoneyScope', async (orig) => ({ ...(await orig<object>()), useMayViewProjectMoney: () => true }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-09-01' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Finance' }) }));
const fx = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('@/src/hooks/useOrgCurrency', async (orig) => ({ ...(await orig<object>()), useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));
vi.mock('@/src/hooks/useFxRates', () => ({
  useFxRate: (...args: unknown[]) => { fx.calls.push(args); return { data: { rate: 16_300, rate_date: '2026-10-09' }, isPending: false, isError: false, refetch: vi.fn() }; },
}));

import { ProjectHeaderFacts } from '../ProjectDetail';

const project = { id: 'p1', status: 'Ongoing', start_date: '2025-06-01', end_date: '2026-07-31', last_update: null, currency: 'USD', contract_value: 7_800_000, contract_date: '2026-10-10', pm: { full_name: 'Diego' } } as unknown as ProjectWithRefs;

describe('ProjectHeaderFacts', () => {
  it('shows four labelled facts, each label over its value', () => {
    render(<ProjectHeaderFacts project={project} showContract />);
    const facts = screen.getByTestId('project-facts-line');
    for (const label of ['Project manager', 'Dates', 'Progress', 'Contract']) expect(within(facts).getByText(label)).toBeInTheDocument();
    expect(within(facts).getByText('Diego')).toBeInTheDocument();
    // The short figure is what a person reads; the exact approved value is its title and its screen-reader text.
    expect(within(facts).getByTestId('contract-value-amount')).toHaveTextContent('$7,800,000');
  });

  it('puts the days past the end date under the dates, not in a second status pill', () => {
    render(<ProjectHeaderFacts project={project} showContract />);
    const dates = screen.getByText('Dates').parentElement!;
    expect(within(dates).getByText('32 days past end date')).toBeInTheDocument();
  });

  it('names no late days for a project that is not late', () => {
    render(<ProjectHeaderFacts project={{ ...project, end_date: '2027-01-01' } as ProjectWithRefs} showContract />);
    expect(screen.queryByText(/past end date/)).not.toBeInTheDocument();
  });

  it('leaves the contract out where the page shows it elsewhere, and says when no value is recorded', () => {
    const { unmount } = render(<ProjectHeaderFacts project={project} showContract={false} />);
    expect(screen.queryByTestId('contract-value-amount')).not.toBeInTheDocument();
    unmount();
    render(<ProjectHeaderFacts project={{ ...project, contract_value: null } as unknown as ProjectWithRefs} showContract />);
    expect(screen.getByText('Contract value is not recorded.')).toBeInTheDocument();
  });

  it('says when the contract value holds tax', () => {
    render(<ProjectHeaderFacts project={{ ...project, tax_treatment: 'inclusive' } as ProjectWithRefs} showContract />);
    expect(screen.getByText('incl. tax')).toBeInTheDocument();
  });

  it('offers Change value only when the page passes the right to change it', async () => {
    const { unmount } = render(<ProjectHeaderFacts project={project} showContract />);
    expect(screen.queryByRole('button', { name: 'Change value' })).not.toBeInTheDocument();
    unmount();
    const onEditValue = vi.fn();
    render(<ProjectHeaderFacts project={project} showContract onEditValue={onEditValue} />);
    screen.getByRole('button', { name: 'Change value' }).click();
    expect(onEditValue).toHaveBeenCalledOnce();
  });

  it('AC-FX-011: shows the contract equivalent at the contract date, and none without a date or in rupiah', () => {
    fx.calls = [];
    const first = render(<ProjectHeaderFacts project={{ ...project, contract_value: 1_000 } as ProjectWithRefs} showContract />);
    expect(screen.getAllByText('≈ IDR 16,300,000 (using IDR 16,300 rate)').length).toBeGreaterThan(0);
    expect(fx.calls).toContainEqual(['USD', 'IDR', '2026-10-10', true]);
    first.unmount();
    const second = render(<ProjectHeaderFacts project={{ ...project, contract_date: null } as ProjectWithRefs} showContract />);
    expect(screen.queryByText(/JISDOR|No JISDOR rate/i)).not.toBeInTheDocument();
    second.unmount();
    render(<ProjectHeaderFacts project={{ ...project, currency: 'IDR' } as ProjectWithRefs} showContract />);
    expect(screen.queryByText(/JISDOR/)).not.toBeInTheDocument();
  });
});
