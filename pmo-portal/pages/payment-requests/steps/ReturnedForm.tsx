import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Undo2Icon } from 'lucide-react';
import { Button } from '@/src/components/blocks/ActionButton';
import { ConfirmDialog, UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { Combobox, DateField, NumberField, SelectField, TextArea, TextField } from '@/src/components/blocks/fields';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { FormBar } from '@/src/components/blocks/form/FormBar';
import { StepMark } from '@/src/components/blocks/LifecycleStepper';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Card } from '@/src/components/shadcn/card';
import { useProjectOptions, useVendorOptions } from '@/src/hooks/useFkOptions';
import { supportedCurrencies } from '@/src/hooks/useGoverningCurrency';
import { usePaymentRequestContext, usePaymentRequestMutations } from '@/src/hooks/useProcurementRecords';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { formatDay, formatInstantTime, formatMoneyInputValue, parseMoneyInputAtScale } from '@/src/lib/format';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { Constants } from '@/src/lib/supabase/database.types';
import { DOC_KINDS, TEXT_LIMITS, type PaymentRequestDetail, type PaymentRequestFields, type PaymentRequestHandling } from '@/src/lib/paymentRequests/contract';
import { parseRefusal, useRefusalLine } from '@/src/lib/refusals';
import { RequiredDocumentRows } from '../RequiredDocumentRows';
import { exactMoney, requestMoney, stepsAfterResend, type ResendStep } from './stepModel';
import { ChoiceGroup, Fact, Figures, StepNotice } from './stepParts';
import { useStepWords } from './stepWords';

export interface ReturnedFormProps {
  detail: PaymentRequestDetail;
}

/** What the requester corrects on a returned request. Host: `PaymentRequestPage`. */
export const ReturnedForm: React.FC<ReturnedFormProps> = ({ detail }) =>
  detail.request.status === 'returned' && detail.may.edit ? <Form key={`${detail.request.id}-${detail.request.round}`} detail={detail} /> : null;

interface Draft {
  description: string; number: string; noNumber: boolean; kind: string; date: string; amount: string; treatment: string; tax: string;
  channel: string; wanted: string; handling: PaymentRequestHandling; reason: string; supplierId: string | null;
  newSupplier: string; project: string; docKind: string; category: string; currency: string;
}
/** A request without a project is overhead. */
const OVERHEAD = 'overhead';
const draftOf = (request: PaymentRequestDetail['request']): Draft => ({
  description: request.description ?? '', number: request.invoice_number ?? '', noNumber: request.no_number_kind !== null, kind: request.no_number_kind ?? '', date: request.invoice_date ?? '',
  amount: request.amount === null ? '' : formatMoneyInputValue(request.amount), treatment: request.tax_treatment ?? '', tax: request.tax_amount === null ? '' : formatMoneyInputValue(request.tax_amount),
  channel: request.payment_channel_id ?? '', wanted: request.wanted_payment_date ?? '', handling: request.handling, reason: request.handling_reason ?? '', supplierId: request.supplier_id,
  newSupplier: request.new_supplier_name ?? '', project: request.project_id ?? OVERHEAD, docKind: request.doc_kind ?? '', category: request.budget_category ?? '', currency: request.currency ?? '',
});
const moneyOf = (text: string): number | null => (text.trim() === '' ? null : parseMoneyInputAtScale(text, 2));

/** The fields that differ from the saved request, as `payment_request_save_draft` takes them. */
function changedFields(request: PaymentRequestDetail['request'], draft: Draft): Partial<PaymentRequestFields> {
  const next: PaymentRequestFields = {
    description: draft.description.trim(), invoice_number: draft.noNumber ? null : draft.number.trim(), no_number_kind: draft.noNumber ? draft.kind.trim() : null,
    invoice_date: draft.date || null, amount: moneyOf(draft.amount), tax_treatment: (draft.treatment || null) as PaymentRequestFields['tax_treatment'], tax_amount: moneyOf(draft.tax) ?? 0,
    payment_channel_id: draft.channel || null, wanted_payment_date: draft.wanted || null, handling: draft.handling, handling_reason: draft.handling === 'normal' ? null : draft.reason.trim(),
    supplier_id: draft.supplierId, new_supplier_name: draft.supplierId ? null : draft.newSupplier.trim() || null,
    project_id: draft.project === OVERHEAD ? null : draft.project, doc_kind: (draft.docKind || null) as PaymentRequestFields['doc_kind'], budget_category: (draft.category || null) as PaymentRequestFields['budget_category'], currency: draft.currency || null,
  };
  return Object.fromEntries(Object.entries(next).filter(([key, value]) => (value ?? '') !== (request[key as keyof PaymentRequestFields] ?? '')));
}

