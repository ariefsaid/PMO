import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ pack: vi.fn() }));
vi.mock('./repositories', () => ({ repositories: { reports: { managementPack: h.pack }, revenue: { listPaidPaymentFacts: vi.fn() }, fxRates: { context: vi.fn() } } }));
import { companyFigureReads } from './homeFigureReads';
import { resolvePeriod } from '@/src/components/dashboard/restructure/usePeriod';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-31T18:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });
const withTimezone = (timezone: string | null) => {
  const client = new QueryClient();
  client.setQueryData(['fx-context', 'org-1'], { currency: 'IDR', timezone });
  return client;
};

it('asks for exactly the window the page opens on, in the organisation\'s own day', () => {
  // 18:00 UTC on 31 December is already January in Jakarta.
  const [pack, receipts] = companyFigureReads(withTimezone('Asia/Jakarta'), 'org-1', new URLSearchParams());
  const page = resolvePeriod(new URLSearchParams(), '2027-01-01', (_key, text) => text);
  expect(pack.queryKey).toEqual(['managementPack', 'org-1', `${page.from}-01`, `${page.to}-01`]);
  expect(receipts.queryKey).toEqual(['incomingPayments', 'org-1', 'paid-facts']);
  void pack.queryFn();
  expect(h.pack).toHaveBeenCalledWith({ from: '2027-01-01', to: '2027-01-01' });
});

it('leaves the figures to the page for another period or an unread timezone', () => {
  expect(companyFigureReads(withTimezone('Asia/Jakarta'), 'org-1', new URLSearchParams('period=12m'))).toEqual([]);
  expect(companyFigureReads(withTimezone(null), 'org-1', new URLSearchParams())).toEqual([]);
  expect(companyFigureReads(new QueryClient(), 'org-1', new URLSearchParams())).toEqual([]);
});
