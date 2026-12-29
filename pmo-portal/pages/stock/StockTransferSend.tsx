import React, { useEffect, useMemo, useRef, useState } from 'react';
import { personLabel, personOption } from '@/src/lib/personLabel';
import { useUnsavedChangesGuard } from "@/src/hooks/useUnsavedChangesGuard";
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { FormBar, FormCardTitle } from '@/src/components/blocks/form/FormBar';
import { UnsavedChangesDialog, ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FormGrid, FormSection } from '@/src/components/blocks/form';
import { Combobox, TextField } from '@/src/components/blocks/fields';
import { WarehouseField } from '@/src/components/stock/WarehouseField';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { ReferenceDocumentField, type ReferenceChoice } from '@/src/components/stock/ReferenceDocumentField';
import { MaterialRequestField } from '@/src/components/stock/MaterialRequestField';
import { CostAttributionFields } from '@/src/components/workOrders/CostAttributionFields';
import { ItemPicker } from '@/src/components/stock/ItemPicker';
import { useStockErrorText } from '@/src/components/stock/useStockErrorText';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useStockKeepers, useKeptLocations, useMyStockLocations, useMySupervisedSites, useStockUnits, useStockItems, useStockWarehouses } from '@/src/hooks/useStock';
import { usePermission } from '@/src/auth/usePermission';
import { useTransferRefresh, useTransferSettings, useDestinationSupervisor } from '@/src/hooks/useStockTransfers';
import { useAssignableProfiles } from '@/src/hooks/useTasks';
import { isPositiveDecimal, isWholeQuantity, readQuantity, typedQuantityText } from '@/src/lib/stockFormat';
import { classifyReadError } from '@/src/lib/analytics/openAttribution';
import { defaultReceiver, excludedReceiver, receiverCandidates } from '@/src/lib/stockReceivers';
import { stockTransfersRepository } from '@/src/lib/repositories/stockTransfers';

interface LineState { key: number; itemId: string | null; quantity: string }

