import { DecisionSurface } from '@/src/components/blocks/DecisionNotice';
import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { formatDay } from '@/src/lib/format';
import { isFlaggedLine, type DsrStockStatus } from '@/src/lib/db/dsrStockIssue';
import { stockLineReason, stockPreviewFix, stockPreviewReason } from './stockLineReason';
import type { StockPreviewResult } from './stockPreview';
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

/** Pre-validation Stock panel: says validation is independent of stock deduction and names each line that will not post. */
export const SiteReportStockPreviewView: React.FC<{ preview: StockPreviewResult; workOrderId?: string }> = ({ preview, workOrderId }) => {
  const { t } = useTranslation('siteReport');
  return (
    <RecordSection title={t('stock.title', 'Stock')} data-testid="dsr-stock">
      <p className="text-muted-foreground" data-testid="dsr-stock-preview-independence">
        {t('stock.preview.independence', 'Report validation and stock deduction are separate. Validating this report still succeeds; stock is deducted only for lines that meet the stock rules when the report is validated.')}
      </p>
      {preview.blocked.length === 0 ? (
        <p className="mt-2 text-foreground" data-testid="dsr-stock-preview-ready">
          {t('stock.preview.allReady', 'All material lines meet the stock rules. They will be issued to stock when this report is validated.')}
        </p>
      ) : (
        <DecisionSurface tone="waiting" role="alert" className="mt-2" data-testid="dsr-stock-preview">
          <div className="font-semibold text-warning-foreground">
            {t('stock.preview.warning', { count: preview.blocked.length, defaultValue: '{{count}} material lines will not post a stock issue when this report is validated' })}
          </div>
          {preview.projectNotActive && !preview.blocked.some((l) => l.reason === 'project_not_ongoing') && (
            <p className="mt-1 text-foreground" data-testid="dsr-stock-preview-project">
              {t('stock.preview.reason.projectNotOngoing')} — {t('stock.preview.fix.projectNotOngoing')}
            </p>
          )}
          <ul className="mt-1 space-y-1">
            {preview.blocked.map((l) => (
              <li key={l.consumableId} data-testid="dsr-stock-preview-line" className="text-foreground">
                <span className="font-medium">{l.itemCode} · {l.itemName}</span> <span className="tabular-nums">{l.quantity} {l.unit}</span>
                {' — '}{stockPreviewReason(t as never, l, preview.location)}
                <span className="mt-0.5 block text-muted-foreground">{stockPreviewFix(t as never, l, preview.location)}</span>
              </li>
            ))}
          </ul>
          {workOrderId && preview.blocked.some((l) => l.reason === 'no_location') && (
            <p className="mt-2">
              <Link className="text-primary-text underline" to={`/work-orders/${workOrderId}#site-location`} data-testid="dsr-stock-set-location">{t('stock.setLocation', 'Set the site location on the work order')}</Link>
            </p>
          )}
        </DecisionSurface>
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
