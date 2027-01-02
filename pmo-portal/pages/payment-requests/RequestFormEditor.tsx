import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useAuth } from '@/src/auth/useAuth';
import { Figure } from '@/src/components/blocks/figures';
import { Button } from '@/src/components/blocks/ActionButton';
import { Card, CardPad } from '@/src/components/blocks/Card';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { Combobox, DateField, SelectField, TextArea, TextField, type ComboboxOption } from '@/src/components/blocks/fields';
import { NumberField } from '@/src/components/blocks/fields/NumberField';
import { FormBar } from '@/src/components/blocks/form/FormBar';
import { DraftRestoredNotice } from '@/src/components/blocks/form/DraftRestoredNotice';
import { FieldError } from '@/src/components/blocks/form/Frame';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon } from '@/src/components/blocks/Icon';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useToast } from '@/src/components/blocks/Toast';
import { ButtonGroup } from '@/src/components/shadcn/button-group';
import { CreateShell } from '@/src/components/templates/CreateShell';
import { useProjectOptions, useVendorOptions } from '@/src/hooks/useFkOptions';
import { supportedCurrencies } from '@/src/hooks/useGoverningCurrency';
import { paymentRequestKeys, usePaymentRequestMutations } from '@/src/hooks/useProcurementRecords';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { classifyMutationError, isNoReplyError } from '@/src/lib/classifyMutationError';
import { formatCurrency } from '@/src/lib/format';
import { FORM_DRAFTS } from '@/src/lib/formDraft/store';
import { useFormDraft } from '@/src/lib/formDraft/useFormDraft';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { parseRefusal, useRefusalText } from '@/src/lib/refusals';
import { repositories } from '@/src/lib/repositories';
import { Constants } from '@/src/lib/supabase/database.types';
import {
  DOC_KINDS, REQUEST_HANDLINGS, TEXT_LIMITS, type PaymentRequestContext, type PaymentRequestDetail, type PaymentRequestFields, type PaymentRequestHandling, type PaymentRequestPurchaseFacts, type TaxTreatment,
} from '@/src/lib/paymentRequests/contract';
import { addFiles, documentKey, filesOfRequest, fileWork, linkFile, OTHER_FILES, removeFile, replaceFile, versionsFrom, type FormFile } from './documentFiles';
import { DocumentRows, type DocumentRow, type DocumentRowFile } from './DocumentRows';
import { FileViewer } from './FileViewer';
import { PausedNotice } from './PausedNotice';
import {
  applicableDocuments, emptyRequest, fieldsOf, firstMissing, invoiceTotal, isAmount, isNewSupplier, NEW_SUPPLIER, OVERHEAD, valuesOfPurchase, valuesOfRequest, type RequestField, type RequestValues,
} from './requestForm';

export interface RequestFormEditorProps {
  /** What the form needs to know about the organisation. Missing while it is read for a saved request, which shows its own facts first. */
  context: PaymentRequestContext | undefined;
  /** The purchase that a new request starts from. */
  purchaseId?: string;
  /** The saved draft or the returned request. Missing for a new request. */
  detail?: PaymentRequestDetail;
  title: string;
  /** The one action at the right of the title. */
  action?: React.ReactNode;
  /** What stands between the title and the form, such as the comment of a returned request. It reads what stands in the form now. */
  top?: (form: { fields: PaymentRequestFields; files: readonly FormFile[] }) => React.ReactNode;
  onCancel: () => void;
  /** The form takes no other press until these are done. */
  onSaved: (requestId: string) => void | Promise<void>;
  onSent: (requestId: string) => void | Promise<void>;
}

const isValues = (d: unknown): d is RequestValues => {
  const shape = emptyRequest('');
  return !!d && typeof d === 'object' && (Object.keys(shape) as RequestField[]).every((k) => typeof (d as RequestValues)[k] === typeof shape[k]);
};
/** The purchase of a saved request, until the context names it again. */
const purchaseOfRequest = (r: PaymentRequestDetail['request']): PaymentRequestPurchaseFacts | null => (!r.procurement_id || r.purchase_made_by_request ? null : {
  id: r.procurement_id, code: r.procurement_code, title: r.procurement_title ?? '', status: 'Received', project_id: r.project_id, project_name: r.project_name, supplier_id: r.supplier_id,
  supplier_name: r.supplier_name, currency: r.currency ?? '', payment_channel_id: r.payment_channel_id, budget_category: r.budget_category, approved_total: null, billed_total: null,
});

/** `offline`: nothing was sent. `unknown`: the answer of the send was lost, and the request could not be read again. */
interface Problem { kind: 'offline' | 'unknown' | 'no-approver' | 'above-approved' | 'other'; headline?: string; detail?: string }

