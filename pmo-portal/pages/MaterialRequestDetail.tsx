import { RequestBorrowingNotice } from '@/src/components/stock/RequestBorrowingNotice';
import React, { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ROW_RETURN_STATE_KEY, useQueueBack } from '@/src/hooks/useRowReturn';
import { useTranslation } from 'react-i18next';
import { FollowUpTaskButton } from '@/src/components/tasks/FollowUpTaskButton';
import { cn } from '@/src/lib/ui/cn';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { RecordHolderLine, type RecordHolderLineProps } from '@/src/components/templates/RecordHolderLine';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { DecisionPopover } from '@/src/components/blocks/DecisionPopover';
import { recordMenuOpener } from '@/src/lib/ui/recordMenuOpener';
import { MaterialRequestChain } from './materialRequests/MaterialRequestChain';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { WarehouseField } from '@/src/components/stock/WarehouseField';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { useDeliveryNoteSettings, useMaterialRequest, useMaterialRequestMutations, useStepPins, useWaitingForMe } from '@/src/hooks/useMaterialRequests';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { waitingForText } from '@/src/lib/approvals/waitingFor';
import { useMyStockLocations, useStockWarehouses } from '@/src/hooks/useStock';
import { formatQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { formatDay } from '@/src/lib/format';
import { RequestStatusPill, RequestWorkOrder, StepStatusPill } from './materialRequests/shared';
import { useLabels, useRefusalText, useUserNames } from './materialRequests/useMaterialRequestText';
import { UsageWarning } from './materialRequests/UsageWarning';
import { ManifestNumber } from './materialRequests/ManifestNumber';
import { RequestTrace } from './materialRequests/RequestTrace';
import { useRequestDocument } from './materialRequests/useRequestDocument';
import { lineDelivery } from './materialRequests/traceRules';
import { useUsageThresholds } from '@/src/hooks/useUsageThresholds';
import type { MaterialRequestLine as RequestLine } from '@/src/lib/repositories/materialRequests';

import { DataTable, type Column } from '@/src/components/templates/table';
import { safeTrack, trackJobStarted } from '@/src/lib/analytics';
import { JobStartOnMount } from '@/src/lib/analytics/JobStartOnMount';
/** The current round's open step and whether it is the round's last (the one whose approver may pick the source warehouse). */
function openStepOf(steps: Array<{ round: number; position: number; status: string }>, round: number): { position: number; isLast: boolean } | undefined {
  const live = steps.filter((s) => s.round === round && s.status !== 'superseded');
  const open = live.find((s) => s.status === 'open');
  return open && { position: open.position, isLast: open.position === live.reduce((n, s) => Math.max(n, s.position), 0) };
}

type Dialog = null | { kind: 'return' | 'reject' | 'approve'; anchor: HTMLElement | null } | { kind: 'withdraw' } | { kind: 'retry' };

/** One request: the chain and who acted, the lines against plan, the decision controls, and the link to the transfer draft. */
const MaterialRequestDetailPage: React.FC = () => {
  // Both catalogues load before first paint: the approve dialog and the stock pickers render `stock` text, and a namespace that is
  // still loading when the dialog opens suspends the route and re-mounts this page, losing the open dialog (#2685, SPA arrival).
  const { t } = useTranslation(['materialRequests', 'stock', 'approvalInbox']);
  const { t: tc } = useTranslation('common');
  const { t: tt } = useTranslation('materialTrace');
  const { requestId } = useParams();
  const navigate = useNavigate();
  const returnState = useLocation().state as Record<string, unknown> | null;
  const fromQueue = Boolean(returnState?.[ROW_RETURN_STATE_KEY]);
  const back = useQueueBack(() => navigate('/material-requests'));
  const { toast } = useToast();
  const { currentUser } = useAuth();
  const may = usePermission();
  const refusal = useRefusalText();
  const name = useUserNames();
  const labels = useLabels();
  const roleName = useBuiltInRoleName();
  const q = useMaterialRequest(requestId);
  const usage = useUsageThresholds();
  // Each read below is asked only in the state that shows it: the queue and pins while a step is open, the source
  // warehouses while someone may pick one (the final step's approver, or the retry after approval).
  const r = q.data;
  const pending = r?.status === 'pending';
  const openStep = r ? openStepOf(r.steps, r.round) : undefined;
  const waiting = useWaitingForMe(pending);
  // While a step is open the warehouse list serves only the approve dialog of the person deciding it, so only that person reads it.
  const decidesOpenStep = Boolean(r && pending && openStep && may('decide', 'materialRequest', {
    record: { status: r.status, created_by: r.createdBy, inMyQueue: (waiting.data ?? []).some((w) => w.requestId === r.id && w.stepPosition === openStep.position) },
    currentUserId: currentUser?.id,
  }));
  const pickSource = Boolean(r) && ((pending && openStep?.isLast === true && decidesOpenStep)
    || (r?.status === 'approved' && (!r.transferDocumentId || r.transferCancelled) && r.createdBy !== currentUser?.id));
  const { data: dnSettings } = useDeliveryNoteSettings();
  const { data: warehouses } = useStockWarehouses(false, { enabled: pickSource });
  // Who keeps which warehouse matters only when keeping one is what lets this person send from it (an Admin may regardless).
  const myLocations = useMyStockLocations(pickSource && !may('create', 'stockDocument', { record: { isKeeper: false } }));
  const m = useMaterialRequestMutations();
  const pins = useStepPins(pending ? r?.projectId : undefined);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [source, setSource] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const { doc } = useRequestDocument({ transferDocumentId: r?.transferDocumentId ?? null });

  if (q.isPending) return <ListState variant="loading" rows={4} />;
  const req = q.data;
  if (q.isError || !req) return (
    <div>
      {q.isError
        ? <ListState variant="error" title={t('detail.error', 'This request could not be loaded.')} retryLabel={t('detail.retryLoad', 'Try again')} onRetry={() => void q.refetch()} />
        : <ListState variant="empty" icon="reports" title={t('detail.notFound', 'Request not found')} />}
      <Link to={fromQueue ? '/approvals' : '/material-requests'} onClick={(event) => {
        if (fromQueue && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); back(); }
      }} className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-primary-text hover:underline">{fromQueue ? t('detail.backToApprovals', 'Back to approvals') : t('detail.backToList', 'Back to material requests')}</Link>
    </div>
  );

  const round = req.steps.filter((s) => s.round === req.round && s.status !== 'superseded');
  const last = round.reduce((n, s) => Math.max(n, s.position), 0);
  const open = round.find((s) => s.status === 'open');
  const mine = (waiting.data ?? []).find((w) => w.requestId === req.id && w.stepPosition === open?.position);
  const ctx = { record: { status: req.status, created_by: req.createdBy, inMyQueue: Boolean(mine) }, currentUserId: currentUser?.id };
  const canDecide = Boolean(open) && may('decide', 'materialRequest', ctx);
  const canEdit = may('edit', 'materialRequest', ctx);
  const canWithdraw = may('withdraw', 'materialRequest', ctx);
  const needsSource = open?.position === last;
  const itemName = (l: RequestLine) => (l.itemCode ? `${l.itemName} · ${l.itemCode}` : '—');
  const qty = (n: number | null | undefined, l: RequestLine, over = false) => n === null || n === undefined
    ? <span className="text-muted-foreground">—</span>
    : <span className={cn('whitespace-nowrap tabular-nums', over && 'font-medium text-warning-foreground')}>{formatQuantity(String(n), getNumberLocale())}{l.unitCode && <span className="font-normal text-muted-foreground"> {l.unitCode}</span>}</span>;
  // One row per item: the requested quantity, then the plan it is judged against, what was requested before and the new
  // total, each in its own right-aligned column. Where the plan comes from, the over-plan reason and a usage warning sit under the item.
  const lineColumns: Column<RequestLine>[] = [
    { key: 'item', header: t('form.item', 'Item'), rowHeader: true, cell: (l) => <div className="min-w-0 space-y-1" data-testid="mrq-detail-line">
      <span className="block break-words font-medium text-foreground">{itemName(l)}</span>
      {l.planQty !== null && l.planSource && <span className="block text-control font-normal text-muted-foreground" data-testid="mrq-detail-plan-source">{t(`form.planSource.${l.planSource}`, { standard: 'From usage standards', adjusted: 'Adjusted by the planner', allowance: 'From material allowance', none: 'No plan' }[l.planSource])}</span>}
      {l.overPlanReason && <span className="block break-words text-control font-normal text-foreground">{l.planSource === 'none' ? t('detail.noPlanReason', 'No plan yet: {{reason}}', { reason: l.overPlanReason }) : t('detail.overPlanReason', 'Over plan: {{reason}}', { reason: l.overPlanReason })}</span>}
      {l.planQty !== null && <span className="block font-normal"><UsageWarning line={{ planQty: l.planQty, priorQty: l.priorQty ?? 0, quantity: l.quantity }} thresholds={usage.thresholds} /></span>}
    </div> },
    { key: 'quantity', header: t('detail.requested', 'Requested'), align: 'num', size: 136, cell: (l) => qty(l.quantity, l) },
    { key: 'plan', header: t('form.figures.plan', 'Plan'), align: 'num', size: 136, cell: (l) => qty(l.planQty, l) },
    { key: 'prior', header: t('form.figures.prior', 'Requested before'), align: 'num', size: 152, cell: (l) => (l.planQty === null ? null : qty(l.priorQty ?? 0, l)) },
    { key: 'total', header: t('form.figures.total', 'New total'), align: 'num', size: 136, cell: (l) => (l.planQty === null ? null : qty((l.priorQty ?? 0) + l.quantity, l, l.planSource !== 'none' && (l.priorQty ?? 0) + l.quantity > l.planQty)) },
    // #3589: what the transfer document carries for the item, then what is still owed once it is posted, in words as well as figures.
    ...(doc && doc.status !== 'Cancelled' ? [
      { key: 'delivered', header: doc.status === 'Draft' ? tt('lines.toSend', 'To send') : tt('lines.delivered', 'Delivered'), align: 'num', size: 136, cell: (l: RequestLine) => qty(lineDelivery(l, doc).onDocument, l) },
      ...(doc.status === 'Posted' ? [{ key: 'outstanding', header: tt('lines.outstanding', 'Outstanding'), align: 'num', size: 152, cell: (l: RequestLine) => {
        const d = lineDelivery(l, doc);
        const amount = (n: number) => `${formatQuantity(String(n), getNumberLocale())} ${l.unitCode ?? ''}`.trim();
        // One tinted badge in words, as the receiving model shows a backorder: colour never carries the state alone.
        return <span data-testid="mrq-line-outstanding" className="inline-flex justify-end">
          {d.state === 'short' ? <StatusPill variant="warn">{tt('lines.short', 'Short by {{qty}}', { qty: amount(d.outstanding ?? 0) })}</StatusPill>
            : d.state === 'over' ? <StatusPill variant="progress">{tt('lines.over', 'Over by {{qty}}', { qty: amount((d.onDocument ?? 0) - l.quantity) })}</StatusPill>
            : <StatusPill variant="won">{tt('lines.full', 'In full')}</StatusPill>}
        </span>;
      } } as Column<RequestLine>] : []),
    ] as Column<RequestLine>[] : []),
  ];
  const sourceWarehouses = (warehouses ?? []).filter((w) => w.kind === 'central' && !w.archived_at);
  // The request's own destination is never a source: stock cannot be sent to the place it leaves from.
  const retrySourceOptions = sourceWarehouses
    .filter((w) => w.id !== req.toWarehouseId)
    .filter((w) => may('create', 'stockDocument', { record: { isKeeper: myLocations.keeps(w.id) } }));
  // The retry RPC refuses both the author and anyone who is not a source-warehouse keeper or Admin.
  const canRetryTransfer = req.status === 'approved' && (!req.transferDocumentId || req.transferCancelled) &&
    req.createdBy !== currentUser?.id && retrySourceOptions.length > 0;
  // Final approval records the decision alone; the keeper picks the warehouse and sends next (FR-MRQ-011).
  const waitingOnKeeper = req.status === 'approved' && !req.transferDocumentId;
  const noApprover = req.status === 'pending' && !open;
  // fix-waiting item 3: who the open step waits for. A pinned person is named; otherwise the step's role.
  const pinned = open ? (pins.data ?? []).find((pin) => pin.position === open.position) : undefined;
  // FR-TR-010: an unpinned step shows its built-in job role through the org's rename, or its localised access level.
  // A pinned step keeps the named person and its label, so no role is invented for them.
  const openRole = open ? (open.jobRole ? roleName(open.jobRole) : labels.role[open.role] ?? open.role) : '';
  const waitingLine = req.status === 'pending' && open
    ? waitingForText({ names: pinned ? [name(pinned.approverId)] : [], role: pinned ? open.label : `${open.label} · ${openRole}`, step: { n: open.position, of: last } }, tc)
    : null;
  // The held line: the open step's approver, the requester of a draft, or the stock keeper once approved. Nobody is named otherwise.
  const openWho = open ? (pinned ? `${name(pinned.approverId)}, ${open.label}` : `${open.label} · ${openRole}`) : '';
  const keeper = t('holder.stockKeeper', 'the stock keeper');
  let holderProps: RecordHolderLineProps | null = null;
  if (req.status === 'pending' && open) {
    holderProps = {
      holder: openWho,
      next: last > 1 ? t('holder.nextStep', { defaultValue: 'decide step {{n}} of {{of}}.', n: open.position, of: last }) : t('holder.nextDecide', 'decide it.'),
      whoCanAct: canDecide ? null : openWho,
    };
  } else if (req.status === 'draft') {
    holderProps = { holder: name(req.createdBy), next: t('holder.nextSend', 'edit it and send it.') };
  } else if (waitingOnKeeper) {
    holderProps = { holder: keeper, next: t('holder.nextSendStock', 'choose the warehouse and send the stock.') };
  } else if (req.status === 'approved' && req.transferDocumentId && !req.transferCancelled) {
    holderProps = { holder: keeper, next: t('holder.nextPost', 'post the transfer.') };
  } else if (req.status === 'fulfilled' || req.status === 'rejected' || req.status === 'cancelled') {
    holderProps = {};
  }
  // 3103: the keeper of the transfer's source sets the manifest number; the database refuses anyone else.
  const canSetManifest = Boolean(req.transferDocumentId) && !req.transferCancelled && may('create', 'stockDocument', { record: { isKeeper: true } });
  const canPrintDeliveryNote = Boolean(dnSettings?.enabled) && (req.status === 'approved' || req.status === 'fulfilled');

  const close = () => { setDialog(null); setDialogError(null); };
  const run = async (work: () => Promise<unknown>, success: string) => {
    setDialogError(null);
    try { await work(); toast(success, req.number, 'success'); close(); }
    catch (err) { setDialogError(refusal(err)); }
  };
  const decide = (decision: 'approve' | 'return' | 'reject', reason?: string) => run(
    () => m.decide.mutateAsync({ id: req.id, position: open!.position, decision, reason, sourceWarehouseId: decision === 'approve' && needsSource && source ? source : null }),
    decision === 'approve' ? t('detail.approved', 'Step approved') : decision === 'return' ? t('detail.returned', 'Sent back to the requester') : t('detail.rejected', 'Request rejected'));

  const menuLabel = t('detail.moreActions', 'More actions');
  const menuItems = [
    ...(canDecide ? [
      { key: 'return', label: t('detail.return', 'Send back'), onSelect: () => { safeTrack(() => { trackJobStarted('CF-AP-2'); trackJobStarted('PM-3'); }); setDialog({ kind: 'return', anchor: recordMenuOpener(menuLabel) }); } },
      { key: 'reject', label: t('detail.reject', 'Reject'), onSelect: () => { safeTrack(() => trackJobStarted('PM-3')); setDialog({ kind: 'reject', anchor: recordMenuOpener(menuLabel) }); } }] : []),
    ...(canWithdraw ? [{ key: 'withdraw', label: t('detail.withdraw', 'Withdraw request'), onSelect: () => setDialog({ kind: 'withdraw' } as const) }] : []),
    ...(canPrintDeliveryNote && (canDecide || canEdit) ? [{ key: 'printDeliveryNote', label: t('detail.printDeliveryNote', 'Print delivery note'), onSelect: () => navigate(`/material-requests/${req.id}/delivery-note`) }] : []),
  ];

  return (
    <RecordShell
      parentInBreadcrumb={!fromQueue}
      trail={[{ label: t('form.back', 'Material requests'), href: '/material-requests' }, { label: req.number }]}
      back={{ label: fromQueue ? t('detail.approvals', 'Approvals') : t('form.back', 'Material requests'), onBack: back, phoneOnly: !fromQueue, className: fromQueue ? undefined : 'hidden max-[920px]:block' }}
      header={<RecordHeader panelInset showAllStats dockPrimaryOnMobile name={req.number} status={<RequestStatusPill status={req.status} />}
        holder={holderProps ? <RecordHolderLine testId="mrq-holder" {...holderProps} /> : undefined}
        stats={[
          { label: t('detail.raisedBy', 'Raised by'), value: name(req.createdBy) },
          { label: t('form.neededBy', 'Needed by'), value: formatDay(req.neededBy) },
          { label: t('list.columns.workOrder', 'Work order'), value: <RequestWorkOrder linkProject workOrderId={req.workOrderId} projectId={req.projectId} workOrder={req.workOrder ?? null} project={req.project ?? null} /> },
        ]}
        primaryAction={canDecide ? <Button variant="primary" onClick={(event) => setDialog({ kind: 'approve', anchor: event.currentTarget })}><Icon name="check" />{t('detail.approve', 'Approve')}</Button>
          : canEdit ? <Button variant="primary" onClick={() => navigate(`/material-requests/${req.id}/edit`)}><Icon name="pencil" />{t('detail.edit', 'Edit and send')}</Button>
          : canPrintDeliveryNote ? <Button variant="primary" onClick={() => navigate(`/material-requests/${req.id}/delivery-note`)}><Icon name="doc" />{t('detail.printDeliveryNote', 'Print delivery note')}</Button> : undefined}
        menuItems={menuItems} menuLabel={menuLabel}>
        {req.note && <p>{req.note}</p>}
        <div><FollowUpTaskButton type="material_request" recordId={req.id} projectId={req.projectId} defaultName={req.number} finished={['fulfilled', 'rejected', 'cancelled'].includes(req.status)} /></div>
      </RecordHeader>}
      afterHeader={<div className="px-4 pb-4 empty:hidden"><MaterialRequestChain request={req} pins={pins.data} /></div>}
      items={[{ value: 'request', label: t('detail.chain', 'Approval') }]}
      value="request"
      onChange={() => {}}
      ariaLabel={t('form.back', 'Material requests')}
      idBase="material-request"
    >

      <RecordStack>
        {canDecide && <JobStartOnMount id="CF-AP-1" />}
        {/* The notice reads the reservation switch itself, so it mounts only for a request that borrowed. */}
        <RequestTrace req={req} waitingLine={waitingLine} requesterName={name(req.createdBy)} />
        {req.borrowing?.borrowing && <RequestBorrowingNotice borrowing={req.borrowing} />}
        {req.transferDocumentId && (
          <RecordSection title={t('detail.transfer', 'Delivery')}>
            <p>
              {req.status === 'fulfilled' ? t('detail.transferPosted', 'The stock keeper has posted the transfer.') : t('detail.transferDraft', 'A transfer draft is ready for the stock keeper to post.')}{' '}
              <Link to={`/stock/documents/${req.transferDocumentId}`} className="font-medium text-primary-text hover:underline">{t('detail.openTransfer', 'Open the delivery document')}</Link>
            </p>
            {req.transferCancelled && <p role="status" className="text-warning-foreground">{t('detail.transferCancelled', 'The transfer was cancelled. The request is still approved.')}</p>}
            <ManifestNumber request={req} canEdit={canSetManifest} />
          </RecordSection>
        )}
        {(canRetryTransfer || waitingOnKeeper) && (
          <RecordSection title={t('detail.transfer', 'Delivery')}>
            {waitingOnKeeper && <p role="status">{canRetryTransfer ? t('detail.keeperNext', 'Approved. Choose the warehouse and send the stock.') : t('detail.keeperWaiting', 'Approved. The stock keeper chooses the warehouse and sends the stock next.')}</p>}
            {canRetryTransfer && <Button variant="outline" onClick={() => setDialog({ kind: 'retry' })}>{waitingOnKeeper ? t('detail.chooseAndSend', 'Choose warehouse and send') : t('detail.retry', 'Create the transfer again')}</Button>}
          </RecordSection>
        )}

        <RecordSection title={t('detail.chain', 'Approval')}>
 {waitingLine && <p role="status" data-testid="mrq-waiting-for" className="mb-2 font-medium">{waitingLine}</p>}
          {noApprover && <p role="status" className="mb-2 text-warning-foreground">{t('detail.noApprover', 'No approver is available for the open step. Ask an administrator.')}</p>}
          {round.length === 0 ? <p className="text-muted-foreground">{t('detail.notSent', 'Not sent for approval yet.')}</p> : (
            <ol className="space-y-2" data-testid="mrq-chain">
              {round.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium">{t('list.stepOf', 'Step {{n}}: {{label}}', { n: s.position, label: s.label })}</span>
                  <StepStatusPill status={s.status} />
                  {s.decidedBy && <span className="text-control text-muted-foreground">
                    {s.actedFor
                      ? t('detail.actedFor', '{{who}} for {{for}}, {{date}}', { who: name(s.decidedBy), for: name(s.actedFor), date: formatDay(s.decidedAt ?? '') })
                      : t('detail.actedBy', '{{who}}, {{date}}', { who: name(s.decidedBy), date: formatDay(s.decidedAt ?? '') })}</span>}
                  {s.reason && <span className="w-full text-control">{s.reason}</span>}
                </li>
              ))}
            </ol>
          )}
        </RecordSection>

        <RecordSection title={t('detail.lines', 'Items')} flush>
          <DataTable<RequestLine> rows={req.lines} columns={lineColumns} rowKey={(l) => l.id} tableId="material-request-lines" accessibleName={t('detail.lines', 'Items')} embedded cardValuesEnd />
        </RecordSection>

        <RecordSection title={t('detail.history', 'History')}>
          <ul className="space-y-1 text-control">
            {req.events.map((e) => (
              <li key={e.id}>{formatDay(e.createdAt)} · {labels.event[e.action] ?? e.action} · {name(e.actorId)}{e.actedFor ? ` (${t('detail.standingFor', 'for {{name}}', { name: name(e.actedFor) })})` : ''}{e.reason ? ` — ${e.reason}` : ''}</li>
            ))}
          </ul>
        </RecordSection>
      </RecordStack>

      {dialog?.kind === 'approve' && <DecisionPopover open anchor={dialog.anchor} kind="approve" title={t('approvalInbox:popover.approveTitle', 'Approve {{name}}?', { name: req.number })}
        line={!needsSource ? t('detail.approveBody', 'Approve step {{n}} of {{number}}.', { n: open?.position, number: req.number })
          : retrySourceOptions.length > 0 ? undefined : t('detail.finalBody', 'Approving records your decision. The stock keeper chooses the warehouse and sends the stock.')}
        noteReader={name(req.createdBy)} loading={m.decide.isPending} error={dialogError} onCancel={close} onConfirm={(text) => void decide('approve', text || undefined)}>
        {needsSource && retrySourceOptions.length > 0 && <WarehouseField label={t('detail.sourceOptional', 'Warehouse the material leaves from (optional)')} value={source} onChange={setSource} warehouses={retrySourceOptions}
          clearable placeholder={t('detail.leaveToKeeper', 'Leave it to the stock keeper')} helper={t('detail.sourceHelp', 'Leave this empty and the stock keeper chooses the warehouse and sends the stock. If you choose one, the transfer is created as a draft.')} />}
      </DecisionPopover>}
      {(dialog?.kind === 'return' || dialog?.kind === 'reject') && <DecisionPopover key={dialog.kind} open anchor={dialog.anchor} kind={dialog.kind}
        title={dialog.kind === 'reject' ? t('approvalInbox:reason.rejectTitle', 'Reject {{name}}', { name: req.number }) : t('approvalInbox:reason.returnTitle', 'Return {{name}}', { name: req.number })}
        line={dialog.kind === 'reject' ? t('approvalInbox:reason.placeholder', 'The requester will read this reason.') : t('approvalInbox:popover.returnLineNoAmount', 'The person who gets it back sees the reason.')}
        loading={m.decide.isPending} error={dialogError} onCancel={close} onConfirm={(reason) => void decide(dialog.kind, reason)} />}
      <ConfirmDialog open={dialog?.kind === 'withdraw'} tone="destructive" title={t('detail.withdrawTitle', 'Withdraw this request')} confirmLabel={t('detail.withdraw', 'Withdraw request')}
        description={t('detail.withdrawBody', 'The request is cancelled and its approvers are no longer asked.')} loading={m.cancel.isPending} error={dialogError}
        onCancel={close} onConfirm={() => void run(() => m.cancel.mutateAsync({ id: req.id }), t('detail.withdrawn', 'Request withdrawn'))} />
      <ConfirmDialog open={dialog?.kind === 'retry'} title={waitingOnKeeper ? t('detail.chooseAndSend', 'Choose warehouse and send') : t('detail.retry', 'Create the transfer again')}
        confirmLabel={waitingOnKeeper ? t('detail.chooseAndSend', 'Choose warehouse and send') : t('detail.retry', 'Create the transfer again')}
        description={<WarehouseField label={t('detail.source', 'Warehouse the material leaves from')} required value={source} onChange={setSource} warehouses={retrySourceOptions}
          placeholder={t('detail.chooseSource', 'Choose a warehouse')} />}
        confirmDisabled={!source} loading={m.retryTransfer.isPending} error={dialogError} onCancel={close}
        onConfirm={() => void run(() => m.retryTransfer.mutateAsync({ id: req.id, sourceWarehouseId: source }), t('detail.retried', 'Transfer draft created'))} />
    </RecordShell>
  );
};
export default MaterialRequestDetailPage;
