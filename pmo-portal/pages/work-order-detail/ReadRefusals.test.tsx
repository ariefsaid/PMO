import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { BahasaProvider } from '@/test/bahasa';
import { AppError } from '@/src/lib/appError';
import { BillingSection } from './BillingSection';
import { CostSection } from './CostSection';
import { PlanVsActualSection } from './PlanVsActualSection';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));

/** #3845: a card the role may not read says so, once, with nothing to retry. A fault keeps its Retry. */
const refused = new AppError('not authorized', '42501');
const fault = new AppError('statement timeout', '57014');
const show = (ui: React.ReactElement, locale: 'en' | 'id') =>
  render(<BahasaProvider locale={locale} namespaces={['workOrders', 'workOrderPva']}><MemoryRouter>{ui}</MemoryRouter></BahasaProvider>);

const costs = (error: unknown) => (
  <CostSection links={{}} labels={{}} groups={null} disciplines={[]} isPending={false} isError error={error} onRetry={vi.fn()} moneyPending={false} />
);
const plan = (error: unknown) => (
  <PlanVsActualSection workOrderId="A" query={{ isPending: false, isError: true, error, refetch: vi.fn() }} disciplines={[]} />
);
const billing = (error: unknown) => (
  <BillingSection billing={{ row: null, isPending: false, isError: true, error, onRetry: vi.fn() }}
    perMonth={{ months: undefined, isPending: false, isError: true, error, onRetry: vi.fn() }}
    acceptances={null} acceptancesPending={false} acceptancesError acceptancesCause={error} onRetryAcceptances={vi.fn()} />
);

describe('a card the role may not read (#3845)', () => {
  it.each([
    ['the plan and actual', plan, ['cost and plan'], ['biaya dan rencana']],
    ['the costs', costs, ['costs'], ['biaya']],
    ['the three billing cards', billing, ['invoices', 'acceptances', 'billed per month'], ['invoice', 'penerimaan', 'ditagih per bulan']],
  ] as const)('%s says the role does not see it, without Retry, in both languages', (_label, card, en, id) => {
    const view = show(card(refused), 'en');
    expect(screen.getAllByRole('status').map((line) => line.textContent)).toEqual(en.map((section) => `Your role does not see ${section}. Ask an admin for access.`));
    expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    view.unmount();
    show(card(refused), 'id');
    expect(screen.getAllByRole('status').map((line) => line.textContent)).toEqual(id.map((section) => `Peran Anda tidak melihat ${section}. Minta akses ke admin.`));
  });

  it.each([['the plan and actual', plan, 1], ['the costs', costs, 1], ['the three billing cards', billing, 3]] as const)('%s keeps its Retry on a fault', (_label, card, count) => {
    show(card(fault), 'en');
    expect(screen.getAllByRole('button', { name: /Retry/ }).length).toBeGreaterThanOrEqual(count);
    expect(screen.queryByText(/Your role does not see/)).toBeNull();
  });
});