/** The request form: a new request, a saved draft or a returned request. It saves the fields first, then the files, and then it sends. */
export const RequestFormEditor: React.FC<RequestFormEditorProps> = ({ context, purchaseId, detail, title, action, top, onCancel, onSaved, onSent }) => {
  const { t } = useTranslation(['paymentRequests', 'common']);
  const auth = useAuth();
  const { toast } = useToast();
  const refusalOf = useRefusalText();
  const phone = !useIsDesktop(640);
  const client = useQueryClient();
  const request = detail?.request;
  const returned = request?.status === 'returned';
  const purchase = context?.purchase ?? (request ? purchaseOfRequest(request) : null);
  const { saveDraft, upload, attach, detach, send } = usePaymentRequestMutations();

  const start = (): RequestValues => {
    if (request) return valuesOfRequest(request);
    const empty = emptyRequest(context?.default_currency ?? '');
    return purchase ? valuesOfPurchase(empty, purchase) : empty;
  };
  const [initial] = useState(start);
  const [values, setValues] = useState(initial);
  const [savedFiles, setSavedFiles] = useState<FormFile[]>(() => (detail ? filesOfRequest(detail) : []));
  const [files, setFiles] = useState(savedFiles);
  const [requestId, setRequestId] = useState(request?.id);
  const [clientRequestId] = useState(() => crypto.randomUUID());
  const firstSave = useRef(false);
  const [names, setNames] = useState<{ project?: string; supplier?: string }>({ project: request?.project_name ?? undefined, supplier: request?.supplier_name ?? undefined });
  const [busy, setBusy] = useState<'draft' | 'send' | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [errors, setErrors] = useState<Partial<Record<RequestField, React.ReactNode>>>({});
  const [touched, setTouched] = useState<ReadonlySet<RequestField>>(new Set());
  const [viewed, setViewed] = useState<string | null>(null);
  const [blockedLeave, setBlockedLeave] = useState<(() => void) | null>(null);
  const [pickersUsed, setPickersUsed] = useState<{ project?: boolean; supplier?: boolean }>({});
  const form = useRef<HTMLFormElement>(null);

  const typed = JSON.stringify(values) !== JSON.stringify(initial);
  const dirty = typed || files !== savedFiles;
  const guardLeave = useUnsavedChangesGuard({ dirty, guardHistory: true, onBlocked: (leave) => setBlockedLeave(() => leave) });
  const draft = useFormDraft<RequestValues>({
    who: auth, form: `${FORM_DRAFTS.paymentRequest}${purchaseId ? `:${purchaseId}` : ''}`, enabled: !detail, isDraft: isValues, value: typed && !requestId ? values : null,
    apply: (kept) => setValues(kept && purchase ? valuesOfPurchase(kept, purchase) : kept ?? initial),
  });

  const set = <K extends RequestField>(field: K, value: RequestValues[K]) => {
    setValues((v) => ({ ...v, [field]: value }));
    setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e));
    setProblem((p) => (p?.kind === 'offline' || p?.kind === 'unknown' ? p : null));
  };
  const leaveField = (field: RequestField) => setTouched((s) => (s.has(field) ? s : new Set([...s, field])));

  // The documents of the kind and the amount. A returned request keeps the documents that it was sent with.
  const required = useMemo(() => {
    const now = context ? applicableDocuments(context.required_documents, values) : [];
    const own = detail?.documents ?? [];
    if (!context || (request && request.round > 0)) {
      const ownKeys = new Set(own.map(documentKey));
      return [...own.map((d) => ({ id: documentKey(d), name: d.name, note: d.note, sort: d.sort })), ...now.filter((d) => !ownKeys.has(d.id))];
    }
    return now;
  }, [context, detail, request, values]);

  const captureRequired = context?.subcontract_capture_required === true;
  const paused = context?.paused ?? detail?.paused ?? false;
  const filled = new Set(files.flatMap((f) => f.documents));
  const missing = firstMissing(values, { purchase, documents: required, filled });
  const labels: Partial<Record<RequestField, string>> = {
    docKind: t('form.kind', 'Type'), project: t('form.projectOrOverhead', 'Project or overhead'), supplierId: t('term.supplier', 'Supplier'), newSupplierName: t('form.newSupplierName', 'Name of the new supplier'),
    budgetCategory: t('term.category', 'Budget category'), description: t('term.description', 'Description'), invoiceNumber: t('term.invoiceNumber', 'Invoice number'), noNumberKind: t('form.noNumberKind', 'Type of document'),
    invoiceDate: t('term.invoiceDate', 'Invoice date'), amount: t('term.amount', 'Amount'), taxTreatment: t('form.taxTreatment', 'Tax treatment'), taxAmount: t('term.taxAmount', 'Tax amount'), handlingReason: t('term.reason', 'Reason'),
  };
  const isNew = isNewSupplier(values);
  const reason = paused ? t('paused.title', 'Payment requests are paused')
    : captureRequired ? phone ? t('form.captureReason', 'Recorded through subcontract capture') : t('form.captureTitle', 'A subcontract invoice is recorded through subcontract capture')
      : missing === null ? undefined
        : 'document' in missing ? t('form.missingDocument', '{{document}} is not attached', { document: missing.document })
          : (missing.field === 'amount' || missing.field === 'taxAmount') && values[missing.field] !== '' && !isAmount(values[missing.field]) ? t('form.badAmount', 'Enter an amount with at most 2 decimal places')
          : missing.field === 'amount' && values.amount !== '' ? t('form.amountInvalid', 'Enter an amount above zero')
            : missing.field === 'taxAmount' && values.taxAmount !== '' ? t('form.taxInvalid', 'Enter a tax amount that is below the amount')
              : t('form.missingField', '{{field}} is missing', { field: labels[missing.field] });
  const errorOf = (field: RequestField) => errors[field]
    ?? (touched.has(field) && missing && 'field' in missing && missing.field === field && ['amount', 'taxAmount'].includes(field) && values[field] !== '' ? reason : undefined);

  const supplierName = purchase?.supplier_name ?? (isNew ? values.newSupplierName.trim() : names.supplier) ?? '';

  /** Shows why the server refused, at the field when the refusal names one. */
  const explain = (err: unknown) => {
    const refusal = parseRefusal(err);
    const named = refusal ? SERVER_FIELDS[refusal.values.field] : undefined;
    const atField = (field: RequestField, text: React.ReactNode) => { setErrors((e) => ({ ...e, [field]: text })); setTimeout(() => focusFirstInvalid(form.current ?? undefined)); };
    if (isNoReplyError(err)) setProblem({ kind: 'offline' });
    else if (refusal?.code === 'PR_DUPLICATE_INVOICE') {
      const number = refusal.values.number;
      atField('invoiceNumber', number
        ? <span>{t('form.duplicateIn', 'Invoice {{invoice}} of {{supplier}} is already in', { invoice: values.invoiceNumber.trim(), supplier: supplierName })} <Link className="whitespace-nowrap underline" to={`/payment-requests?q=${encodeURIComponent(number)}`}>{number}</Link>.</span>
        : t('form.duplicate', 'Invoice {{invoice}} of {{supplier}} is already recorded or requested.', { invoice: values.invoiceNumber.trim(), supplier: supplierName }));
    } else if (refusal?.code === 'PR_ABOVE_APPROVED') setProblem({ kind: 'above-approved' });
    else if (refusal?.code === 'PR_NO_APPROVER') setProblem({ kind: 'no-approver' });
    else if (refusal?.code === 'PR_INCOMPLETE' && named) atField(named, refusalOf(err).detail || refusalOf(err).headline);
    else if (refusal && REFUSED_FIELDS[refusal.code]) atField(REFUSED_FIELDS[refusal.code]!, refusalOf(err).headline);
    else if (refusal) { const { headline, detail: more } = refusalOf(err); setProblem({ kind: 'other', headline, detail: more }); }
    else { const { headline, detail: more } = classifyMutationError(err); setProblem({ kind: 'other', headline, detail: more }); }
  };

  /** Runs one write now or not at all. Without a connection the query client holds a write and runs it later, when the person may have changed the form. */
  const online = <T,>(write: () => Promise<T>): Promise<T> => (onlineManager.isOnline() ? write() : Promise.reject(new TypeError('Failed to fetch')));

  // A request that made its own purchase keeps it, so a save does not name it.
  const fields = fieldsOf(values, { purchase });
  if (request?.purchase_made_by_request) delete fields.procurement_id;
  /** Saves the fields, then each file. Answers the request id when everything is on the server. */
  const persist = async (): Promise<string | null> => {
    let answer = await online(() => saveDraft.mutateAsync({ fields, requestId: requestId ?? null, clientRequestId: requestId ? null : clientRequestId }));
    // The answer to an earlier try was lost: the server then gives back the request of that try, without the fields of this one.
    if (!requestId && firstSave.current) answer = await online(() => saveDraft.mutateAsync({ fields, requestId: answer.id, clientRequestId: null }));
    setRequestId(answer.id);
    draft.clear();
    const work = fileWork(files, savedFiles, answer.documents);
    for (const { documentId, fileId } of work.unlinks) await online(() => detach.mutateAsync({ documentId, fileId }));
    for (const { saved, documentIds } of work.links) await online(() => attach.mutateAsync({ requestId: answer.id, path: saved.path, name: saved.name, size: saved.size, mime: saved.mime, documentIds }));
    const sending = new Set(work.uploads.map(({ file }) => file.key));
    setFiles((now) => now.map((f) => (sending.has(f.key) ? { ...f, state: 'uploading' } : f)));
    const results = await Promise.all(work.uploads.map(async ({ file, documentIds }) => {
      try { return { key: file.key, id: await online(() => upload.mutateAsync({ requestId: answer.id, file: file.local!, documentIds, replacesFileId: file.replaces ?? null })), error: null as unknown }; }
      catch (error) { return { key: file.key, id: null, error }; }
    }));
    const after = files.map((f): FormFile => {
      const result = results.find((r) => r.key === f.key);
      return !result ? f : result.id ? { ...f, state: 'ready', uploadedId: result.id, replaces: undefined } : { ...f, state: 'failed' };
    });
    setFiles(after);
    setSavedFiles(after.filter((f) => f.saved || f.uploadedId));
    const failed = results.find((r) => r.error);
    if (!failed) return answer.id;
    if (isNoReplyError(failed.error)) setProblem({ kind: 'offline' });
    return null;
  };

  const opened = async (id: string, number: string | null) => { toast(t('form.sent', 'Request sent'), number ?? undefined, 'success'); await onSent(id); };
  /** Reads what became of a send without an answer. A sent request opens, and one that can still change can be sent again. */
  const readAgain = async (id: string) => {
    const queryKey = paymentRequestKeys.detail(auth.currentUser?.org_id, id);
    let now: PaymentRequestDetail;
    try {
      // A read that began before the send would answer with the request as it was.
      await client.cancelQueries({ queryKey });
      now = await online(() => client.fetchQuery({ queryKey, queryFn: () => repositories.paymentRequests.get(id), staleTime: 0, retry: false }));
    } catch { setProblem({ kind: 'unknown' }); return; }
    const sent = now.request.round > (request?.round ?? 0);
    if (!sent && now.may.edit) { setProblem({ kind: 'offline' }); return; }
    void client.invalidateQueries();
    if (sent) await opened(id, now.request.number); else await onSent(id);
  };

  const inFlight = useRef(false);
  /** One press at a time: a second press while the first runs does nothing. */
  const once = async (mode: 'draft' | 'send', work: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(mode); setProblem(null); setErrors({});
    try { await work(); } finally { inFlight.current = false; setBusy(null); }
  };
  const run = (mode: 'draft' | 'send') => once(mode, async () => {
    let asked: string | null = null;
    try {
      const id = await persist();
      if (!id) return;
      if (mode === 'send') {
        const { number } = await online(() => { asked = id; return send.mutateAsync(id); });
        await opened(id, number);
      } else {
        toast(returned ? t('form.savedReturned', 'Changes saved') : t('form.saved', 'Draft saved'), undefined, 'success');
        await onSaved(id);
      }
    } catch (err) {
      firstSave.current = true;
      if (asked && isNoReplyError(err)) await readAgain(asked); else explain(err);
    }
  });
  const unknown = problem?.kind === 'unknown';
  const canSend = missing === null && !captureRequired && !paused && !unknown;
  const lastMode = useRef<'draft' | 'send'>('send');
  const act = (mode: 'draft' | 'send') => { lastMode.current = mode; void run(mode); };

  // A link from the list of fields that the server names must find its field: the first wrong field takes focus.
  const problemRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (problem) { problemRef.current?.scrollIntoView?.({ block: 'center' }); problemRef.current?.focus({ preventScroll: true }); } }, [problem]);

  const projects = useProjectOptions({ enabled: !purchase && Boolean(pickersUsed.project) });
  const suppliers = useVendorOptions({ enabled: !purchase?.supplier_id && Boolean(pickersUsed.supplier) });
  const overhead: ComboboxOption = { value: OVERHEAD, label: t('term.overhead', 'Overhead') };
  const newSupplier: ComboboxOption = { value: NEW_SUPPLIER, label: t('form.newSupplier', 'New supplier') };
  const picker = (which: 'project' | 'supplier') => ({
    onOpenChange: (open: boolean) => { if (open) setPickersUsed((p) => ({ ...p, [which]: true })); },
  });
  const stateOf = (q: { isPending: boolean; isError: boolean }) => (q.isError ? 'error' as const : q.isPending ? 'loading' as const : undefined);

  const locked = captureRequired || paused;
  const currency = values.currency;
  const lost = problem?.kind === 'offline' || unknown;
  const total = invoiceTotal(values);
  const rowFile = (f: FormFile): DocumentRowFile => {
    const versions = versionsFrom(f.saved?.id ?? f.replaces, detail?.files ?? []);
    const earlier = versions.map((file, i) => ({ key: file.id, version: versions.length - i })).slice(f.saved ? 1 : 0);
    return { key: f.key, name: f.name, state: f.state, canView: Boolean(f.saved), earlier, detail: f.saved && versions.length > 1 ? t('documents.version', 'version {{version}}', { version: versions.length }) : undefined };
  };
  const rows: DocumentRow[] = required.map((d) => ({ id: d.id, name: d.name, note: d.note, files: files.filter((f) => f.documents.includes(d.id)).map(rowFile) }));
  const others = files.filter((f) => f.documents.includes(OTHER_FILES)).map((f) => ({ ...rowFile(f), canRemove: !f.saved }));
  const attached = rows.filter((r) => r.files.some((f) => f.state !== 'failed')).length;
  const newKey = () => crypto.randomUUID();
  const change = (next: FormFile[]) => { setFiles(next); setProblem((p) => (p?.kind === 'unknown' ? p : null)); };
  const shown = viewed ? detail?.files.find((f) => f.id === viewed) : undefined;

  const kindField = <SelectField label={labels.docKind} required value={values.docKind} onChange={(v) => set('docKind', v as RequestValues['docKind'])} error={errorOf('docKind')} placeholder={t('form.choose', 'Choose')}
    options={DOC_KINDS.map((k) => ({ value: k, label: t(`docKind.${k}`, k) }))} />;
  const categoryField = <SelectField label={labels.budgetCategory} required value={values.budgetCategory} onChange={(v) => set('budgetCategory', v as RequestValues['budgetCategory'])} error={errorOf('budgetCategory')}
    placeholder={t('form.choose', 'Choose')} options={Constants.public.Enums.budget_category.map((c) => ({ value: c, label: budgetCategoryLabel(c, t) }))} />;
  const supplierFields = <>
    <Combobox label={labels.supplierId} required noun={t('form.supplierNoun', 'supplier')} nounPlural={t('form.supplierNounPlural', 'suppliers')} placeholder={t('form.choose', 'Choose')} value={values.supplierId || null}
      selectedOption={isNew ? newSupplier : values.supplierId ? suppliers.data?.find((o) => o.value === values.supplierId) ?? { value: values.supplierId, label: names.supplier ?? '' } : null}
      onChange={(v, option) => { set('supplierId', v); if (v !== NEW_SUPPLIER) setNames((n) => ({ ...n, supplier: option.label })); }}
      loadOptions={async () => [...(suppliers.data ?? []), newSupplier]} statusOverride={stateOf(suppliers)} onRetry={() => void suppliers.refetch()} error={errorOf('supplierId')} {...picker('supplier')} />
    {isNew && <TextField label={labels.newSupplierName} required maxLength={TEXT_LIMITS.newSupplierName} value={values.newSupplierName} onChange={(v) => set('newSupplierName', v)} error={errorOf('newSupplierName')}
      helper={returned && request.new_supplier_name ? t('form.newSupplierReturned', '{{name}} is not registered yet. Choose its record after Finance registers it.', { name: request.new_supplier_name })
        : t('form.newSupplierHelp', 'Finance registers it before the final approval.')} />}
  </>;
  const purchaseHref = purchase ? `/procurement/${purchase.id}` : '';
  const facts = purchase ? [
    { label: t('form.purchase', 'Purchase'), value: <Link to={purchaseHref} className="text-primary-text hover:underline">{purchase.title}</Link> },
    ...(purchase.supplier_id ? [{ label: labels.supplierId, value: purchase.supplier_name }] : []),
    { label: t('term.project', 'Project'), value: purchase.project_name ?? t('term.overhead', 'Overhead') },
    ...(purchase.budget_category ? [{ label: labels.budgetCategory, value: budgetCategoryLabel(purchase.budget_category, t) }] : []),
  ] : [];
  const grid = 'grid grid-cols-1 items-start gap-x-4 gap-y-4 sm:grid-cols-2';
  const currencyUnit = currency || undefined;
  // A purchase that subcontract capture records keeps its kind only when it has one: an empty closed field tells nothing.
  const kindShown = !captureRequired || values.docKind !== '';
  const purchaseFields = purchase && (kindShown || !purchase.supplier_id || !purchase.budget_category) && (
    <fieldset disabled={locked || busy !== null} className={grid}>
      {kindShown && kindField}
      {!purchase.supplier_id && supplierFields}
      {!purchase.budget_category && categoryField}
    </fieldset>
  );
  const documentCount = rows.length > 0 && <span className="text-sm text-muted-foreground">{t('documents.count', '{{done}} of {{total}}', { done: attached, total: rows.length })}</span>;

  return (
    <CreateShell title={title} action={action} backLabel={t('setting.name', 'Payment requests')} onBack={() => guardLeave(onCancel)}>
    <form ref={form} noValidate data-testid="payment-request-form" onSubmit={(event) => { event.preventDefault(); if (canSend) act('send'); }}>
      <PausedNotice paused={paused} />
      {top?.({ fields, files })}
      <DraftRestoredNotice restoredAt={draft.restoredAt} text={(time) => t('form.restored', 'Your unsaved request from {{time}} is back.', { time })} startOverLabel={t('form.startOver', 'Start over')} onStartOver={() => { draft.clear(); setValues(initial); }} />
      <div ref={problemRef} tabIndex={-1} className="outline-none">
        {problem && (
          <div className="mb-[var(--space-panel-gap)] flex flex-col items-start gap-3" data-testid="request-problem">
          <StatusNotice tone={lost ? 'warning' : 'error'} density="roomy" layout="row" role="alert" foreground className={lost ? 'w-full border-warning/25 bg-waiting-surface' : 'w-full'}>
            <Icon name="alert" aria-hidden className={`mt-0.5 size-4 shrink-0 ${lost ? 'text-muted-foreground' : 'text-destructive-text'}`} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{problem.kind === 'offline' ? t('form.offlineTitle', 'Not sent yet') : problem.kind === 'unknown' ? t('form.unknownTitle', 'It is not known whether the request was sent') : problem.kind === 'no-approver' ? t('form.offlineTitle', 'Not sent yet')
                : problem.kind === 'above-approved' ? t('form.aboveTitle', 'The amount is above what was approved for this purchase') : problem.headline}</p>
              <p className="text-foreground">{problem.kind === 'offline' ? t('form.offlineText', 'The connection was lost. Your fields and files are still on this device.')
                : problem.kind === 'unknown' ? t('form.unknownText', 'The connection was lost before the answer came. Your fields and files are still on this device.')
                : problem.kind === 'no-approver' ? t('form.noApproverText', 'No other person can check this request. Your fields and files stay. Contact an Admin.')
                  : problem.kind === 'above-approved' ? t('form.aboveText', 'Ask for approval of the new amount in the purchase, then send again. This draft is saved.') : problem.detail}</p>
            </div>
          </StatusNotice>
            {problem.kind === 'above-approved' ? purchase && <Link to={purchaseHref} className={buttonClasses('outline', 'sm')}>{t('form.openPurchase', 'Open the purchase')}</Link>
              : problem.kind === 'unknown' ? requestId && <Button type="button" variant="outline" size="sm" loading={busy !== null} onClick={() => void once('send', () => readAgain(requestId))}><Icon name="refresh" />{t('form.checkAgain', 'Check again')}</Button>
                : problem.kind !== 'other' && <Button type="button" variant="outline" size="sm" loading={busy !== null} onClick={() => act(lastMode.current)}><Icon name="refresh" />{lastMode.current === 'send' ? t('form.sendAgain', 'Send again') : t('form.saveAgain', 'Save again')}</Button>}
          </div>
        )}
      </div>
      <RecordStack>
        {purchase ? (
          <Card role="region" aria-label={t('form.purchase', 'Purchase')}>
            <CardPad>
              {phone ? (
                <div>
                  <Link to={purchaseHref} className="text-base font-semibold text-foreground hover:underline">{purchase.title}</Link>
                  <p className="text-control text-muted-foreground">{[purchase.supplier_name, purchase.project_name ?? t('term.overhead', 'Overhead')].filter(Boolean).join(' · ')}</p>
                </div>
              ) : (
                <dl className="flex flex-wrap gap-x-10 gap-y-3">
                  {facts.map((f) => <div key={f.label} className="min-w-0"><dt className="text-control text-muted-foreground">{f.label}</dt><dd className="text-sm font-medium text-foreground">{f.value}</dd></div>)}
                </dl>
              )}
              {!phone && purchaseFields && <div className="mt-4">{purchaseFields}</div>}
            </CardPad>
          </Card>
        ) : (
          <FormSection phone={phone} title={t('form.purchase', 'Purchase')}>
            <fieldset disabled={locked || busy !== null} className={grid}>
              {kindField}
              <Combobox label={labels.project} required noun={t('form.projectNoun', 'project')} placeholder={t('form.choose', 'Choose')} value={values.project || null}
                selectedOption={values.project === OVERHEAD ? overhead : values.project ? projects.data?.find((o) => o.value === values.project) ?? { value: values.project, label: names.project ?? '' } : null}
                onChange={(v, option) => { set('project', v); setNames((n) => ({ ...n, project: option.label })); }} loadOptions={async () => [overhead, ...(projects.data ?? [])]}
                statusOverride={stateOf(projects)} onRetry={() => void projects.refetch()} error={errorOf('project')} {...picker('project')} />
              {supplierFields}
              {categoryField}
              <SelectField label={t('form.currency', 'Currency')} required value={currency} onChange={(v) => set('currency', v)} options={supportedCurrencies().map((c) => ({ value: c, label: c }))} />
            </fieldset>
            <StatusNotice tone="plain" density="roomy" layout="row" className="mt-4">
              <Icon name="info" aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div><p className="font-semibold">{t('form.noOrderTitle', 'PMO creates a purchase without an order')}</p><p className="text-muted-foreground">{t('form.noOrderText', "The project's approver approves this purchase first.")}</p></div>
            </StatusNotice>
          </FormSection>
        )}
        {phone && purchaseFields}
        {captureRequired && (
          <div className="flex flex-col gap-3">
          <StatusNotice tone="error" density="roomy" layout="row" role="alert" foreground>
            <Icon name="alert" aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive-text" />
            <div>
              <p className="font-semibold">{t('form.captureTitle', 'A subcontract invoice is recorded through subcontract capture')}</p>
              <p>{!phone && <>{t('form.captureLines', 'This purchase uses work lines and revisions.')} </>}{t('form.captureText', 'A payment request does not carry the quantities of the lines.')}
                {!phone && <> <Link to={purchaseHref} className="whitespace-nowrap font-medium text-primary-text hover:underline">{t('form.openCapture', 'Open subcontract capture')}</Link></>}</p>
            </div>
          </StatusNotice>
          {phone && <Link to={purchaseHref} className={`${buttonClasses('outline')} min-h-11 w-full`}>{t('form.openCapture', 'Open subcontract capture')}</Link>}
          </div>
        )}
        <FormSection phone={phone} title={t('form.invoice', 'Invoice')}>
          <fieldset disabled={locked || busy !== null} className="flex flex-col gap-4">
            <TextField label={labels.description} required maxLength={TEXT_LIMITS.description} value={values.description} onChange={(v) => set('description', v)} error={errorOf('description')} />
            <div className="grid grid-cols-2 items-start gap-x-4 gap-y-4 max-sm:gap-x-3">
              {values.noNumber
                ? <TextField label={labels.noNumberKind} required maxLength={TEXT_LIMITS.invoiceNumber} value={values.noNumberKind} onChange={(v) => set('noNumberKind', v)} error={errorOf('noNumberKind')} placeholder={t('form.noNumberExample', 'For example: receipt')} />
                : <TextField label={labels.invoiceNumber} required code maxLength={TEXT_LIMITS.invoiceNumber} value={values.invoiceNumber} onChange={(v) => set('invoiceNumber', v)} error={errorOf('invoiceNumber')} />}
              <DateField label={labels.invoiceDate} required value={values.invoiceDate} onChange={(v) => set('invoiceDate', v)} error={errorOf('invoiceDate')} />
            </div>
            <Checkbox className="sm:-my-2.5" checked={values.noNumber} disabled={locked || busy !== null} onChange={(on) => set('noNumber', on)} label={t('form.noNumber', 'The document has no number')}>{t('form.noNumber', 'The document has no number')}</Checkbox>
            <div className="grid grid-cols-2 items-start gap-x-4 gap-y-4 max-sm:gap-x-3 sm:grid-cols-3">
              <NumberField label={labels.amount} required localeAware prefix={currencyUnit} value={values.amount} onChange={(v) => set('amount', v)} onBlur={() => leaveField('amount')} error={errorOf('amount')} />
              <SelectField wrapperClassName="max-sm:order-first max-sm:col-span-2" label={labels.taxTreatment} required value={values.taxTreatment} onChange={(v) => set('taxTreatment', v as TaxTreatment)} error={errorOf('taxTreatment')} placeholder={t('form.choose', 'Choose')}
                options={[{ value: 'exclusive', label: t('form.taxExclusive', 'Before VAT') }, { value: 'inclusive', label: t('form.taxInclusive', 'VAT included') }]} />
              <NumberField label={labels.taxAmount} required localeAware prefix={currencyUnit} value={values.taxAmount} onChange={(v) => set('taxAmount', v)} onBlur={() => leaveField('taxAmount')} error={errorOf('taxAmount')} />
            </div>
            <div className="flex items-baseline justify-between gap-3 border-border sm:border-t sm:pt-3">
              <span className="text-sm text-muted-foreground">{t('form.total', 'Invoice total')}</span>
              <output data-testid="request-total"><Figure className="text-foreground">{total === null || !currency ? '—' : formatCurrency(total, currency)}</Figure></output>
            </div>
          </fieldset>
        </FormSection>
        {(!captureRequired || files.length > 0) && <RecordSection flush title={t('documents.title', 'Required documents')} badge={!phone && documentCount} actions={phone && documentCount}>
          {rows.length === 0 && <p className="px-[var(--space-content-inset)] pb-3 text-sm text-muted-foreground">{values.docKind === '' ? t('documents.chooseKind', 'Choose the type to see the documents that it needs.') : t('documents.noneRequired', 'No document is required for this request.')}</p>}
          <DocumentRows rows={rows} others={others} canEdit busy={busy !== null || locked} onView={setViewed} onRetry={() => act('draft')}
            onAdd={(documentId, chosen) => change(addFiles(files, documentId, chosen, newKey))} onReplace={(documentId, key, file) => change(replaceFile(files, documentId, key, file, newKey))}
            onUseFor={(documentId, key) => change(linkFile(files, key, documentId))} onRemove={(documentId, key) => change(removeFile(files, key, documentId))} />
        </RecordSection>}
        {shown && <FileViewer file={shown} onClose={() => setViewed(null)} />}
        {!captureRequired && <FormSection phone={phone} title={t('form.payment', 'Payment')}>
          <fieldset disabled={locked || busy !== null} className="flex flex-col gap-4">
            <div className={grid}>
              {context?.channels && <SelectField label={t('term.channel', 'Payment channel')} value={values.channelId} onChange={(v) => set('channelId', v)} options={[{ value: '', label: t('form.noChannel', 'Not chosen') }, ...context.channels.map((c) => ({ value: c.id, label: c.name }))]} />}
              <DateField label={t('term.wantedDate', 'Wanted payment date')} value={values.wantedDate} onChange={(v) => set('wantedDate', v)} />
            </div>
            <HandlingField value={values.handling} fastTrack={context?.fast_track_enabled === true || values.handling === 'fast_track'} disabled={locked || busy !== null} error={errorOf('handling')} onChange={(v) => set('handling', v)} />
            {values.handling !== 'normal' && <TextArea label={labels.handlingReason} required maxLength={TEXT_LIMITS.comment} value={values.handlingReason} onChange={(v) => set('handlingReason', v)} error={errorOf('handlingReason')}
              helper={values.handling === 'urgent' ? t('form.urgentHelp', 'It stands first in every queue. Every check still runs.') : t('form.fastHelp', 'One Executive or Finance approver checks this request, then Finance pays it.')} />}
          </fieldset>
        </FormSection>}
      </RecordStack>
      <div aria-hidden className="h-20" />
      <FormBar submitLabel={returned ? t('form.sendAgain', 'Send again') : t('form.send', 'Send request')} cancelLabel={t('form.cancel', 'Cancel')} onCancel={() => guardLeave(onCancel)} disabled={!canSend || busy !== null} loading={busy === 'send'} reason={reason}
        extraActions={<Button type="button" variant="outline" loading={busy === 'draft'} disabled={busy !== null || paused || unknown} onClick={() => act('draft')}>{returned ? t('form.save', 'Save') : t('form.saveDraft', 'Save draft')}</Button>} />
      <UnsavedChangesDialog open={blockedLeave !== null} onKeepEditing={() => setBlockedLeave(null)} onDiscard={() => { const leave = blockedLeave; setBlockedLeave(null); draft.clear(); leave?.(); }} />
    </form>
    </CreateShell>
  );
};

