import { DecisionSurface } from '@/src/components/blocks/DecisionNotice';
import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { formatDay } from '@/src/lib/format';
import { isFlaggedLine, type DsrStockStatus } from '@/src/lib/db/dsrStockIssue';
import { stockLineReason } from './stockLineReason';
import { useDsrStockStatus } from '@/src/hooks/useDsrStockIssue';

export const SiteReportStockView: React.FC<{ status: DsrStockStatus; workOrderId?: string }> = ({ status, workOrderId }) => {
  const { t } = useTranslation('siteReport');
  const flagged = status.lines.filter((l) => isFlaggedLine(l.state));
  return (
    <RecordSection title={t('stock.title', 'Stock')} data-testid="dsr-stock">
      {status.documentNumber && (
        <p className="text-foreground" data-testid="dsr-stock-posted">
          {t('stock.issued', { number: status.documentNumber, date: status.occurredOn ? formatDay(status.occurredOn) : '' })}
          {status.location ? ` · ${status.location}` : ''}
        </p>
      )}
      {status.reversed && <p className="text-muted-foreground">{t('stock.reversed')}</p>}
      {flagged.length > 0 && (
        <DecisionSurface tone="waiting" role="alert" className="mt-2" data-testid="dsr-stock-warning">
          <div className="font-semibold text-warning-foreground">{t('stock.warning')}</div>
          <ul className="mt-1 space-y-1">
            {flagged.map((l) => (
              <li key={l.consumableId} className="text-foreground">
                <span className="font-medium">{l.itemCode} · {l.itemName}</span> <span className="tabular-nums">{l.quantity} {l.unit}</span>
                {' — '}{stockLineReason(t as never, l, status.location)}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-muted-foreground">{t('stock.fix')}</p>
          {workOrderId && flagged.some((l) => l.state === 'no_location') && (
            <p className="mt-2">
              <Link className="text-primary-text underline" to={`/work-orders/${workOrderId}#site-location`} data-testid="dsr-stock-set-location">{t('stock.setLocation', 'Set the site location on the work order')}</Link>
            </p>
          )}
        </DecisionSurface>
      )}
      {status.lines.length > 0 && (
        <ul className="mt-2 divide-y divide-border">
          {status.lines.map((l) => (
            <li key={l.consumableId} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
              <span className="text-foreground">{l.itemCode} · {l.itemName} <span className="tabular-nums text-muted-foreground">{l.quantity} {l.unit}</span></span>
              <StatusPill variant={l.state === 'posted' ? 'won' : l.state === 'not_stocked' ? 'neutral' : 'warn'}>{t(`stock.state.${l.state}`)}</StatusPill>
            </li>
          ))}
        </ul>
      )}
    </RecordSection>
  );
};

/** Shown on a validated report only while the organisation's setting is on; renders nothing when nothing was posted or flagged. */
export const SiteReportStock: React.FC<{ reportId: string; workOrderId?: string; enabled: boolean }> = ({ reportId, workOrderId, enabled }) => {
  const q = useDsrStockStatus(reportId, enabled);
  if (!enabled || !q.data) return null;
  return <SiteReportStockView status={q.data} workOrderId={workOrderId} />;
};
