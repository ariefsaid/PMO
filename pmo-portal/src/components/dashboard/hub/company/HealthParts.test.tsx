import { act, render, screen } from '@testing-library/react';
import i18next from 'i18next';
import { afterEach, describe, expect, it } from 'vitest';
import type { AttentionProject } from '@/src/lib/db/dashboard';
import idDashboard from '../../../../../public/locales/id/dashboard.json';
import { HealthBars, HealthStatus } from './HealthParts';

const project = (over: Partial<AttentionProject> = {}) => ({
  id: 'p1', name: 'River project', short_name: null, client_name: null, contract_value: 2_000_000, currency: 'USD', budget: 1_500_000, spent: 900_000,
  actual_complete: true, actual_currency: 'USD', budget_currency: 'USD', status: 'Ongoing Project', attention_signals: 0, overdue_items: 0, overdue_tasks: 0,
  overdue_milestones: 0, overdue_invoices: 0, waiting_approvals: 0, over_budget: false, budget_used_ratio: 0.6, ...over,
}) as AttentionProject;
const unknownTasks = { overdue_tasks: null as unknown as number };
const status = (over: Partial<AttentionProject> = {}) => render(<HealthStatus row={project(over)} real={<span>Ongoing</span>} />);

afterEach(async () => { await act(async () => { await i18next.changeLanguage('en'); }); });

describe('HealthStatus claims On track only on proven facts (#2132)', () => {
  it('known spending and a known overdue-task count read On track', () => {
    status();
    expect(screen.getByText('On track')).toBeInTheDocument();
  });

  it.each([
    ['no spending', { spent: null }],
    ['incomplete spending', { actual_complete: false }],
    ['spending in another currency than the budget', { actual_currency: 'IDR' }],
    ['an unknown overdue-task count', unknownTasks],
  ] as Array<[string, Partial<AttentionProject>]>)('%s shows the real status', (_, over) => {
    status(over);
    expect(screen.queryByText('On track')).not.toBeInTheDocument();
    expect(screen.getByText('Ongoing')).toBeInTheDocument();
  });

  it('a proven bad fact stays At risk when the other facts are unknown', () => {
    status({ spent: null, actual_complete: false, overdue_invoices: 1, ...unknownTasks });
    expect(screen.getByText('At risk')).toBeInTheDocument();
  });
});

describe('HealthBars with unknown spending (#2132)', () => {
  const quiet = { budget: 500_000, spent: null, actual_complete: false };

  it('says the spending is not known, on a dashed track, and never a zero', () => {
    render(<HealthBars row={project(quiet)} deliveredPct={40} />);
    const bars = screen.getByTestId('health-bars');
    expect(bars).toHaveTextContent('Spending not known · $500K budget');
    expect(bars).toHaveTextContent('Spent—');
    expect(bars.textContent).not.toMatch(/\$0|\b0%/);
    expect(screen.getByTestId('health-spent-track')).toHaveClass('border-dashed');
    expect(screen.getByTestId('health-delivery-track')).not.toHaveClass('border-dashed');
  });

  it('known spending keeps the solid track', () => {
    render(<HealthBars row={project()} deliveredPct={40} />);
    expect(screen.getByTestId('health-spent-track')).not.toHaveClass('border-dashed');
  });

  it('reads "Pengeluaran belum diketahui" in Indonesian', async () => {
    i18next.addResourceBundle('id', 'dashboard', idDashboard, true, true);
    await act(async () => { await i18next.changeLanguage('id'); });
    render(<HealthBars row={project(quiet)} deliveredPct={40} />);
    expect(screen.getByTestId('health-bars')).toHaveTextContent('Pengeluaran belum diketahui · anggaran');
  });
});