/** One part of the form. On a phone the fields stand on the page itself, so the whole width is for them. */
const FormSection: React.FC<{ phone: boolean; title: string; children: React.ReactNode }> = ({ phone, title, children }) => (phone
  ? <section aria-label={title}>{children}</section>
  : <RecordSection title={title}>{children}</RecordSection>);

/** The names that the server gives the fields of the form. */
const SERVER_FIELDS: Record<string, RequestField | undefined> = {
  doc_kind: 'docKind', amount: 'amount', tax_treatment: 'taxTreatment', tax_amount: 'taxAmount', currency: 'currency', description: 'description', no_number_kind: 'invoiceNumber', invoice_date: 'invoiceDate',
};

/** The field where a refusal of the send stands. */
const REFUSED_FIELDS: Record<string, RequestField | undefined> = { PR_REASON_REQUIRED: 'handlingReason', PR_FAST_OFF: 'handling', PR_FAST_ERP: 'handling', PR_NEEDS_SUPPLIER: 'supplierId' };

const HandlingField: React.FC<{ value: PaymentRequestHandling; fastTrack: boolean; disabled: boolean; error?: React.ReactNode; onChange: (value: PaymentRequestHandling) => void }> = ({ value, fastTrack, disabled, error, onChange }) => {
  const { t } = useTranslation('paymentRequests');
  const labelId = React.useId();
  return (
    <div>
      <div id={labelId} className="mb-1.5 text-sm font-medium text-foreground">{t('form.handling', 'Handling')}</div>
      <ButtonGroup aria-labelledby={labelId} aria-describedby={error ? `${labelId}-error` : undefined} aria-invalid={error ? true : undefined} tabIndex={-1}>
        {REQUEST_HANDLINGS.filter((h) => h !== 'fast_track' || fastTrack).map((h) => (
          <Button key={h} type="button" variant={h === value ? 'primary' : 'outline'} aria-pressed={h === value} disabled={disabled} className="max-sm:min-h-11" onClick={() => onChange(h)}>{t(`handling.${h}`, h)}</Button>
        ))}
      </ButtonGroup>
      <FieldError id={`${labelId}-error`} className="mt-1.5">{error}</FieldError>
    </div>
  );
};
