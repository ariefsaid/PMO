import React, { useEffect, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, FormSection, type SubmitError } from '@/src/components/blocks/form';
import { MaterialItemCombobox, type MaterialScope } from '@/src/components/stock/MaterialItemCombobox';
import { Combobox, DateField, NumberField, SelectField, TextArea, TextField, type ComboboxOption } from '@/src/components/blocks/fields';
import { WarehouseField, type WarehouseChoice } from '@/src/components/stock/WarehouseField';
import { ListState } from '@/src/components/blocks/ListState';
import { FileInput } from '@/src/components/blocks/FileInput';
import { formatNumberExact } from '@/src/lib/format';
import { personOption } from '@/src/lib/personLabel';
import { clientRequisitionRepository, type ClientRequisitionLineRow } from '@/src/lib/repositories/clientRequisitions';
import type { CsrLineFigures } from '@/src/lib/clientRequisitionRollup';
import { readQuantity, useSubmitError } from './clientMaterialText';
import { ContractLineField } from './ContractLineField';

// ── requisition form (create / edit draft) ───────────────────────────────────────────────────────────────────

export interface RequisitionDraftLine { stockItemId: string; itemLabel?: string; takeoff: string; requested: string; allocationId: string }

export interface RequisitionFormProps {
  title: string;
  submitLabel: string;
  /** Eligibility of the item search: the zero-cost tags only. */
  scope: MaterialScope;
  workOrderId: string;
  /** The reads behind the choices: a loading note while any is pending, one retry per failed read. */
  choices?: { loading: boolean; failures: Array<{ key: 'tags' | 'items' | 'units'; retrying: boolean; onRetry: () => void }> };
  initial: { clientReference: string; lines: RequisitionDraftLine[] };
  onClose: () => void;
  onSave: (v: { clientReference: string | null; lines: Array<{ stockItemId: string; takeoffQuantity: string; requestedQuantity?: string; workOrderLineId: string | null }> }) => Promise<unknown>;
}

// Catalogue text may refresh without changing any field the user would save.
const draftValues = (lines: RequisitionDraftLine[]) => JSON.stringify(lines, ['stockItemId', 'takeoff', 'requested', 'allocationId']);

const blankLine = (): RequisitionDraftLine => ({ stockItemId: '', takeoff: '', requested: '', allocationId: '' });

