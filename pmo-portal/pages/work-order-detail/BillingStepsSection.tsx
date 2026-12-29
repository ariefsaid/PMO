import { isReadRefusal } from '@/src/lib/isReadRefusal';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { JobStartOnMount } from '@/src/lib/analytics/JobStartOnMount';
import { FormPanel } from '@/src/components/blocks/form';
import { DocumentChoice } from '@/src/components/documents/DocumentChoice';
import BillingStepTemplatesModal from '../project-detail/tabs/BillingStepTemplatesModal';
import React, { useContext, useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '@/src/auth/AuthContext';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { BUILT_IN_ROLES } from '@/src/auth/builtInRoles';
import { Button } from '@/src/components/blocks/ActionButton';
import { ReasonDialog } from '@/src/components/blocks/dialogs';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { DateField } from '@/src/components/blocks/fields';
import { Combobox, SelectField, TextField, personOption } from '@/src/components/blocks/fields';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { type SubmitError } from '@/src/components/blocks/form';
import { Drawer } from '@/src/components/templates/Drawer';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useDocuments, useWorkOrderDocuments } from '@/src/hooks/useDocuments';
import { useUsers } from '@/src/hooks/useUsers';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { useStepTemplateMutations, useStepTemplates, useWorkOrderStepMutations, useWorkOrderSteps } from '@/src/hooks/useBillingSteps';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useRefusalLine, useRefusalText } from '@/src/lib/refusals';
import { formatIsoDay } from '@/src/lib/format';
import { hasLeft, offerablePeople } from '@/src/lib/assignablePeople';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { mayActOnStep, mayChangeStepList, stepAgeDays, stepDaysOver, stepDueOn, stepInsertPlaces, stepStatus } from '@/src/lib/workOrderBillingSteps';
import type { WorkOrderStep } from '@/src/lib/db/workOrderBillingSteps';

/**
 * A work order's billing steps (billing-steps.spec.md FR-WBS-009): the whole chain from the first step to the invoice in one list, copied
 * from the organisation's default billing step template when the work order was issued. ADVISORY: nothing here gates invoicing; the
 * claim's own steps do. What the viewer may see is decided by the database (hidden steps are simply absent), so this component never
 * hides a step itself; it only shows or withholds the controls. No step, role or day count is named here: they are the organisation's data.
 * The list itself can change after issue (wo-checklist-edit.spec.md): while the work order is Issued, a person who runs billing steps adds
 * a step to this work order's own list; Finance or an Admin saves the list as it stands as a new template for the next work orders.
 */
export interface BillingStepsSectionProps {
  workOrderId: string;
  projectId: string;
  /** Steps change only while the work order is Issued. */
  status: string;
  today?: string;
}

const LIGHT_KEYS = new Set(BUILT_IN_ROLES.filter((r) => r.tier === 'field').map((r) => r.key));
/** An added step's owner is a job role; a field account owns no step (the database refuses it), so it is not offered. */
const FULL_ROLE_KEYS = BUILT_IN_ROLES.filter((r) => r.tier !== 'field').map((r) => r.key);

