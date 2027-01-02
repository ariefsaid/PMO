import { isReadRefusal } from '@/src/lib/isReadRefusal';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ImportButton, ImportWizard } from '@/src/components/import';
import { makeClientTakeoffImportDescriptor } from '@/src/lib/import';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { BreakdownQuantity, ExpandableBreakdown } from '@/src/components/blocks/ExpandableBreakdown';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill, type StatusVariant } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useOptionalToast } from '@/src/components/blocks/Toast';
import { useAuth } from '@/src/auth/useAuth';
import { isLightAccount } from '@/src/auth/lightAccount';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import type { Action } from '@/src/auth/policy';
import { useClientRequisitionMutations, useWorkOrderClientMaterial } from '@/src/hooks/useClientRequisitions';
import { useStockItems, useMyStockLocations, useStockUnits, useStockWarehouses } from '@/src/hooks/useStock';
import { useStockTags } from '@/src/hooks/useStockSiteWork';
import { rollupClientRequisitions, rollupEvents, type CsrLineFigures } from '@/src/lib/clientRequisitionRollup';
import type { ClientRequisitionLineRow, ClientRequisitionRow, ClientRequisitionStatus } from '@/src/lib/repositories/clientRequisitions';
import { formatDay, formatNumberExact } from '@/src/lib/format';
import { subtractDecimal } from '@/src/lib/stockFormat';
import { cn } from '@/src/components/shadcn/cn';
import { OwnerMaterialPipeline } from './OwnerMaterialPipeline';
import { goToMaterialPart, MATERIAL_SECTION } from './materialSections';
import { PickupDialog, ReleaseDialog, RequisitionFormDialog, ReservationDialog, SchedulePickupDialog, type RequisitionDraftLine } from './ClientMaterialDialogs';
import { useSubmitError } from './clientMaterialText';
import type { WarehouseChoice } from '@/src/components/stock/WarehouseField';

interface Props {
  workOrderId: string;
  workOrderNumber: string;
  projectId: string;
  /** The work order's status: a Closed or Cancelled work order takes no new requisition. */
  workOrderStatus: string;
  /** The work order's own site location, from the record the page already read. */
  siteWarehouseId?: string | null;
  /** #3853: the requisition a pickup task links to (`?csr=`); it is marked and brought into view once. */
  markedRequisitionId?: string | null;
}

const STATUS_VARIANT: Record<ClientRequisitionStatus, StatusVariant> = { draft: 'draft', open: 'progress', cancelled: 'neutral' };

type Dialog =
  | { kind: 'new' }
  | { kind: 'edit'; requisition: ClientRequisitionRow }
  | { kind: 'schedule'; requisition: ClientRequisitionRow }
  | { kind: 'reserve' | 'release' | 'pickup'; line: ClientRequisitionLineRow; figures: CsrLineFigures }
  | { kind: 'cancel'; requisition: ClientRequisitionRow };

const Figure: React.FC<{ label: string; value: string; testId?: string }> = ({ label, value, testId }) => (
  <div className="min-w-0">
    <dt className="text-control text-muted-foreground">{label}</dt>
    <dd className="tabular-nums font-medium" data-testid={testId}>{formatNumberExact(Number(value))}</dd>
  </div>
);

/**
 * Client material (#2585, FR-CSR-018..020): what each requisition asked the client to release for this work order, what
 * the client has reserved, what has been collected and what is still to collect. Figures are derived from the event and
 * pickup rows (never stored); an item in two units shows twice (AC-CSR-002); a work order with no requisition shows an
 * empty state, not zeros (AC-CSR-003). Every action is gated by can() and enforced by the csr_* RPCs.
 */
export const ClientMaterialSection: React.FC<Props> = (props) => (
  <>
    <OwnerMaterialPipeline workOrderId={props.workOrderId} />
    <ClientRequisitionsSection {...props} />
  </>
);

