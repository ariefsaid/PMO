import { FramedListItem } from '@/src/components/blocks/FramedList';
import React from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { ReadState } from '@/src/components/blocks/ReadState';
import { BackBar } from '@/src/components/shell';
import { useWoTransfer } from '@/src/hooks/useStockWorkOrderTransfer';
import { useStockDocument } from '@/src/hooks/useStock';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useWorkOrder } from '@/src/hooks/useWorkOrderRecord';
import { formatDay } from '@/src/lib/format';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { formatQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';

const woLabel = (w: { wo_number?: string | null; title?: string | null } | null | undefined, fallback: string): string => [w?.wo_number, w?.title].filter(Boolean).join(' - ') || fallback;

/**
 * One work-order transfer: its two halves and both work orders (#2691).
 *
 * Anatomy (map #3277 rule 10): the record has one thing to show — the move and its two documents — so it
 * gets the trail and the shared record header, never a bare page title. The move itself has no status of
 * its own: it is recorded once both halves exist, which is what the pill says.
 */
const StockWorkOrderTransferDetail: React.FC = () => {
  const { t } = useTranslation('stock');
  const navigate = useNavigate();
  const { transferId } = useParams();
  const enabled = useOrgSwitch('stockWoTransfers');
  const q = useWoTransfer(transferId);
  const from = useWorkOrder(q.data?.fromWorkOrderId);
  const to = useWorkOrder(q.data?.toWorkOrderId);
  // #3854: what moved is read from the issue half; both halves carry the same items.
  const items = useStockDocument(q.data?.halves.find((h) => h.kind === 'issue')?.id);
  // The trail: the shell's breadcrumb carries it on a desktop; on a phone this is the way back (rule 9).
  const back = <BackBar phoneOnly label={t('workOrderTransfer.title')} onBack={() => navigate('/stock/work-order-transfer')} />;
  if (enabled.data === undefined) return <>{back}<div className="p-4"><ReadState query={enabled} errorTitle={t('workOrderTransfer.settingError', 'The work-order transfer setting could not be loaded.')} loading={{ rows: 4 }}>{() => null}</ReadState></div></>;
  if (!enabled.data) return <>{back}<div className="p-4"><ListState variant="empty" icon="folder" title={t('workOrderTransfer.off.title')} sub={t('workOrderTransfer.off.sub')} /></div></>;
  if (q.isPending) return <>{back}<div className="p-4"><ListState variant="loading" rows={4} /></div></>;
  if (q.isError) return <>{back}<div className="p-4"><ListState variant="error" title={t('states.errorTitle')} sub={t('states.errorSub')} retryLabel={t('actions.retry')} onRetry={() => void q.refetch()} /></div></>;
  const x = q.data;
  if (!x) return <>{back}<div className="p-4"><ListState variant="empty" icon="folder" title={t('workOrderTransfer.notFound')} /></div></>;
  const ret = x.halves.find((h) => h.kind === 'return');
  const iss = x.halves.find((h) => h.kind === 'issue');
  return (
    <RecordShell
      trail={[{ label: t('workOrderTransfer.title'), href: '/stock/work-order-transfer' }, { label: x.number }]}
      back={{ label: t('workOrderTransfer.title'), onBack: () => navigate('/stock/work-order-transfer') }}
      header={<RecordHeader
        panelInset
        clampNameOnMobile
        name={`${t('workOrderTransfer.detailTitle')} ${x.number}`}
        status={<StatusPill variant="neutral">{t('workOrderTransfer.recorded', 'Recorded')}</StatusPill>}
        meta={<span>{formatDay(x.occurredOn)}</span>}
      />}
      items={[{ value: 'move', label: t('workOrderTransfer.moves', 'The move') }]}
      value="move"
      onChange={() => {}}
      ariaLabel={t('workOrderTransfer.title')}
      idBase="wo-transfer"
    >
      <RecordStack>
        <RecordSection title={t('workOrderTransfer.moves', 'The move')}>
          <dl className="max-w-3xl space-y-3">
            <div><dt className="text-sm text-muted-foreground">{t('workOrderTransfer.from')}</dt><dd><Link className="font-medium hover:underline" to={`/work-orders/${x.fromWorkOrderId}`}>{woLabel(from.data, x.fromWorkOrderId)}</Link></dd></div>
            <div><dt className="text-sm text-muted-foreground">{t('workOrderTransfer.to')}</dt><dd><Link className="font-medium hover:underline" to={`/work-orders/${x.toWorkOrderId}`}>{woLabel(to.data, x.toWorkOrderId)}</Link></dd></div>
            <div data-testid="work-order-transfer-items"><dt className="text-sm text-muted-foreground">{t('workOrderTransfer.items', 'Material moved')}</dt><dd>
              {items.isPending ? <ListState variant="loading" rows={1} />
                : items.isError ? <ListState variant="error" title={t('workOrderTransfer.itemsError', 'The items could not be loaded.')} retryLabel={t('actions.retry')} onRetry={() => void items.refetch()} />
                  : <ul className="space-y-1">{(items.data?.lines ?? []).map((l) => (
                    <li key={l.id} className="flex flex-wrap justify-between gap-x-4">
                      <span className="font-medium">{l.item ? `${l.item.name} · ${l.item.code}` : ''}</span>
                      <span className="tabular-nums">{formatQuantity(l.quantity ?? '0', getNumberLocale())} {l.item ? stockUnitCode(l.item.unit.code, t) : ''}</span>
                    </li>))}</ul>}
            </dd></div>
            {x.note && <div><dt className="text-sm text-muted-foreground">{t('form.note')}</dt><dd>{x.note}</dd></div>}
          </dl>
        </RecordSection>
        <RecordSection title={t('workOrderTransfer.halves')} data-testid="work-order-transfer-halves">
          <ul className="space-y-2">
            {ret && <FramedListItem inset><Link className="font-medium hover:underline" to={`/stock/documents/${ret.id}`}>{ret.number}</Link><span className="block text-sm text-muted-foreground">{t('workOrderTransfer.returnHalf')}</span></FramedListItem>}
            {iss && <FramedListItem inset><Link className="font-medium hover:underline" to={`/stock/documents/${iss.id}`}>{iss.number}</Link><span className="block text-sm text-muted-foreground">{t('workOrderTransfer.issueHalf')}</span></FramedListItem>}
          </ul>
        </RecordSection>
      </RecordStack>
    </RecordShell>
  );
};
export default StockWorkOrderTransferDetail;