const StepRow: React.FC<{ step: WorkOrderStep; steps: WorkOrderStep[]; projectId: string; today: string; issued: boolean; titleOfNamed: (id: string) => string | undefined; onError: (m: string | null) => void }> = ({
  step, steps, projectId, today, issued, titleOfNamed, onError,
}) => {
  const { t } = useTranslation('billingSteps');
  const auth = useContext(AuthContext);
  const { realRole, effectiveRole } = useEffectiveRole();
  const may = usePermission();
  const viewOnly = realRole !== effectiveRole;
  const roleName = useBuiltInRoleName();
  const line = useRefusalLine();
  const { complete, skip, assign, attach, markEvidence } = useWorkOrderStepMutations();
  const [doneOn, setDoneOn] = useState(today);
  const [skipping, setSkipping] = useState(false);
  const [skipError, setSkipError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const status = stepStatus(step);
  const actor = { userId: auth?.currentUser?.id ?? null, builtInRoleKey: auth?.currentUser?.built_in_role ?? null, role: realRole };
  const canAct = !viewOnly && issued && status === 'current' && mayActOnStep(actor, step);
  const canAttach = !viewOnly && issued && status !== 'done' && status !== 'skipped' && mayActOnStep(actor, step);
  const users = useUsers({ enabled: canAct });
  // The row names the attached documents from the parent's read by id; the whole register is read when the drawer opens.
  const [open, setOpen] = useState(false);
  const documents = useDocuments(projectId, open);
  const eligible = (documents.data ?? []).filter((d) => (d.status === 'Issued' || d.status === 'Approved') && Boolean(d.file_path));
  const titleOf = (id: string) => (documents.data ?? []).find((d) => d.id === id)?.title ?? titleOfNamed(id) ?? t('document', 'Document');
  // #3404: a person who has left is not offered for a step, but a step already named to one keeps that person, marked inactive.
  const people = offerablePeople(users.data ?? [], step.assigneeId)
    .filter((u) => u.status === 'disabled' || !(u.built_in_role && LIGHT_KEYS.has(u.built_in_role)));
  // Name first; a person who has left is marked inactive. Never an id: an unnamed profile reads as a plain fallback.
  const personChoices = people.map((u) => personOption({ id: u.id, name: u.full_name, context: [hasLeft(u) ? t('personInactive', 'Inactive') : null] }, t('personUnnamed', 'Unnamed person')));
  const due = stepDueOn(step);
  const age = stepAgeDays(step, today);
  const over = stepDaysOver(step, today);
  const missingRequired = step.documents.some((d) => d.required && !d.documentId);
  const [stepError, setStepError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { onError(null); setStepError(null); try { await fn(); } catch (err) { setStepError(line(err)); } };
  const index = steps.findIndex((s) => s.id === step.id);

  const canEvidence = !viewOnly && may('manage', 'orgAccounting');
  const hasControls = canAct || canAttach || canEvidence;
  const docLink = (documentId: string) => <Link to={`/projects/${encodeURIComponent(projectId)}/documents?open=${encodeURIComponent(documentId)}`} className="font-medium text-primary-text hover:underline">{titleOf(documentId)}</Link>;

  // The row is for scanning: which step, whose, how late, which documents. Everything that changes it opens on the right.
  return <li aria-label={step.name} className="py-3" data-testid="wo-billing-step">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="font-medium">
        <span className="tabular-nums text-muted-foreground">{index + 1}.</span>{' '}{step.name}
        {step.optional && <span className="ml-2 text-control font-normal text-muted-foreground">{t('optional', 'optional')}</span>}
      </span>
      <span className="flex items-center gap-2 text-control">
        {over !== null && <StatusPill variant="overdue" wrap={false}>{t('over', '{{count}} days past target', { count: over })}</StatusPill>}
        <StatusPill variant={status === 'done' ? 'won' : status === 'current' ? 'progress' : 'neutral'} wrap={false}>
          {status === 'done' ? t('done', 'Done {{date}}', { date: formatIsoDay(step.doneOn ?? '') })
            : status === 'skipped' ? t('skipped', 'Skipped {{date}}', { date: formatIsoDay(step.skippedOn ?? '') })
            : status === 'current' ? t('current', 'Current') : t('waiting', 'Not yet open')}
        </StatusPill>
        {hasControls && <Button variant="outline" size="sm" aria-label={t('updateNamed', 'Update {{item}}', { item: step.name })}
          aria-haspopup="dialog" onClick={() => setOpen(true)}>{t('update', 'Update')}</Button>}
      </span>
    </div>
    {status === 'skipped' && step.skippedReason && <p className="mt-1 text-control text-muted-foreground">{t('skipReason', 'Reason: {{reason}}', { reason: step.skippedReason })}</p>}
    <p className="mt-1 text-control text-muted-foreground">
      {step.ownerRoleKey ? roleName(step.ownerRoleKey) : t('noRole', 'No role set')}
      {' · '}
      {step.assigneeName ?? t('noPerson', 'No one named')}
      {step.targetDays !== null && ` · ${t('target', 'Target {{count}} days', { count: step.targetDays })}`}
      {due && status === 'current' && ` · ${t('due', 'Due {{date}}', { date: formatIsoDay(due) })}`}
      {age !== null && status === 'current' && ` · ${t('age', '{{count}} days on this step', { count: age })}`}
    </p>
    {step.documents.length > 0 && <ul className="mt-2 space-y-1 text-control" aria-label={t('documents', 'Documents for {{step}}', { step: step.name })}>
      {step.documents.map((d) => <li key={d.id} className="flex flex-wrap items-center justify-between gap-2">
        <span>{d.name}<span className="ml-2 text-muted-foreground">{d.required ? t('required', 'required') : t('optional', 'optional')}</span></span>
        {d.documentId ? docLink(d.documentId) : <span className="text-muted-foreground">{t('notAttached', 'No document attached')}</span>}
      </li>)}
    </ul>}
    {open && <Drawer open title={step.name} subtitle={step.ownerRoleKey ? roleName(step.ownerRoleKey) : undefined} onClose={() => setOpen(false)}>
      <JobStartOnMount id="CF-PM-5" />
      <div className="flex flex-col gap-5">
        {isReadRefusal(documents.error) ? <ListState variant="refused" quiet section={t('documents', 'Documents for {{step}}', { step: step.name })} /> : documents.isError && <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void documents.refetch()} />}
        {canAct && isReadRefusal(users.error) ? <ListState variant="refused" quiet section={t('person', 'Person on this step')} /> : canAct && users.isError && <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void users.refetch()} />}
        <p className="text-control text-muted-foreground">{status === 'done' ? t('done', 'Done {{date}}', { date: formatIsoDay(step.doneOn ?? '') }) : status === 'current' ? t('current', 'Current') : status === 'skipped' ? t('skipped', 'Skipped {{date}}', { date: formatIsoDay(step.skippedOn ?? '') }) : t('waiting', 'Not yet open')}</p>
        {canEvidence && <Checkbox checked={step.claimEvidenceEnabled === true} disabled={markEvidence.isPending}
          label={t('claimEvidence', 'Documents here count as claim evidence')}
          onChange={(enabled) => void run(() => markEvidence.mutateAsync({ stepId: step.id, enabled }))}>
          {t('claimEvidence', 'Documents here count as claim evidence')}
        </Checkbox>}
        {step.documents.length === 0 && <p className="text-control text-muted-foreground">{t('notAttached', 'No document attached')}</p>}
        {step.documents.length > 0 && <ul className="flex flex-col gap-3 text-control" aria-label={t('documents', 'Documents for {{step}}', { step: step.name })}>
          {step.documents.map((d) => <li key={d.id} className="flex flex-col gap-1">
            <span className="font-medium">{d.name}<span className="ml-2 font-normal text-muted-foreground">{d.required ? t('required', 'required') : t('optional', 'optional')}</span></span>
            {d.documentId ? docLink(d.documentId)
              : canAttach
                ? <span className="flex items-center gap-2">
                    <DocumentChoice compact hideLabel label={t('pickFor', 'Document for {{item}}', { item: d.name })} placeholder={t('pick', 'Choose a document')}
                      value={picked[d.id] ?? ''} onChange={(v) => setPicked((p) => ({ ...p, [d.id]: v }))}
                      documents={eligible} className="min-w-0 flex-1" />
                    <Button variant="outline" size="sm" disabled={!picked[d.id] || attach.isPending} aria-label={t('attachTo', 'Attach to {{item}}', { item: d.name })}
                      onClick={() => void run(() => attach.mutateAsync({ stepId: step.id, slotId: d.id, documentId: picked[d.id] }))}>{t('attach', 'Attach')}</Button>
                  </span>
                : <span className="text-muted-foreground">{t('notAttached', 'No document attached')}</span>}
          </li>)}
        </ul>}
        {canAttach && <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-end">
          <DocumentChoice label={t('extraDocument', 'Additional document')} placeholder={t('pick', 'Choose a document')}
            value={picked.extra ?? ''} onChange={(v) => setPicked((p) => ({ ...p, extra: v }))}
            documents={eligible} className="min-w-0 flex-1" />
          <Button variant="outline" size="sm" disabled={!picked.extra || attach.isPending}
            onClick={() => void run(() => attach.mutateAsync({ stepId: step.id, slotId: null, documentId: picked.extra }))}>
            {t('attachExtra', 'Attach additional document')}
          </Button>
        </div>}
        {canAct && <div className="flex flex-col gap-3 border-t border-border pt-4">
          <Combobox searchSurface="person-picker" module="workOrders" label={t('person', 'Person on this step')} placeholder={t('personNone', 'No one named')} noun="person" clearable onClear={() => void run(() => assign.mutateAsync({ stepId: step.id, personId: null }))}
            value={step.assigneeId ?? null} selectedOption={personChoices.find((o) => o.value === step.assigneeId) ?? null}
            onChange={(v) => void run(() => assign.mutateAsync({ stepId: step.id, personId: v || null }))}
            loadOptions={() => Promise.resolve(personChoices)} />
          <DateField label={t('doneOn', 'Done on')} value={doneOn} max={today} onChange={setDoneOn} error={doneOn > today ? t('doneOnFuture', 'The done date cannot be after today.') : undefined} />
          {missingRequired && <p className="text-control text-muted-foreground">{t('needDocs', 'Attach every required document before marking this step done.')}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" disabled={complete.isPending || missingRequired} aria-label={t('markDoneNamed', 'Mark {{item}} done', { item: step.name })}
              onClick={() => { if (doneOn > today) { focusFirstInvalid(); return; } void run(async () => { await complete.mutateAsync({ stepId: step.id, doneOn }); setOpen(false); }); }}>{t('markDone', 'Mark done')}</Button>
            {step.optional && <Button variant="outline" size="sm" disabled={skip.isPending} aria-label={t('skipNamed', 'Skip {{item}}', { item: step.name })}
              onClick={() => { setSkipError(null); setSkipping(true); }}>{t('skip', 'Skip')}</Button>}
          </div>
        </div>}
        {stepError && <p role="alert" className="text-control text-destructive">{stepError}</p>}
      </div>
    </Drawer>}
    {skipping && <ReasonDialog open kind="return" maxLength={500} loading={skip.isPending} error={skipError}
      title={t('skipTitle', 'Skip {{item}}', { item: step.name })} label={t('skipLabel', 'Reason for skipping')}
      helper={t('skipHelp', 'Kept beside the step and in its history.')} confirmLabel={t('skipConfirm', 'Skip step')}
      onConfirm={(reason) => { setSkipError(null); skip.mutateAsync({ stepId: step.id, reason }).then(() => { setSkipping(false); setOpen(false); }, (err) => setSkipError(line(err))); }}
      onCancel={() => setSkipping(false)} />}
  </li>;
};

/** Add one step to this work order's own list (FR-WCE-001): a name, an optional owner role, and a place after the current step or later. */
const AddStepForm: React.FC<{ id: string; workOrderId: string; steps: WorkOrderStep[]; onClose: () => void; onError: (m: string | null) => void }> = ({
  id, workOrderId, steps, onClose, onError,
}) => {
  const { t } = useTranslation('billingSteps');
  const roleName = useBuiltInRoleName();
  const line = useRefusalLine();
  const { add } = useWorkOrderStepMutations();
  const places = stepInsertPlaces(steps);
  const [name, setName] = useState('');
  const [ownerKey, setOwnerKey] = useState('');
  const [afterPosition, setAfterPosition] = useState<number | null>(places[0]?.afterPosition ?? null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed === '') return;
    onError(null);
    try {
      await add.mutateAsync({ workOrderId, afterPosition, step: { name: trimmed, ownerRoleKey: ownerKey || null } });
      onClose();
    } catch (err) { onError(line(err)); }
  };
  const roleOptions = [{ value: '', label: t('noOwner', 'Nobody in particular') }, ...FULL_ROLE_KEYS.map((k) => ({ value: k, label: roleName(k) }))];
  return <FormPanel as="form" id={id} aria-label={t('addStepLabel', 'Add a billing step')} className="mt-3"
    onSubmit={(e) => void submit(e)}>
    <div className="flex flex-wrap items-end gap-3">
      <TextField label={t('stepName', 'Step name')} value={name} onChange={setName} maxLength={120} />
      <SelectField compact label={t('ownerRole', 'Owner role')} value={ownerKey} onChange={setOwnerKey} options={roleOptions} />
      {places.length > 1 && <SelectField compact label={t('position', 'Position')} value={afterPosition === null ? 'end' : String(afterPosition)}
        onChange={(v) => setAfterPosition(v === 'end' ? null : Number(v))}
        options={places.map((p) => ({ value: p.afterPosition === null ? 'end' : String(p.afterPosition), label: p.after === null ? t('atEnd', 'At the end') : t('afterStep', 'After {{step}}', { step: p.after }) }))} />}
      <Button type="submit" variant="outline" size="sm" disabled={name.trim() === '' || add.isPending}>{t('add', 'Add')}</Button>
      <Button variant="ghost" size="sm" onClick={onClose}>{t('cancel', 'Cancel')}</Button>
    </div>
  </FormPanel>;
};

