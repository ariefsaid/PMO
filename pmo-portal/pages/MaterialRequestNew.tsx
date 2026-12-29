import { preventImplicitApproval } from '@/src/components/blocks/form/preventImplicitApproval';
import { DecisionNotice } from '@/src/components/blocks/DecisionNotice';
import { usePermission } from '@/src/auth/usePermission';
import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/src/auth/useAuth';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { formatDay, formatInstantTime, normalizeTypedDecimal } from '@/src/lib/format';
import { clearMaterialRequestDraft, loadMaterialRequestDraft, saveMaterialRequestDraft, watchSignOutForMaterialRequestDrafts } from './materialRequests/materialRequestDraftStore';
import { safeTrack, trackFormOutcome, trackFormRetried, trackFormValidationFailed, trackJobStarted } from '@/src/lib/analytics';
import { PlanCell, PlanFigureGap, PlanNotes, PriorCell, TotalCell } from './materialRequests/PlanFigures';
import { PriorRequestsList } from './materialRequests/PriorRequests';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { SheetLine, SheetLines } from '@/src/components/templates/FormLines';
import { useSheetLayout } from '@/src/components/templates/sheetLayout';
import { Icon } from '@/src/components/blocks/Icon';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { MaterialItemCombobox } from '@/src/components/stock/MaterialItemCombobox';
import { Combobox, DateField, NumberField, SelectField, TextArea } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { FormBar, FormErrorStrip } from '@/src/components/blocks/form';
import { CreateShell } from '@/src/components/templates/CreateShell';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { useOrgFxContext } from '@/src/hooks/useOrgFxContext';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { addDays } from '@/src/lib/reports/months';
import { ProjectSearchField, type ProjectChoice } from '@/src/components/projects/ProjectSearchField';
import { useProjectIdentityById } from '@/src/hooks/useProjectIdentities';
import { WarehouseField } from '@/src/components/stock/WarehouseField';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useStockItemsByIds, useStockUnits, useStockWarehouses } from '@/src/hooks/useStock';
import { useMaterialRequestMinLead, useLinePlans, useMaterialRequest, useMaterialRequestMutations } from '@/src/hooks/useMaterialRequests';
import { useConsumablePlan } from '@/src/hooks/useUsageStandards';
import { useLiveSections, useSectionLinePlans } from '@/src/hooks/useWorkOrderSectionMaterials';
import { useTerms } from '@/src/lib/i18n/terms';
import { draftLineErrors, hasNoPlan, linePlanStatus } from '@/src/lib/repositories/materialRequests';
import { isPositiveDecimal, isWholeQuantity, parseQuantity, readQuantity, unitCostFieldText } from '@/src/lib/stockFormat';
import { useRefusalText } from './materialRequests/useMaterialRequestText';
import { useStaleSaveLine } from '@/src/components/blocks/form/staleSave';
import { UsageWarning } from './materialRequests/UsageWarning';
import { planAwaitsApproval, usePlanApprover } from './work-order-detail/planApproval';
import { useUsageThresholds } from '@/src/hooks/useUsageThresholds';

interface FormLine { key: string; itemId: string; quantity: string; reason: string }
/** A typed quantity read in the viewer's number convention (3 decimals at most) as the number to send; 0 when it is not a positive quantity. */
const quantityOf = (raw: string): number => { const v = readQuantity(raw); return isPositiveDecimal(v) ? Number(v) : 0; };
const newLine = (): FormLine => ({ key: crypto.randomUUID(), itemId: '', quantity: '', reason: '' });

/**
 * Raise (or amend a draft of) a material request for one work order (FR-MRQ-001/002/003). Phone-first: one column,
 * 44px targets. The plan figures are advisory; mrq_submit re-checks them and the cut-off server-side.
 */
// #3362: columns from `md` up: Item · Plan · Requested before · Quantity · New total · Remove.
const MRQ_COLUMNS = 'minmax(0,1fr) 7rem 9rem 9.5rem 7.5rem 2.75rem';
const MRQ_CARD_COLUMNS = 'minmax(0,1fr) auto minmax(0,1fr)';

