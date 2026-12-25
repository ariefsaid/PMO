import type { QueryClient } from '@tanstack/react-query';
import { formatCalendarDayInTimeZone } from './format';
import { MONEY_QUERY_OPTIONS, SESSION_QUERY_OPTIONS } from './queryPolicies';
import { repositories } from './repositories';

const read = <T,>(queryKey: readonly unknown[], queryFn: () => Promise<T>, options: object = {}) => ({ queryKey, queryFn, ...options });

/** The organisation's currency and timezone: every figure's label and the period's months come from it. */
export const orgContextRead = (orgId: string) => read(['fx-context', orgId], () => repositories.fxRates.context(), SESSION_QUERY_OPTIONS);

/**
 * The first figures of the company home, with the keys its own hooks use: the management pack for the period the page
 * opens on (year to date) and the receipts. Another period in the address, or an unread timezone, leaves them to the page.
 */
export function companyFigureReads(client: QueryClient, orgId: string, params: URLSearchParams) {
  const timezone = client.getQueryData<{ timezone?: string | null }>(['fx-context', orgId])?.timezone;
  if (!timezone || params.get('period')) return [];
  const month = formatCalendarDayInTimeZone(new Date(), timezone).slice(0, 7);
  const range = { from: `${month.slice(0, 4)}-01-01`, to: `${month}-01` };
  return [
    read(['managementPack', orgId, range.from, range.to], () => repositories.reports.managementPack(range)),
    read(['incomingPayments', orgId, 'paid-facts'], () => repositories.revenue.listPaidPaymentFacts(), MONEY_QUERY_OPTIONS),
  ];
}