/** Where a refusal of the server belongs. */
const FIELD_OF: Record<string, string> = { PR_DUPLICATE_INVOICE: 'number', PR_ABOVE_APPROVED: 'amount', PR_REASON_REQUIRED: 'reason', PR_FAST_OFF: 'handling', PR_FAST_ERP: 'handling', PR_NEEDS_SUPPLIER: 'supplier' };

const Form: React.FC<ReturnedFormProps> = ({ detail }) => {
  const { t } = useTranslation(['paymentRequestsSteps', 'paymentRequests', 'procurement']);
  const { t: common } = useTranslation(['common', 'finance']);
  const { request } = detail;
  const words = useStepWords();
  const line = useRefusalLine();
  const { saveDraft, send, cancel } = usePaymentRequestMutations();
  const context = usePaymentRequestContext({ procurementId: request.procurement_id, projectId: request.project_id, docKind: request.doc_kind, amount: request.amount });
  const ownPurchase = request.purchase_made_by_request || request.procurement_id === null;
  const [supplierOpen, setSupplierOpen] = useState(false);
  const suppliers = useVendorOptions({ enabled: ownPurchase && supplierOpen });
  const [projectOpen, setProjectOpen] = useState(false);
  const projects = useProjectOptions({ enabled: ownPurchase && projectOpen });
  const overhead = { value: OVERHEAD, label: t('returned.overhead', 'Overhead') };
  const [draft, setDraft] = useState(() => draftOf(request));
  const [saving, setSaving] = useState<'save' | 'send' | null>(null);
  const [refused, setRefused] = useState<{ text: string; field: string | null } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<{ leave: () => void; stay: () => void } | null>(null);
  const root = useRef<HTMLFormElement>(null);
  const set = (patch: Partial<Draft>) => { setRefused(null); setDraft((held) => ({ ...held, ...patch })); };
  const id = (field: string) => `returned-${field}`;
  const changes = useMemo(() => changedFields(request, draft), [request, draft]);
  const dirty = Object.keys(changes).length > 0;
  useUnsavedChangesGuard({ dirty: dirty && saving === null, guardHistory: true, onBlocked: (leave, stay) => setLeaving({ leave, stay }) });
  useEffect(() => { if (refused?.field) root.current?.querySelector<HTMLElement>(`#${id(refused.field)}`)?.focus(); }, [refused]);

  const back = detail.steps.filter((row) => row.status === 'returned').sort((a, b) => (b.decided_at ?? '').localeCompare(a.decided_at ?? ''))[0];
  const sentAt = detail.events.filter((event) => event.kind === 'sent' || event.kind === 'sent_again').map((event) => event.at).sort().at(-1) ?? request.sent_at ?? '';
  const replaced = detail.documents.filter((document) => document.file_ids.some((fileId) => (detail.files.find((file) => file.id === fileId)?.uploaded_at ?? '') > sentAt));
  const after = stepsAfterResend(detail, { fields: changes, replacedDocuments: replaced });

  const amount = moneyOf(draft.amount);
  const tax = draft.tax.trim() === '' ? 0 : moneyOf(draft.tax);
  const noFile = detail.documents.find((document) => document.file_ids.length === 0);
  const missing = draft.description.trim() === '' ? t('returned.needDescription', 'Fill in the description')
    : draft.noNumber && draft.kind.trim() === '' ? t('returned.needKind', 'Fill in the kind of document')
      : !draft.noNumber && draft.number.trim() === '' ? t('returned.needNumber', 'Fill in the invoice number')
        : draft.date === '' ? t('returned.needDate', 'Fill in the invoice date')
          : amount === null || amount <= 0 ? t('returned.needAmount', 'Fill in the amount')
            : draft.treatment === '' ? t('returned.needTreatment', 'Choose the tax treatment')
              : tax === null || tax < 0 ? t('returned.needTax', 'Correct the tax amount')
                : draft.handling !== 'normal' && draft.reason.trim() === '' ? t('returned.needReason', 'Give the reason')
                  : noFile ? t('returned.needFile', 'Attach {{document}}', { document: noFile.name }) : undefined;

  const run = async (kind: 'save' | 'send') => {
    setSaving(kind);
    setRefused(null);
    try {
      if (dirty) await saveDraft.mutateAsync({ requestId: request.id, fields: changes });
      if (kind === 'send') await send.mutateAsync(request.id);
    } catch (error) {
      setRefused({ text: line(error), field: FIELD_OF[parseRefusal(error)?.code ?? ''] ?? null });
    } finally {
      setSaving(null);
    }
  };
  const confirmCancel = async () => {
    setCancelError(null);
    try {
      await cancel.mutateAsync({ id: request.id });
      setCancelling(false);
    } catch (error) {
      setCancelError(line(error));
    }
  };
  const errorAt = (field: string) => (refused?.field === field ? refused.text : undefined);
  const badMoney = (text: string, value: number | null) => (text.trim() !== '' && value === null ? t('returned.badAmount', 'Enter an amount with at most 2 decimal places.') : undefined);
  const facts = requestMoney({ amount, tax_treatment: (draft.treatment || null) as PaymentRequestDetail['request']['tax_treatment'], tax_amount: tax ?? 0 });
  const channels = context.data?.channels ?? null;
  const fastOffered = context.data?.fast_track_enabled || request.handling === 'fast_track';
  const reasonOf = (step: ResendStep): string => {
    switch (step.reason.kind) {
      case 'document': return t('returned.documentChanged', '{{document}} changed', { document: step.reason.name });
      case 'facts': return t('returned.factsChanged', 'You changed what it checks');
      case 'unfinished': return after.filter((other) => other.repeats && (other.step === 'documents' || other.step === 'tax')).length > 1 && step.step === 'tax'
        ? t('returned.unfinishedTogether', 'Not finished, runs at the same time') : t('returned.unfinished', 'Not finished');
      case 'kept': return step.step === 'project' ? t('returned.repeatsOnAmount', 'Repeated if you change the amount') : t('returned.repeatsOnFacts', 'Repeated if you change a file or an amount');
    }
  };

  return (
    <form ref={root} className="grid w-full gap-6" noValidate onSubmit={(event) => { event.preventDefault(); if (!missing && saving === null) void run('send'); }}>
      {back && (
        <StepNotice tone="warning" icon={<Undo2Icon aria-hidden />} title={t('returned.title', '{{name}} returned this request to you', { name: back.decided_by_name ?? words.noName })} end={back.decided_at ? `${formatDay(back.decided_at)} ${formatInstantTime(back.decided_at)}` : undefined}>
          {back.comment && t('returned.quote', '“{{comment}}”', { comment: back.comment })}
        </StepNotice>)}
      <RecordSection flush title={t('paymentRequests:documents.title', 'Required documents')} badge={<span className="text-sm text-muted-foreground">{t('paymentRequests:documents.count', '{{done}} of {{total}}', { done: detail.documents.length - detail.documents.filter((document) => document.file_ids.length === 0).length, total: detail.documents.length })}</span>}>
        <RequiredDocumentRows documents={detail.documents} files={detail.files} requestId={request.id} canEdit sentAt={sentAt} />
      </RecordSection>
      <RecordSection title={t('returned.after', 'After you send again')}>
        <ul className="grid gap-3 text-control">
          {after.map((step) => (
            <li key={step.step} className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-2.5">
              <StepMark state={step.repeats ? 'waiting' : 'done'} />
              <span className="min-w-0"><span className="block font-medium text-foreground">{step.repeats ? words.step[step.step] : t('returned.stays', '{{step}} stays valid', { step: words.step[step.step] })}</span>
                <span className="block text-muted-foreground">{reasonOf(step)}</span></span>
            </li>))}
        </ul>
      </RecordSection>
      <Card className="p-4">
        <dl className="flex flex-wrap gap-x-10 gap-y-3">
          <Fact label={t('link.purchase', 'Purchase')}>{request.procurement_id ? <Link to={`/procurement/${request.procurement_id}`} className="text-primary-text hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center">{request.procurement_title ?? request.procurement_code}</Link> : '—'}</Fact>
          {!ownPurchase && <><Fact label={t('link.supplier', 'Supplier')}>{request.supplier_name ?? request.new_supplier_name ?? '—'}</Fact>
          <Fact label={t('returned.project', 'Project')}>{request.project_name ?? t('returned.overhead', 'Overhead')}</Fact>
          <Fact label={t('returned.category', 'Budget category')}>{request.budget_category ? budgetCategoryLabel(request.budget_category, common) : '—'}</Fact>
          <Fact label={t('returned.docKind', 'Kind')}>{request.doc_kind ? t(`paymentRequests:docKind.${request.doc_kind}`) : '—'}</Fact></>}
        </dl>
        {ownPurchase && (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Combobox id={id('supplier')} label={t('link.supplier', 'Supplier')} required value={draft.supplierId} onOpenChange={(open) => { if (open) setSupplierOpen(true); }}
              selectedOption={draft.supplierId && draft.supplierId === request.supplier_id ? { value: draft.supplierId, label: request.supplier_name ?? '' } : undefined}
              placeholder={request.new_supplier_name ?? undefined} loadOptions={async () => suppliers.data ?? []} statusOverride={suppliers.isError ? 'error' : supplierOpen && !suppliers.data ? 'loading' : undefined}
              onRetry={() => void suppliers.refetch()} onChange={(supplierId) => set({ supplierId })} error={errorAt('supplier')}
              helper={draft.supplierId === null && request.new_supplier_name ? t('returned.newSupplier', '{{name}} is not registered yet. Choose its record after Finance registers it.', { name: request.new_supplier_name }) : undefined} />
            <Combobox id={id('project')} label={t('returned.project', 'Project')} required value={draft.project} onOpenChange={(open) => { if (open) setProjectOpen(true); }}
              selectedOption={draft.project === OVERHEAD ? overhead : draft.project === request.project_id ? { value: draft.project, label: request.project_name ?? '' } : undefined}
              loadOptions={async () => [overhead, ...(projects.data ?? [])]} statusOverride={projects.isError ? 'error' : projectOpen && !projects.data ? 'loading' : undefined}
              onRetry={() => void projects.refetch()} onChange={(project) => set({ project })} />
            {request.new_supplier_name && !draft.supplierId && <TextField id={id('new-supplier')} label={t('paymentRequests:form.newSupplierName', 'Name of the new supplier')} required maxLength={TEXT_LIMITS.newSupplierName} value={draft.newSupplier} onChange={(newSupplier) => set({ newSupplier })} />}
            <SelectField id={id('doc-kind')} label={t('returned.docKind', 'Kind')} required value={draft.docKind} onChange={(docKind) => set({ docKind })} options={DOC_KINDS.map((kind) => ({ value: kind, label: t(`paymentRequests:docKind.${kind}`) }))} />
            <SelectField id={id('category')} label={t('returned.category', 'Budget category')} required value={draft.category} onChange={(category) => set({ category })} options={Constants.public.Enums.budget_category.map((category) => ({ value: category, label: budgetCategoryLabel(category, common) }))} />
            <SelectField id={id('currency')} label={t('paymentRequests:form.currency', 'Currency')} required value={draft.currency} onChange={(currency) => set({ currency })} options={supportedCurrencies().map((currency) => ({ value: currency, label: currency }))} />
          </div>)}
      </Card>
      <RecordSection title={t('returned.invoice', 'Invoice')}>
        <div className="grid gap-4">
          <TextField id={id('description')} label={t('returned.description', 'Description')} required maxLength={TEXT_LIMITS.description} value={draft.description} onChange={(description) => set({ description })} />
          <div className="grid gap-4 sm:grid-cols-2">
            {draft.noNumber
              ? <TextField id={id('kind')} label={t('returned.kindOfDocument', 'Kind of document')} required value={draft.kind} onChange={(kind) => set({ kind })} />
              : <TextField id={id('number')} code label={t('returned.number', 'Invoice number')} required value={draft.number} onChange={(number) => set({ number })} error={errorAt('number')} />}
            <DateField id={id('date')} label={t('returned.date', 'Invoice date')} required value={draft.date} onChange={(date) => set({ date })} />
          </div>
          <Checkbox label={t('returned.noNumber', 'The document has no number')} checked={draft.noNumber} onChange={(noNumber) => set({ noNumber })}>{t('returned.noNumber', 'The document has no number')}</Checkbox>
          <div className="grid gap-4 sm:grid-cols-3">
            <NumberField id={id('amount')} label={t('returned.amount', 'Amount')} required localeAware prefix={draft.currency || undefined} value={draft.amount} onChange={(next) => set({ amount: next })} error={errorAt('amount') ?? badMoney(draft.amount, amount)} />
            <SelectField id={id('treatment')} label={t('returned.treatment', 'Tax treatment')} required value={draft.treatment} onChange={(treatment) => set({ treatment })}
              options={[...(draft.treatment === '' ? [{ value: '', label: t('returned.choose', 'Choose') }] : []), { value: 'exclusive', label: t('returned.exclusive', 'Before VAT') }, { value: 'inclusive', label: t('returned.inclusive', 'Includes VAT') }]} />
            <NumberField id={id('tax')} label={t('returned.tax', 'Tax amount')} required localeAware prefix={draft.currency || undefined} value={draft.tax} onChange={(next) => set({ tax: next })} error={badMoney(draft.tax, tax)} />
          </div>
          <Figures rows={[{ key: 'total', label: t('amounts.total', 'Invoice total'), value: amount === null ? '—' : exactMoney(facts.total, draft.currency || null), total: true }]} />
        </div>
      </RecordSection>
      <RecordSection title={t('returned.payment', 'Payment')}>
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {channels && <SelectField id={id('channel')} label={t('returned.channel', 'Payment channel')} value={draft.channel} onChange={(channel) => set({ channel })}
              options={[{ value: '', label: t('returned.noChannel', 'Not chosen') }, ...channels.map((channel) => ({ value: channel.id, label: channel.name }))]} />}
            <DateField id={id('wanted')} label={t('returned.wanted', 'Requested payment date')} value={draft.wanted} onChange={(wanted) => set({ wanted })} />
          </div>
          <div id={id('handling')} tabIndex={-1} className="outline-none">
            <ChoiceGroup<PaymentRequestHandling> label={t('returned.handling', 'Handling')} value={draft.handling} onChange={(handling) => set({ handling })} error={errorAt('handling')}
              options={[{ value: 'normal', label: t('returned.normal', 'Normal') }, { value: 'urgent', label: t('returned.urgent', 'Urgent') }, ...(fastOffered ? [{ value: 'fast_track' as const, label: t('fast.label', 'Fast track') }] : [])]} />
          </div>
          {draft.handling !== 'normal' && <TextArea id={id('reason')} label={t('fast.moveReason', 'Reason')} required rows={2} maxLength={TEXT_LIMITS.comment} value={draft.reason} onChange={(reason) => set({ reason })} error={errorAt('reason')} />}
        </div>
      </RecordSection>
      {refused && refused.field === null && <StepNotice tone="error" title={t('returned.refused', 'Not sent')}>{refused.text}</StepNotice>}
      {/* "Cancel request" ends the request, so it stands away from the two ways to save. */}
      <FormBar className="sm:[&>div:last-child]:flex-1 sm:[&>div:last-child>button:first-child]:mr-auto" reason={missing} submitLabel={t('returned.send', 'Send again')} disabled={missing !== undefined || saving !== null} loading={saving === 'send'}
        cancelLabel={t('returned.cancel', 'Cancel request')} hideCancel={!detail.may.cancel} onCancel={() => { setCancelError(null); setCancelling(true); }}
        extraActions={<Button type="button" variant="outline" disabled={saving !== null} loading={saving === 'save'} onClick={() => void run('save')}>{t('returned.save', 'Save')}</Button>} />
      <ConfirmDialog open={cancelling} tone="destructive" actionsInlineOnMobile title={t('returned.cancelTitle', 'Cancel {{request}}?', { request: request.description ?? request.number })}
        description={t('returned.cancelText', 'Open steps close and the checkers are told. Files and history stay. A cancelled request cannot be opened again.')}
        confirmLabel={t('returned.cancel', 'Cancel request')} cancelLabel={t('returned.keep', 'Keep it')} loading={cancel.isPending} error={cancelError ?? undefined}
        onConfirm={() => void confirmCancel()} onCancel={() => setCancelling(false)} />
      <UnsavedChangesDialog open={leaving !== null} onDiscard={() => { const held = leaving; setLeaving(null); setDraft(draftOf(request)); held?.leave(); }} onKeepEditing={() => { leaving?.stay(); setLeaving(null); }} />
    </form>
  );
};
