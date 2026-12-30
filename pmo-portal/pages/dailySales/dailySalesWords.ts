import { formatCurrency } from '@/src/lib/format';
import type { DailySalesRow, DailySalesStatus } from '@/src/lib/dailySales/contract';

/** Words and small helpers the cells and the columns share. */
export const STATUS_KEY: Record<DailySalesStatus, string> = {
  waiting_check: 'status.waitingCheck', submitted: 'status.submitted', returned: 'status.returned', validated: 'status.validated',
};

export const DASH = '—';

export const timeRange = (row: DailySalesRow) => [row.start_time, row.end_time].filter(Boolean).join('–');

/** An amount in the currency of its own row. A readable row always carries one (contract.ts), so no currency is ever guessed. */
export const amountOf = (row: DailySalesRow, value: number) => (row.currency === undefined ? DASH : formatCurrency(value, row.currency));

/** A unit as the screen writes it: square and cubic units get their superscript. The stored unit and the file keep the code. */
export const unitLabel = (unit: string | null | undefined): string => (unit ?? '').replace(/^(.*[a-z])2$/i, '$1²').replace(/^(.*[a-z])3$/i, '$1³');