/** Save this work order's list as a new template (FR-WCE-002): names in order with their owner roles, targets and checklist slots. */
const SaveTemplateModal: React.FC<{ workOrderId: string; steps: WorkOrderStep[]; onClose: () => void; onSaved: (name: string) => void }> = ({ workOrderId, steps, onClose, onSaved }) => {
  const { t } = useTranslation('billingSteps');
  const { saveWorkOrder } = useStepTemplateMutations();
  const refusalText = useRefusalText();
  const [name, setName] = useState('');
  const [dirty, setDirty] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed === '') return;
    try {
      await saveWorkOrder.mutateAsync({ workOrderId, name: trimmed });
      onSaved(trimmed);
    } catch (err) {
      // A name an active template already uses is the templates table's unique index: say that, not "another record".
      const taken = (err as { code?: string } | null)?.code === '23505';
      const r = refusalText(err);
      setSubmitError(taken ? { headline: t('templateNameTaken', 'A template with this name already exists. Choose another name.') }
        : r.known ? { headline: r.headline, detail: r.detail || undefined } : classifyMutationError(err));
    }
  };
  return <EntityFormModal open width="sm" title={t('saveTemplateTitle', 'Save as template')} submitLabel={t('saveTemplate', 'Save template')}
    onSubmit={(e) => void submit(e)} onClose={onClose} loading={saveWorkOrder.isPending} dirty={dirty} submitError={submitError} submitDisabled={name.trim() === ''}>
    <TextField label={t('templateName', 'Template name')} value={name} onChange={(v) => { setName(v); setDirty(true); }} maxLength={120} />
    <p className="text-control text-muted-foreground">{t('templateSteps', '{{count}} steps, in this order, with their owner roles.', { count: steps.length })}</p>
  </EntityFormModal>;
};

