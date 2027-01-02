import React from 'react';
import { expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';
import type { LabourCountProject } from '@/src/lib/db/labourInProjectCost';

/** Test kit of the two parts of "Count labour in project cost". Names and amounts are invented. */
const project = (id: string, name: string, costNow: string, labour: string | null, costAfter: string, leftAfter: string | null, unpricedHours: string, more: Partial<LabourCountProject> = {}): LabourCountProject =>
  ({ id, name, closed: false, archived: false, currency: 'IDR', costNow, labour, costAfter, leftAfter, unpricedHours, ...more });

export const PROJECTS: LabourCountProject[] = [
  project('p0', 'Pabrik Timur', '2486300000.00', '412650000.00', '2898950000.00', '501050000.00', '12.00'),
  project('p4', 'Tangki Air', '742100000.00', '12300000.00', '754400000.00', '45600000.00', '0.00', { closed: true }),
  project('p5', 'Fasilitas Ekspor', '48200.00', null, '48200.00', '11800.00', '0.00', { currency: 'USD' }),
  project('p2', 'Bengkel Barat', '864200000.00', '131480000.00', '995680000.00', '-15680000.00', '24.00'),
  project('p1', 'Gudang Selatan', '1205750000.00', '96240000.00', '1301990000.00', '298010000.00', '60.00'),
];
export const RECORDS = {
  count: 2, total: '42700000.00',
  rows: [
    { kind: 'purchase' as const, id: 'b1', projectName: 'Pabrik Timur', title: 'Upah borongan', party: 'CV Karya Abadi', paidOn: '2026-10-24', amount: '38500000.00', countedWithPurchase: false },
    { kind: 'claim' as const, id: 'c1', projectName: 'Pabrik Timur', title: 'Upah harian', party: null, paidOn: '2026-11-07', amount: '4200000.00', countedWithPurchase: false },
  ],
};
export const OFF = { state: 'off', from: null, changedAt: null, changedBy: null };
export const COUNTED = { state: 'counted', from: '2026-10-01', changedAt: '2026-12-02T03:00:00Z', changedBy: 'Dewi Lestari' };

type Repo = Record<'state' | 'effect' | 'doubleCheck' | 'apply', ReturnType<typeof vi.fn>>;
export function resetRepo(repo: Repo) {
  Object.values(repo).forEach((f) => f.mockReset());
  repo.state.mockResolvedValue(OFF);
  repo.effect.mockResolvedValue({ currency: 'IDR', fingerprint: 'f1', projects: PROJECTS });
  repo.doubleCheck.mockResolvedValue(RECORDS);
  // A save takes a moment, so the page renders "saving" before the answer.
  repo.apply.mockImplementation(() => new Promise<void>((resolve) => { setTimeout(resolve, 20); }));
}

// eslint-disable-next-line react-refresh/only-export-components -- a test helper; no hot reload in tests
const Address = () => { const { pathname, search } = useLocation(); return <output data-testid="address">{pathname + search}</output>; };
export const expectAddress = (address: string) => expect(screen.getByTestId('address').textContent).toBe(address);
/** The toast region is an alert too, and it is empty until a toast comes. */
export const findNotice = (title: string) => waitFor(() => {
  const notice = screen.getAllByRole('alert').find((alert) => alert.textContent?.includes(title));
  expect(notice).toBeVisible();
  return notice!;
});

export function renderAt(search: string, part: React.ReactNode, locale: 'en' | 'id' = 'en') {
  return render(
    <BahasaProvider locale={locale} namespaces={['labourCost', 'workOrderPva', 'ui']}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/administration/labour-cost${search}`]}><ToastProvider>{part}<Address /></ToastProvider></MemoryRouter>
      </QueryClientProvider>
    </BahasaProvider>,
  );
}
