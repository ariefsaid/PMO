import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { Drawer } from '@/src/components/templates/Drawer';
import { RecordHeader, type RecordMenuItem } from '@/src/components/templates/RecordHeader';
import { RecordHolderLine } from '@/src/components/templates/RecordHolderLine';
import { RecordPageState } from '@/src/components/templates/RecordPageState';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { ActivityTimeline, ActivityTimelineItem } from '@/src/components/blocks/ActivityTimeline';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { useToast } from '@/src/components/blocks/Toast';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { useAuth } from '@/src/auth/useAuth';
import { usePaymentList, usePaymentListMutations } from '@/src/hooks/useProcurementRecords';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { formatDay } from '@/src/lib/format';
import type { PaymentListDetail } from '@/src/lib/paymentRequests/contract';
import { refusalLine, useRefusalText } from '@/src/lib/refusals';
import { PausedNotice } from '../PausedNotice';
import { ListBuild } from './ListBuild';
import { ListDecide } from './ListDecide';
import { LIST_TONE, isDraft } from './listModel';
import { ListPay } from './ListPay';
import { useDeciderRoleName } from './lineFacts';

const INDEX = '/finance/payment-lists';

/** Who holds the list now and what comes next. */
const HolderLine: React.FC<{ detail: PaymentListDetail }> = ({ detail: { list } }) => {
  const { t } = useTranslation('paymentLists');
  const me = useAuth().currentUser?.id;
  const roleName = useDeciderRoleName();
  const decided = list.decider_name && list.decided_at ? ` ${t('head.decidedBy', { name: list.decider_name, date: formatDay(list.decided_at) })}` : '';
  const proposed = list.sender_name && list.sent_at ? ` ${t('head.proposed', { name: list.sender_name, date: formatDay(list.sent_at) })}` : '';
  if (isDraft(list.status)) return <RecordHolderLine unavailable={list.created_by_name ? t('head.heldByPerson', { name: list.created_by_name }) : t('head.heldByFinance')} next={t('head.nextSend')} />;
  if (list.status === 'sent') return <RecordHolderLine unavailable={<>{t('head.waitingFor')} <strong className="font-semibold">{list.decider_id === me ? t('head.you') : list.decider_name}</strong>{list.decider_id !== me && list.decider_role && `, ${roleName(list.decider_role)}`}.{proposed}</>} />;
  if (list.status === 'done') return <RecordHolderLine unavailable={<>{t('head.finished')}{decided}</>} />;
  if (list.status === 'cancelled') return <RecordHolderLine unavailable={t('head.cancelled')} />;
  return <RecordHolderLine unavailable={<>{t('head.heldByFinance')}{decided}</>} />;
};

/** What happened to the list, the newest first. */
const ListHistory: React.FC<{ detail: PaymentListDetail; onClose: () => void }> = ({ detail, onClose }) => {
  const { t } = useTranslation('paymentLists');
  const { t: shared } = useTranslation('paymentRequests');
  const titleOf = (lineId: string | null) => detail.lines.find((line) => line.id === lineId)?.title;
  return (
    <Drawer open title={t('head.history')} subtitle={t('listTitle', { title: detail.list.title })} onClose={onClose}>
      <ActivityTimeline aria-label={t('head.history')}>
        {[...detail.events].sort((a, b) => b.at.localeCompare(a.at)).map((event) => (
          <ActivityTimelineItem key={event.id} icon={<Icon name="clock" />}>
            <div className="text-control">
              <p className="font-medium">{shared(`paymentRequests:listEvent.${event.kind}`)}</p>
              {titleOf(event.line_id) && <p>{titleOf(event.line_id)}</p>}
              <p className="text-muted-foreground">{[event.actor_name, formatDay(event.at)].filter(Boolean).join(' · ')}</p>
              {event.comment && <p>{event.comment}</p>}
            </div>
          </ActivityTimelineItem>
        ))}
      </ActivityTimeline>
    </Drawer>
  );
};