export const RequisitionFormDialog: React.FC<RequisitionFormProps> = ({ title, submitLabel, scope, workOrderId, choices, initial, onClose, onSave }) => {
  const may = usePermission();
  const { t } = useTranslation('workOrders');
  const submitError = useSubmitError();
  const [clientReference, setClientReference] = useState(initial.clientReference);
  const [lines, setLines] = useState<RequisitionDraftLine[]>(initial.lines.length ? initial.lines : [blankLine()]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const patch = (i: number, p: Partial<RequisitionDraftLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const dirty = clientReference !== initial.clientReference || draftValues(lines) !== draftValues(initial.lines.length ? initial.lines : [blankLine()]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const out = lines.map((l, i) => {
      const take = readQuantity(l.takeoff);
      const req = l.requested.trim() === '' ? undefined : readQuantity(l.requested);
      if (!l.stockItemId) next[`item${i}`] = t('clientMaterial.form.itemRequired', 'Choose an item.');
      if (take === null) next[`take${i}`] = t('clientMaterial.form.quantityError', 'Enter a quantity above 0 with at most 3 decimal places.');
      if (req === null) next[`req${i}`] = t('clientMaterial.form.quantityError', 'Enter a quantity above 0 with at most 3 decimal places.');
      return { stockItemId: l.stockItemId, takeoffQuantity: take ?? '', requestedQuantity: req ?? undefined, workOrderLineId: l.allocationId || null };
    });
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setSaveError(null);
    void onSave({ clientReference: clientReference.trim() || null, lines: out })
      .then(onClose)
      .catch((err: unknown) => setSaveError(submitError(err)))
      .finally(() => setBusy(false));
  };

  return (
    <EntityFormModal open width="lg" title={title} submitLabel={submitLabel} onSubmit={submit} onClose={onClose}
      submitError={saveError} loading={busy} dirty={dirty}>
      <FormSection legend={t('clientMaterial.form.header', 'Requisition')}>
        <TextField id="csr-client-reference" label={t('clientMaterial.form.clientReference', 'Client reference')} value={clientReference}
          onChange={setClientReference} maxLength={120} fullWidth />
      </FormSection>
      <FormSection legend={t('clientMaterial.form.lines', 'Items')}>
        <div className="flex flex-col gap-4">
          {choices?.loading && !choices.failures.length && (
            <p role="status" className="text-control text-muted-foreground">{t('clientMaterial.form.choicesLoading', 'Loading the item choices')}</p>
          )}
          {choices?.failures.map((f) => (
            <ListState key={f.key} variant="error" quiet title={f.key === 'tags' ? t('clientMaterial.form.tagsError', 'The item groups could not be loaded.') : f.key === 'items' ? t('clientMaterial.form.itemsError', 'The items could not be loaded.') : t('clientMaterial.form.unitsError', 'The unit names could not be loaded.')}
              retryLabel={t('clientMaterial.form.choicesRetry', 'Try again')} onRetry={f.onRetry} retrying={f.retrying} />
          ))}
          {lines.map((l, i) => (
            <div key={i} className="flex flex-col gap-3 border-b border-border pb-4 last:border-b-0" data-testid={`csr-form-line-${i}`}>
              <MaterialItemCombobox mayAddMaterial={may('create', 'stockItem')} id={`csr-item-${i}`} label={t('clientMaterial.form.item', 'Item')} value={l.stockItemId || null} selectedLabel={l.itemLabel} onChange={(v) => patch(i, { stockItemId: v, itemLabel: undefined })}
                scope={scope} error={errors[`item${i}`]} required />
              <FormGrid>
                <NumberField id={`csr-take-${i}`} label={t('clientMaterial.form.takeoff', 'Take-off quantity')} value={l.takeoff} localeAware required
                  onChange={(v) => patch(i, { takeoff: v })} error={errors[`take${i}`]} />
                <NumberField id={`csr-req-${i}`} label={t('clientMaterial.form.requested', 'Requested quantity')} value={l.requested} localeAware
                  onChange={(v) => patch(i, { requested: v })} error={errors[`req${i}`]}
                  helper={t('clientMaterial.form.requestedHelper', 'Leave blank to request the take-off quantity.')} />
              </FormGrid>
              <ContractLineField id={`csr-alloc-${i}`} workOrderId={workOrderId} value={l.allocationId}
                onChange={(v) => patch(i, { allocationId: v })} />
              {lines.length > 1 && (
                <button type="button" className="self-start text-control text-muted-foreground underline" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                  {t('clientMaterial.form.removeLine', 'Remove this item')}
                </button>
              )}
            </div>
          ))}
          <button type="button" className="self-start text-control underline" onClick={() => setLines((ls) => [...ls, blankLine()])}>
            {t('clientMaterial.form.addLine', 'Add an item')}
          </button>
        </div>
      </FormSection>
    </EntityFormModal>
  );
};

// ── reservation / release / pickup dialogs (one line each) ───────────────────────────────────────────────────

interface LineDialogProps {
  line: ClientRequisitionLineRow;
  figures: CsrLineFigures;
  onClose: () => void;
}

export const SchedulePickupDialog: React.FC<{
  onClose: () => void;
  onSave: (date: string, assigneeId: string, onCreated: (id: string) => void, taskId?: string) => Promise<unknown>;
}> = ({ onClose, onSave }) => {
  const { t } = useTranslation('workOrders');
  const orgId = useAuth().currentUser?.org_id;
  const submitError = useSubmitError();
  const [date, setDate] = useState('');
  const [assignee, setAssignee] = useState<ComboboxOption | null>(null);
  const [taskId, setTaskId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SubmitError | null>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const storekeepers = useInfiniteQuery({
    queryKey: ['pickup-storekeepers', orgId, query],
    queryFn: ({ pageParam }) => clientRequisitionRepository.searchPickupStorekeepers({ query, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => last.hasMore ? pages.reduce((count, page) => count + page.rows.length, 0) : undefined,
    enabled: Boolean(orgId) && open && !taskId,
  });
  const seen = new Set<string>();
  const options = (storekeepers.data?.pages.flatMap((page) => page.rows) ?? [])
    .filter((row) => !seen.has(row.id) && seen.add(row.id)).map(personOption);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date || !assignee) return;
    setBusy(true); setError(null);
    void onSave(date, assignee.value, setTaskId, taskId).then(onClose).catch((err: unknown) => setError(submitError(err))).finally(() => setBusy(false));
  };
  return <EntityFormModal open title={t('clientMaterial.schedule.title', 'Schedule pickup')} submitLabel={t('clientMaterial.schedule.title', 'Schedule pickup')}
    onSubmit={submit} onClose={onClose} submitError={error} loading={busy} dirty={!!date || !!assignee} submitDisabled={!assignee}>
    <FormGrid>
      <DateField id="csr-schedule-date" label={t('clientMaterial.schedule.date', 'Pickup date')} value={date} onChange={setDate} required disabled={!!taskId} />
      <Combobox id="csr-schedule-person" label={t('clientMaterial.schedule.person', 'Storekeeper')}
        searchSurface="person-picker" module="workOrders"
        value={assignee?.value ?? null} selectedOption={assignee} onChange={(_, option) => setAssignee(option)}
        placeholder={t('clientMaterial.schedule.choose', 'Choose a storekeeper')}
        noun={t('clientMaterial.schedule.personNoun', 'storekeeper')} required disabled={!!taskId}
        serverSearch={{
          options,
          status: typed.trim() !== query || storekeepers.isPending || (storekeepers.isError && storekeepers.isFetching) ? 'loading' : storekeepers.isError ? 'error' : 'ready',
          onOpenChange: setOpen,
          onQueryChange: setTyped,
          onRetry: () => { if (!storekeepers.isFetching) void storekeepers.refetch({ cancelRefetch: false }); },
          hasMore: storekeepers.hasNextPage,
          onLoadMore: () => { if (!storekeepers.isFetching) void storekeepers.fetchNextPage(); },
          moreLabel: t('clientMaterial.schedule.morePeople', 'Show more storekeepers'),
        }} />
    </FormGrid>
    {taskId && error && <p className="mt-3 text-control">{t('clientMaterial.schedule.retry', 'The task was created, but the pickup was not saved. Try again or open the task.')}{' '}
      <Link className="text-primary-text underline" to={`/tasks/${taskId}`}>{t('clientMaterial.schedule.viewTask', 'View pickup task')}</Link></p>}
  </EntityFormModal>;
};

const LineHeading: React.FC<{ line: ClientRequisitionLineRow; note: string }> = ({ line, note }) => (
  <p className="mb-3 text-sm tabular-nums [overflow-wrap:anywhere]" data-testid="csr-dialog-line">{line.requisitionNumber} · {line.itemCode} · {line.itemName} ({line.unit}) — {note}</p>
);

export const ReservationDialog: React.FC<LineDialogProps & {
  onSave: (v: { quantity: string; clientReference: string; reservedOn: string | null; note: string | null }) => Promise<unknown>;
}> = ({ line, figures, onClose, onSave }) => {
  const { t } = useTranslation('workOrders');
  const submitError = useSubmitError();
  const [quantity, setQuantity] = useState('');
  const [reference, setReference] = useState('');
  const [on, setOn] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const room = Math.max(Number(figures.requested) - Number(figures.reserved), 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = readQuantity(quantity);
    const next: Record<string, string> = {};
    if (q === null) next.quantity = t('clientMaterial.form.quantityError', 'Enter a quantity above 0 with at most 3 decimal places.');
    else if (Math.round(Number(q) * 1000) > Math.round(room * 1000)) {
      next.quantity = t('clientMaterial.refusal.overRequested', 'Reserved would exceed requested by {{n}}.', { n: formatNumberExact((Math.round(Number(q) * 1000) - Math.round(room * 1000)) / 1000) });
    }
    if (!reference.trim()) next.reference = t('clientMaterial.reserve.referenceRequired', "Enter the client's reference.");
    setErrors(next);
    if (Object.keys(next).length || q === null) return;
    setBusy(true);
    setSaveError(null);
    void onSave({ quantity: q, clientReference: reference.trim(), reservedOn: on || null, note: note.trim() || null })
      .then(onClose).catch((err: unknown) => setSaveError(submitError(err))).finally(() => setBusy(false));
  };
  return (
    <EntityFormModal open title={t('clientMaterial.reserve.title', 'Record reservation')} submitLabel={t('clientMaterial.reserve.submit', 'Record reservation')}
      onSubmit={submit} onClose={onClose} submitError={saveError} loading={busy} dirty={quantity !== '' || reference !== '' || note !== ''}>
      <LineHeading line={line} note={t('clientMaterial.reserve.room', '{{n}} can still be reserved', { n: formatNumberExact(room) })} />
      <FormGrid>
        <NumberField id="csr-rsv-quantity" label={t('clientMaterial.reserve.quantity', 'Quantity reserved')} value={quantity} localeAware required onChange={setQuantity} error={errors.quantity} />
        <TextField id="csr-rsv-reference" label={t('clientMaterial.reserve.reference', "Client's reference")} value={reference} required onChange={setReference} error={errors.reference} maxLength={200} />
        <TextField id="csr-rsv-date" type="date" label={t('clientMaterial.reserve.date', 'Date reserved')} value={on} onChange={setOn}
          helper={t('clientMaterial.reserve.dateHelper', 'Leave blank for today.')} />
      </FormGrid>
      <TextArea id="csr-rsv-note" label={t('clientMaterial.reserve.note', 'Note')} value={note} onChange={setNote} maxLength={1000} rows={2} fullWidth />
    </EntityFormModal>
  );
};

export const ReleaseDialog: React.FC<LineDialogProps & {
  onSave: (v: { quantity: string; reason: string }) => Promise<unknown>;
}> = ({ line, figures, onClose, onSave }) => {
  const { t } = useTranslation('workOrders');
  const submitError = useSubmitError();
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const room = Math.max(Number(figures.reserved) - Number(figures.collected), 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = readQuantity(quantity);
    const next: Record<string, string> = {};
    if (q === null) next.quantity = t('clientMaterial.form.quantityError', 'Enter a quantity above 0 with at most 3 decimal places.');
    else if (Math.round(Number(q) * 1000) > Math.round(room * 1000)) {
      next.quantity = t('clientMaterial.refusal.releaseBelowCollected', 'A release cannot take reserved below the {{n}} already collected.', { n: formatNumberExact(Number(figures.collected)) });
    }
    if (!reason.trim()) next.reason = t('clientMaterial.release.reasonRequired', 'Give a reason for the release.');
    setErrors(next);
    if (Object.keys(next).length || q === null) return;
    setBusy(true);
    setSaveError(null);
    void onSave({ quantity: q, reason: reason.trim() })
      .then(onClose).catch((err: unknown) => setSaveError(submitError(err))).finally(() => setBusy(false));
  };
  return (
    <EntityFormModal open title={t('clientMaterial.release.title', 'Record release')} submitLabel={t('clientMaterial.release.submit', 'Record release')}
      onSubmit={submit} onClose={onClose} submitError={saveError} loading={busy} dirty={quantity !== '' || reason !== ''}>
      <LineHeading line={line} note={t('clientMaterial.release.room', '{{n}} can be released', { n: formatNumberExact(room) })} />
      <FormGrid>
        <NumberField id="csr-rel-quantity" label={t('clientMaterial.release.quantity', 'Quantity released')} value={quantity} localeAware required onChange={setQuantity} error={errors.quantity} />
      </FormGrid>
      <TextArea id="csr-rel-reason" label={t('clientMaterial.release.reason', 'Reason')} value={reason} onChange={setReason} error={errors.reason} maxLength={1000} rows={2} required fullWidth />
    </EntityFormModal>
  );
};

export const PickupDialog: React.FC<LineDialogProps & {
  locations: WarehouseChoice[];
  /** The work order's own site location (1320): preselected when the offered locations include it. */
  preferredLocationId?: string | null;
  onSave: (v: { quantity: string; warehouseId: string; pickedUpOn: string | null; collector: string | null; paperReference: string | null; slip: File | null; slipType: string }) => Promise<unknown>;
}> = ({ line, figures, locations, preferredLocationId, onClose, onSave }) => {
  const { t } = useTranslation('workOrders');
  const submitError = useSubmitError();
  const [quantity, setQuantity] = useState('');
  const [picked, setWarehouseId] = useState('');
  // The work order's own site is chosen for the person when it is among the offered locations; else the one site
  // location; also when the locations arrive after the dialog opened.
  const offered = locations.find((l) => l.id === preferredLocationId)?.id ?? (locations.length === 1 ? locations[0].id : '');
  const warehouseId = picked || offered;
  const [on, setOn] = useState('');
  const [collector, setCollector] = useState('');
  const [paper, setPaper] = useState('');
  const [slip, setSlip] = useState<File | null>(null);
  const [slipType, setSlipType] = useState('picking');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const room = Math.max(Number(figures.stillToCollect), 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = readQuantity(quantity);
    const next: Record<string, string> = {};
    if (q === null) next.quantity = t('clientMaterial.form.quantityError', 'Enter a quantity above 0 with at most 3 decimal places.');
    else if (Math.round(Number(q) * 1000) > Math.round(room * 1000)) {
      next.quantity = Number(figures.reserved) <= 0
        ? t('clientMaterial.refusal.nothingReserved', 'Nothing is reserved on this line yet. The client\'s reservation is recorded first.')
        : t('clientMaterial.refusal.overCollect', 'Only {{n}} is still to collect.', { n: formatNumberExact(room) });
    }
    if (!warehouseId) next.warehouse = t('clientMaterial.pickup.locationRequired', 'Choose where the material is received.');
    setErrors(next);
    if (Object.keys(next).length || q === null) return;
    setBusy(true);
    setSaveError(null);
    void onSave({ quantity: q, warehouseId, pickedUpOn: on || null, collector: collector.trim() || null, paperReference: paper.trim() || null, slip, slipType: slipType === 'picking' ? t('clientMaterial.pickup.pickingSlip', 'Picking slip') : t('clientMaterial.pickup.deliverySlip', 'Delivery slip') })
      .then(onClose).catch((err: unknown) => setSaveError(submitError(err))).finally(() => setBusy(false));
  };
  return (
    <EntityFormModal open title={t('clientMaterial.pickup.title', 'Record pickup')} submitLabel={t('clientMaterial.pickup.submit', 'Record pickup')}
      onSubmit={submit} onClose={onClose} submitError={saveError} loading={busy} dirty={quantity !== '' || collector !== '' || paper !== ''}>
      <LineHeading line={line} note={t('clientMaterial.pickup.room', '{{n}} still to collect', { n: formatNumberExact(room) })} />
      <FormGrid>
        <NumberField id="csr-pick-quantity" label={t('clientMaterial.pickup.quantity', 'Quantity collected')} value={quantity} localeAware required onChange={setQuantity} error={errors.quantity} />
        <WarehouseField id="csr-pick-location" label={t('clientMaterial.pickup.location', 'Received at')} value={warehouseId} onChange={setWarehouseId} warehouses={locations}
          placeholder={t('clientMaterial.pickup.locationPlaceholder', 'Choose a location')} error={errors.warehouse} required />
        <TextField id="csr-pick-date" type="date" label={t('clientMaterial.pickup.date', 'Date collected')} value={on} onChange={setOn}
          helper={t('clientMaterial.pickup.dateHelper', 'Leave blank for today.')} />
        <TextField id="csr-pick-collector" label={t('clientMaterial.pickup.collector', 'Collected by')} value={collector} onChange={setCollector} maxLength={200} />
        <TextField id="csr-pick-paper" label={t('clientMaterial.pickup.paper', 'Slip number')} value={paper} onChange={setPaper} maxLength={200} code />
        <SelectField id="csr-pick-slip-type" label={t('clientMaterial.pickup.slipType', 'Slip type')} value={slipType} onChange={setSlipType} options={[{ value: 'picking', label: t('clientMaterial.pickup.pickingSlip', 'Picking slip') }, { value: 'delivery', label: t('clientMaterial.pickup.deliverySlip', 'Delivery slip') }]} />
        <div className="space-y-1">
          <label htmlFor="csr-pick-slip" className="block text-sm font-medium">{t('clientMaterial.pickup.slip', 'Slip photo')}</label>
          <FileInput id="csr-pick-slip" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => setSlip(e.currentTarget.files?.[0] ?? null)} />
        </div>
      </FormGrid>
      <p className="mt-3 text-control text-muted-foreground">{t('clientMaterial.pickup.zeroValue', 'The material is received into stock at no cost.')}</p>
    </EntityFormModal>
  );
};
