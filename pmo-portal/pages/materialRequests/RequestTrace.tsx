import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LifecycleStepper, type StepState } from '@/src/components/blocks/LifecycleStepper';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Icon } from '@/src/components/blocks/Icon';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useStockDocument } from '@/src/hooks/useStock';
import { useRequestPurchaseLines } from '@/src/hooks/useMaterialRequests';
import { useProcurementStatusName } from '@/src/components/procurement/useProcurementStatusName';
import { formatCalendarDayInTimeZone, formatDay } from '@/src/lib/format';
import { getActiveOrgTimezone, getNumberLocale } from '@/src/lib/locale/activeLocale';
import { formatQuantity } from '@/src/lib/stockFormat';
import type { MaterialRequestDetail } from '@/src/lib/repositories/materialRequests';
import { useLabels } from './useMaterialRequestText';
import { lineDelivery, traceRequest, type TraceDocument, type TraceStage } from './traceRules';

const STAGES: TraceStage[] = ['request', 'approval', 'send', 'receive'];
const toDay = (iso: string) => formatCalendarDayInTimeZone(new Date(iso), getActiveOrgTimezone());

/** The request's transfer document as the trace reads it: undefined while loading, null when there is none or it cannot be read. */
export function useRequestDocument(req: Pick<MaterialRequestDetail, 'transferDocumentId'>) {
  const q = useStockDocument(req.transferDocumentId ?? undefined);
  const doc: TraceDocument | null | undefined = !req.transferDocumentId ? null : q.isPending ? undefined : (q.data as TraceDocument | null | undefined) ?? null;
  return { doc, unreadable: Boolean(req.transferDocumentId) && !q.isPending && !q.data };
}

/**
 * #3589 "Where it stands": the four handovers of a material request, who holds it now and since when, how late it is against
 * the needed-by date, which items arrived short, and the purchases that order its items for the same work order.
 */
export const RequestTrace: React.FC<{ req: MaterialRequestDetail; waitingLine: string | null; requesterName: string }> = ({ req, waitingLine, requesterName }) => {
  const { t } = useTranslation('materialTrace');
  const labels = useLabels();
  const today = useOrgToday();
  const { doc, unreadable } = useRequestDocument(req);
  const trace = traceRequest(req, doc, today, toDay);
  const at = STAGES.indexOf(trace.stage);
  const steps = STAGES.map((s, i) => ({
    label: t(`stage.${s}`, { request: 'Requested', approval: 'Approval', send: 'Stock keeper sends', receive: 'Site receives' }[s]),
    state: (i < at || trace.holder === 'done' ? 'done' : i === at ? (trace.holder === 'stopped' ? 'skipped' : 'current') : 'upcoming') as StepState,
  }));
  const holder = {
    requester: t('holder.requester', 'With {{name}}, the requester, to send for approval', { name: requesterName }),
    approver: waitingLine ?? t('holder.approver', 'With the approver'),
    keeper: doc?.status === 'Draft' ? t('holder.keeperPost', 'With the stock keeper to post the delivery') : t('holder.keeperSend', 'With the stock keeper to choose the warehouse and send'),
    done: t('holder.done', 'Delivered on {{date}}', { date: formatDay(trace.sinceDay) }),
    stopped: t('holder.stopped', 'Stopped: {{status}}', { status: labels.status[req.status] }),
  }[trace.holder];
  const shortLines = req.lines.filter((l) => lineDelivery(l, doc).state === 'short').length;
  const itemIds = [...new Set(req.lines.map((l) => l.itemId))];
  const purchases = useRequestPurchaseLines(req.projectId, req.workOrderId, itemIds);
  const statusName = useProcurementStatusName();
  const lineOf = new Map(req.lines.map((l) => [l.itemId, l]));
  const loc = getNumberLocale();

  return (
    <RecordSection title={t('title', 'Where it stands')}>
      <div className="space-y-3" data-testid="mrq-trace">
        <LifecycleStepper variant="bar" steps={steps} aria-label={t('title', 'Where it stands')} />
        {/* The holder waits for the delivery document, so a draft transfer is never first shown as "choose the warehouse". */}
        {doc !== undefined && <div role="status" className="space-y-1">
          <p className="font-medium" data-testid="mrq-trace-holder">{holder}</p>
          {trace.daysWaiting !== null && trace.sinceDay && <p className="text-control text-muted-foreground" data-testid="mrq-trace-since">
            {trace.daysWaiting === 0 ? t('since.today', 'Since today') : t('since.days', { count: trace.daysWaiting, date: formatDay(trace.sinceDay), defaultValue_one: 'Since {{date}}, {{count}} day', defaultValue_other: 'Since {{date}}, {{count}} days' })}
          </p>}
        </div>}
        {trace.lateDays !== null && <p className="flex items-start gap-2 font-medium text-warning-foreground" data-testid="mrq-trace-late">
          <Icon name="alert" className="mt-0.5 shrink-0" />
          {t('late', { count: trace.lateDays, date: formatDay(req.neededBy), defaultValue_one: 'Late by {{count}} day: needed by {{date}}', defaultValue_other: 'Late by {{count}} days: needed by {{date}}' })}
        </p>}
        {shortLines > 0 && <p className="flex items-start gap-2 font-medium text-warning-foreground" data-testid="mrq-trace-short">
          <Icon name="alert" className="mt-0.5 shrink-0" />
          {t('short', { count: shortLines, defaultValue_one: '{{count}} item arrived short. Items shows what is still outstanding.', defaultValue_other: '{{count}} items arrived short. Items shows what is still outstanding.' })}
        </p>}
        {unreadable && <p className="text-control text-muted-foreground">{t('docUnreadable', 'You cannot open the delivery document, so delivered quantities are not shown.')}</p>}

        <div className="border-t border-border pt-3" data-testid="mrq-trace-purchases">
          <h3 className="mb-1 text-control font-medium">{t('purchases.title', 'Purchases of these items on this project')}</h3>
          {purchases.isPending ? <p className="text-control text-muted-foreground">{t('purchases.loading', 'Looking for purchases…')}</p>
            : purchases.isError ? <p className="text-control text-muted-foreground">{t('purchases.error', 'Purchases could not be read just now. Open Procurement on the project to look.')}</p>
            : (purchases.data ?? []).length === 0 ? <p className="text-control text-muted-foreground">{t('purchases.none', 'No purchase you can see orders these items on this project.')}</p>
            : <>
              <ul className="space-y-1">
                {(purchases.data ?? []).map((p) => {
                  const l = lineOf.get(p.stockItemId);
                  return <li key={`${p.procurementId}-${p.stockItemId}`} className="flex flex-wrap items-baseline gap-x-2">
                    <Link to={`/procurement/${p.procurementId}`} className="font-medium text-primary-text hover:underline">{p.number}</Link>
                    <span>{statusName(p.status)}</span>
                    {p.sameWorkOrder && <span className="text-control font-medium">{t('purchases.thisWorkOrder', 'This work order')}</span>}
                    <span className="text-muted-foreground">{t('purchases.orders', 'orders {{amount}} of {{item}}', { amount: `${formatQuantity(String(p.quantity), loc)} ${l?.unitCode ?? ''}`.trim(), item: l?.itemName ?? '' })}</span>
                  </li>;
                })}
              </ul>
              <p className="mt-1 text-control text-muted-foreground">{t('purchases.receivedGap', 'What has arrived against a purchase shows on the purchase itself.')}</p>
            </>}
        </div>
      </div>
    </RecordSection>
  );
};
