import React, { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { Combobox, TextArea, TextField } from '@/src/components/blocks/fields';
import { ProjectSearchField, type ProjectChoice } from '@/src/components/projects/ProjectSearchField';
import { ListState } from '@/src/components/blocks/ListState';
import { FormSection } from '@/src/components/blocks/form';
import { useAuth } from '@/src/auth/useAuth';
import { useOverContract, useQuantityChangeMutations, useWorkOrderAllocatedLines, useWorkOrderRequestBudget } from '@/src/hooks/useQuantityChanges';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { quantityText, readQuantity } from '@/src/lib/stockFormat';
import { limitReached, overLinesOnWorkOrder, validateRequestedQuantity, type RequestedQuantityError } from '@/src/lib/quantityChangeRules';
import { useRequestedQuantityErrorText } from './requestedQuantityError';

interface LineDraft { quantity: string; reason: string }

/**
 * Start a quantity change request (FR-QCR-004): pick the work order, then ask for a new total on each contract line that is
 * over its contract quantity AND allocated to it. The create carries one client request id for the dialog's life, so a retried
 * tap returns the same request and counts once (FR-QCR-008). The server re-checks everything shown here, including the limit.
 */
export const RaiseQuantityChangeDialog: React.FC<{
  onClose: () => void;
  onCreated: (id: string) => void;
  presetProjectId?: string;
  presetWorkOrderId?: string;
}> = ({ onClose, onCreated, presetProjectId, presetWorkOrderId }) => {
  const { t } = useTranslation('quantityChanges');
  const orgId = useAuth().currentUser?.org_id;
  const [pickedProject, setPickedProject] = useState<ProjectChoice | null>(null);
  const { raise } = useQuantityChangeMutations();
  const errorWords = useRequestedQuantityErrorText();
  const requestId = useRef(crypto.randomUUID());
  const [projectId, setProjectId] = useState(presetProjectId ?? '');
  const [workOrderId, setWorkOrderId] = useState(presetWorkOrderId ?? '');
  const [lines, setLines] = useState<Record<string, LineDraft>>({});
  const [note, setNote] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const workOrders = useQuery({
    queryKey: ['quantity-changes', orgId, 'raise', 'work-orders', projectId],
    queryFn: () => repositories.workOrder.list(projectId),
    enabled: Boolean(orgId && projectId),
  });
  const allocated = useWorkOrderAllocatedLines(workOrderId || undefined);
  const over = useOverContract(projectId || undefined, true);
  const budget = useWorkOrderRequestBudget(workOrderId || undefined);

  const workOrderOptions = useMemo(() => (workOrders.data ?? [])
    .filter((w) => w.status !== 'Cancelled' && w.status !== 'Closed')
    .map((w) => ({ value: w.id, label: [w.wo_number, w.title].filter(Boolean).join(' · '), wrapLabel: true })), [workOrders.data]);
  const allocatedIds = useMemo(() => new Set((allocated.data ?? []).map((a) => a.boq_item_id)), [allocated.data]);
  const onOrder = useMemo(() => overLinesOnWorkOrder(over.data ?? [], allocatedIds), [over.data, allocatedIds]);
  const eligible = onOrder.raisable;

  const chosen = eligible.filter((r) => (lines[r.boq_item_id]?.quantity ?? '').trim() !== '');
  const figureOf = (r: (typeof eligible)[number]) => (r.over_progress ? r.progress_quantity : (r.forecast_quantity ?? 0));
  const errorFor = (r: (typeof eligible)[number]): RequestedQuantityError | 'required' | null => {
    const d = lines[r.boq_item_id];
    if (!d || d.quantity.trim() === '') return null;
    const bad = validateRequestedQuantity(readQuantity(d.quantity), r.contract_quantity, figureOf(r));
    if (bad) return bad;
    return d.reason.trim() === '' ? 'required' : null;
  };
  const invalid = chosen.some((r) => errorFor(r) !== null);
  const atLimit = budget.data ? limitReached(budget.data.request_count, budget.data.request_limit) : false;

  const setLine = (id: string, patch: Partial<LineDraft>) =>
    setLines((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { quantity: '', reason: '' }), ...patch } }));
  const errorText = (e: RequestedQuantityError | 'required' | null, r: (typeof eligible)[number]) => {
    if (!e || !showErrors) return undefined;
    return errorWords(e, { contract: quantityText(r.contract_quantity), figure: quantityText(figureOf(r)) });
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setShowErrors(true);
    setError(null);
    if (chosen.length === 0 || invalid || atLimit) return;
    try {
      const id = await raise.mutateAsync({
        workOrderId, clientRequestId: requestId.current, note: note.trim() || null,
        lines: chosen.map((r) => ({ boqItemId: r.boq_item_id, requestedQuantity: readQuantity(lines[r.boq_item_id].quantity), reason: lines[r.boq_item_id].reason.trim() })),
      });
      onCreated(id);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(detail ? joinSentences(headline, detail) : headline);
    }
  };

  return (
    <EntityFormModal
      open
      title={t('raise.title', 'New quantity change request')}
      submitLabel={t('raise.submit', 'Create draft')}
      onSubmit={(e) => void submit(e)}
      onClose={onClose}
      submitDisabled={!workOrderId || chosen.length === 0 || atLimit}
      loading={raise.isPending}
      submitError={error ? { headline: error } : null}
    >
      {!presetProjectId && (
        <ProjectSearchField label={t('raise.project', 'Project')} required value={projectId} selected={pickedProject}
          onChange={(v, picked) => { setPickedProject(picked); setProjectId(v); setWorkOrderId(''); setLines({}); }}
          noneLabel={t('raise.pickProject', 'Choose a project')} />
      )}
      {!presetWorkOrderId && (
        <Combobox searchSurface="work-order-picker" module="workOrders" label={t('raise.workOrder', 'Work order')} required noun="work order" value={workOrderId || null} disabled={!projectId}
          selectedOption={workOrderOptions.find((o) => o.value === workOrderId) ?? null}
          onChange={(v) => { setWorkOrderId(v); setLines({}); }} loadOptions={() => Promise.resolve(workOrderOptions)}
          placeholder={t('raise.pickWorkOrder', 'Choose a work order')} />
      )}
      {workOrderId && budget.data && (
        <p className="text-foreground" data-testid="qcr-limit-note">
          {budget.data.request_limit === null
            ? t('raise.limitNone', { defaultValue: '{{count}} requests on this work order', count: budget.data.request_count })
            : t('raise.limit', { defaultValue: '{{count}} of {{limit}} requests used on this work order', count: budget.data.request_count, limit: budget.data.request_limit })}
          {atLimit ? ` · ${t('raise.limitReached', 'This work order has reached its request limit')}` : ''}
        </p>
      )}
      {workOrderId && !allocated.isPending && !over.isPending && !allocated.isError && !over.isError && eligible.length === 0 && (
        <p className="text-muted-foreground">{onOrder.over.length > 0
          ? t('raise.allRequested', 'Every contract line over its quantity on this work order already has an open request')
          : t('raise.noLines', 'No allocated contract line on this work order is over its contract quantity')}</p>
      )}
      {workOrderId && allocated.isError && <ListState variant="error" title={t("common:ui.errorBoundary.title", "Something went wrong")} onRetry={() => void allocated.refetch()} />}
      {workOrderId && over.isError && <ListState variant="error" title={t("common:ui.errorBoundary.title", "Something went wrong")} onRetry={() => void over.refetch()} />}
      {(!allocated.isError && !over.isError ? eligible : []).map((r) => {
        const e = errorFor(r);
        return (
          <FormSection key={r.boq_item_id} framed legend={`${r.item_code} · ${r.description}`} className="space-y-2" data-testid="qcr-raise-line">
            <p className="text-muted-foreground">
              {t('raise.lineHelp', {
                defaultValue: '{{kind}} {{figure}} against a contract quantity of {{contract}} {{unit}}',
                kind: t(`over.kind.${r.over_progress ? 'progress' : 'forecast'}`), figure: quantityText(figureOf(r)), contract: quantityText(r.contract_quantity), unit: r.unit,
              })}
            </p>
            <TextField label={t('raise.requested', { defaultValue: 'Requested total quantity ({{unit}})', unit: r.unit })} inputMode="decimal"
              value={lines[r.boq_item_id]?.quantity ?? ''} onChange={(v) => setLine(r.boq_item_id, { quantity: v })}
              error={e && e !== 'required' ? errorText(e, r) : undefined} />
            {(lines[r.boq_item_id]?.quantity ?? '').trim() !== '' && (
              <TextArea label={t('raise.reason', 'Reason')} value={lines[r.boq_item_id]?.reason ?? ''} maxLength={500}
                onChange={(v) => setLine(r.boq_item_id, { reason: v })} error={e === 'required' ? errorText(e, r) : undefined} />
            )}
          </FormSection>
        );
      })}
      {chosen.length > 0 && <TextArea label={t('raise.note', 'Note for the approver')} value={note} maxLength={1000} onChange={setNote} />}
    </EntityFormModal>
  );
};
