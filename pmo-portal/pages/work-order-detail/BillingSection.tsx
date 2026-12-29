import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { isReadRefusal } from '@/src/lib/isReadRefusal';
import { useAreaHelp } from './useAreaHelp';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Figure, StatTiles } from '@/src/components/blocks/figures';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { cardFigure, formatDay, formatTableMoney, formatMonthYearShort, formatNumberExact } from '@/src/lib/format';
import type { WorkOrderBilledMonths, WorkOrderBillingRow } from '@/src/lib/db/workOrderBilling';
import type { WorkOrderAcceptanceWithLines } from '@/src/lib/db/workOrderAcceptances';

interface Props {
  /** Walk BQ3/BQ13: claims, terms and reconciliation live on the project's Contract tab; this opens it on this work order. */
  contractHref?: string | null;
  /** null = the caller may not see billing (section hidden); undefined row = no figures for this work order. */
  billing: { row: WorkOrderBillingRow | null; isPending: boolean; isError: boolean; error?: unknown; onRetry: () => void } | null;
  /** Billed per month: null = the caller may not see billing (no block, no read). */
  perMonth?: { months: WorkOrderBilledMonths | undefined; isPending: boolean; isError: boolean; error?: unknown; onRetry: () => void } | null;
  acceptances: WorkOrderAcceptanceWithLines[] | null;
  acceptancesPending: boolean;
  acceptancesError: boolean;
  /** Why the acceptances read failed. */
  acceptancesCause?: unknown;
  onRetryAcceptances: () => void;
  /** The confirm control on a waiting acceptance (the viewer's role decides `canConfirm`; the database is the authority). */
  confirm?: { canConfirm: (a: WorkOrderAcceptanceWithLines) => boolean; onConfirm: (a: WorkOrderAcceptanceWithLines) => void };
}