/** Send: the first step of a two-step transfer. The stock leaves the source into transit; the receiver counts it on arrival. */
const StockTransferSend: React.FC = () => {
  const { t } = useTranslation('stock');
  const navigate = useNavigate();
  const { toast } = useToast();
  const errorText = useStockErrorText();
  const refresh = useTransferRefresh();
  const settings = useTransferSettings();
  const { realRole, effectiveRole } = useEffectiveRole();
  const me = useAuth().currentUser?.id;
  // Refusals hide the form. A transient refresh failure keeps the draft but blocks sending.
  const settingsFailure = settings.isError ? classifyReadError(settings.error) : null;
  const settingsDenied = settingsFailure === 'rls' || settingsFailure === 'auth';
  const settingsStale = Boolean(settings.data) && settings.isError;
  const twoStep = settings.data?.mode === 'two_step';
  const enabled = twoStep && realRole === effectiveRole && !settingsDenied;
  const warehouses = useStockWarehouses(false, { enabled });
  const keepers = useStockKeepers(enabled);
  const items = useStockItems(false, { enabled });
  const units = useStockUnits(true, { enabled });
  const profiles = useAssignableProfiles({ enabled });
  const requestId = useRef(crypto.randomUUID());
  const nextKey = useRef(2);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // null = untouched: the destination's site supervisor is then the default receiver (#3103); '' = the person chose nobody.
  const [receiver, setReceiver] = useState<string | null>(null);
  const supervisor = useDestinationSupervisor(enabled ? to : '');
  const [note, setNote] = useState('');
  const [reference, setReference] = useState<ReferenceChoice | null>(null);
  // #3866: optional. A request belongs to one work order, so another work order (or none) clears it.
  const [workOrderId, setWorkOrderId] = useState<string | null>(null);
  const [materialRequestId, setMaterialRequestId] = useState<string | null>(null);
  const [lines, setLines] = useState<LineState[]>([{ key: 1, itemId: null, quantity: '' }]);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pendingLeave, setPendingLeave] = useState<{leave: () => void; stay: () => void} | null>(null);
  const [saved, setSaved] = useState(false);
  const dirty = !saved && Boolean(from || to || (receiver ?? '') || note || reference || workOrderId || lines.some((l) => l.itemId || l.quantity));
  const guardLeave = useUnsavedChangesGuard({dirty, guardHistory: true, onBlocked: (leave, stay) => setPendingLeave({leave, stay})});
  const [busy, setBusy] = useState(false);
  // FR-SKD-005: one guard before the consequential post, naming the items, their quantities and both locations.
  const [confirming, setConfirming] = useState(false);
  if (confirming && (settingsStale || !enabled)) setConfirming(false);
  const mine = useMyStockLocations(enabled, { skipAdmin: true });
  const supervised = useMySupervisedSites(enabled);
  const kept = useKeptLocations(enabled);
  const may = usePermission();
  // The source's keeper sends. 2886: a site supervisor sends only from the site of a work order they supervise that has no keeper
  // (out of a kept site its keeper sends), and only to a location that has a keeper. Unknown until read = not offered.
  const keptIds = useMemo(() => new Set(kept.data ?? []), [kept.data]);
  const supervisorSends = useMemo(() => new Set((supervised.data ?? []).filter((id) => kept.data && !keptIds.has(id))), [supervised.data, kept.data, keptIds]);
  const sources = useMemo(() => (warehouses.data ?? []).filter((w) => w.kind !== 'transit'
    && may('send', 'stockTransfer', { record: { isKeeper: mine.keeps(w.id), supervisesSite: supervisorSends.has(w.id) } })), [warehouses.data, may, mine, supervisorSends]);
  const keepersOnly = Boolean(from) && !mine.keeps(from) && realRole !== 'Admin' && supervisorSends.has(from);
  const destinations = useMemo(() => (warehouses.data ?? []).filter((w) => w.kind !== 'transit' && w.id !== from && (!keepersOnly || keptIds.has(w.id))),
    [warehouses.data, from, keepersOnly, keptIds]);
  const whole = useMemo(() => new Map((units.data ?? []).map((u) => [u.id, u.whole_only])), [units.data]);
  const itemById = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i])), [items.data]);
  // Who may be named: a keeper of the destination or a field account (the delivery addressed to me); never the sender.
  // 2886: a supervisor's send goes to the destination's keeper, so only a keeper may be named.
  const candidates = useMemo(() => receiverCandidates(profiles.data ?? [], keepers.data ?? [], to, me ?? '', supervisor.data)
    .filter((p) => !keepersOnly || (keepers.data ?? []).some((k) => k.warehouse_id === to && k.user_id === p.id)), [profiles.data, keepers.data, to, me, keepersOnly, supervisor.data]);
  const receiverValue = receiver ?? defaultReceiver(candidates, supervisor.data);
  const receiverChoices = useMemo(() => candidates.map((p) => ({ ...personOption(p), wrapLabel: true })), [candidates]);
  // #3845: a typed name that is not offered says why. The people are already read; this reads nothing more.
  const receiverEmpty = (query: string) => {
    if (!profiles.data || !keepers.data) return undefined;
    if (keepersOnly) return t('transfers.receiverKeepersOnly', 'As a site supervisor you send to a keeper of the destination.');
    if (!query.trim()) return undefined;
    const excluded = to ? excludedReceiver(profiles.data, candidates, me ?? '', query) : undefined;
    return excluded
      ? t('transfers.receiverExcluded', '{{name}} is not a keeper of the destination and has no field account, so cannot be chosen.', { name: personLabel(excluded) })
      : t('transfers.receiverNoMatch', 'No person matches “{{query}}”. The receiver must keep the destination or hold a field account.', { query: query.trim() });
  };
  // Item and unit details: say so while they load, offer one Retry for only the failed idle reads, never submit or touch the draft.
  const detailsFailed = [items, units].filter((q) => q.isError);
  const detailsPending = items.isPending || units.isPending;
  const retryDetails = () => { for (const q of detailsFailed) if (!q.isFetching) void q.refetch(); };
  const detailsMissing = items.isSuccess && units.isSuccess && lines.some((l) => {
    const item = l.itemId ? itemById.get(l.itemId) : undefined;
    return Boolean(l.itemId) && (!item || !whole.has(item.unit_id));
  });
  const sourceErrors = [warehouses, mine, supervised, kept].filter((query) => query.isError);
  const barReason = settingsStale ? t('transfers.settingsStale.sub')
    : !from && (warehouses.isPending || mine.isPending || supervised.isPending || kept.isPending) ? t('form.bar.loadDetails')
      : !from && sourceErrors.length > 0 ? t('form.bar.retryDetails')
        : !from && warehouses.data && sources.length === 0 ? t('form.noWarehouse.sub')
          : !from ? t('form.bar.pickSourceWarehouse')
      : !to ? t('form.bar.pickDestinationWarehouse')
        : detailsPending ? t('form.bar.loadDetails')
          : detailsFailed.length ? t('form.bar.retryDetails')
            : detailsMissing ? t('transfers.lineDetails.missing')
            : lines.map((line) => !line.itemId ? t('form.receiveBar.pickItem')
              : !line.quantity.trim() ? t('form.receiveBar.enterQuantity') : undefined).find(Boolean);
  // The receipt books the work order on the destination, so the destination's project decides which work orders fit (3046, 2590).
  const destination = to ? (warehouses.data ?? []).find((w) => w.id === to) : undefined;
  const atSite = (w: { kind: string } | undefined) => Boolean(w && ['site', 'yard', 'staging'].includes(w.kind));
  const destinationProject = destination && atSite(destination) ? destination.project_id : null;
  // Stock that leaves a site is not taken off its work order (the send leg names none), so a site-to-site transfer that names one would count it twice.
  const fromSite = atSite((warehouses.data ?? []).find((w) => w.id === from));
  const namesWork = Boolean(destinationProject) && !fromSite;
  useEffect(() => { if (fromSite) { setWorkOrderId(null); setMaterialRequestId(null); } }, [fromSite]);
  const setLine = (key: number, patch: Partial<LineState>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  if (settingsFailure === 'rls') return (
    <div className="p-4">
      <AccessDenied title={t('transfers.noAccess.title')} sub={t('transfers.noAccess.sub')} backTo="/stock/transfers" backLabel={t('transfers.back')} />
    </div>
  );
  if (!settings.data || settingsFailure === 'auth' || (!twoStep && settingsStale)) {
    if (settings.isError) return (
      <div className="p-4" data-first-content="error">
        <ListState variant="error" titleAsPageHeading title={t('states.errorTitle')} sub={t('states.errorSub')}
          retryLabel={t('actions.retry')} onRetry={() => void settings.refetch()} />
      </div>
    );
    return <div className="p-4"><ListState variant="loading" rows={4} loadingRole="status" /></div>;
  }
  if (!twoStep) return <div className="p-4"><ListState variant="empty" titleAsPageHeading icon="folder" title={t('transfers.off.title')} sub={t('transfers.off.sub')} /></div>;
  if (realRole !== effectiveRole) return <div className="p-4"><ListState variant="empty" titleAsPageHeading icon="folder" title={t('transfers.viewOnly')} /><FormBar submitLabel={t('transfers.send')} cancelLabel={t('actions.cancel')} onCancel={() => navigate('/stock/transfers')} onSubmit={() => {}} disabled reason={t('transfers.viewOnly')} /></div>;

  /** The form's own validation, unchanged: it runs before the guard opens and again before the post. */
  const validate = (): Record<string, string> => {
    const next: Record<string, string> = {};
    if (!from) next.from = t('form.errors.warehouse');
    if (!to) next.to = t('form.errors.toWarehouse');
    for (const l of lines) {
      const unitWhole = l.itemId ? whole.get(itemById.get(l.itemId)?.unit_id ?? '') : false;
      if (!l.itemId) next[`item${l.key}`] = t('form.errors.item');
      const q = readQuantity(l.quantity);
      if (!isPositiveDecimal(q) || (unitWhole && !isWholeQuantity(q))) next[`qty${l.key}`] = t('form.errors.quantity');
    }
    return next;
  };
  /** A valid form asks once; a form with a missing field shows the field errors instead of the guard. */
  const askToSend = () => {
    // The mode could not be confirmed again: the server would decide on a setting this screen cannot read.
    if (settingsStale) return;
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length === 0) setConfirming(true);
  };
  const placeName = (id: string) => { const w = (warehouses.data ?? []).find((x) => x.id === id); return w ? `${w.name} · ${w.code}` : ''; };
  const unitCodeOf = (itemId: string | null) => {
    const item = itemId ? itemById.get(itemId) : undefined;
    return item ? stockUnitCode((units.data ?? []).find((u) => u.id === item.unit_id)?.code ?? '', t) : '';
  };
  // What the guard names: each line's item with its quantity and unit; the description carries both locations.
  const summary = lines.map((l) => {
    const item = l.itemId ? itemById.get(l.itemId) : undefined;
    return `${item ? `${item.name} · ${item.code}` : ''}: ${typedQuantityText(l.quantity)} ${unitCodeOf(l.itemId)}`.trim();
  });

  const submit = async () => {
    if (settingsStale) return;
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true); setError('');
    try {
      const id = await stockTransfersRepository.send({ fromWarehouseId: from, toWarehouseId: to, toUserId: receiverValue || null, note, referenceDocumentId: reference?.id, workOrderId: (!fromSite && workOrderId) || undefined, materialRequestId: (!fromSite && materialRequestId) || undefined, lines: lines.map((l) => ({ itemId: l.itemId!, quantity: readQuantity(l.quantity) })) }, requestId.current);
      await refresh();
      toast(t('transfers.sentToast'), '', 'success');
      setSaved(true);
      navigate(`/stock/transfers/${id}`);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  return (
    <div>
      <form className="max-w-3xl" onSubmit={(e) => { e.preventDefault(); if (!barReason) askToSend(); }} noValidate>
      <div className="rounded-card border border-border bg-surface-canvas"><div className="space-y-6 p-4 sm:p-6">
      <FormCardTitle>{t('transfers.sendTitle')}</FormCardTitle>
        {settingsStale && (
          <div id="transfer-settings-stale">
            <ListState variant="error" quiet title={t('transfers.settingsStale.title')} sub={t('transfers.settingsStale.sub')}
              retryLabel={t('actions.retry')} onRetry={() => void settings.refetch()} />
          </div>
        )}
        <FormErrorStrip>{error || undefined}</FormErrorStrip>
        {sourceErrors.length > 0 && <Button type="button" variant="outline" onClick={() => { for (const query of sourceErrors) void query.refetch(); }}>{t('actions.retry')}</Button>}
        <FormSection legend={t('form.sections.where')}>
          <div className="space-y-4">
            <FormGrid>
              <WarehouseField label={t('form.fromWarehouse')} required value={from} onChange={(v) => { setFrom(v); if (v && v === to) { setTo(''); setReceiver(null); } }} warehouses={sources} placeholder={t('form.warehousePlaceholder')} error={errors.from} />
              <WarehouseField label={t('form.toWarehouse')} required value={to} onChange={(v) => { setTo(v); setReceiver(null); }} warehouses={destinations} excludeId={from} placeholder={t('form.warehousePlaceholder')} error={errors.to} />
            </FormGrid>
            <Combobox searchSurface="person-picker" module="stock" label={t('transfers.receiver')} noun="person" value={receiverValue || null}
              selectedOption={receiverValue ? receiverChoices.find((o) => o.value === receiverValue) ?? null : null}
              onChange={setReceiver} clearable onClear={() => setReceiver('')} placeholder={t('transfers.receiverNone')} helper={t('transfers.receiverHelp')} emptyMessage={receiverEmpty}
              loadOptions={() => Promise.resolve(receiverChoices)} />
          </div>
        </FormSection>
        <FormSection legend={t('form.sections.lines')}>
          {detailsFailed.length > 0 && <ListState variant="error" quiet title={t('transfers.lineDetails.failedTitle')} sub={t('transfers.lineDetails.failedSub')}
            retryLabel={t('transfers.lineDetails.retry')} onRetry={retryDetails} retrying={detailsFailed.every(q => q.isFetching)} />}
          {detailsFailed.length === 0 && detailsPending && <p role="status" className="text-control text-muted-foreground">{t('transfers.lineDetails.loading')}</p>}
          {detailsMissing && <p role="status" className="text-control text-muted-foreground">{t('transfers.lineDetails.missing')}</p>}
          <ul className="panel-card divide-y divide-border">{lines.map((l, i) => { const n = lines.length > 1 ? ` ${i + 1}` : ''; const unit = unitCodeOf(l.itemId); return (
            <li key={l.key} className="grid gap-3 p-[var(--panel-inset)] sm:grid-cols-[minmax(0,1fr)_11rem_auto] sm:items-start">
              <ItemPicker label={`${t('form.item')}${n}`} required value={l.itemId} onChange={(v) => setLine(l.key, { itemId: v })} error={errors[`item${l.key}`]} />
              <div className="flex items-start gap-2">
                <TextField label={`${t('form.quantity')}${n}`} required inputMode="decimal" value={l.quantity} onChange={(v) => setLine(l.key, { quantity: v })} error={errors[`qty${l.key}`]} wrapperClassName="min-w-0 flex-1" className="text-right tabular-nums" />
                <span className="mt-[calc(var(--control-label-height,1.25rem)+0.5rem+0.5rem)] w-10 shrink-0 text-control text-muted-foreground">{unit}</span>
              </div>
              {lines.length > 1 && <div className="sm:pt-7"><Button variant="ghost" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>{t('form.removeLine')}</Button></div>}
            </li>
          ); })}</ul>
          <Button variant="outline" className="mt-3" onClick={() => setLines((ls) => [...ls, { key: nextKey.current++, itemId: null, quantity: '' }])}>{t('form.addLine')}</Button>
        </FormSection>
        <FormSection legend={t('form.sections.details')}>
          <div className="space-y-4">
            <FormGrid>
              <CostAttributionFields only="workOrder" idPrefix="stock-transfer" projectId={namesWork ? destinationProject : null} enabled={namesWork} disabled={fromSite}
                value={{ workOrderId, disciplineId: null }} onChange={(next) => { if (next.workOrderId !== workOrderId) { setWorkOrderId(next.workOrderId); setMaterialRequestId(null); } }}
                workOrderLabel={t('transfers.workOrder')} workOrderHelper={!to ? t('transfers.fieldsNeedDestination') : !destinationProject ? t('transfers.noProject') : fromSite ? t('transfers.siteToSite') : t('transfers.workOrderHelp')} />
              <MaterialRequestField workOrderId={workOrderId} value={materialRequestId} onChange={setMaterialRequestId}
                needs={t(!to ? 'transfers.fieldsNeedDestination' : fromSite ? 'transfers.siteToSite' : 'transfers.requestNeedsWorkOrder')} />
            </FormGrid>
            <ReferenceDocumentField value={reference} onChange={setReference} />
            <TextField label={t('form.note')} value={note} onChange={setNote} helper={t('transfers.noteHelp')} />
          </div>
        </FormSection>
      </div>
        <FormBar placement="card" submitLabel={t('transfers.send')} cancelLabel={t('actions.cancel')} onCancel={() => guardLeave(() => navigate('/stock/transfers'))} loading={busy} disabled={Boolean(barReason)} reason={barReason} />
      </div>
      </form>
      <UnsavedChangesDialog open={pendingLeave !== null} onDiscard={() => { const p = pendingLeave; setPendingLeave(null); p?.leave(); }} onKeepEditing={() => { const p = pendingLeave; setPendingLeave(null); p?.stay(); }} />
      <ConfirmDialog
        open={confirming && !settingsStale}
        title={t('transfers.sendConfirm.title', 'Send this transfer?')}
        description={<>
          <span className="block">{t('transfers.sendConfirm.where', 'From {{from}} to {{to}}', { from: placeName(from), to: placeName(to) })}</span>
          <ul className="mt-2 list-disc pl-5">{summary.map((line, i) => <li key={i}>{line}</li>)}</ul>
          {reference && <span className="mt-2 block">{t('transfers.reference.line', { document: reference.label })}</span>}
          <span className="mt-2 block">{t('transfers.sendConfirm.undo', 'The stock leaves the source now; the receiver counts it on arrival.')}</span>
        </>}
        confirmLabel={t('transfers.sendConfirm.confirm', 'Send transfer')}
        loading={busy}
        onConfirm={() => { setConfirming(false); void submit(); }}
        onCancel={() => { if (!busy) setConfirming(false); }}
      />
    </div>
  );
};
export default StockTransferSend;