/** Copy one of the organisation's templates onto this work order, which has no steps yet (#3514). An order with steps is refused by the database. */
const ApplyTemplateModal: React.FC<{ workOrderId: string; onClose: () => void }> = ({ workOrderId, onClose }) => {
  const { t } = useTranslation('billingSteps');
  const templates = useStepTemplates();
  const { applyTemplate } = useWorkOrderStepMutations();
  const refusalText = useRefusalText();
  const [templateId, setTemplateId] = useState('');
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (templateId === '') return;
    try {
      await applyTemplate.mutateAsync({ workOrderId, templateId });
      onClose();
    } catch (err) {
      const r = refusalText(err);
      setSubmitError(r.known ? { headline: r.headline, detail: r.detail || undefined } : classifyMutationError(err));
    }
  };
  return <EntityFormModal open width="sm" title={t('applyTemplateTitle', 'Apply a billing template')} submitLabel={t('applyTemplateSubmit', 'Apply template')}
    onSubmit={(e) => void submit(e)} onClose={onClose} loading={applyTemplate.isPending} dirty={templateId !== ''} submitError={submitError} submitDisabled={templateId === ''}>
    {templates.isError ? <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void templates.refetch()} />
      : templates.isPending ? <ListState variant="loading" rows={1} />
      : (templates.data ?? []).length === 0 ? <p className="text-control text-muted-foreground">{t('applyTemplateNone', 'No templates yet.')}</p>
      : <>
        <SelectField label={t('applyTemplatePick', 'Template')} value={templateId} onChange={setTemplateId} placeholder={t('applyTemplateChoose', 'Choose a template')}
          options={(templates.data ?? []).map((tpl) => ({ value: tpl.id, label: tpl.name }))} />
        <p className="text-control text-muted-foreground">{t('applyTemplateHelp', 'Its steps are copied to this work order. The first step starts today.')}</p>
      </>}
  </EntityFormModal>;
};

