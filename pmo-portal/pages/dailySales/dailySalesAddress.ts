import { DAILY_SALES_STATUSES, type DailySalesFilter, type DailySalesStatusFilter } from '@/src/lib/dailySales/contract';
import { ISO_DAY } from '@/src/lib/parseDayInput';
import { monthStart } from '@/src/lib/reports/months';
import { monthEnd } from './periodMath';

/**
 * Every filter of daily sales lives in the address (REQ-31), so Back restores the filter and the page, and a link
 * carries the list. The period opens on the current month.
 */
export interface DailySalesAddress {
  filter: DailySalesFilter;
  page: number;
  /** The address names the period itself, not the default month. */
  periodChosen: boolean;
}

/** The largest page number the address may name. */
export const MAX_PAGE = 200;
const STATUS_VALUES: readonly string[] = [...DAILY_SALES_STATUSES, 'in_process'];

export const FILTER_KEYS = ['project', 'wo', 'foreman', 'crew', 'status', 'no_rate', 'money_only'] as const;

export function readAddress(params: URLSearchParams, today: string): DailySalesAddress {
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const periodChosen = ISO_DAY.test(from) && ISO_DAY.test(to) && from <= to;
  const first = monthStart(today);
  const status = params.get('status') ?? '';
  const project = params.get('project');
  const wo = params.get('wo');
  const foreman = params.get('foreman');
  const crew = params.get('crew');
  const filter: DailySalesFilter = {
    from: periodChosen ? from : first,
    to: periodChosen ? to : monthEnd(first),
    ...(project ? { project_ids: [project] } : {}),
    ...(wo ? { work_order_id: wo } : {}),
    ...(foreman ? { foreman_person_id: foreman } : {}),
    ...(crew ? { crew_id: crew } : {}),
    ...(STATUS_VALUES.includes(status) ? { status: status as DailySalesStatusFilter } : {}),
    ...(params.get('no_rate') === '1' ? { no_rate: true } : {}),
    ...(params.get('money_only') === '1' ? { money_only: true } : {}),
  };
  const page = Math.max(0, Number(params.get('page') ?? '0') || 0);
  // Pages are read one after the other, so a page number far past any real list reads the first page instead.
  return { filter, page: page > MAX_PAGE ? 0 : page, periodChosen };
}

/** True when a filter other than the period is on. */
export const hasOtherFilters = (filter: DailySalesFilter) => Boolean(
  filter.project_ids?.length || filter.work_order_id || filter.foreman_person_id || filter.crew_id || filter.status || filter.no_rate || filter.money_only,
);