/** Billing and acceptances (FR-WORP-023): the shipped `work_order_billing` figures and the BAST list — no second formula. */
export const BillingSection: React.FC<Props> = ({ contractHref = null, billing, perMonth = null, acceptances, acceptancesPending, acceptancesError, acceptancesCause, onRetryAcceptances, confirm }) => {
  const { t } = useTranslation('workOrders');
  useAreaHelp('invoice-basis', t('billing.invoicesTitle', 'Invoices'), t('billing.perMonth.basis', 'Counts submitted invoices only, excluding tax, in the work order currency. Drafts and claims not yet invoiced are not in these figures.'));
  const title = t('billing.invoicesTitle', 'Invoices');
  // A refused read is never held as a failure: it has nothing to retry.
  const billingRefused = isReadRefusal(billing?.error);
  const acceptancesRefused = isReadRefusal(acceptancesCause);
  const perMonthRefused = isReadRefusal(perMonth?.error);
  // A section that failed before it loaded keeps its failure, marked as retrying, while Retry re-reads.
  const billingHold = useHeldFailure((billing?.isError ?? false) && !billingRefused, billing?.isPending ?? false);
  const acceptancesHold = useHeldFailure(acceptancesError && !acceptancesRefused, acceptancesPending);
  const perMonthHold = useHeldFailure((perMonth?.isError ?? false) && !perMonthRefused, perMonth?.isPending ?? false);
  const row = billing?.row ?? null;
  const pm = perMonth?.months;
  const monthsNewestFirst = pm ? [...pm.months].reverse() : [];
  // A real zero says why it is zero, so it never reads like an unknown figure.
  const fig = (k: string, label: string, v: number, zeroWhy: string) => ({ label, ...cardFigure(v, row!.currency), testId: `billing-${k}`, ...(v === 0 ? { sub: zeroWhy } : {}) });
  const link = contractHref
    ? <Link to={contractHref} className="text-control font-medium text-primary-text hover:underline" data-testid="wo-billing-contract-link">{t('billing.openContract', 'Claims and invoices')}</Link>
    : undefined;
  // Three questions, three panels: what has been invoiced, what was accepted (and waits to be confirmed), what was billed when.
  return (
    <>
      {billing && (
        <RecordSection title={title} actions={link}>
          {billingHold.pending && <ListState variant="loading" rows={1} section={title} holdClass="min-h-14" />}
          {billingRefused && <ListState variant="refused" quiet section={title} />}
          {billingHold.failed && <ListState variant="error" section={title} holdClass="min-h-14" retrying={billingHold.retrying} onRetry={billing.onRetry} />}
          {!billingHold.pending && !billingHold.failed && !billingRefused && !row && <p className="text-control text-muted-foreground">{t('billing.noFigures', 'No billing figures for this work order yet.')}</p>}
          {row && (
            // #3131: columns follow the card's own width, not the viewport, so a long amount wraps to a new row instead of running off.
            <div className="flex min-w-0 flex-col gap-3">
              <StatTiles columns={4} tiles={[
                fig('invoiced', t('billing.invoiced', 'Invoiced'), row.invoiced, t('billing.zeroInvoiced', 'No invoices submitted yet')),
                fig('pending', t('billing.pending', 'Pending'), row.pending, t('billing.zeroPending', 'Nothing waiting for payment')),
                fig('paid', t('billing.paid', 'Paid'), row.paid, t('billing.zeroPaid', 'No payment received yet')),
                fig('remaining', t('billing.remaining', 'Remaining'), row.remaining, t('billing.zeroRemaining', 'Nothing remaining')),
              ]} />
              {!row.figuresComplete && <p className="text-control text-muted-foreground">{t('billing.incomplete', 'Some invoices could not be totalled, so these figures are incomplete.')}</p>}
            </div>
          )}
        </RecordSection>
      )}
      <RecordSection title={t('billing.acceptances', 'Acceptances')} actions={billing ? undefined : link}>
        {acceptancesHold.pending && <ListState variant="loading" rows={1} section={t('billing.acceptances', 'Acceptances')} holdClass="min-h-14" />}
        {acceptancesRefused && <ListState variant="refused" quiet section={t('billing.acceptances', 'Acceptances')} />}
        {acceptancesHold.failed && <ListState variant="error" section={t('billing.acceptances', 'Acceptances')} holdClass="min-h-14" retrying={acceptancesHold.retrying} onRetry={onRetryAcceptances} />}
        {!acceptancesHold.pending && !acceptancesHold.failed && acceptances && acceptances.length === 0 && <p className="text-control text-muted-foreground">{t('billing.noAcceptances', 'No acceptances yet.')}</p>}
        {acceptances && acceptances.length > 0 && (
          <ul className="divide-y divide-border" data-testid="acceptance-list">
            {acceptances.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0" data-testid={`acceptance-${a.id}`}>
                <span className="tabular-nums">{formatDay(a.acceptance_date)}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-control text-muted-foreground">{a.is_final ? t('billing.final', 'Final') : t('billing.stage', 'Stage')} · {formatNumberExact(a.lines.length)} {t('billing.lines', 'lines')}</span>
                  <StatusPill variant="neutral">{a.status === 'Confirmed' ? t('billing.confirmed', 'Confirmed') : a.status === 'Draft' ? t('billing.draft', 'Waiting for Finance or an Admin to confirm') : a.status}</StatusPill>
                  {confirm?.canConfirm(a) && (
                    <Button variant="primary" size="sm" onClick={() => confirm.onConfirm(a)}>{t('billing.confirmAction', 'Confirm BAST')}</Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </RecordSection>
      {perMonth && (perMonthHold.pending || perMonthHold.failed || perMonthRefused || pm?.incomplete || (pm?.months.length ?? 0) > 0) && (
        <RecordSection title={t('billing.perMonth.title', 'Billed per month')} data-testid="billed-per-month-block">
          {perMonthHold.pending && <ListState variant="loading" rows={1} section={t('billing.perMonth.title', 'Billed per month')} holdClass="min-h-14" />}
          {perMonthRefused && <ListState variant="refused" quiet section={t('billing.perMonth.title', 'Billed per month')} />}
          {perMonthHold.failed && <ListState variant="error" section={t('billing.perMonth.title', 'Billed per month')} holdClass="min-h-14" retrying={perMonthHold.retrying} onRetry={perMonth.onRetry} />}
          {pm && !perMonthHold.failed && (
            <>
              {pm.incomplete && <p className="text-control text-muted-foreground" data-testid="billed-per-month-incomplete">{t('billing.perMonth.incomplete', "Some invoices could not be totalled in this work order's currency, so no monthly figures are shown.")}</p>}
              {!pm.incomplete && pm.months.length > 0 && (
                <ul className="divide-y divide-border" data-testid="billed-per-month">
                  {monthsNewestFirst.map((m) => (
                    <li key={m.month} className="flex items-baseline justify-between gap-2 py-2 first:pt-0" data-testid={`billed-month-${m.month.slice(0, 7)}`}>
                      <span>
                        {formatMonthYearShort(m.month)}
                        {m.toDate && <span className="ml-2 text-control text-muted-foreground">{t('billing.perMonth.toDate', 'to date')}</span>}
                      </span>
                      <Figure>{formatTableMoney(m.billed, pm.currency) ?? '—'}</Figure>
                    </li>
                  ))}
                </ul>
              )}
              {!pm.incomplete && pm.months.length > 0 && (
                <div className="flex items-baseline justify-between gap-2 border-t border-border pt-2 font-medium" data-testid="billed-per-month-total">
                  <span>{t('billing.perMonth.total', 'Total billed')}</span>
                  <Figure>{formatTableMoney(pm.total, pm.currency) ?? '—'}</Figure>
                </div>
              )}
            </>
          )}
        </RecordSection>
      )}
    </>
  );
};