const ListRecord: React.FC<{ detail: PaymentListDetail; onBack: () => void }> = ({ detail, onBack }) => {
  const { t } = useTranslation('paymentLists');
  const { t: shared } = useTranslation('paymentRequests');
  const { toast } = useToast();
  const refused = useRefusalText();
  const phone = useIsNarrow();
  const { recall } = usePaymentListMutations();
  const [history, setHistory] = useState(false);
  const [recalling, setRecalling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { list, may } = detail;
  const name = t('listTitle', { title: list.title });
  const doRecall = async () => {
    setBusy(true); setError(null);
    try { await recall.mutateAsync(list.id); setRecalling(false); toast(t('head.recalled'), undefined, 'success'); }
    catch (err) { setError(refusalLine(refused(err))); }
    setBusy(false);
  };
  const menuItems: RecordMenuItem[] = [
    { key: 'history', label: t('head.history'), onSelect: () => setHistory(true) },
    ...(may.recall ? [{ key: 'recall', label: t('head.recall'), onSelect: () => setRecalling(true) }] : []),
  ];
  const State = isDraft(list.status) ? ListBuild : list.status === 'sent' ? ListDecide : ListPay;
  // Each state starts fresh: what a person typed in the draft has no meaning in the sent list.
  const body = <State key={State === ListBuild ? 'build' : list.status === 'sent' ? 'decide' : 'pay'} detail={detail} />;
  return (
    <>
      <PausedNotice paused={detail.paused} />
      <RecordShell
        parentInBreadcrumb trail={[{ label: t('title'), href: INDEX }, { label: list.title }]} back={{ label: t('title'), onBack }}
        items={[]} value="list" onChange={() => undefined} ariaLabel={name} idBase="payment-list"
        header={<RecordHeader name={name} status={<StatusBadge tone={LIST_TONE[list.status]}>{shared(`paymentRequests:listStatus.${list.status}`)}</StatusBadge>} meta={<HolderLine detail={detail} />} menuItems={menuItems} menuLabel={t('head.menu')} />}
        afterHeader={phone ? undefined : body}
      >{phone ? body : null}</RecordShell>
      {history && <ListHistory detail={detail} onClose={() => setHistory(false)} />}
      <ConfirmDialog open={recalling} title={t('head.recall')} description={t('head.recallText', { name: list.decider_name ?? '' })} confirmLabel={t('head.recallDo')} cancelLabel={t('cancel')}
        loading={busy} error={error} onConfirm={() => void doRecall()} onCancel={() => { setRecalling(false); setError(null); }} />
    </>
  );
};

/** `/finance/payment-lists/:id`: one payment list (`usePaymentList`). It hosts `ListBuild`, `ListDecide` and `ListPay`. Exported from `pages/finance/PayablesPage.tsx`. */
export const PaymentListPage: React.FC = () => {
  const { t } = useTranslation('paymentLists');
  const { id } = useParams();
  const navigate = useNavigate();
  const onOff = useOrgSwitch('paymentRequests');
  const read = usePaymentList(id, onOff.data === true);
  const onBack = () => navigate(INDEX);
  if (read.data && onOff.data) return <ListRecord key={read.data.list.id} detail={read.data} onBack={onBack} />;
  const failed = onOff.isError ? onOff : read;
  return (
    <RecordPageState
      read={{ isPending: onOff.data === undefined ? !onOff.isError : onOff.data && read.isPending, isError: onOff.isError || (Boolean(onOff.data) && read.isError), refetch: () => failed.refetch() }}
      backLabel={t('title')} onBack={onBack} testId="payment-list" error={{ title: t('readFailed'), sub: t('readFailedSub'), titleAsPageHeading: true }}
      notFound={onOff.data === false ? { icon: 'lock', title: t('off'), sub: t('offSub') } : { icon: 'payments', title: t('notFound'), sub: t('notFoundSub') }}
    />
  );
};
