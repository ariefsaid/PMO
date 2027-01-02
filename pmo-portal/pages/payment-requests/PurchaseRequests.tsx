import type React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import type { PurchasePaymentRequest } from '@/src/lib/db/procurementLifecycle';
import { formatCurrency } from '@/src/lib/format';
import { requestBadge, stepBadge } from './requestState';

/** The payment requests of one purchase that the reader may read. They come with the purchase, so the section reads nothing itself. */
export const PurchaseRequests: React.FC<{ requests: readonly PurchasePaymentRequest[]; opensLater: boolean }> = ({ requests, opensLater }) => {
  const { t } = useTranslation('paymentRequests');
  const rows = [...requests].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return (
    <RecordSection flush={rows.length > 0} title={t('setting.name', 'Payment requests')} data-testid="purchase-payment-requests">
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">{opensLater ? t('purchase.emptyLater', 'No requests yet. Requests open after the goods are received.') : t('purchase.empty', 'No requests yet.')}</p> : (
        <ul className="divide-y divide-border border-t border-border">
          {rows.map((r) => {
            const open = r.status === 'waiting' ? r.steps.filter((s) => s.status === 'waiting') : [];
            const badges = open.length > 0 ? open.map((s) => stepBadge(s.step, t)) : [requestBadge({ status: r.status, waiting: [], paymentState: null }, t)];
            const total = r.amount === null ? null : Number(r.amount) + (r.tax_treatment === 'inclusive' ? 0 : Number(r.tax_amount ?? 0));
            return (
              <li key={r.id} className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-[var(--space-content-inset)] py-2.5 text-sm hover:bg-accent/40 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1fr)]">
                <span className="min-w-0">
                  <Link to={`/payment-requests/${r.id}`} className="block truncate font-medium text-foreground after:absolute after:inset-0">{r.description ?? t('page.untitled', 'Request without a description')}</Link>
                  {r.number && <span className="text-muted-foreground">{r.number}</span>}
                </span>
                <span className="flex flex-wrap gap-1 max-sm:order-last max-sm:col-span-2">{badges.map((badge) => <StatusPill key={badge.label} variant={badge.variant} dot>{badge.label}</StatusPill>)}{r.handling !== 'normal' && <StatusPill variant="warn">{t(`handling.${r.handling}`, r.handling)}</StatusPill>}</span>
                <span className="text-end tabular-nums">{total === null || !r.currency ? '—' : formatCurrency(total, r.currency)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </RecordSection>
  );
};