const ClientRequisitionsSection: React.FC<Props> = ({ workOrderId, workOrderNumber, projectId, workOrderStatus, siteWarehouseId = null, markedRequisitionId = null }) => {
  const { t } = useTranslation('workOrders');
  const { t: tAll } = useTranslation();
  const submitError = useSubmitError();
  const may = usePermission();
  const currentUser = useAuth().currentUser;
  const userId = currentUser?.id;
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;                  // view-as is view-only (ADR-0016)
  const q = useWorkOrderClientMaterial(workOrderId);
  const m = useClientRequisitionMutations();
  const mayLinkWorkOrder = may('linkWorkOrder', 'task');
  const maySchedule = !viewOnly && !isLightAccount(currentUser) && may('create', 'task');
  const toast = useOptionalToast();
  // The pickers (form dialog, take-off import) are the only readers of tags, items and units: read them when one opens.
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [importing, setImporting] = useState(false);
  const needsChoices = dialog?.kind === 'new' || dialog?.kind === 'edit' || importing;
  const tags = useStockTags(false, needsChoices);
  const zeroCostTagIds = useMemo(() => (tags.data ?? []).filter((tg) => tg.zero_cost).map((tg) => tg.id), [tags.data]);
  const zeroCostTagSet = useMemo(() => new Set(zeroCostTagIds), [zeroCostTagIds]);
  const itemsEnabled = needsChoices && zeroCostTagIds.length > 0;
  const items = useStockItems(
    { tagIds: zeroCostTagIds },
    { enabled: itemsEnabled },
  );
  const units = useStockUnits(false, { enabled: needsChoices });
  const warehouses = useStockWarehouses();
  const [actionError, setActionError] = useState<string | null>(null);

  const title = t('clientMaterial.title', 'Client material');
  const data = q.data;
  const latest = useRef(data);
  latest.current = data;
  const openLines = useMemo(() => (data?.lines ?? []).filter((l) => l.requisitionStatus === 'open'), [data?.lines]);
  const sums = useMemo(() => rollupEvents(data?.events ?? [], data?.pickups ?? []), [data?.events, data?.pickups]);
  const rollup = useMemo(() => rollupClientRequisitions(openLines, sums), [openLines, sums]);
  const figuresByLine = useMemo(() => new Map(rollupClientRequisitions(data?.lines ?? [], sums).lines.map((f) => [f.lineId, f])), [data?.lines, sums]);

  // Items offered on the form: only those whose tag is zero-cost (the organisation names the tag; the rule is the flag).
  // The eligible tags come from a read: until it ends (or when it fails) the picker offers nothing; an empty set is a real empty result.
  const { isError: tagsError, isPending: tagsPending, refetch: tagsRefetch } = tags;
  const scope = useMemo(() => ({ tagIds: zeroCostTagIds, status: tagsError ? 'error' as const : tagsPending ? 'loading' as const : 'ready' as const, onRetry: () => void tagsRefetch() }), [zeroCostTagIds, tagsError, tagsPending, tagsRefetch]);

  const tagRetry = lookupRecovery(tags);
  const itemRetry = lookupRecovery(items);
  const unitRetry = lookupRecovery(units);
  const choices = {
    loading: tags.isPending || (itemsEnabled && items.isPending) || units.isPending,
    failures: [
      ...(tagRetry.visible ? [{ key: 'tags' as const, onRetry: tagRetry.button.onClick, retrying: tagRetry.retrying }] : []),
      ...(itemsEnabled && itemRetry.visible ? [{ key: 'items' as const, onRetry: itemRetry.button.onClick, retrying: itemRetry.retrying }] : []),
      ...(unitRetry.visible ? [{ key: 'units' as const, onRetry: unitRetry.button.onClick, retrying: unitRetry.retrying }] : []),
    ],
  };

  // Receiving locations: site, yard and staging locations of this project; a keeper offers the ones they keep, an Admin all.
  const projectLocations = useMemo(
    () => (warehouses.data ?? []).filter((w) => w.project_id === projectId && ['site', 'yard', 'staging'].includes(w.kind)),
    [warehouses.data, projectId],
  );
  const mine = useMyStockLocations();
  // The work order's own site location (1320): the pickup dialog preselects it when the offered locations include it.
  const workOrderSiteId = siteWarehouseId;
  // Only an Admin may record a pickup without keeping the location (the policy's keeper test fails for them): any location of the project.
  const isKeeper = projectLocations.some((w) => mine.keeps(w.id));
  const isAdmin = may('recordPickup', 'clientRequisition', { currentUserId: userId, record: { status: 'open', isKeeper: false, viewOnly } });
  const pickupLocations: WarehouseChoice[] = projectLocations
    .filter((w) => isAdmin || mine.keeps(w.id))
    .map((w) => ({ id: w.id, code: w.code, name: w.name, project_id: w.project_id }));

  const takeoffDescriptor = useMemo(() => makeClientTakeoffImportDescriptor({
    workOrderId,
    // The section's own read (no extra request): the item codes on the draft requisitions of this work order when the preview opens.
    existingItemCodes: async () => (latest.current?.lines ?? []).filter((l) => l.requisitionStatus === 'draft').map((l) => l.itemCode),
    items: (items.data ?? []).filter((i) => i.tag_id && zeroCostTagSet.has(i.tag_id))
      .map((i) => ({ id: i.id, code: i.code, name: i.name, wholeOnly: (units.data ?? []).find((u) => u.id === i.unit_id)?.whole_only === true })),
  }, tAll), [workOrderId, items.data, units.data, zeroCostTagSet, tAll]);

  const woOpen = workOrderStatus === 'Draft' || workOrderStatus === 'Issued';
  const canCreate = woOpen && may('create', 'clientRequisition', { record: { viewOnly } });

  const markedRow = useRef<HTMLLIElement>(null);
  const arrived = useRef<string | null>(null);
  const markedReady = Boolean(markedRequisitionId && data?.requisitions.some((r) => r.id === markedRequisitionId));
  useEffect(() => {
    if (!markedReady || arrived.current === markedRequisitionId) return;
    // After the shell has moved the page to its top on a change of route: with the request already read, this effect runs first.
    const timer = window.setTimeout(() => {
      arrived.current = markedRequisitionId;
      goToMaterialPart(markedRow.current);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [markedReady, markedRequisitionId]);

  /** What the pickup task tells its person to collect: one line per item still to fetch, with its quantity and unit. */
  const toCollect = (requisitionId: string) => (data?.lines ?? []).filter((l) => l.requisitionId === requisitionId).flatMap((l) => {
    const f = figuresByLine.get(l.id);
    const left = f ? subtractDecimal(f.requested, f.collected) : l.requestedQuantity;
    return Number(left) > 0 ? [t('clientMaterial.schedule.item', 'Collect {{qty}} {{unit}} {{item}}', { qty: formatNumberExact(Number(left)), unit: l.unit, item: `${l.itemName} (${l.itemCode})` })] : [];
  }).join('\n');

  const act = (fn: () => Promise<unknown>) => {
    setActionError(null);
    void fn().catch((err: unknown) => setActionError(submitError(err).headline));
  };

  const statusLabel = (s: ClientRequisitionStatus) =>
    s === 'draft' ? t('clientMaterial.status.draft', 'Draft') : s === 'open' ? t('clientMaterial.status.open', 'Open') : t('clientMaterial.status.cancelled', 'Cancelled');

  const newButton = canCreate ? (
    <>
      <ImportButton entity="clientRequisition" descriptor={takeoffDescriptor} onOpen={() => setImporting(true)} label={t('clientMaterial.importTakeoff', 'Import take-off')} />
      <Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'new' })}>{t('clientMaterial.newRequisition', 'New requisition')}</Button>
    </>
  ) : undefined;

  if (q.isPending) return <RecordSection title={title} headingId={MATERIAL_SECTION.client}><ListState variant="loading" rows={1} className="py-0" /></RecordSection>;
  if (isReadRefusal(q.error)) return <RecordSection title={title} headingId={MATERIAL_SECTION.client}><ListState variant="refused" quiet section={title} /></RecordSection>;
  if (q.isError || !data) {
    return <RecordSection title={title} headingId={MATERIAL_SECTION.client}><ListState variant="error" title={t('clientMaterial.error', 'The client material could not be loaded.')} onRetry={() => void q.refetch()} /></RecordSection>;
  }

  const draftInitial = (r: ClientRequisitionRow): { clientReference: string; lines: RequisitionDraftLine[] } => ({
    clientReference: r.clientReference ?? '',
    lines: data.lines.filter((l) => l.requisitionId === r.id).map((l) => ({
      stockItemId: l.itemId, itemLabel: l.unit ? `${l.itemName} · ${l.itemCode} (${l.unit})` : `${l.itemName} · ${l.itemCode}`,
      takeoff: l.takeoffQuantity, requested: l.requestedQuantity === l.takeoffQuantity ? '' : l.requestedQuantity, allocationId: l.workOrderLineId ?? '',
    })),
  });

  return (
    <RecordSection title={title} headingId={MATERIAL_SECTION.client} actions={newButton} data-testid="client-material-section">
      {actionError && <p role="alert" className="mb-3 text-control text-destructive" data-testid="csr-action-error">{actionError}</p>}
      {data.requisitions.length === 0 ? (
        <p className="text-control text-muted-foreground" data-testid="csr-empty">{t('clientMaterial.empty', 'No client material has been requested for this work order yet.')}</p>
      ) : (
        <div className="flex flex-col gap-6">
          {rollup.items.length > 0 && (
            <div className="flex flex-col gap-4" data-testid="csr-totals">
              {rollup.items.map((it) => (
                <div key={`${it.itemId}-${it.unit}`} data-testid={`csr-total-${it.itemId}-${it.unit}`}>
                  <h3 className="font-medium">{it.itemName} <span className="text-muted-foreground">({it.unit})</span></h3>
                  <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-5">
                    <Figure label={t('clientMaterial.requested', 'Requested')} value={it.requested} testId="csr-requested" />
                    <Figure label={t('clientMaterial.reserved', 'Reserved')} value={it.reserved} testId="csr-reserved" />
                    <Figure label={t('clientMaterial.collected', 'Collected')} value={it.collected} testId="csr-collected" />
                    <Figure label={t('clientMaterial.stillToCollect', 'Still to collect')} value={it.stillToCollect} testId="csr-still" />
                    <Figure label={t('clientMaterial.awaiting', 'Awaiting reservation')} value={it.awaitingReservation} testId="csr-awaiting" />
                  </dl>
                </div>
              ))}
            </div>
          )}
          {rollup.items.length > 0 && <ExpandableBreakdown
            title={t('clientMaterial.activity', 'Client material activity')}
            itemLabel={t('clientMaterial.activityItem', 'Item')}
            categoryQuantity={<BreakdownQuantity rows={rollup.items.map((item) => ({ unit: item.unit, value: item.collected }))} />}
            quantityLabel={t('clientMaterial.collected', 'Collected')}
            showAllLabel={t('clientMaterial.showAllActivity', 'Show all activity')}
            testId="client-material-breakdown"
            items={rollup.items.map((item) => {
              const lineIds = new Set(openLines.filter((line) => line.itemId === item.itemId && line.unit === item.unit).map((line) => line.id));
              return {
                key: `${item.itemId}:${item.unit}`,
                label: <>{item.itemName} ({item.unit})</>,
                quantity: `${formatNumberExact(Number(item.collected))} ${item.unit}`,
                lines: [
                  ...data.events.filter((event) => event.lineId !== null && lineIds.has(event.lineId) && ['reserved', 'released'].includes(event.kind)).map((event) => ({
                    key: `event:${event.id}`,
                    content: event.kind === 'reserved'
                      ? t('clientMaterial.historyReserved', 'Reserved {{n}} · {{ref}}{{date}}', { n: formatNumberExact(Number(event.quantity)), ref: event.clientReference ?? '', date: event.eventOn ? ` · ${formatDay(event.eventOn)}` : '' })
                      : t('clientMaterial.historyReleased', 'Released {{n}} · {{reason}}', { n: formatNumberExact(Number(event.quantity)), reason: event.reason ?? '' }) + (event.eventOn ? ` · ${formatDay(event.eventOn)}` : ''),
                  })),
                  ...data.pickups.filter((pickup) => lineIds.has(pickup.lineId)).map((pickup) => ({
                    key: `pickup:${pickup.id}`,
                    content: t('clientMaterial.historyPickup', 'Collected {{n}} · {{date}}{{who}}{{paper}}', { n: formatNumberExact(Number(pickup.quantity)), date: formatDay(pickup.pickedUpOn), who: pickup.collector ? ` · ${pickup.collector}` : '', paper: pickup.paperReference ? ` · ${pickup.paperReference}` : '' }),
                  })),
                ],
              };
            })}
          />}
          <ul className="flex flex-col gap-5">
            {data.requisitions.map((r) => {
              const lines = data.lines.filter((l) => l.requisitionId === r.id);
              const events = data.events.filter((e) => e.requisitionId === r.id && ['reserved', 'released'].includes(e.kind));
              const pickups = data.pickups.filter((p) => p.requisitionId === r.id);
              const rec = { status: r.status, created_by: r.createdBy, hasPickup: pickups.length > 0, isKeeper, viewOnly };
              const allow = (a: Action) => may(a, 'clientRequisition', { currentUserId: userId, record: rec });
              return (
                <li key={r.id} ref={r.id === markedRequisitionId ? markedRow : undefined} aria-current={r.id === markedRequisitionId ? 'true' : undefined}
                  className={cn('border-t border-border pt-4 first:border-t-0 first:pt-0', r.id === markedRequisitionId && '-mx-2 bg-accent px-2 pb-2')} data-testid={`csr-${r.number}`}>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-medium tabular-nums">{r.number}</span>
                      <StatusPill variant={STATUS_VARIANT[r.status]}>{statusLabel(r.status)}</StatusPill>
                      {r.clientReference && <span className="text-control text-muted-foreground">{t('clientMaterial.clientReference', 'Client reference {{ref}}', { ref: r.clientReference })}</span>}
                      {r.pickupOn && <span className="text-control text-muted-foreground">{t('clientMaterial.schedule.scheduled', 'Pickup scheduled for {{date}}', { date: formatDay(r.pickupOn) })}</span>}
                      {r.pickupTaskId && <Link className="text-control text-primary-text underline" to={`/tasks/${r.pickupTaskId}`}>{t('clientMaterial.schedule.viewTask', 'View pickup task')}</Link>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {allow('edit') && <Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'edit', requisition: r })}>{t('clientMaterial.edit', 'Edit')}</Button>}
                      {allow('send') && <Button size="sm" variant="primary" onClick={() => act(() => m.send.mutateAsync({ id: r.id }))}>{t('clientMaterial.send', 'Send to client')}</Button>}
                      {allow('cancel') && <Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'cancel', requisition: r })}>{t('clientMaterial.cancel', 'Cancel')}</Button>}
                      {woOpen && r.status === 'open' && !r.pickupTaskId && maySchedule && allow('schedulePickup') && <Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'schedule', requisition: r })}>{t('clientMaterial.schedule.title', 'Schedule pickup')}</Button>}
                    </div>
                  </div>
                  <ul className="mt-2 divide-y divide-border">
                    {lines.map((l) => {
                      const f = figuresByLine.get(l.id);
                      if (!f) return null;
                      return (
                        <li key={l.id} className="flex flex-col gap-2 py-2" data-testid={`csr-line-${l.id}`}>
                          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                            <span>{l.itemName} · {l.itemCode} <span className="text-muted-foreground">({l.unit})</span></span>
                            <span className="text-control tabular-nums text-muted-foreground" data-testid="csr-line-figures">
                              {t('clientMaterial.lineFigures', 'Requested {{requested}} · reserved {{reserved}} · collected {{collected}} · still to collect {{still}}', {
                                requested: formatNumberExact(Number(f.requested)), reserved: formatNumberExact(Number(f.reserved)),
                                collected: formatNumberExact(Number(f.collected)), still: formatNumberExact(Number(f.stillToCollect)),
                              })}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {allow('recordReservation') && <Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'reserve', line: l, figures: f })}>{t('clientMaterial.recordReservation', 'Record reservation')}</Button>}
                            {allow('recordRelease') && <Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'release', line: l, figures: f })}>{t('clientMaterial.recordRelease', 'Record release')}</Button>}
                            {allow('recordPickup') && <Button size="sm" variant="outline" onClick={() => setDialog({ kind: 'pickup', line: l, figures: f })}>{t('clientMaterial.recordPickup', 'Record pickup')}</Button>}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {(events.length > 0 || pickups.length > 0) && (
                    <details className="mt-2" data-testid={`csr-history-${r.number}`}>
                      <summary className="cursor-pointer text-control text-muted-foreground">{t('clientMaterial.history', 'Reservations and pickups')}</summary>
                      <ul className="mt-2 flex flex-col gap-1 text-control tabular-nums">
                        {events.map((e) => (
                          <li key={e.id}>
                            {e.kind === 'reserved'
                              ? t('clientMaterial.historyReserved', 'Reserved {{n}} · {{ref}}{{date}}', { n: formatNumberExact(Number(e.quantity)), ref: e.clientReference ?? '', date: e.eventOn ? ` · ${formatDay(e.eventOn)}` : '' })
                              : t('clientMaterial.historyReleased', 'Released {{n}} · {{reason}}', { n: formatNumberExact(Number(e.quantity)), reason: e.reason ?? '' })}
                          </li>
                        ))}
                        {pickups.map((p) => (
                          <li key={p.id}>
                            {t('clientMaterial.historyPickup', 'Collected {{n}} · {{date}}{{who}}{{paper}}', {
                              n: formatNumberExact(Number(p.quantity)), date: formatDay(p.pickedUpOn),
                              who: p.collector ? ` · ${p.collector}` : '', paper: p.paperReference ? ` · ${p.paperReference}` : '',
                            })}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {importing && !tags.isPending && !(itemsEnabled && items.isPending) && !units.isPending && (
        <ImportWizard descriptor={takeoffDescriptor} onClose={(didImport) => { setImporting(false); if (didImport) void q.refetch(); }} />
      )}
      {dialog?.kind === 'new' && (
        <RequisitionFormDialog title={t('clientMaterial.form.newTitle', 'New client requisition')} submitLabel={t('clientMaterial.form.create', 'Create requisition')}
          scope={scope} workOrderId={workOrderId} choices={choices} initial={{ clientReference: '', lines: [] }} onClose={() => setDialog(null)}
          onSave={(v) => m.create.mutateAsync({ workOrderId, clientReference: v.clientReference, lines: v.lines.map((l) => ({ ...l })), clientRequestId: crypto.randomUUID() })} />
      )}
      {dialog?.kind === 'edit' && (
        <RequisitionFormDialog title={t('clientMaterial.form.editTitle', 'Edit client requisition')} submitLabel={t('clientMaterial.form.save', 'Save changes')}
          scope={scope} workOrderId={workOrderId} choices={choices} initial={draftInitial(dialog.requisition)} onClose={() => setDialog(null)}
          onSave={(v) => m.updateDraft.mutateAsync({ id: dialog.requisition.id, clientReference: v.clientReference, lines: v.lines.map((l) => ({ ...l })) })} />
      )}
      {dialog?.kind === 'reserve' && (
        <ReservationDialog line={dialog.line} figures={dialog.figures} onClose={() => setDialog(null)}
          onSave={(v) => m.recordReservation.mutateAsync({ lineId: dialog.line.id, ...v, clientRequestId: crypto.randomUUID() })} />
      )}
      {dialog?.kind === 'schedule' && (
        <SchedulePickupDialog onClose={() => setDialog(null)}
          onSave={(date, assigneeId, onCreated, taskId) => m.schedulePickup.mutateAsync({ requisitionId: dialog.requisition.id, projectId, number: dialog.requisition.number, workOrderNumber, date, assigneeId, onCreated, taskId,
            workOrderId: mayLinkWorkOrder ? workOrderId : undefined, description: toCollect(dialog.requisition.id),
            taskName: t('clientMaterial.schedule.task', 'Collect client material {{number}} · {{wo}}', { number: dialog.requisition.number, wo: workOrderNumber }) })} />
      )}
      {dialog?.kind === 'release' && (
        <ReleaseDialog line={dialog.line} figures={dialog.figures} onClose={() => setDialog(null)}
          onSave={(v) => m.recordRelease.mutateAsync({ lineId: dialog.line.id, ...v, clientRequestId: crypto.randomUUID() })} />
      )}
      {dialog?.kind === 'pickup' && (
        <PickupDialog line={dialog.line} figures={dialog.figures} locations={pickupLocations} preferredLocationId={workOrderSiteId} onClose={() => setDialog(null)}
          onSave={(v) => m.recordPickup.mutateAsync({ lineId: dialog.line.id, ...v, clientRequestId: crypto.randomUUID() }).then((res) => {
            if (res?.slipFailed) toast?.toast(t('clientMaterial.pickup.slipFailed', 'Pickup recorded, but the slip photo was not saved. Add it under Attachments on the receipt.'), undefined, 'warning');
          })} />
      )}
      {dialog?.kind === 'cancel' && (
        <ConfirmDialog open tone="destructive" title={t('clientMaterial.cancelTitle', 'Cancel this requisition?')}
          description={t('clientMaterial.cancelBody', '{{number}} keeps its history but takes no more reservations or pickups.', { number: dialog.requisition.number })}
          confirmLabel={t('clientMaterial.cancelConfirm', 'Cancel requisition')} cancelLabel={t('clientMaterial.cancelKeep', 'Keep it')}
          loading={m.cancel.isPending} error={m.cancel.isError ? submitError(m.cancel.error).headline : undefined}
          onCancel={() => { m.cancel.reset(); setDialog(null); }}
          onConfirm={() => void m.cancel.mutateAsync({ id: dialog.requisition.id }).then(() => setDialog(null)).catch(() => undefined)} />
      )}
    </RecordSection>
  );
};
