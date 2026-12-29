import { DecisionSurface } from '@/src/components/blocks/DecisionNotice';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { BreakdownQuantity, ExpandableBreakdown } from '@/src/components/blocks/ExpandableBreakdown';
import { usePriorRequests } from '@/src/hooks/useMaterialRequests';
import { formatDay } from '@/src/lib/format';
import { FormGrid, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { Combobox, TextArea, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useStockItems } from '@/src/hooks/useStock';
import { useConsumablePlan, useConsumablePlanMutations, usePlanInputs } from '@/src/hooks/useUsageStandards';
import { consumablePlanRefusal, type ConsumablePlanLine } from '@/src/lib/repositories/usageStandards';
import { computeConsumablePlan, diffPlan, remainingQuantity } from '@/src/lib/consumablePlan';
import { isReadRefusal } from '@/src/lib/isReadRefusal';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatQuantity, isPositiveDecimal, unitCostFieldText, readQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { MATERIAL_SECTION } from './materialSections';
import { planAwaitsApproval, usePlanApprover } from './planApproval';

interface Props {
  workOrderId: string;
  workOrderStatus: string;
  /** The work order's PROJECT row: `can()` reads `project_manager_id` from it (a work order has no such column). */
  project: { project_manager_id: string | null } | null | undefined;
}

type SourceKey = 'standard' | 'adjusted' | 'allowance' | 'none';
const qty = (v: string) => formatQuantity(v, getNumberLocale());
const nonNegative = (v: string) => /^\d+(\.\d{1,3})?$/.test(v);

const RequestDetails: React.FC<{ workOrderId: string; itemId: string; unit: string }> = ({ workOrderId, itemId, unit }) => {
  const { t } = useTranslation('usageStandards');
  const [all, setAll] = useState(false);
  const query = usePriorRequests(workOrderId, itemId, null, true);
  if (query.isPending) return <span role="status">{t('plan.activityLoading', 'Loading requests…')}</span>;
  if (query.isError || !query.data) return <span role="status">{t('plan.activityUnavailable', 'Request details are unavailable.')}</span>;
  return <div><p className="text-muted-foreground">{t('plan.activityCoverage', 'Visible requests are partial; the requested total also includes stock movements, and some requests may already be fulfilled.')}</p>
    {query.data.length === 0 ? <p>{t('plan.activityEmpty', 'No visible requests.')}</p> : <ul>{(all ? query.data : query.data.slice(0, 4)).map((line, index) => <li key={`${line.requestId}:${index}`}>{t('plan.activityNeededBy', 'Needed by {{date}}', { date: formatDay(line.neededBy) })} · {line.number} · {t(`plan.activityStatus.${line.status}`, line.status)} · {qty(String(line.quantity))} {unit}</li>)}</ul>}
    {query.data.length > 4 && !all && <button type="button" className="min-h-11 text-primary-text underline" onClick={() => setAll(true)}>{t('plan.activityShowAll', 'Show all requests')}</button>}
  </div>;
};

/** Consumable plan (#2577, FR-CUS-005..010, 014): what the work order is expected to use, from the usage standards; adjustable with a reason. Requests are checked against it. */
export const ConsumablePlanSection: React.FC<Props> = ({ workOrderId, workOrderStatus, project }) => {
  const { t } = useTranslation('usageStandards');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const currentUserId = useAuth().currentUser?.id ?? null;
  const { toast } = useToast();
  const plan = useConsumablePlan(workOrderId);
  const m = useConsumablePlanMutations(workOrderId);
  const approverOf = usePlanApprover();
  const open = workOrderStatus === 'Draft' || workOrderStatus === 'Issued';
  const ctx = { record: { ...(project ?? {}), viewOnly: realRole !== effectiveRole } };
  const canGenerate = open && Boolean(project) && may('generate', 'consumablePlan', ctx);
  const canAdjust = open && Boolean(project) && may('adjust', 'consumablePlan', ctx);
  const [previewing, setPreviewing] = useState(false);
  const [editing, setEditing] = useState<{ line: ConsumablePlanLine | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputs = usePlanInputs(workOrderId, previewing);
  const stockItems = useStockItems(true, { enabled: previewing });

  const title = t('plan.title', 'Consumables');
  const sourceLabel = (s: SourceKey) => t(`plan.source.${s}`, { standard: 'From standards', adjusted: 'Adjusted', allowance: 'From material allowance', none: 'No plan' }[s]);
  const refusal = (err: unknown): string => {
    const key = consumablePlanRefusal(err);
    if (key) return t(`plan.errors.${key}`, { CUS_NOT_FOUND: 'This work order is not available.', CUS_FORBIDDEN: 'You cannot plan consumables for this work order.', CUS_WORK_ORDER: 'The work order is closed or cancelled.', CUS_REASON: 'Give a reason (up to 500 characters).', CUS_ITEM: 'Choose an active item.', CUS_INVALID: 'Enter zero or more.', CUS_SOD: 'The person who made the plan cannot approve it.', CUS_APPROVER: 'You are not an approver for this plan.', CUS_PLAN_MISSING: 'Generate or edit the plan before asking for approval.', CUS_PLAN_STALE: 'Regenerate the plan before asking for approval.' }[key]);
    return classifyMutationError(err, undefined, { operation: 'update', suppressCapture: true }).headline;
  };

  const preview = useMemo(() => {
    if (!plan.data || !inputs.data) return null;
    const next = computeConsumablePlan(inputs.data.lines, inputs.data.standards);
    return diffPlan(plan.data.lines.map((l) => ({ itemId: l.itemId, generatedQty: l.generatedQty, adjustedQty: l.adjustedQty })), next.items);
  }, [plan.data, inputs.data]);

  if (plan.isPending) return <RecordSection title={title} headingId={MATERIAL_SECTION.consumables}><ListState variant="loading" rows={1} className="py-0" /></RecordSection>;
  if (isReadRefusal(plan.error)) return <RecordSection title={title} headingId={MATERIAL_SECTION.consumables}><ListState variant="refused" quiet section={title} /></RecordSection>;
  if (plan.isError || !plan.data) {
    return <RecordSection title={title} headingId={MATERIAL_SECTION.consumables}><ListState variant="error" title={t('plan.error', 'The consumable plan could not be loaded.')} onRetry={() => void plan.refetch()} /></RecordSection>;
  }
  const p = plan.data;
  const hasPlan = p.lines.length > 0 || p.generatedAt !== null;
  const approvalCtx = { currentUserId, record: { ...(project ?? {}), viewOnly: realRole !== effectiveRole,
    author_id: p.approval.authorId, author_is_pcm: p.approval.authorIsPcm } };
  const canApprove = open && hasPlan && !p.outOfDate && !p.approval.approved && may('approve', 'consumablePlan', approvalCtx);
  const approvalMessage = p.approval.approved
    ? t('plan.approval.approvedMessage', 'Approved for material requests.')
    : p.approval.authorId === null
      ? t('plan.approval.unknownAuthor', 'This older plan needs to be edited or regenerated before it can be approved.')
      : p.approval.approvedBy
        ? t('plan.approval.stale', 'The inputs changed since approval. Regenerate and request approval again.')
        : t('plan.approval.waiting', 'Waiting for {{approver}}.', { approver: approverOf(p.approval.authorIsPcm) });
  const noStandardToggle = (count: number) => t('plan.noStandardToggle', { count, defaultValue_one: '{{count}} contract line without a usage standard', defaultValue_other: '{{count}} contract lines without a usage standard' });
  const itemName = (id: string) => [...p.lines, ...p.unplanned].find((x) => x.itemId === id);

  /** What the first plan holds and who approves it. The plain message stands when the new plan could not be read back. */
  const generatedToast = () => {
    const made = m.latestPlan();
    if (!made) { toast(t('plan.generated', 'Plan generated'), undefined, 'success'); return; }
    const approver = approverOf(made.approval.authorIsPcm);
    const gaps = made.noStandard.length;
    const next = planAwaitsApproval(made)
      ? gaps > 0
        ? t('plan.generatedGaps', { count: gaps, approver, defaultValue_one: '{{count}} contract line has no standard yet. The plan waits for {{approver}}.', defaultValue_other: '{{count}} contract lines have no standard yet. The plan waits for {{approver}}.' })
        : t('plan.approval.waiting', 'Waiting for {{approver}}.', { approver })
      : gaps > 0 ? noStandardToggle(gaps) : undefined;
    toast(t('plan.generatedCounts', { count: made.lines.filter((l) => isPositiveDecimal(l.plannedQty)).length, defaultValue_one: 'Plan made: {{count}} item has a quantity', defaultValue_other: 'Plan made: {{count}} items have a quantity' }), next, 'success');
  };
  const confirmGenerate = async () => {
    try {
      await m.generate.mutateAsync();
      if (hasPlan) toast(t('plan.regenerated', 'Plan regenerated'), undefined, 'success'); else generatedToast();
      setPreviewing(false); setError(null);
    } catch (err) { setError(refusal(err)); }
  };
  const revert = async (l: ConsumablePlanLine) => {
    try { await m.adjust.mutateAsync({ itemId: l.itemId, adjustedQty: null, reason: null }); toast(t('plan.reverted', 'Back to the generated quantity'), undefined, 'success'); }
    catch (err) { toast(refusal(err), undefined, 'warning'); }
  };
  const approve = async () => {
    setError(null);
    try {
      await m.approve.mutateAsync();
      toast(t('plan.approval.approvedToast', 'Plan approved for material requests'), undefined, 'success');
    } catch (err) { setError(refusal(err)); }
  };

  const row = (id: string, label: React.ReactNode, planned: string, requested: string, unit: string, source: SourceKey, extra?: React.ReactNode, actions?: React.ReactNode) => {
    const remaining = remainingQuantity(planned, requested);
    return (
      <li key={id} className="py-2" data-testid={`consumable-row-${id}`}>
        <div className="grid grid-cols-1 items-baseline gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <span className="min-w-0 font-medium">{label}</span>
          <span className="grid grid-cols-3 items-baseline gap-x-4 gap-y-2 tabular-nums text-control lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.5fr)] [&>span]:min-w-0 [&>span]:break-words [&>span]:lg:text-right">
            {source === 'none'
              ? <span className="text-muted-foreground">{t('plan.noPlan', 'No plan')}</span>
              : <span><span className="block text-muted-foreground lg:sr-only">{t('plan.col.planned', 'Plan')}{' '}</span><span className="whitespace-nowrap">{qty(planned)} {unit}</span></span>}
            <span><span className="block text-muted-foreground lg:sr-only">{t('plan.col.requested', 'Requested')}{' '}</span><span className="whitespace-nowrap">{qty(requested)}</span></span>
            <span className={remaining.startsWith('-') ? 'font-medium text-warning-foreground' : ''} data-testid={`consumable-remaining-${id}`}><span className="block text-muted-foreground lg:sr-only">{t('plan.col.remaining', 'Remaining')}{' '}</span><span className="whitespace-nowrap">{qty(remaining)}</span></span>
            <span className="col-span-3 min-w-0 lg:col-span-1 lg:justify-self-end"><StatusPill variant={source === 'adjusted' ? 'warn' : 'neutral'}>{sourceLabel(source)}</StatusPill></span>
          </span>
        </div>
        {extra}
        {actions && <div className="mt-1 flex flex-wrap gap-2">{actions}</div>}
      </li>
    );
  };

  return (
    <RecordSection
      title={title}
      headingId={MATERIAL_SECTION.consumables}
      data-testid="consumable-plan"
      actions={<span className="flex flex-wrap gap-2">
        {canAdjust && <Button variant="outline" size="sm" onClick={() => setEditing({ line: null })}>{t('plan.addItem', 'Add item')}</Button>}
        {canGenerate && <Button variant={hasPlan || p.unplanned.length > 0 ? 'outline' : 'primary'} size="sm" onClick={() => { setError(null); if (hasPlan) setPreviewing(true); else void confirmGenerate(); }} loading={m.generate.isPending && !previewing}>
          {hasPlan ? t('plan.regenerate', 'Regenerate') : t('plan.generate', 'Generate plan')}</Button>}
        {canApprove && <Button variant="primary" size="sm" onClick={() => void approve()} loading={m.approve.isPending}>{t('plan.approval.approve', 'Approve plan')}</Button>}
      </span>}
    >
      {error && !previewing && <p role="alert" className="mb-2 text-control text-destructive-text">{error}</p>}
      {hasPlan && <div role="status" className="mb-3 flex flex-wrap items-center gap-2 text-control" data-testid="consumable-approval">
        <StatusPill variant={p.approval.approved ? 'won' : 'warn'}>{p.approval.approved
          ? t('plan.approval.approved', 'Approved') : t('plan.approval.required', 'Approval required')}</StatusPill>
        <span className="text-muted-foreground">{approvalMessage}</span>
      </div>}
      {p.outOfDate && (
        <DecisionSurface as="p" tone="caution" role="status" className="mb-3" data-testid="consumable-out-of-date">
          {t('plan.outOfDate', 'The work or the usage standards changed since this plan was made. Material requests use the allowance until the plan is regenerated and approved.')}
          {canGenerate ? ` ${t('plan.outOfDateAction', 'Regenerate to bring it up to date, then request approval.')}` : ''}
        </DecisionSurface>
      )}
      {!hasPlan && p.unplanned.length === 0 && (
        <p className="text-control text-muted-foreground">{open ? t('plan.empty', 'No consumable plan yet. Generate one from the usage standards.') : t('plan.emptyClosed', 'No consumable plan was made for this work order.')}</p>
      )}
      {(p.lines.length > 0 || p.unplanned.length > 0) && <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3 border-b border-border pb-2 text-control text-muted-foreground lg:grid"><span>{t('plan.col.item', 'Item')}</span><span className="grid grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.5fr)] gap-x-4 text-right">{(['planned', 'requested', 'remaining', 'source'] as const).map((key) => <span key={key}>{t(`plan.col.${key}`, { planned: 'Plan', requested: 'Requested', remaining: 'Remaining', source: 'Source' }[key])}</span>)}</span></div>}
      <ul className="divide-y divide-border">
        {p.lines.map((l) => row(l.itemId, <>{l.itemCode} <span className="font-normal text-muted-foreground">{l.itemName}</span></>, l.plannedQty, l.priorQty, l.unitCode, l.source,
          <>
            {l.source === 'adjusted' && <p className="mt-1 text-control text-muted-foreground">{t('plan.adjustedNote', 'Generated {{gen}}; adjusted: {{reason}}', { gen: qty(l.generatedQty), reason: l.adjustReason ?? '' })}</p>}
            {l.basis.length > 0 && (
              <details className="mt-1 text-control text-muted-foreground">
                <summary className="cursor-pointer">{t('plan.basis', 'How this was worked out')}</summary>
                <ul className="mt-1 space-y-0.5">
                  {l.basis.map((b) => <li key={b.boqItemId} className="tabular-nums">{t('plan.basisLine', '{{code}}: {{work}} {{unit}} x {{per}} per unit, +{{margin}}% = {{result}}', { code: b.code, work: qty(b.workQty), unit: b.unit, per: qty(b.qtyPerUnit), margin: Number(b.marginPct), result: Number(b.result).toFixed(3) })}</li>)}
                </ul>
              </details>
            )}
          </>,
          canAdjust ? <>
            <Button variant="outline" size="sm" onClick={() => setEditing({ line: l })}>{t('plan.adjust', 'Adjust')}</Button>
            {l.source === 'adjusted' && <Button variant="outline" size="sm" onClick={() => void revert(l)}>{t('plan.revert', 'Use generated quantity')}</Button>}
          </> : undefined))}
        {p.unplanned.map((u) => row(`u-${u.itemId}`, <>{u.itemCode} <span className="font-normal text-muted-foreground">{u.itemName}</span></>, u.plannedQty, u.priorQty, u.unitCode, u.source))}
      </ul>
      {(p.lines.length > 0 || p.unplanned.length > 0) && <ExpandableBreakdown
        title={t('plan.activity', 'Consumable request activity')} itemLabel={t('plan.col.item', 'Item')}
        categoryQuantity={<BreakdownQuantity rows={[...p.lines, ...p.unplanned].map((line) => ({ unit: line.unitCode, value: line.priorQty }))} />}
        quantityLabel={t('plan.col.requested', 'Requested')} showAllLabel={t('plan.activityShowAll', 'Show all requests')}
        testId="consumable-breakdown" items={[...p.lines, ...p.unplanned].map((line) => ({
          key: line.itemId, label: `${line.itemName} · ${line.itemCode} (${line.unitCode})`, quantity: `${qty(line.priorQty)} ${line.unitCode}`,
          detail: may('view', 'materialRequest', ctx) ? <RequestDetails workOrderId={workOrderId} itemId={line.itemId} unit={line.unitCode} /> : t('plan.activityUnavailable', 'Request details are unavailable.'),
        }))} />}
      {p.noStandard.length > 0 && (
        <details className="mt-4 border-t border-border pt-2 text-control" data-testid="consumable-no-standard">
          <summary className="min-h-11 cursor-pointer py-2.5">
            <span className="font-medium text-primary-text">{noStandardToggle(p.noStandard.length)}</span>
            <span className="text-muted-foreground sm:float-right">{' '}{t('plan.noStandardHelp', 'A gap in the standards, not a need of zero.')}</span>
          </summary>
          <ul className="mt-1 tabular-nums">
            {p.noStandard.map((n) => <li key={n.boqItemId}>{t('plan.noStandardLine', '{{code}}: {{description}} ({{qty}} {{unit}})', { code: n.itemCode, description: n.description, qty: qty(n.quantity), unit: n.unit })}</li>)}
          </ul>
        </details>
      )}
      <ConfirmDialog
        open={previewing}
        tone="default"
        title={t('plan.previewTitle', 'Regenerate the consumable plan?')}
        description={<div className="space-y-2">
          <p>{t('plan.previewBody', 'Adjustments and their reasons are kept. Requests already sent keep the figure they were judged against.')}</p>
          {inputs.isPending && <p>{t('plan.previewLoading', 'Working out the new plan…')}</p>}
          {inputs.isError && <p role="alert">{t('plan.previewError', "Couldn't work out the new plan. Try again.")}</p>}
          {preview && (preview.length === 0
            ? <p>{t('plan.previewNoChange', 'No quantity changes.')}</p>
            : <ul className="space-y-0.5 tabular-nums" data-testid="consumable-preview">
              {preview.map((d) => {
                const it = itemName(d.itemId);
                const name = it ? `${it.itemCode}` : (stockItems.data?.find((x) => x.id === d.itemId)?.code ?? d.itemId.slice(0, 8));
                return <li key={d.itemId}>{d.change === 'removed'
                  ? t('plan.previewRemoved', '{{item}}: {{old}} removed', { item: name, old: qty(d.oldQty ?? '0') })
                  : d.change === 'added'
                    ? t('plan.previewAdded', '{{item}}: new, {{new}}', { item: name, new: qty(d.newQty ?? '0') })
                    : t('plan.previewChanged', '{{item}}: {{old}} to {{new}}', { item: name, old: qty(d.oldQty ?? '0'), new: qty(d.newQty ?? '0') })}</li>;
              })}
            </ul>)}
          {error && <p role="alert" className="text-destructive-text">{error}</p>}
        </div>}
        confirmLabel={t('plan.regenerate', 'Regenerate')}
        loading={m.generate.isPending}
        confirmDisabled={!inputs.isSuccess}
        onConfirm={() => void confirmGenerate()}
        onCancel={() => { setPreviewing(false); setError(null); }}
      />
      {editing && (
        <AdjustForm line={editing.line} existing={new Set(p.lines.map((l) => l.itemId))} onClose={() => setEditing(null)}
          onSave={async (a) => { await m.adjust.mutateAsync(a); toast(t('plan.adjustSaved', 'Plan updated'), undefined, 'success'); setEditing(null); }} refusal={refusal} />
      )}
    </RecordSection>
  );
};

const AdjustForm: React.FC<{
  line: ConsumablePlanLine | null;
  existing: Set<string>;
  onClose: () => void;
  onSave: (a: { itemId: string; adjustedQty: string; reason: string }) => Promise<void>;
  refusal: (err: unknown) => string;
}> = ({ line, existing, onClose, onSave, refusal }) => {
  const { t } = useTranslation('usageStandards');
  const items = useStockItems(false);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  type V = { itemId: string; qty: string; reason: string };
  const form = useEntityForm<V>({
    initialValues: { itemId: line?.itemId ?? '', qty: line ? unitCostFieldText(line.plannedQty.trim().replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')) : '', reason: line?.adjustReason ?? '' },
    validate: (v) => {
      const e: Partial<Record<keyof V, string>> = {};
      if (!v.itemId) e.itemId = t('plan.form.itemRequired', 'Choose the item.');
      if (!nonNegative(readQuantity(v.qty)) || !(isPositiveDecimal(readQuantity(v.qty)) || Number(readQuantity(v.qty)) === 0)) e.qty = t('plan.form.qtyInvalid', 'Enter zero or more, up to 3 decimals.');
      if (!v.reason.trim()) e.reason = t('plan.form.reasonRequired', 'Give a reason (up to 500 characters).');
      else if (v.reason.trim().length > 500) e.reason = t('plan.form.reasonTooLong', 'Keep the reason under 500 characters.');
      return e;
    },
    idPrefix: 'consumable-adjust', requiredFields: ['itemId', 'qty', 'reason'], module: 'stock',
  });
  const f = { item: form.fieldProps('itemId'), qty: form.fieldProps('qty'), reason: form.fieldProps('reason') };
  const choices = (items.data ?? []).filter((i) => !existing.has(i.id) || i.id === line?.itemId);
  const itemChoices = choices.map((i) => ({ value: i.id, label: `${i.name} · ${i.code}`, wrapLabel: true }));
  const summary = (['itemId', 'qty', 'reason'] as const).filter((k) => form.errors[k]).map((k) => ({ fieldId: form.fieldProps(k).id, message: form.errors[k] as string }));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void form.handleSubmit(async (v) => {
      try { await onSave({ itemId: v.itemId, adjustedQty: readQuantity(v.qty), reason: v.reason.trim() }); }
      catch (err) { setSaveError({ headline: t('plan.form.failed', 'Could not save the plan'), detail: refusal(err) }); }
    });
  };
  return (
    <EntityFormModal open title={line ? t('plan.form.adjustTitle', 'Adjust {{item}}', { item: line.itemCode }) : t('plan.form.addTitle', 'Add an item to the plan')}
      submitLabel={t('plan.form.submit', 'Save')} onSubmit={submit} onClose={onClose} loading={form.isSubmitting} dirty={form.isDirty}
      submitDisabled={!form.isComplete} errorSummary={summary.length ? summary : undefined} submitError={saveError}>
      <FormGrid>
        <Combobox searchSurface="stock-item-picker" module="workOrders" id={f.item.id} label={t('plan.form.item', 'Item')} noun="item" required value={f.item.value || null} selectedOption={itemChoices.find((o) => o.value === f.item.value) ?? null} onChange={f.item.onChange} error={f.item.error}
          disabled={Boolean(line)} placeholder={t('plan.form.itemPlaceholder', 'Choose an item')} loadOptions={() => Promise.resolve(itemChoices)} />
        <TextField id={f.qty.id} label={line ? t('plan.form.qtyAdjust', 'Planned quantity (generated: {{gen}})', { gen: qty(line.generatedQty) }) : t('plan.form.qty', 'Planned quantity')} required inputMode="decimal"
          value={f.qty.value} onChange={f.qty.onChange} onBlur={f.qty.onBlur} error={f.qty.error} />
        <TextArea id={f.reason.id} label={t('plan.form.reason', 'Why is this different from the standards?')} required maxLength={500} rows={2}
          value={f.reason.value} onChange={f.reason.onChange} onBlur={f.reason.onBlur} error={f.reason.error} fullWidth />
      </FormGrid>
    </EntityFormModal>
  );
};
