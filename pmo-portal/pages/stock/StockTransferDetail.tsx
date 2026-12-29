import { MobileActionBar } from '@/src/components/templates/MobileActionBar';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import React, { useMemo, useRef, useState } from 'react';
import { safeTrack, trackJobDone, trackJobStarted } from '@/src/lib/analytics';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { RecordHolderLine, type RecordHolderLineProps } from '@/src/components/templates/RecordHolderLine';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { ReasonDialog } from '@/src/components/blocks/dialogs';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { FormGrid } from '@/src/components/blocks/form';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { HandoverCapture } from '@/src/components/stock/HandoverCapture';
import { HandoverPhotos } from '@/src/components/stock/HandoverPhotos';
import { buildConfirmation, emptyHandover, isHandoverComplete, type HandoverValue } from '@/src/components/stock/handoverValue';
import { useStockErrorText } from '@/src/components/stock/useStockErrorText';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useProfileNames } from '@/src/hooks/useProfileNames';
import { useMyStockLocations, useMySupervisedSites, useStockItemsByIds, useStockUnits, useStockWarehouses } from '@/src/hooks/useStock';
import { usePermission } from '@/src/auth/usePermission';
import { useDeliveryNoteSettings } from '@/src/hooks/useMaterialRequests';
import { useStockTags } from '@/src/hooks/useStockSiteWork';
import { useStockTransfer, useTransferConfirmations, useTransferProofStatus, useTransferRefresh, useTransferSettings } from '@/src/hooks/useStockTransfers';
import { useOperationalWaitingRoute } from '@/src/hooks/useOperationalWaitingRoute';
import { useRoleOptions } from '@/src/hooks/useRoleOptions';
import { formatDecisionDateTime } from '@/src/lib/format';
import { TRANSFER_VARIANT, openShortfalls } from './transferStatus';
import { formatQuantity, parseQuantity, unitCostFieldText, readQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { SHORT_REASONS } from '@/src/lib/stockShortReasons';
import { stockTransfersRepository as repo, type HandoverStage, type ProofRule, type QualityResult, type ShortReasonCode, type ShortResolution, type StockTransfer, type StockTransferLine } from '@/src/lib/repositories/stockTransfers';

import { DataTable, type Column } from '@/src/components/templates/table';
interface Count { counted: string; accepted: string; reason: string; quality: QualityResult | '' }
const ruleOf = (tag: { proof_required?: string; paper_required: boolean }): ProofRule => (tag.proof_required as ProofRule | undefined) ?? (tag.paper_required ? 'paper' : 'none');
const flagged = (item: object | undefined): boolean => (item as { needs_quality_check?: boolean } | undefined)?.needs_quality_check === true;

const text = (v: string | number | null): string | null => (v === null ? null : String(v));
const stringQuantities = (t: StockTransfer): StockTransfer => ({ ...t, lines: t.lines.map((l) => ({ ...l, qtySent: String(l.qtySent), qtyCounted: text(l.qtyCounted), qtyAccepted: text(l.qtyAccepted), qtyRejected: text(l.qtyRejected) })) });

/**
 * One transfer. Header: number, state, route and who sent / receives it (the Summary region); print and recall in its
 * action zone. Then ONE table of the lines (receiving: the counts as inputs; on record: sent, counted, accepted, rejected
 * in their own columns), the open shortfalls to decide, and the handover confirmations on record.
 */
const TransferRecord: React.FC<{ transferId: string | undefined }> = ({ transferId }) => {
  const { t } = useTranslation(['stock', 'waitingList']);
  const { toast } = useToast();
  const navigate = useNavigate();
  const errorText = useStockErrorText();
  const refresh = useTransferRefresh();
  const { realRole, effectiveRole } = useEffectiveRole();
  const me = useAuth().currentUser;
  const q = useStockTransfer(transferId);
  // A Sent transfer is ASSIGNED to its addressed receiver or a full keeper of its destination — never its sender, and
  // never every senior role that could technically receive it (1560/1308). Only fetched while Sent.
  const waitingRoute = useOperationalWaitingRoute('transfer_receipt', transferId, q.data?.status === 'Sent');
  const { label: roleLabel } = useRoleOptions();
  const confirmations = useTransferConfirmations(transferId);
  const proof = useTransferProofStatus(transferId);
  const settings = useTransferSettings();
  const deliveryNotes = useDeliveryNoteSettings();
  // Only the items on this transfer's lines are read, not the whole catalogue.
  const items = useStockItemsByIds((q.data?.lines ?? []).map((l) => l.itemId));
  const tags = useStockTags(true);
  const warehouses = useStockWarehouses(true);
  const units = useStockUnits(true);
  const profiles = useProfileNames();
  const mineLocations = useMyStockLocations();
  const supervisedSites = useMySupervisedSites();
  const may = usePermission();
  const [counts, setCounts] = useState<Record<string, Count>>({});
  // STO-3 and CF-SK-2 in a two-step transfer: the receiver's first count starts the job, the receipt finishes it.
  const jobStarted = useRef(false);
  const [handover, setHandover] = useState<HandoverValue>(emptyHandover());
  const [withHandover, setWithHandover] = useState(false);
  const [late, setLate] = useState<HandoverValue>(emptyHandover());
  const [reason, setReason] = useState('');
  const [reasonCode, setReasonCode] = useState<ShortReasonCode | ''>('');
  // 2974: an organisation may waive the two photos of a receipt confirmation; the send stage always keeps them.
  const photosRequired = settings.data?.receiptPhotosRequired !== false;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [recalling, setRecalling] = useState(false);
  const confirmationRetry = lookupRecovery(confirmations);
  const transfer = q.data ? stringQuantities(q.data) : q.data;   // a numeric column can arrive as a JSON number; the formatters take strings
  const itemById = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i])), [items.data]);
  const tagById = useMemo(() => new Map((tags.data ?? []).map((g) => [g.id, g])), [tags.data]);
  const unitCode = useMemo(() => new Map((units.data ?? []).map((u) => [u.id, u.code])), [units.data]);
  if (q.isPending) return <ListState variant="loading" rows={4} />;
  if (q.isError) return <ListState variant="error" title={t('states.errorTitle')} sub={t('states.errorSub')} retryLabel={t('actions.retry')} onRetry={() => void q.refetch()} />;
  if (!transfer) return <ListState variant="empty" icon="folder" title={t('transfers.notFound')} />;

  const loc = getNumberLocale();
  const wh = (id: string) => (id === transfer.fromWarehouseId ? transfer.fromWarehouseName : id === transfer.toWarehouseId ? transfer.toWarehouseName : undefined) ?? (warehouses.data ?? []).find((w) => w.id === id)?.name ?? '';
  const person = (id: string | null) => (id ? (profiles.data ?? []).find((p) => p.id === id)?.full_name ?? '' : '');
  const item = (l: StockTransferLine) => { const i = itemById.get(l.itemId); return l.itemName ?? (i ? `${i.name} · ${i.code}` : ''); };
  // #3866: no text came with the id, so this reader may not see the record. Say so, and print no number.
  const recordLink = (to: string, label: string | undefined) => (label ? <Link className="font-medium text-primary-text hover:underline" to={to}>{label}</Link> : t('transfers.detail.hidden'));
  const viewOnly = realRole !== effectiveRole;
  const isAdmin = realRole === 'Admin';
  // 2886: the supervisor files, the keeper posts. A site supervisor who is not the destination's keeper, the addressed receiver or an
  // Admin records a count of a delivery to their site; the keeper (or the named receiver) receives it, starting from that count.
  const isReceiver = isAdmin || (!!me?.id && me.id === transfer.toUserId) || mineLocations.keeps(transfer.toWarehouseId);
  const countOnly = !isReceiver && (supervisedSites.data ?? []).includes(transfer.toWarehouseId);
  const siteCounts = transfer.siteCounts ?? [];
  const myCount = siteCounts.find((c) => c.countedBy === me?.id);
  const siteLine = (l: StockTransferLine) => siteCounts.at(-1)?.lines.find((x) => x.lineId === l.id);
  const countOf = (l: StockTransferLine): Count => counts[l.id]
    ?? { counted: unitCostFieldText(String(siteLine(l)?.counted ?? l.qtySent)), accepted: unitCostFieldText(String(siteLine(l)?.accepted ?? l.qtySent)), reason: '', quality: '' };
  const setCount = (l: StockTransferLine, patch: Partial<Count>) => {
    if (!countOnly && !jobStarted.current) { jobStarted.current = true; safeTrack(() => trackJobStarted('STO-3', 'CF-SK-2')); }
    setCounts((c) => ({ ...c, [l.id]: { ...countOf(l), ...patch } }));
  };
  const rules = new Set<ProofRule>(transfer.lines.map((l) => { const tag = tagById.get(itemById.get(l.itemId)?.tag_id ?? ''); return l.proofRule ?? (tag ? ruleOf(tag as never) : 'none'); }).filter((r) => r !== 'none'));
  const needsProof = rules.size > 0;
  const blocking = needsProof && settings.data?.proofTiming !== 'may_follow';
  const proofRow = proof.data;
  const openShort = openShortfalls(transfer);
  // A shortfall is settled by a party to the transfer (stock_transfer_actor_ok 'any'): a named keeper of the source, a keeper of the
  // destination, the sender or the addressed receiver. A site supervisor who only counted the delivery leaves it to them (2886).
  const isParty = me?.id === transfer.sentBy || (!!me?.id && me.id === transfer.toUserId)
    || mineLocations.ids.has(transfer.fromWarehouseId) || mineLocations.keeps(transfer.toWarehouseId);
  const canResolve = may('resolve', 'stockTransfer', { record: { viewOnly, isParty } });
  const mine = me?.id === transfer.sentBy;
  // The sender never counts their own shipment (a second person recounts); only an Admin may, and the database audits it (STK_SELF_RECEIVE).
  const canCount = !mine || isAdmin;
  // The summary already names the addressed receiver; only the extra people (a destination keeper when the transfer is
  // unassigned or the addressed person is not the keeper) are added, so the same name never appears twice. The role
  // word is the person's actual role, never a static "keeper" label.
  const waitingOthers = waitingRoute.data
    ? { approvers: waitingRoute.data.approvers.filter((p) => p.id !== transfer.toUserId), routeKind: waitingRoute.data.routeKind }
    : undefined;
  // An error is surfaced whenever the read failed: the summary names only the addressed person, so the extra people
  // are unknown until the read succeeds.
  const waitingFailed = waitingRoute.isError;

  const run = async (fn: () => Promise<void>, done: string) => {
    setBusy(true); setError('');
    try { await fn(); await refresh(); toast(done, '', 'success'); setReason(''); setReasonCode(''); setWithHandover(false); setHandover(emptyHandover()); setLate(emptyHandover()); return true; }
    catch (err) { setError(errorText(err)); return false; } finally { setBusy(false); }
  };
  const receive = async () => {
    // A receiver who confirms the default counts never called setCount, so the start is sent here.
    if (!countOnly && !jobStarted.current) { jobStarted.current = true; safeTrack(() => trackJobStarted('STO-3', 'CF-SK-2')); }
    const ok = await receiveRun();
    // A site supervisor's count-only record is not the receipt, so it sends no done.
    if (ok && !countOnly) safeTrack(() => trackJobDone('STO-3', 'CF-SK-2'));
    return ok;
  };
  const receiveRun = () => run(async () => {
    const confirmation = withHandover ? await buildConfirmation(me!.org_id, transfer.id, handover, 'receive') : null;
    await repo.receive(transfer.id, transfer.lines.map((l) => { const c = countOf(l); return { lineId: l.id, counted: readQuantity(c.counted), accepted: readQuantity(c.accepted), rejectReason: c.reason, qualityResult: c.quality === '' ? null : c.quality }; }), confirmation);
  }, countOnly ? t('transfers.countRecordedToast') : t('transfers.receivedToast'));
  const lateStage: HandoverStage = transfer.status === 'Sent' ? 'send' : 'receive';
  const addProof = () => run(async () => {
    const stage = lateStage;
    await repo.recordHandover(transfer.id, { ...(await buildConfirmation(me!.org_id, transfer.id, late, stage)), stage });
  }, t('transfers.proofAddedToast'));
  // Text that is not a quantity in the viewer's number convention blocks the receipt and is named at its field.
  const readable = (v: string) => { const p = parseQuantity(v); return p !== null && p !== ''; };
  const refused = (v: string) => v.trim() !== '' && parseQuantity(v) === null ? t('form.errors.quantity') : undefined;
  const valid = transfer.lines.every((l) => { const c = countOf(l); return readable(c.counted) && readable(c.accepted) && (!(l.needsQualityCheck ?? flagged(itemById.get(l.itemId))) || c.quality !== ''); });
  const canSubmit = valid && !busy && (countOnly || ((!withHandover || isHandoverComplete(handover, photosRequired)) && (!blocking || (withHandover && isHandoverComplete(handover, photosRequired)))));

  const unitOf = (l: StockTransferLine) => stockUnitCode(unitCode.get(itemById.get(l.itemId)?.unit_id ?? '') ?? '', t);
  const qty = (v: string | null | undefined, l: StockTransferLine) => v === null || v === undefined
    ? <span className="text-muted-foreground">—</span>
    : <span className="whitespace-nowrap tabular-nums">{formatQuantity(v, loc)}{unitOf(l) && <span className="text-muted-foreground"> {unitOf(l)}</span>}</span>;
  const receiving = transfer.status === 'Sent' && !viewOnly && canCount && !(countOnly && myCount);
  const rejectedOf = (c: Count) => Number(readQuantity(c.counted) || 0) - Number(readQuantity(c.accepted) || 0);
  const shortOf = (l: StockTransferLine, c: Count) => Number(l.qtySent) - Number(readQuantity(c.counted) || 0);
  const flaggedLine = (l: StockTransferLine) => l.needsQualityCheck ?? flagged(itemById.get(l.itemId));
  const unitSlot = (l: StockTransferLine) => <span className="w-8 shrink-0 text-left text-control text-muted-foreground">{unitOf(l)}</span>;
  const lineColumn: Column<StockTransferLine> = { key: 'item', header: t('form.item'), rowHeader: true, cell: (l) => <span className="break-words font-medium text-foreground">{item(l)}</span> };
  const sentColumn: Column<StockTransferLine> = { key: 'sent', header: t('transfers.columns.sent'), align: 'num', size: 136, cell: (l) => qty(l.qtySent, l) };
  // Receiving: one row per line, the two counts as inputs on one right edge; the unit sits after each input.
  const receiveColumns: Column<StockTransferLine>[] = [lineColumn, sentColumn,
    { key: 'counted', header: t('transfers.counted'), align: 'num', keepWhenBlank: true, size: 168, cell: (l) => { const c = countOf(l); return <span className="inline-flex flex-nowrap items-center justify-end gap-2 align-middle">
      <TextField id={`counted-${l.id}`} hideLabel label={t('transfers.counted')} inputMode="decimal" value={c.counted} error={refused(c.counted)} onChange={(v) => setCount(l, { counted: v, accepted: c.accepted === c.counted ? v : c.accepted })} required wrapperClassName="w-24" className="text-right tabular-nums" />
      {unitSlot(l)}</span>; } },
    { key: 'accepted', header: t('transfers.accepted'), align: 'num', keepWhenBlank: true, size: 168, cell: (l) => { const c = countOf(l); return <span className="inline-flex flex-nowrap items-center justify-end gap-2 align-middle">
      <TextField id={`accepted-${l.id}`} hideLabel label={t('transfers.accepted')} inputMode="decimal" value={c.accepted} error={refused(c.accepted)} onChange={(v) => setCount(l, { accepted: v })} required wrapperClassName="w-24" className="text-right tabular-nums" />
      {unitSlot(l)}</span>; } },
  ];
  // On record: sent, counted, accepted and rejected each in their own column; the reason and the shortfall's outcome as text.
  const recordColumns: Column<StockTransferLine>[] = [lineColumn, sentColumn,
    { key: 'counted', header: t('transfers.counted'), align: 'num', size: 128, cell: (l) => qty(l.qtyCounted, l) },
    { key: 'accepted', header: t('transfers.accepted'), align: 'num', size: 128, cell: (l) => qty(l.qtyAccepted, l) },
    { key: 'rejected', header: t('transfers.columns.rejected'), align: 'num', size: 128, cell: (l) => (l.qtyRejected !== null && Number(l.qtyRejected) > 0 ? qty(l.qtyRejected, l) : null) },
    { key: 'note', header: t('transfers.columns.note'), size: 240, cell: (l) => {
      const parts = [
        ...(l.qtyRejected !== null && Number(l.qtyRejected) > 0 && l.rejectReason ? [l.rejectReason] : []),
        ...(l.shortResolution ? [`${t(`transfers.resolution.${l.shortResolution}`)}${l.shortReasonCode ? ` · ${t(`transfers.shortReasons.${l.shortReasonCode}`)}` : ''}${l.shortReason ? ` · ${l.shortReason}` : ''}`] : []),
      ];
      return parts.length > 0 ? <span className="break-words">{parts.join(' · ')}</span> : null;
    } },
  ];
  const checks = receiving ? transfer.lines.filter((l) => rejectedOf(countOf(l)) > 0 || flaggedLine(l) || shortOf(l, countOf(l)) > 0) : [];
  const recallItems = transfer.status === 'Sent' && !viewOnly && (mine || isAdmin) ? [{ key: 'recall', label: t('transfers.recallAction'), danger: true, onSelect: () => { setError(''); setRecalling(true); } }] : [];
  // Held line: a Sent transfer is held by its addressed receiver and the keepers the database names for the receipt.
  const heldNames = [...new Set([person(transfer.toUserId), ...(waitingOthers?.approvers ?? []).map((p) => p.name.trim())].filter(Boolean))];
  const heldRoles = [...new Set((waitingOthers?.approvers ?? []).map((p) => (p.role ? roleLabel(p.role) : '')).filter(Boolean))];
  const separator = t('transfers.holder.or', ' or ');
  let holderProps: RecordHolderLineProps = {};
  if (transfer.status === 'Sent') {
    holderProps = waitingFailed ? { state: 'failed', onRetry: () => void waitingRoute.refetch() }
      : waitingRoute.isPending ? { state: 'loading' }
        : { holder: heldNames.length ? [heldNames.join(separator), heldRoles.join(separator)].filter(Boolean).join(', ') : undefined, next: t('transfers.holder.nextReceive', 'receive and count the delivery.') };
  } else if (transfer.status === 'Received' && openShort.length > 0) {
    holderProps = { next: t('transfers.holder.nextShortfall', 'settle the shortfall.') };
  }
  const notes = (
    <>
      {transfer.receivedAt && <p>{t('transfers.receivedBy', { name: person(transfer.receivedBy), at: formatDecisionDateTime(new Date(transfer.receivedAt)) })}</p>}
      {proofRow && <p className="font-medium text-foreground">{proofRow.proofStatus === 'complete' ? t('proof.complete') : t('proof.outstandingMissing', { missing: proofRow.missing?.split(',').map((m) => t(`proof.rule.${m}`)).join(', ') })}</p>}
      {transfer.referenceLabel && <p>{t('transfers.reference.detail')}: {transfer.referenceDocument
        ? <Link className="font-medium text-primary-text hover:underline" to={`/projects/${transfer.referenceDocument.projectId}/documents?open=${transfer.referenceDocument.id}`}>{transfer.referenceLabel}</Link>
        : transfer.referenceLabel}</p>}
      {transfer.note && <p>{t('form.note')}: {transfer.note}</p>}
    </>
  );

  return (
    <RecordShell
      className="pb-24 md:pb-0"
      trail={[{ label: t('transfers.title'), href: '/stock/transfers' }, { label: transfer.number }]}
      back={{ label: t('transfers.title'), onBack: () => navigate('/stock/transfers') }}
      header={<section aria-label={t('transfers.summary')}>
        <RecordHeader
          panelInset
          clampNameOnMobile
          name={t('transfers.detailTitle')}
          status={<StatusPill variant={TRANSFER_VARIANT[transfer.status]}>{t(`transfers.status.${transfer.status}`)}</StatusPill>}
          meta={transfer.number}
          leading={transfer.cancelReason ? <StatusNotice tone="warning" role="status">{t('transfers.recalled', { reason: transfer.cancelReason })}</StatusNotice> : undefined}
          holder={<RecordHolderLine testId="transfer-waiting" {...holderProps} />}
          stats={[
            { label: t('form.fromWarehouse'), value: wh(transfer.fromWarehouseId) },
            { label: t('form.toWarehouse'), value: wh(transfer.toWarehouseId) },
            { label: t('transfers.sentFact'), value: t('transfers.sentBy', { name: person(transfer.sentBy), at: formatDecisionDateTime(new Date(transfer.sentAt)) }) },
            ...(transfer.toUserId ? [{ label: t('transfers.addressedFact'), value: t('transfers.addressedTo', { name: person(transfer.toUserId) }) }] : []),
            ...(transfer.workOrderId ? [{ label: t('transfers.detail.workOrder'), value: recordLink(`/work-orders/${transfer.workOrderId}`, transfer.workOrderLabel) }] : []),
            ...(transfer.materialRequestId ? [{ label: t('transfers.detail.request'), value: recordLink(`/material-requests/${transfer.materialRequestId}`, transfer.materialRequestNumber) }] : []),
          ]}
          showAllStats
          dockPrimaryOnMobile mobilePrimaryHidden={recalling}
          primaryAction={!receiving && deliveryNotes.data?.enabled ? <Link to={`/stock/transfers/${transfer.id}/print`} className={buttonClasses('primary')}><Icon name="doc" />{t('transfers.print.action')}</Link> : undefined}
          menuItems={[
            ...(receiving && deliveryNotes.data?.enabled ? [{ key: 'print', label: t('transfers.print.action'), onSelect: () => navigate(`/stock/transfers/${transfer.id}/print`) }] : []),
            ...recallItems,
          ]}
        >{notes}</RecordHeader>
      </section>}
      items={[{ value: 'transfer', label: t('transfers.summary') }]}
      value="transfer"
      onChange={() => {}}
      ariaLabel={t('transfers.title')}
      idBase="stock-transfer"
    >
      <RecordStack>
        <FormErrorStrip>{error || undefined}</FormErrorStrip>
        {transfer.status === 'Sent' && !viewOnly && !canCount && <p className="panel-card p-[var(--panel-inset)] text-control" role="status">{t('transfers.senderWaits')}</p>}
        {transfer.status === 'Sent' && siteCounts.length > 0 && (
          <div className="panel-card space-y-1 p-[var(--panel-inset)] text-control" role="status" data-testid="transfer-site-counts">
            {countOnly && myCount && <p className="font-medium text-foreground">{t('transfers.siteCountWaits')}</p>}
            {siteCounts.map((c) => (
              <p key={c.countedBy}>{t('transfers.siteCounted', { name: person(c.countedBy), at: formatDecisionDateTime(new Date(c.countedAt)),
                lines: c.lines.map((x) => { const l = transfer.lines.find((y) => y.id === x.lineId); return l ? `${item(l)} ${formatQuantity(x.counted, loc)} / ${formatQuantity(l.qtySent, loc)}` : ''; }).filter(Boolean).join(', ') })}</p>
            ))}
          </div>
        )}

        {receiving ? (
          <form onSubmit={(e) => { e.preventDefault(); if (canSubmit) void receive(); }} noValidate>
            <RecordSection title={t('transfers.receiveTitle')} flush>
              <DataTable<StockTransferLine> rows={transfer.lines} columns={receiveColumns} rowKey={(l) => l.id} tableId="stock-transfer-receive" accessibleName={t('transfers.receiveTitle')} embedded cardValuesEnd />
              {checks.length > 0 && <div className="space-y-4 border-t border-border p-[var(--panel-inset)]">{checks.map((l) => { const c = countOf(l); const short = shortOf(l, c); return (
                <div key={l.id} className="space-y-2">
                  {transfer.lines.length > 1 && <h3 className="text-control font-medium">{item(l)}</h3>}
                  {(rejectedOf(c) > 0 || flaggedLine(l)) && <FormGrid>
                    {rejectedOf(c) > 0 && <TextField id={`reason-${l.id}`} label={t('transfers.rejectReason')} value={c.reason} onChange={(v) => setCount(l, { reason: v })} required />}
                    {flaggedLine(l) && <SelectField label={t('transfers.quality')} required value={c.quality} onChange={(v) => setCount(l, { quality: v as QualityResult, accepted: v === 'fail' ? '0' : c.accepted })} options={[{ value: 'pass', label: t('transfers.qualityPass') }, { value: 'fail', label: t('transfers.qualityFail') }]} placeholder={t('transfers.qualityChoose')} />}
                  </FormGrid>}
                  {short > 0 && <p className="text-control">{t('transfers.shortNote', { qty: [formatQuantity(String(short), loc), unitOf(l)].filter(Boolean).join(' ') })}</p>}
                </div>); })}</div>}
              <div className="space-y-4 border-t border-border p-[var(--panel-inset)]">
                {countOnly ? <p className="text-control">{t('transfers.countOnlyNote')}</p> : <>
                {needsProof && <p className="text-control">{blocking ? t('proof.requiredNow', { rules: [...rules].map((r) => t(`proof.rule.${r}`)).join(', ') }) : t('proof.mayFollow')}</p>}
                <Checkbox label={t('handover.confirmNow')} checked={withHandover || blocking} disabled={blocking} onChange={(c) => setWithHandover(c === true)}>{t('handover.confirmNow')}</Checkbox>
                {(withHandover || blocking) && <HandoverCapture idPrefix="receive" value={handover} onChange={(v) => { setHandover(v); setWithHandover(true); }} signerName={me?.full_name ?? ''} proofs={['in_app', 'paper']} photosRequired={photosRequired} />}
                </>}
                <MobileActionBar dock="medium">
                  <Button variant="primary" type="submit" disabled={!canSubmit} loading={busy} className="max-md:w-full">{countOnly ? t('transfers.recordCountAction') : t('transfers.receiveAction')}</Button>
                </MobileActionBar>
              </div>
            </RecordSection>
          </form>
        ) : (
          <RecordSection title={t('transfers.lines')} flush>
            <DataTable<StockTransferLine> rows={transfer.lines} columns={recordColumns} rowKey={(l) => l.id} tableId="stock-transfer-lines" accessibleName={t('transfers.lines')} embedded cardValuesEnd />
          </RecordSection>
        )}

        {transfer.status === 'Received' && openShort.length > 0 && canResolve && (
          <RecordSection title={t('transfers.shortfalls')} className="bg-waiting-surface">
            <div className="space-y-4">
              <FormGrid>
                <SelectField label={t('transfers.shortReasonList')} required value={reasonCode} onChange={(v) => setReasonCode(v as ShortReasonCode)} placeholder={t('transfers.shortReasonChoose')}
                  options={SHORT_REASONS.map((c) => ({ value: c, label: t(`transfers.shortReasons.${c}`) }))} />
                <TextField id="short-reason" label={t('transfers.shortReasonDetail')} value={reason} onChange={setReason} />
              </FormGrid>
              <ul className="divide-y divide-border">{openShort.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                  <span className="min-w-0 flex-1 font-medium">{item(l)}</span>
                  <span className="whitespace-nowrap tabular-nums">{t('transfers.shortQty', { qty: [formatQuantity(String(Number(l.qtySent) - Number(l.qtyCounted)), loc), unitOf(l)].filter(Boolean).join(' ') })}</span>
                  <span className="flex flex-wrap gap-2">{(['delivered', 'returned', ...(isAdmin ? ['written_off'] : [])] as ShortResolution[]).map((r) => (
                    <Button key={r} variant={r === 'written_off' ? 'ghost' : 'outline'} disabled={busy || !reasonCode} onClick={() => void run(() => repo.resolveShortfall(l.id, r, reason, reasonCode || undefined), t('transfers.resolvedToast'))}>{t(`transfers.resolveAs.${r}`)}</Button>))}</span>
                </li>))}</ul>
            </div>
          </RecordSection>
        )}

        <RecordSection title={t('handover.recorded')} flush={(confirmations.data ?? []).length > 0}>
          {confirmationRetry.visible && <ListState variant="error" quiet title={t('handover.loadFailed')} retryLabel={t('actions.retry')}
            onRetry={confirmationRetry.button.onClick} retrying={confirmationRetry.retrying} />}
          {confirmations.data === undefined ? (
            !confirmationRetry.visible && <p role="status" className="text-control text-muted-foreground">{t('handover.loading')}</p>
          ) : confirmations.data.length === 0 ? <p className="text-control text-muted-foreground">{t('handover.none')}</p> : (
            <ul className="divide-y divide-border">{confirmations.data.map((c) => (
              <li key={c.id} className="space-y-2 px-[var(--panel-inset)] py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="font-medium">{c.signerName}{c.signerKind === 'guest' ? ` (${t('handover.guestBadge')})` : ''}</span>
                  <span className="whitespace-nowrap text-control tabular-nums text-muted-foreground">{formatDecisionDateTime(new Date(c.confirmedAt))}</span>
                </div>
                <div className="text-control text-muted-foreground">{t(`handover.stage.${c.stage}`)} · {t(c.proofType === 'paper' ? 'handover.proofPaper' : 'handover.proofInApp')} · {t('handover.recordedBy', { name: person(c.recordedBy) })}</div>
                <HandoverPhotos confirmation={c} />
              </li>))}</ul>)}
          {proofRow?.proofStatus === 'outstanding' && transfer.status !== 'Cancelled' && !viewOnly && (
            <div className="space-y-3 border-t border-border p-[var(--panel-inset)]">
              <h3 className="text-control font-semibold">{t('proof.addTitle')}</h3>
              <HandoverCapture idPrefix="late" value={late} onChange={setLate} signerName={me?.full_name ?? ''} photosRequired={lateStage === 'send' || photosRequired} />
              <Button variant="primary" disabled={busy || !isHandoverComplete(late, lateStage === 'send' || photosRequired)} onClick={() => void addProof()}>{t('proof.addAction')}</Button>
            </div>)}
        </RecordSection>
      </RecordStack>
      <ReasonDialog
        open={recalling}
        kind="reject"
        title={t('transfers.recallTitle')}
        label={t('transfers.recallReason')}
        helper=""
        confirmLabel={t('transfers.recallAction')}
        loading={busy}
        error={recalling ? error || undefined : undefined}
        onConfirm={(why) => void run(() => repo.recall(transfer.id, why), t('transfers.recalledToast')).then((ok) => { if (ok) setRecalling(false); })}
        onCancel={() => { if (!busy) setRecalling(false); }}
      />
    </RecordShell>
  );
};
/** A light account has no send page, so its `/stock/transfers/new` lands here. That address names no transfer: nothing is read for it (#3733). */
const StockTransferDetail: React.FC = () => {
  const { t } = useTranslation('stock');
  const { transferId } = useParams<{ transferId: string }>();
  if (transferId === 'new') return <ListState variant="empty" titleAsPageHeading icon="folder" title={t('transfers.notFound')} />;
  return <TransferRecord transferId={transferId} />;
};
export default StockTransferDetail;