const BillingStepsBody: React.FC<BillingStepsSectionProps> = ({ workOrderId, projectId, status, today: todayProp }) => {
  const orgDay = useOrgToday();
  const today = todayProp ?? orgDay;
  const { t } = useTranslation('billingSteps');
  const auth = useContext(AuthContext);
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;
  const may = usePermission();
  const checklistEdit = useOrgSwitch('workOrderChecklist');
  const formId = useId();
  const query = useWorkOrderSteps(workOrderId);
  const attachedIds = (query.data ?? []).flatMap((s) => s.documents.flatMap((d) => (d.documentId ? [d.documentId] : [])));
  const named = useWorkOrderDocuments(projectId, workOrderId, attachedIds, attachedIds.length > 0 && status !== 'Draft');
  const stepsHold = useHeldFailure(query.isError && !isReadRefusal(query.error), query.isPending, { identity: workOrderId, fetching: query.isFetching });
  const [refusal, setRefusal] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const title = t('title', 'Billing steps');
  const issued = status === 'Issued';
  // Affordances only (the database is the authority): a person who runs billing steps may add a step; saving a template is Finance or an Admin.
  const checklistEnabled = checklistEdit.data === true;
  const canAdd = !viewOnly && issued && checklistEnabled && mayChangeStepList({ userId: auth?.currentUser?.id ?? null, builtInRoleKey: auth?.currentUser?.built_in_role ?? null, role: realRole });
  // The list drawer's "billing steps open" link lands here (#3846). The steps arrive after the page, so the scroll waits for them.
  const anchor = useRef<HTMLDivElement>(null);
  const { hash } = useLocation();
  const ready = Boolean(query.data) && status !== 'Draft';
  useEffect(() => {
    if (ready && hash === '#billing-steps') anchor.current?.scrollIntoView?.({ block: 'start' });
  }, [ready, hash]);
  if (status === 'Draft') return null;
  if (isReadRefusal(query.error)) return <RecordSection title={title}><ListState variant="refused" quiet section={title} /></RecordSection>;
  if (stepsHold.failed) {
    return <RecordSection title={title}><ListState variant="error" section={title} holdClass="min-h-14" retrying={stepsHold.retrying} onRetry={() => void query.refetch()} /></RecordSection>;
  }
  if (!query.data) return null;
  const steps = query.data;
  const left = steps.filter((s) => stepStatus(s) !== 'done' && stepStatus(s) !== 'skipped').length;
  const canSave = !viewOnly && checklistEnabled && steps.length > 0 && may('edit', 'billingStage');
  // The right of the template administration (Finance or an Admin); the database checks it again and refuses an order that has steps.
  const canApply = !viewOnly && issued && may('edit', 'billingStage');
  const actions = canAdd || canSave
    ? <span className="flex flex-wrap gap-2">
        {canAdd && <Button variant="outline" size="sm" aria-expanded={adding} aria-controls={adding ? formId : undefined}
          onClick={() => { setRefusal(null); setSaved(null); setAdding((v) => !v); }}>{t('addStep', 'Add step')}</Button>}
        {canSave && <Button variant="outline" size="sm" onClick={() => { setRefusal(null); setSaved(null); setSaving(true); }}>{t('saveAsTemplate', 'Save as template')}</Button>}
      </span>
    : undefined;
  return <div ref={anchor} id="billing-steps"><RecordSection title={title} actions={actions}>
    {steps.length === 0
      ? <p className="text-control text-muted-foreground" data-testid="wo-billing-steps-empty">
          {t('emptyShort', 'No billing steps to show.')} {!viewOnly && may('edit', 'billingStage') && <button type="button" onClick={() => setTemplatesOpen(true)} className="text-primary-text hover:underline">{t('openTemplates', 'Open billing templates')}</button>}
          {canApply && <>{' · '}<button type="button" onClick={() => setApplying(true)} className="text-primary-text hover:underline">{t('applyTemplate', 'Apply a template')}</button></>}
        </p>
      : <>
        <p className="text-control text-muted-foreground" data-testid="wo-billing-steps-summary">
          {left > 0 ? t('left', '{{count}} steps not finished. This list does not block invoicing.', { count: left })
            : t('allDone', 'Every billing step is finished.')}
        </p>
        <ol aria-label={title} className="mt-3 divide-y divide-border" data-testid="wo-billing-steps">
          {steps.map((s) => <StepRow key={s.id} step={s} steps={steps} projectId={projectId} today={today} issued={issued} titleOfNamed={(id) => (named.data ?? []).find((d) => d.id === id)?.title} onError={setRefusal} />)}
        </ol>
      </>}
    {adding && canAdd && <AddStepForm id={formId} workOrderId={workOrderId} steps={steps} onClose={() => setAdding(false)} onError={setRefusal} />}
    {refusal && <p role="alert" className="mt-2 text-control text-destructive">{refusal}</p>}
    {templatesOpen && <BillingStepTemplatesModal onClose={() => setTemplatesOpen(false)} />}
    {applying && canApply && <ApplyTemplateModal workOrderId={workOrderId} onClose={() => setApplying(false)} />}
    {saving && canSave && <SaveTemplateModal workOrderId={workOrderId} steps={steps} onClose={() => setSaving(false)} onSaved={(n) => { setSaved(n); setSaving(false); }} />}
    {saved && <p role="status" className="mt-2 text-control text-muted-foreground" data-testid="wo-billing-step-template-saved">
      {t('templateSaved', 'Saved as template "{{name}}".', { name: saved })}</p>}
  </RecordSection></div>;
};

/** Renders nothing outside the auth and query providers (the page's read-only tests mount it bare) and nothing for a Draft. */
export const BillingStepsSection: React.FC<BillingStepsSectionProps> = (props) => {
  const auth = useContext(AuthContext);
  if (!auth) return null;
  return <BillingStepsBody {...props} />;
};

export default BillingStepsSection;