const MaterialRequestNewPage: React.FC = () => {
  const may = usePermission();
  const { t } = useTranslation('materialRequests');
  const sheet = useSheetLayout(MRQ_COLUMNS);
  const [openPrior, setOpenPrior] = useState<ReadonlySet<string>>(new Set());
  const togglePrior = (key: string) => setOpenPrior((o) => { const n = new Set(o); if (!n.delete(key)) n.add(key); return n; });
  const { toast } = useToast();
  const navigate = useNavigate();
  const { requestId } = useParams();
  const refusal = useRefusalText();
  const staleLine = useStaleSaveLine();
  const existing = useMaterialRequest(requestId);
  const [projectId, setProjectId] = useState('');
  const [pickedProject, setPickedProject] = useState<ProjectChoice | null>(null);
  // The chosen project's own record (its manager decides who may plan), by one narrow read of that id; no project list.
  const projectRecord = useProjectIdentityById(projectId || undefined, Boolean(projectId));
  const unitRead = useStockUnits();
  const { data: units } = unitRead;
  const unitRetry = lookupRecovery(unitRead);
  const warehouseRead = useStockWarehouses(false, { enabled: Boolean(projectId) });
  const { data: warehouses } = warehouseRead;
  const warehouseRetry = lookupRecovery(warehouseRead);
  const warehousesReady = !warehouseRead.isPending && !warehouseRead.isError && warehouses !== undefined;
  const wholeByUnit = useMemo(() => new Map((units ?? []).map((u) => [u.id, u.whole_only])), [units]);
  const m = useMaterialRequestMutations();
  const terms = useTerms();

  const [workOrderId, setWorkOrderId] = useState('');
  const [sectionId, setSectionId] = useState('');
  // Dates are the organisation's calendar days (the cut-off is judged in the organisation's zone), never the browser's or UTC's.
  const orgTz = useOrgFxContext().data?.timezone;
  const orgToday = useOrgToday(orgTz);
  const [pickedNeededBy, setNeededBy] = useState<string | null>(null);
  // The earliest day is an organisation setting (0 = today); the form still starts on the next day when that is allowed.
  const minLead = useMaterialRequestMinLead().data ?? 0;
  const earliest = addDays(orgToday, minLead);
  const neededBy = pickedNeededBy ?? (orgTz ? addDays(orgToday, Math.max(1, minLead)) : '');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<FormLine[]>([newLine()]);
  const [seeded, setSeeded] = useState(false);
  // #3797: the line ids of the draft as this form opened it; the database refuses the save when another tab saved the draft since.
  const [openedLineIds, setOpenedLineIds] = useState<string[] | undefined>(undefined);
  const [saved, setSaved] = useState(false);
  const [blockedLeave, setBlockedLeave] = useState<(() => void) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  // #3589: a draft may leave the over-plan reason empty, so the form asks for it only once the person has tried to send.
  const [sendTried, setSendTried] = useState(false);
  const [clientRequestId] = useState(() => crypto.randomUUID());

  // Editing a draft: seed the form once from the stored request (its own plan snapshot is recomputed live below).
  const req = existing.data;
  if (requestId && req && !seeded) {
    setSeeded(true);
    setOpenedLineIds(req.lines.map((l) => l.id));
    setProjectId(req.projectId); setWorkOrderId(req.workOrderId); setSectionId(req.sectionId ?? ''); setNeededBy(req.neededBy); setNote(req.note ?? ''); setToWarehouseId(req.toWarehouseId ?? '');
    setLines(req.lines.map((l) => ({ key: l.id, itemId: l.itemId, quantity: unitCostFieldText(String(l.quantity)), reason: l.overPlanReason ?? '' })));
  }

  const dirty = !saved && (requestId
    ? Boolean(req && (
      projectId !== req.projectId
      || workOrderId !== req.workOrderId
      || sectionId !== (req.sectionId ?? '')
      || (pickedNeededBy ?? '') !== req.neededBy
      || toWarehouseId !== (req.toWarehouseId ?? '')
      || note !== (req.note ?? '')
      || lines.length !== req.lines.length
      || lines.some((l, i) => l.itemId !== req.lines[i]?.itemId || parseQuantity(l.quantity) !== String(req.lines[i]?.quantity ?? '') || l.reason !== (req.lines[i]?.overPlanReason ?? ''))
    ))
    : Boolean(projectId || workOrderId || sectionId || pickedNeededBy || toWarehouseId || note || lines.some((l) => l.itemId || l.quantity || l.reason)));
  const guardLeave = useUnsavedChangesGuard({ dirty, guardHistory: true, onBlocked: (leave) => setBlockedLeave(() => leave) });

  // #3581: a NEW request survives an interruption. The kept copy is per organisation, user and sign-in (see the store), restored
  // once on arrival with a notice that says so, refreshed on every change and removed when the request is saved or the person starts over.
  const { currentUser, session } = useAuth();
  const draftScope = !requestId && currentUser?.org_id && session?.user?.id
    ? { orgId: currentUser.org_id, userId: session.user.id, signInAt: session.user.last_sign_in_at ?? '' } : null;
  const [restoreChecked, setRestoreChecked] = useState(false);
  const [restoredAt, setRestoredAt] = useState<number | null>(null);
  if (draftScope && !restoreChecked) {
    setRestoreChecked(true);
    const kept = loadMaterialRequestDraft(draftScope);
    if (kept) {
      const d = kept.draft;
      setProjectId(d.projectId); setPickedProject(d.project as ProjectChoice | null); setWorkOrderId(d.workOrderId); setSectionId(d.sectionId);
      setNeededBy(d.neededBy || null); setToWarehouseId(d.toWarehouseId); setNote(d.note);
      setLines(d.lines.length ? d.lines.map((l) => ({ ...l, key: crypto.randomUUID() })) : [newLine()]);
      setRestoredAt(kept.savedAt);
    }
  }
  useEffect(() => { watchSignOutForMaterialRequestDrafts(); }, []);
  const scopeKey = draftScope ? `${draftScope.orgId}:${draftScope.userId}:${draftScope.signInAt}` : '';
  useEffect(() => {
    if (!draftScope || !restoreChecked) return;
    saveMaterialRequestDraft(draftScope, {
      projectId, project: pickedProject ? { id: pickedProject.id, name: pickedProject.name, short_name: pickedProject.short_name ?? null, code: pickedProject.code ?? null } : null,
      workOrderId, sectionId, neededBy: pickedNeededBy ?? '', toWarehouseId, note, lines: lines.map(({ itemId, quantity, reason }) => ({ itemId, quantity, reason })),
    });
  }, [scopeKey, restoreChecked, projectId, pickedProject, workOrderId, sectionId, pickedNeededBy, toWarehouseId, note, lines]); // eslint-disable-line react-hooks/exhaustive-deps -- draftScope is rebuilt each render, so scopeKey stands for it
  const startOver = () => {
    if (draftScope) clearMaterialRequestDraft(draftScope);
    setProjectId(''); setPickedProject(null); setWorkOrderId(''); setSectionId(''); setNeededBy(null); setToWarehouseId(''); setNote('');
    setLines([newLine()]); setRestoredAt(null); setTouched(false); setSendTried(false);
  };

  // The last return of this request (its reason), shown above the form until the request is sent again.
  const returnedReason = useMemo(() => {
    const events = req?.events ?? [];
    for (let i = events.length - 1; i >= 0; i -= 1) {
      if (events[i].action === 'submitted') return null;
      if (events[i].action === 'returned') return events[i].reason?.trim() || null;
    }
    return null;
  }, [req?.events]);

  const workOrders = useProjectWorkOrders(projectId);
  // Where the delivery goes: one location is picked by the server; with several the requester must choose (#2608).
  const locations = useMemo(() => (warehousesReady ? warehouses : []).filter((w) => ['site', 'yard', 'staging'].includes(w.kind) && !w.archived_at && w.project_id === projectId)
    , [warehouses, warehousesReady, projectId]);
  const destination = locations.length > 1 ? (locations.some((o) => o.id === toWarehouseId) ? toWarehouseId : '') : '';
  const itemIds = lines.map((l) => l.itemId).filter(Boolean);
  // Only the items on the form are read (for their unit and whole-unit rule); the picker searches the rest on the server.
  const itemRead = useStockItemsByIds(itemIds);
  const { data: items } = itemRead;
  const itemRetry = lookupRecovery(itemRead);
  const plans = useLinePlans(workOrderId || undefined, itemIds, requestId);
  const planRetry = lookupRecovery(plans);
  const usage = useUsageThresholds();
  const planOf = (itemId: string) => plans.data?.find((p) => p.itemId === itemId);
  // #3853: only when a line has no usable plan, ask whether a plan was made and waits for approval. No answer keeps the plain hint.
  const orderPlan = useConsumablePlan(itemIds.some((itemId) => { const p = planOf(itemId); return p && hasNoPlan(p.planSource); }) ? workOrderId || undefined : undefined);
  const approverOf = usePlanApprover();
  const waitingFor = orderPlan.data && planAwaitsApproval(orderPlan.data) ? approverOf(orderPlan.data.approval.authorIsPcm) : undefined;
  // #2576: an optional live section of the work order, with its own allocation checked beside the work order's plan.
  const sections = useLiveSections(workOrderId || undefined);
  const sectionPlans = useSectionLinePlans(workOrderId || undefined, sectionId || undefined, itemIds, requestId);
  const sectionPlanOf = (itemId: string) => sectionPlans.data?.find((p) => p.itemId === itemId);
  const sectionOptions = (sections.data ?? []).map((x) => ({ value: x.id, label: `${x.code} · ${x.name}` }));
  const sectionWord = terms.section.toLowerCase();
  const sectionRetry = lookupRecovery(sections);
  const allocationRetry = lookupRecovery(sectionPlans);
  const sectionBusy = sections.isPending || sectionRetry.retrying;
  const missingSection = sectionId && !sectionOptions.some((o) => o.value === sectionId);
  const loadingSection = t('form.loadingSection', 'Loading {{section}}…', { section: sectionWord });
  const showAllocation = Boolean(workOrderId && sectionId && itemIds.length);

  const woOptions = useMemo(() => (workOrders.data ?? []).filter((w) => w.status === 'Issued' || w.status === 'Draft')
    .map((w) => ({ value: w.id, label: w.wo_number ? `${w.wo_number} · ${w.title}` : w.title })), [workOrders.data]);
  const unitName = (unitId: string) => units?.find((u) => u.id === unitId)?.code ?? '';

  const planReady = !plans.isPending && !plans.isError;
  const errors = draftLineErrors(lines.map((l) => {
    const p = planOf(l.itemId);
    const sp = sectionPlanOf(l.itemId);
    return { itemId: l.itemId, quantity: quantityOf(l.quantity), overPlanReason: l.reason, planQty: p?.planQty ?? 0, priorQty: p?.priorQty ?? 0,
      sectionPlanQty: sp?.sectionPlanQty ?? null, sectionPriorQty: sp?.sectionPriorQty ?? null };
  }));
  // Checks the server also makes (MRQ_INVALID), caught here so the person sees which line and why.
  const extraErrors = lines.map((l, i): 'duplicateItem' | 'quantityDecimals' | 'wholeOnly' | undefined => {
    const v = readQuantity(l.quantity);
    if (l.itemId && lines.findIndex((x) => x.itemId === l.itemId) !== i) return 'duplicateItem';
    const wide = normalizeTypedDecimal(l.quantity.trim(), 12);
    if (wide !== null && /^\d+\.\d{4,}$/.test(wide)) return 'quantityDecimals';
    const unitId = items?.find((x) => x.id === l.itemId)?.unit_id;
    if (isPositiveDecimal(v) && unitId && wholeByUnit.get(unitId) && !isWholeQuantity(v)) return 'wholeOnly';
    return undefined;
  });
  // A failed or loading section read is missing information, not an unplanned request: hold the send, keep the draft.
  const sectionPlanMissing = Boolean(sectionId) && (sectionPlans.isPending || sectionPlans.isError);
  const complete = !sectionPlanMissing && warehousesReady && locations.length > 0 && extraErrors.every((e) => !e) && Boolean(workOrderId) && (locations.length === 1 || Boolean(destination)) && Boolean(neededBy) && lines.every((l) => l.itemId) && planReady && Object.values(errors).every((e) => e === 'reasonRequired');
  // mrq_save_draft takes an over-plan line with no reason; mrq_submit refuses it.
  const reasonsGiven = Object.keys(errors).length === 0;
  // After a refused send the saved draft is read again; no save may start from the old line ids meanwhile.
  const [rereading, setRereading] = useState(false);
  const busy = m.saveDraft.isPending || m.submit.isPending || rereading;
  const planFailed = plans.isError || (Boolean(sectionId) && sectionPlans.isError);
  const planLoading = plans.isPending || (Boolean(sectionId) && sectionPlans.isPending);

  // Why Send is unavailable, shown in FormBar (never a silent disabled state). Checked in the order the form is filled;
  // format and conditional-reason errors stay enabled so pressing Send reveals them beside their field.
  const barReason = busy ? undefined
    : !projectId ? t('form.blocked.project', 'Choose a project first.')
    : warehouseRead.isError ? t('form.blocked.locationsFailed', "Delivery locations didn't load. Retry above.")
    : !warehousesReady ? t('form.blocked.locationsLoading', 'Loading the delivery locations…')
    : locations.length === 0 ? t('form.blocked.noLocation', 'This project has no delivery location yet.')
    : !workOrderId ? t('form.blocked.workOrder', 'Choose a work order.')
    : locations.length > 1 && !destination ? t('form.blocked.destination', 'Choose where the material goes.')
    : !neededBy ? t('form.blocked.neededBy', 'Needed-by date is missing.')
    : lines.some((l) => !l.itemId) ? t('form.blocked.item', 'Choose an item on every line.')
    : lines.some((l) => !l.quantity.trim()) ? t('form.blocked.quantity', 'Enter a quantity on every line.')
    : planFailed ? t('form.blocked.planFailed', "Planned quantities didn't load. Retry above.")
    : planLoading ? t('form.blocked.plan', 'Waiting for the planned quantities to load.')
    : undefined;

  // CF-FC-4 starts when the form opens; the bound form surface finishes it at `completed`.
  useEffect(() => { safeTrack(() => trackJobStarted('CF-FC-4')); }, []);

  const patch = (key: string, p: Partial<FormLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const save = async (submit: boolean) => {
    if (busy) return;
    if (error) trackFormRetried('material-request-form', 'material-requests');
    setTouched(true); setError(null);
    if (submit) setSendTried(true);
    if (!complete || (submit && !reasonsGiven)) { trackFormValidationFailed('material-request-form', 1, 'validation', 'material-requests'); return; }
    try {
      const id = await m.saveDraft.mutateAsync({
        id: requestId ?? null,
        header: { workOrderId, sectionId: sectionId || null, neededBy, toWarehouseId: destination || null, note: note.trim() || null },
        lines: lines.map((l) => ({ itemId: l.itemId, quantity: quantityOf(l.quantity), overPlanReason: l.reason.trim() || null })),
        clientRequestId: requestId ? undefined : clientRequestId,
        openedLineIds,
      });
      // The request now exists on the server: the device copy has done its job.
      if (draftScope) clearMaterialRequestDraft(draftScope);
      trackFormOutcome('material-request-form', 'material-requests', 'draft_saved');
      if (submit) {
        try { await m.submit.mutateAsync({ id, clientRequestId }); }
        catch (err) {
          // The draft was saved, so its lines have new ids: the form now holds that copy (#3797). A failed read leaves the next save unchecked.
          // The reason shows first, so a slow read never hides it.
          setError(refusal(err));
          if (requestId) {
            setRereading(true);
            try { setOpenedLineIds((await existing.refetch()).data?.lines.map((l) => l.id)); } finally { setRereading(false); }
          }
          setSaved(true); navigate(`/material-requests/${id}/edit`, { replace: true }); return; }
        trackFormOutcome('material-request-form', 'material-requests', 'completed');
        toast(t('form.submitted', 'Request sent for approval'), undefined, 'success');
      } else toast(t('form.saved', 'Draft saved'), undefined, 'success');
      setSaved(true);
      navigate(`/material-requests/${id}`);
    } catch (err) { setError(staleLine(err, refusal(err))); }
  };

  if (requestId && existing.isPending) return <ListState variant="loading" rows={4} />;
  if (requestId && (existing.isError || !req)) return <ListState variant="error" title={t('detail.notFound', 'Request not found')} onRetry={() => void existing.refetch()} />;

  const cancelTarget = requestId ? `/material-requests/${requestId}` : '/material-requests';
  return (
    <CreateShell title={requestId ? t('form.editTitle', 'Edit request') : t('form.title', 'New material request')}
      backLabel={req ? req.number : t('form.back', 'Material requests')} onBack={() => guardLeave(() => navigate(cancelTarget))}>
      {error && <FormErrorStrip>{error}</FormErrorStrip>}
      {restoredAt !== null && (
        <StatusNotice tone="neutral" foreground layout="row" role="status" className="mb-4 items-center justify-between" data-testid="mrq-restored">
          <span>{t('form.restored', 'Your unsaved request from {{time}} is back.', { time: `${formatDay(new Date(restoredAt))}, ${formatInstantTime(new Date(restoredAt).toISOString())}` })}</span>
          <Button type="button" variant="ghost" size="sm" onClick={startOver}>{t('form.startOver', 'Start over')}</Button>
        </StatusNotice>
      )}
      {returnedReason && (
        <DecisionNotice tone="returned" data-testid="mrq-returned-reason" className="mb-4"
          title={t('form.returnedTitle', 'Sent back to you')} reason={<span className="break-words">{returnedReason}</span>} />
      )}
      <form onKeyDown={preventImplicitApproval} onSubmit={(e) => { e.preventDefault(); if (!busy && !barReason) void save(true); }} noValidate>
    <Card><CardPad>
      <div className="grid gap-x-8 gap-y-4 lg:grid-cols-2 lg:items-start">
      <div className="min-w-0 space-y-4">
        <ProjectSearchField label={t('form.project', 'Project')} required inlineOnPhone value={projectId} selected={pickedProject}
          noneLabel={t('form.projectPlaceholder', 'Choose a project')}
          onChange={(v, picked) => { setPickedProject(picked); setProjectId(v); setWorkOrderId(''); }} />
        <Combobox searchSurface="work-order-picker" module="material-requests" label={t('form.workOrder', 'Work order')} required inlineOnPhone noun={t('form.workOrderNoun', 'work order')} value={workOrderId || null}
          disabled={!projectId} helper={!projectId ? t('form.chooseProject', 'Choose a project to see its work orders.') : undefined}
          statusOverride={workOrders.isPending && projectId ? 'loading' : workOrders.isError ? 'error' : undefined} onRetry={() => void workOrders.refetch()}
          selectedOption={woOptions.find((o) => o.value === workOrderId) ?? null} loadOptions={() => Promise.resolve(woOptions)}
          emptyMessage={(query) => (query ? undefined : t('form.noWorkOrders', 'This project has no open work order. Ask its project manager to issue one, or choose another project.'))}
          onChange={(v) => { setWorkOrderId(v); setSectionId(''); }} />
        {workOrderId && sectionRetry.visible && (
          <ListState variant="error" quiet title={t('form.sectionsError', "Couldn't load {{section}} choices", { section: sectionWord })}
            onRetry={sectionRetry.button.onClick} retrying={sectionRetry.retrying} />
        )}
        {workOrderId && sections.isPending && !sectionRetry.visible && !sectionId && (
          <span className="sr-only" role="status">{loadingSection}</span>
        )}
        {workOrderId && ((sections.isPending && !sectionRetry.visible) || sectionOptions.length > 0 || sectionId) && (
          <SelectField label={terms.section} value={sectionId} onChange={setSectionId} fullWidth disabled={sectionBusy}
            options={[
              { value: '', label: sectionBusy && !sectionId ? loadingSection : t('form.noSection', 'No {{section}}', { section: sectionWord }) },
              ...(missingSection ? [{ value: sectionId, disabled: true,
                label: sectionBusy ? loadingSection : t('form.savedSectionMissing', 'Saved {{section}} unavailable', { section: sectionWord }),
              }] : []),
              ...sectionOptions,
            ]} />
        )}
        {projectId && warehouseRead.isPending && !warehouseRetry.visible && <ListState variant="loading" rows={1} />}
        {projectId && warehouseRetry.visible && <ListState variant="error" title={t('form.warehousesError', 'Delivery locations could not be loaded.')} onRetry={warehouseRetry.button.onClick} retrying={warehouseRetry.retrying} />}
        {projectId && warehousesReady && locations.length > 1 && (
          <WarehouseField label={t('form.destination', 'Deliver to')} required value={destination} onChange={setToWarehouseId} warehouses={locations}
            placeholder={t('form.chooseDestination', 'Choose a location')}
            error={touched && !destination ? t('form.destinationRequired', 'This project has several locations. Choose where the material goes.') : undefined} />
        )}
        {projectId && warehousesReady && locations.length === 0 && (
          <p role="status" className="text-control text-warning-foreground">{t('form.noDestination', 'This project has no site, yard or staging location yet. The stock keeper must add one before this can be delivered.')}</p>
        )}
        <DateField label={t('form.neededBy', 'Needed by')} required value={neededBy} onChange={setNeededBy} min={orgTz ? earliest : undefined} fullWidth
          error={touched && !neededBy ? t('form.neededByRequired', 'Choose the date you need it.') : undefined} />
      </div>

        <Card className="min-w-0 lg:col-span-2" data-testid="mrq-items">
          <CardHead level={2} subline={t('form.itemsCount', { count: lines.length, defaultValue: '{{count}} lines' })}>{t('form.items', 'Items')}</CardHead>
          <CardPad flush>
          <div className="space-y-3 px-4 empty:hidden">
          {itemIds.length > 0 && itemRead.isPending && !itemRetry.visible && <ListState variant="loading" rows={2} />}
          {itemRetry.visible && <ListState variant="error" title={t('form.itemsError', 'Stock items could not be loaded.')} onRetry={itemRetry.button.onClick} retrying={itemRetry.retrying} />}
          {itemIds.length > 0 && unitRetry.visible && (
            <ListState variant="error" title={t('form.unitsError', 'Units could not be loaded.')} onRetry={unitRetry.button.onClick} retrying={unitRetry.retrying} />
          )}
          {workOrderId && itemIds.length > 0 && planRetry.visible && (
            <ListState variant="error" title={t('form.plansError', 'Planned quantities could not be loaded.')} onRetry={planRetry.button.onClick} retrying={planRetry.retrying} />
          )}
          {showAllocation && (allocationRetry.visible ? (
            <div data-testid="mrq-section-plan-error">
            <ListState variant="error" quiet title={t('form.sectionPlanError', "Couldn't load the {{section}} plan", { section: sectionWord })}
              onRetry={allocationRetry.button.onClick} retrying={allocationRetry.retrying} />
            </div>
          ) : sectionPlans.isPending && (
            <p role="status" className="text-control text-muted-foreground">{t('form.loadingSectionPlan', 'Loading the {{section}} plan…', { section: sectionWord })}</p>
          ))}
          </div>
          <SheetLines layout={sheet} columns={MRQ_COLUMNS} cardColumns={MRQ_CARD_COLUMNS}
            heads={[
              { label: t('form.item', 'Item') },
              { label: t('form.figures.plan', 'Plan'), numeric: true },
              { label: t('form.figures.prior', 'Requested before'), numeric: true },
              { label: t('form.headQuantity', 'Quantity'), numeric: true },
              { label: t('form.figures.total', 'New total'), numeric: true },
              { label: '' },
            ]}>
          {lines.map((l, i) => {
            const p = planOf(l.itemId);
            const sp = sectionPlanOf(l.itemId);
            const st = p ? linePlanStatus({ planQty: p.planQty, priorQty: p.priorQty, quantity: quantityOf(l.quantity), sectionPlanQty: sp?.sectionPlanQty, sectionPriorQty: sp?.sectionPriorQty }) : null;
            const err = touched && (errors[i] !== 'reasonRequired' || sendTried) ? errors[i] : undefined;
            const noPlan = Boolean(p) && hasNoPlan(p?.planSource);
            const planWaits = noPlan && Boolean(waitingFor);
            const q = quantityOf(l.quantity);
            const exceeds = (prior: number, plan: number) => Math.round((prior + q) * 1000) > Math.round(plan * 1000);
            const orderOver = Boolean(p) && exceeds(p!.priorQty, p!.planQty);
            const sectionOver = Boolean(sp) && sp!.sectionPlanQty !== null && exceeds(sp!.sectionPriorQty ?? 0, sp!.sectionPlanQty);
            const overPlan = Boolean(st?.overPlan) && !noPlan;
            const item = items?.find((x) => x.id === l.itemId);
            const unit = item ? unitName(item.unit_id) : '';
            const unitHint = !item || unit ? undefined
              : unitRetry.visible ? t('form.unitUnavailable', 'Unit unavailable. Retry above the items.')
              : unitRead.isPending ? t('form.unitsLoading', 'Loading units…') : t('form.unitMissing', 'Unit unavailable for this item.');
            const showFigures = Boolean(l.itemId && (p || workOrderId) && !planRetry.visible);
            const figures = Boolean(showFigures && !plans.isPending && p);
            const open = openPrior.has(l.key);
            const removeButton = lines.length > 1
              ? <Button type="button" variant="ghost" iconOnly className="size-11 sheet-card:order-2 sheet-card:-my-3.5 sheet-card:-mr-2 sheet-card:justify-self-end sheet-grid:size-8 sheet-grid:justify-self-center [@media(pointer:coarse)]:sheet-grid:size-11" aria-label={t('form.removeLine', 'Remove item')} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Icon name="trash" /></Button>
              : null;
            // The slots below keep a fixed position in every state (figures loading, loaded, no item), so the Quantity field is never remounted and keeps its focus and what was typed.
            return (
              <SheetLine key={l.key} data-testid="mrq-line">
                <span className="text-control text-muted-foreground sheet-card:order-1 sheet-card:col-span-2 sheet-grid:hidden">{t('form.lineNumber', 'Line {{n}}', { n: i + 1 })}</span>
                {!sheet.grid && removeButton}
                <div className="min-w-0 sheet-card:order-3 sheet-card:col-span-3">
                  <MaterialItemCombobox mayAddMaterial={may('create', 'stockItem')} label={t('form.item', 'Item')} required hideLabel compactSelected value={l.itemId || null} onChange={(v) => patch(l.key, { itemId: v })}
                    error={touched && extraErrors[i] === 'duplicateItem' ? t('form.duplicateItem', 'This item is already on another line. Put it on one line.') : undefined} />
                </div>
                <div className="contents" data-testid={figures ? 'mrq-plan' : undefined}>
                  {figures ? <PlanCell plan={p!.planQty} unit={unit} waiting={planWaits} /> : <PlanFigureGap />}
                  {figures ? <PriorCell prior={p!.priorQty} unit={unit} open={open} onToggle={() => togglePrior(l.key)} /> : <PlanFigureGap />}
                  <div className="min-w-0 sheet-card:order-6 sheet-card:col-span-3">
                    <NumberField label={t('form.quantity', 'Quantity{{unit}}', { unit: unit ? ` (${unit})` : '' })} required hideLabel={sheet.grid} suffix={unit || undefined} className="[@media(pointer:fine)]:sheet-grid:min-h-[calc(var(--control-height)-2px)]!" helper={unitHint && <span role="status">{unitHint}</span>}
                      value={l.quantity} onChange={(v) => patch(l.key, { quantity: v })}
                      error={touched && extraErrors[i] === 'quantityDecimals' ? t('form.quantityDecimals', 'Use at most three decimals.')
                        : touched && extraErrors[i] === 'wholeOnly' ? t('form.wholeOnly', 'This item is counted in whole units. Enter a whole number.')
                        : err === 'quantityRequired' ? t('form.quantityRequired', 'Enter a quantity above zero.') : undefined} />
                  </div>
                  {figures ? <TotalCell newTotal={st?.newTotal} unit={unit} overPlan={orderOver && !noPlan} noPlan={noPlan} waiting={planWaits} /> : <PlanFigureGap />}
                  {sheet.grid && (removeButton ?? <span aria-hidden />)}
                  {figures && open ? <PriorRequestsList workOrderId={workOrderId} itemId={l.itemId} excludeRequestId={requestId} prior={p!.priorQty} open unit={unit} /> : null}
                  {figures ? <PlanNotes workOrderId={workOrderId} unit={unit} noPlan={noPlan ? { project: projectRecord.data ?? null, waitingFor } : null}
                    source={p!.planSource ? t(`form.planSource.${p!.planSource}`, { standard: 'From usage standards', adjusted: 'Adjusted by the planner', allowance: 'From material allowance', none: 'No plan' }[p!.planSource]) : undefined}
                    section={!allocationRetry.visible && sp && sp.sectionPlanQty !== null ? { label: terms.section, plan: sp.sectionPlanQty, prior: sp.sectionPriorQty ?? 0, newTotal: Math.round(((sp.sectionPriorQty ?? 0) + q) * 1000) / 1000, over: sectionOver } : null} /> : null}
                </div>
                {(showFigures && plans.isPending) && <div className="min-w-0 sheet-card:order-7 sheet-card:col-span-3 sheet-grid:col-span-full"><ListState variant="loading" rows={1} /></div>}
                {showFigures && !plans.isPending && !p && <p className="text-control text-muted-foreground sheet-card:order-7 sheet-card:col-span-3 sheet-grid:col-span-full" data-testid="mrq-plan">{t('form.planUnknown', 'Plan figures unavailable')}</p>}
                {l.itemId && p && !plans.isPending && <div className="min-w-0 sheet-card:order-7 sheet-card:col-span-3 sheet-grid:col-span-full"><UsageWarning line={{ planQty: p.planQty, priorQty: p.priorQty, quantity: quantityOf(l.quantity) }} thresholds={usage.thresholds} /></div>}
                {/* A reason already typed stays visible (and editable) even before the plan figures load, so a returned request never looks like it lost it. */}
                {(overPlan || noPlan || l.reason.trim() !== '') && (
                  <div className="min-w-0 sheet-card:order-7 sheet-card:col-span-3 sheet-grid:col-span-full">
                    <TextArea label={noPlan ? t('form.noPlan.reason', 'Why do you need this without a plan?') : overPlan ? t('form.reason', 'Why do you need more than the plan?') : t('form.savedReason', 'Saved reason')} required={overPlan || noPlan} maxLength={500} rows={2}
                      value={l.reason} onChange={(v) => patch(l.key, { reason: v })}
                      error={err === 'reasonRequired' ? t('form.reasonRequired', 'Give a reason (up to 500 characters).') : err === 'reasonTooLong' ? t('form.reasonTooLong', 'Keep the reason under 500 characters.') : undefined} />
                  </div>
                )}
              </SheetLine>
            );
          })}
          </SheetLines>
          <div className="px-4 py-4">
            <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, newLine()])}><Icon name="plus" />{t('form.addLine', 'Add item')}</Button>
          </div>
          </CardPad>
        </Card>

        <div className="min-w-0 space-y-4 lg:col-span-2">
        <TextArea label={t('form.note', 'Note (optional)')} rows={2} value={note} onChange={setNote} />
        </div>
      </div>
    </CardPad></Card>
      <FormBar
          submitLabel={t('form.submit', 'Send for approval')}
          onCancel={() => guardLeave(() => navigate(cancelTarget))}
          disabled={busy || Boolean(barReason)}
          loading={busy}
          reason={barReason}
          extraActions={<Button type="button" variant="outline" disabled={busy} onClick={() => void save(false)}>{t('form.saveDraft', 'Save draft')}</Button>}
        />
      </form>
      <UnsavedChangesDialog open={blockedLeave !== null} onKeepEditing={() => setBlockedLeave(null)} onDiscard={() => { const leave = blockedLeave; setBlockedLeave(null); leave?.(); }} />
    </CreateShell>
  );
};
export default MaterialRequestNewPage;
