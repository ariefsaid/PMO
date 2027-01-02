import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { useAuth } from '@/src/auth/useAuth';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { DisclosurePanel } from '@/src/components/blocks/DisclosurePanel';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon } from '@/src/components/blocks/Icon';
import { cn } from '@/src/lib/ui/cn';
import { historyOf } from './requestHistoryEntries';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { Card, CardPad } from '@/src/components/blocks/Card';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { useToast } from '@/src/components/blocks/Toast';
import { RecordHeader, type PageStat } from '@/src/components/templates/RecordHeader';
import { RecordMenu, type RecordMenuItem } from '@/src/components/templates/RecordMenu';
import { RecordPageState } from '@/src/components/templates/RecordPageState';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { usePaymentRequest, usePaymentRequestContext, usePaymentRequestMutations } from '@/src/hooks/useProcurementRecords';
import { usePermission } from '@/src/auth/usePermission';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { formatCurrency, formatDay, formatList } from '@/src/lib/format';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import type { PaymentRequestDetail, PaymentRequestStep } from '@/src/lib/paymentRequests/contract';
import { useRefusalText } from '@/src/lib/refusals';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { FileViewer } from './FileViewer';
import { PausedNotice } from './PausedNotice';
import { RequestFormEditor } from './RequestFormEditor';
import { RequestHistory } from './RequestHistory';
import { RequiredDocumentRows } from './RequiredDocumentRows';
import { pageBadge } from './requestState';
import { ReferenceField } from './slots/ReferenceField';
import { DocumentCheck } from './steps/DocumentCheck';
import { FastTrack } from './steps/FastTrack';
import { FinanceApproval, NoReceipts } from './steps/FinanceApproval';
import { useMoveRoute } from './steps/moveRoute';
import { LinkOrder } from './steps/LinkOrder';
import { ReturnedForm } from './steps/ReturnedForm';
import { StepActions } from './steps/StepActions';
import { heldStep, requestMoney, STEP_SETTINGS_PATH } from './steps/stepModel';
import { StepStrip } from './steps/StepStrip';
import { TakeOver } from './steps/TakeOver';
import { TaxCheck } from './steps/TaxCheck';
import { StepEntryProvider } from './steps/stepEntry';

const LIST = '/payment-requests';

const PaymentRequestPageContent: React.FC = () => {
  const { t } = useTranslation('paymentRequests');
  const navigate = useNavigate();
  const { id } = useParams();
  const read = usePaymentRequest(id);
  const back = () => navigate(LIST);
  const backLabel = t('setting.name', 'Payment requests');
  // A save reads the request again. The form starts from that answer, and a background read never takes over what a person types.
  const [saves, setSaves] = useState(0);
  const detail = read.data;
  // The server answers a request that the reader may not see as one that does not exist.
  const code = (read.error as { code?: string } | null)?.code;
  if (code === 'P0002' || code === '42501') {
    return <AccessDenied variant="notFound" title={t('page.notFound', 'Payment request not found')} sub={t('page.notFoundText', 'It does not exist, or you cannot open it.')} backLabel={backLabel} onBack={back} />;
  }
  if (!detail) return <RecordPageState read={read} backLabel={backLabel} onBack={back} testId="payment-request" error={{ title: t('page.loadFailed', 'The request could not be loaded'), sub: t('page.loadFailedText', 'Check your connection and try again.') }} />;
  if (detail.may.edit) return <EditRequest key={`${detail.request.id}:${detail.request.status}:${saves}`} detail={detail} onSaved={async () => { await read.refetch(); setSaves((n) => n + 1); }} />;
  return <RequestRecord key={detail.request.id} detail={detail} />;
};

const nameOf = (detail: PaymentRequestDetail, untitled: string): string => detail.request.description ?? untitled;

/** The confirmation of a cancel, and the menu entry that opens it. Null while the person may not cancel. */
function useCancelRequest(detail: PaymentRequestDetail): { item: RecordMenuItem | null; dialog: React.ReactNode } {
  const { t } = useTranslation('paymentRequests');
  const { toast } = useToast();
  const refusalOf = useRefusalText();
  const { cancel } = usePaymentRequestMutations();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = nameOf(detail, t('page.untitled', 'Request without a description'));
  const confirm = async () => {
    setError(null);
    try {
      await cancel.mutateAsync({ id: detail.request.id });
      setOpen(false);
      toast(t('page.cancelled', 'Request cancelled'), name, 'success');
    } catch (err) { const { headline, detail: more } = refusalOf(err); setError([headline, more].filter(Boolean).join(' ')); }
  };
  return {
    item: detail.may.cancel ? { key: 'cancel', label: t('page.cancel', 'Cancel the request'), onSelect: () => { setError(null); setOpen(true); }, danger: true } : null,
    dialog: <ConfirmDialog open={open} tone="destructive" title={t('page.cancelTitle', 'Cancel {{name}}?', { name })} loading={cancel.isPending} error={error}
      description={t('page.cancelText', 'Open steps close and the checkers are told. Files and history stay. A cancelled request cannot be opened again.')}
      confirmLabel={t('page.cancel', 'Cancel the request')} cancelLabel={t('page.keep', 'Keep it')} onConfirm={() => void confirm()} onCancel={() => setOpen(false)} />,
  };
}

/** A saved draft or a returned request, as its form. */
const EditRequest: React.FC<{ detail: PaymentRequestDetail; onSaved: () => Promise<void> }> = ({ detail, onSaved }) => {
  const { t } = useTranslation('paymentRequests');
  const navigate = useNavigate();
  const { request } = detail;
  const context = usePaymentRequestContext({ procurementId: request.procurement_id && !request.purchase_made_by_request ? request.procurement_id : undefined });
  const cancel = useCancelRequest(detail);
  const returned = request.status === 'returned';
  return (
    <>
      <RequestFormEditor context={context.data} detail={detail} title={returned ? nameOf(detail, t('form.title', 'Request payment')) : t('form.title', 'Request payment')}
        action={cancel.item && <RecordMenu items={[cancel.item]} ariaLabel={t('page.actions', 'Actions of the request')} />}
        top={returned ? (form) => <ReturnedForm detail={detail} form={form} /> : undefined}
        onCancel={() => navigate(LIST)} onSaved={onSaved} onSent={onSaved} />
      {cancel.dialog}
    </>
  );
};

const Facts: React.FC<{ facts: { label: string; value: React.ReactNode }[] }> = ({ facts }) => (
  <dl className="flex flex-wrap gap-x-10 gap-y-3 max-sm:flex-col max-sm:gap-y-2">
    {facts.map((f) => (
      <div key={f.label} className="min-w-0 max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-4">
        <dt className="text-sm text-muted-foreground">{f.label}</dt><dd className="break-words text-sm font-medium text-foreground max-sm:text-end">{f.value}</dd>
      </div>
    ))}
  </dl>
);

/** A link among the facts. On a phone it is as tall as a finger. */
const FACT_LINK = 'text-primary-text hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center';
/** The amber of a step that waits, as the step strip shows it. */
const WAITING_NOTICE = 'border-warning/25 bg-waiting-surface';
/** One notice above the request, with room for a button beside it. Its text never gets narrower than its longest word. */
const NOTICE_ROW = 'mb-4 flex flex-wrap items-center gap-3';
const NOTICE_SIZE = 'min-w-0 flex-[1_1_18rem] [&>div]:min-w-auto';
const PAGE_NOTICE = {
  plain: { tone: 'plain', density: 'roomy', foreground: true, role: 'status', className: NOTICE_SIZE },
  warning: { tone: 'warning', density: 'roomy', foreground: true, role: 'status', className: cn(NOTICE_SIZE, WAITING_NOTICE) },
} as const;

/** The facts of the invoice. A phone shows them without a heading, because its top bar and its header name the request. */
const FactsCard: React.FC<{ phone: boolean; title: string; children: React.ReactNode }> = ({ phone, title, children }) => (phone
  ? <Card role="region" aria-label={title}><CardPad>{children}</CardPad></Card>
  : <RecordSection title={title}>{children}</RecordSection>);

type RequestFile = PaymentRequestDetail['files'][number];
/** The width from which the file of a check fits beside the check. Below it the person opens a file when they need it. */
const FILE_BESIDE = 1360;

/** The file that a check starts with: the tax document for the tax check, the first document after the invoice for the document check, and the invoice for an approval. */
function firstFileOf({ documents, files }: PaymentRequestDetail, step: PaymentRequestStep): RequestFile | undefined {
  const filled = documents.filter((d) => d.file_ids.length > 0);
  const document = (step === 'tax' ? filled.find((d) => d.tax_document) : step === 'documents' ? filled.slice(1).find((d) => !d.tax_document) : undefined) ?? filled[0];
  return files.find((f) => f.id === document?.file_ids[0]);
}
const lowerFirst = (text: string) => text.charAt(0).toLocaleLowerCase() + text.slice(1);

/** A request that the reader follows or checks. */
const RequestRecord: React.FC<{ detail: PaymentRequestDetail }> = ({ detail }) => {
  const { t } = useTranslation(['paymentRequests', 'paymentRequestsSteps', 'common']);
  const navigate = useNavigate();
  const phone = !useIsDesktop(640);
  const me = useAuth().currentUser?.id;
  const can = usePermission();
  const cancel = useCancelRequest(detail);
  const moveRoute = useMoveRoute(detail);
  const { request, holders, may } = detail;
  const [chosen, setChosen] = useState<RequestFile | null>(null);
  const fileBeside = useIsDesktop(FILE_BESIDE);
  const backLabel = t('setting.name', 'Payment requests');
  const name = nameOf(detail, t('page.untitled', 'Request without a description'));
  const currency = request.currency ?? '';
  const money = (value: number | null) => (value === null || !currency ? '—' : formatCurrency(value, currency));
  const invoice = requestMoney(request);
  const total = request.amount === null ? null : invoice.total;
  const nobody = detail.stuck;
  const myStep = heldStep(detail)?.step;
  // The bill waits for the connected system. When that system refused it or made another amount, `StepMessages` says so.
  const creatingInvoice = request.status === 'approved' && request.bill_state === 'to_push' && (detail.bill_push === null || detail.bill_push.state === 'waiting');
  // With no person for the step, the badge names the state and the notice names the step.
  const badge = pageBadge({
    status: request.status, waiting: nobody ? [] : holders, paymentState: detail.paid_amount > 0 ? (total !== null && detail.paid_amount >= total ? 'paid' : 'part_paid') : null,
    paused: detail.paused, creatingInvoice, phoneStep: phone ? myStep : undefined,
  }, t);
  const viewed = chosen ?? (myStep && fileBeside ? firstFileOf(detail, myStep) : undefined);
  const isRequester = request.requester_id === me;
  const closing = [...detail.events].sort((a, b) => b.at.localeCompare(a.at)).find((e) => e.kind === request.status);
  const closedByPurchase = closing && typeof closing.data === 'object' && closing.data !== null && !Array.isArray(closing.data) && closing.data.reason === 'purchase_cancelled';
  const purchaseLink = (text: string) => <Link to={`/procurement/${request.procurement_id}`} className={FACT_LINK}>{text}</Link>;

  const orList = (names: string[]) => (names.length > 0 ? t('page.orOthers', ' or {{names}}', { names: names.join(', ') }) : '');
  // The holder reads their own step. Everybody else reads each open step with its people.
  const holderLine = request.status === 'waiting' ? holders.filter((h) => !myStep || h.step === myStep).map((h) => {
    const step = t(`step.${h.step}`, h.step);
    const since = t('page.since', ', since {{date}}.', { date: formatDay(h.opened_at) });
    return (
      <div key={h.step} data-testid="request-holder" className="flex items-start gap-2 text-sm text-foreground">
        <Icon name="user" aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <span>{h.holders.length === 0 ? t('page.noHolder', '{{step}}: no other approver.', { step })
          : myStep ? <>{t('page.waitsForLead', 'Waiting for')} <strong className="font-semibold">{t('page.you', 'you')}</strong>{h.step === 'fast_track' ? orList(h.holders.filter((p) => p.id !== me).map((p) => p.name ?? '')) : t('page.forStep', ' for the {{step}}', { step: lowerFirst(step) })}{since}</>
            : <>{t('page.waitsFor', '{{step}}: waiting for', { step })} <strong className="font-semibold">{formatList(h.holders.map((p) => p.name ?? ''))}</strong>{since}</>}
          {(myStep === 'finance' || myStep === 'fast_track') && <> {may.record_match_lines && `${t('page.alsoLines', 'The document check is off, so you also enter the invoice lines.')} `}{t('page.cannotPay', 'After you approve, you cannot record its payment.')}</>}</span>
      </div>
    );
  }) : [];
  // A phone gives the holder a notice of its own: the step, then the person. The person who decides needs no such notice.
  const phoneHolders = request.status === 'waiting' && !myStep ? holders.filter((h) => h.holders.length > 0) : [];
  const supplierName = request.supplier_name ?? request.new_supplier_name;
  const asker = request.requester_name && <span>{t('page.askedBy', 'Requested by')} <strong className="font-semibold text-foreground">{request.requester_name}</strong>, {formatDay(request.sent_at ?? request.created_at)}</span>;

  const stats: PageStat[] = [
    { label: t('term.supplier', 'Supplier'), value: supplierName ?? '—' },
    { label: t('term.project', 'Project'), value: request.project_id ? <Link to={`/projects/${request.project_id}`} className={FACT_LINK}>{request.project_name ?? '—'}</Link> : t('term.overhead', 'Overhead') },
    ...(request.procurement_id ? [{ label: t('form.purchase', 'Purchase'), value: purchaseLink(request.procurement_title ?? request.procurement_code ?? t('form.purchase', 'Purchase')) }] : []),
    { label: t('page.invoiceAmount', 'Invoice amount'), value: money(total), figure: true },
    ...(request.wanted_payment_date ? [{ label: t('page.wanted', 'Wanted by'), value: formatDay(request.wanted_payment_date) }] : []),
  ];
  const invoiceFacts = [
    request.invoice_number ? { label: t('term.invoiceNumber', 'Invoice number'), value: request.invoice_number } : { label: t('form.noNumberKind', 'Type of document'), value: request.no_number_kind ?? '—' },
    { label: t('term.invoiceDate', 'Invoice date'), value: request.invoice_date ? formatDay(request.invoice_date) : '—' },
    // The amounts of a check stand in its own card. That card has no tax for the project approver on a phone.
    ...(myStep && myStep !== 'documents' ? [] : [
      { label: t('page.beforeTax', 'Before tax'), value: money(request.amount === null ? null : invoice.net) },
    ]),
    ...(myStep && myStep !== 'documents' && !(phone && myStep === 'project') ? [] : [{ label: t('page.vat', 'VAT'), value: money(invoice.tax) }]),
    { label: t('term.category', 'Budget category'), value: request.budget_category ? budgetCategoryLabel(request.budget_category, t) : '—' },
    ...(request.payment_channel_name ? [{ label: t('term.channel', 'Payment channel'), value: request.payment_channel_name }] : []),
  ];
  const documentRows = detail.documents.length + detail.files.length === 0
    ? <p className="px-[var(--space-content-inset)] pb-3 text-sm text-muted-foreground">{t('documents.noneRequired', 'No document is required for this request.')}</p>
    : <RequiredDocumentRows documents={detail.documents} files={detail.files} requestId={request.id} canEdit={false} onView={setChosen} openFileId={viewed?.id} />;
  const viewedDocument = viewed && detail.documents.find((d) => d.file_ids.includes(viewed.id))?.name;
  const count = (n: number) => <span className="text-sm text-muted-foreground">{n}</span>;
  const steps = request.origin !== 'imported' && <RecordSection title={t('page.steps', 'Steps')}><StepStrip detail={detail} short={!myStep} /></RecordSection>;

  const settingsLink = <Link to={STEP_SETTINGS_PATH} className={buttonClasses('outline', 'sm')}>{t('page.openStepSettings', 'Open the step settings')}</Link>;
  const checkers = [...new Set(holders.flatMap((h) => h.holders.map((p) => p.name ?? '')))];
  const ownText = checkers.length > 1 ? t('page.ownTextOthers', '{{name}} or another checker checks it.', { name: checkers[0] }) : t('page.ownText', '{{names}} checks it.', { names: checkers[0] });
  const notices = (
    <>
      {request.status === 'cancelled' && closedByPurchase && (
        <div className={NOTICE_ROW}>
          <StatusNotice {...PAGE_NOTICE.plain} icon={<Icon name="info" aria-hidden />} title={t('page.purchaseCancelledTitle', 'This request was cancelled because its purchase was cancelled')}>
            <p>{t('page.purchaseCancelledBy', '{{name}} cancelled', { name: closing?.actor_name ?? 'PMO' })} {purchaseLink(request.procurement_title ?? request.procurement_code ?? t('form.purchase', 'Purchase'))} {t('page.purchaseCancelledOn', 'on {{date}}. Files and history stay. If the invoice must still be paid, ask again from a new purchase.', { date: formatDay(closing!.at) })}</p>
          </StatusNotice>
        </div>)}
      {request.status === 'rejected' && (
        <div className={NOTICE_ROW}>
          <StatusNotice {...PAGE_NOTICE.plain} icon={<Icon name="info" aria-hidden />} title={t('page.rejectedTitle', 'The project approver rejected the purchase without an order')}>
            <p>{closing?.comment && <>{t('term.reason', 'Reason')}: “{closing.comment}” </>}{t('page.rejectedText', 'This request is closed and cannot be sent again.')}</p>
          </StatusNotice>
        </div>)}
      {nobody && (can('manage', 'paymentRequest')
        ? <div className={NOTICE_ROW}>
            <StatusNotice {...PAGE_NOTICE.warning} icon={<Icon name="user" aria-hidden />} title={t('page.stuckAdminTitle', 'No person can take this step')}>
              <p>{t('page.stuckAdminText', 'The last approver is no longer active. Name a person in the step settings. The request then opens for that person.')}</p>
            </StatusNotice>
            {settingsLink}
          </div>
        : <div className={NOTICE_ROW}>
            <StatusNotice {...PAGE_NOTICE.warning} icon={<Icon name="alert" aria-hidden />} title={t('page.stuckTitle', 'This request waits for another approver')}>
              <p>{isRequester ? t('page.stuckText', 'You are the only person who holds this step. An Admin was told and must name another person.') : t('page.stuckOtherText', 'No person holds this step. An Admin was told and must name one.')}</p>
            </StatusNotice>
          </div>)}
      {request.status === 'waiting' && request.handling !== 'fast_track' && isRequester && !nobody && holders.some((h) => h.holders.length > 0) && can('reassign', 'paymentRequest') && (
        <div className={NOTICE_ROW}>
          <StatusNotice {...PAGE_NOTICE.plain} icon={<Icon name="lock" aria-hidden />} title={t('page.ownTitle', 'You asked for this payment')}>
            <p>{ownText}</p>
          </StatusNotice>
        </div>)}
      {creatingInvoice && (
        <div className={NOTICE_ROW}>
          <StatusNotice {...PAGE_NOTICE.warning} icon={<Icon name="info" aria-hidden />} title={t('page.erpTitle', 'The invoice is being created in the ERP')}>
            <p>{t('page.erpText', 'The invoice links itself to this request when it is ready. The payment waits for it.')}</p>
          </StatusNotice>
        </div>)}
      <NoReceipts detail={detail} className="mb-4" />
    </>
  );

  const maySetReference = may.set_reference && can('pay', 'paymentList');
  const facts = (
    <FactsCard phone={phone} title={myStep === 'documents' ? t('page.filledIn', 'Filled in by the requester') : t('form.invoice', 'Invoice')}>
      <Facts facts={phone ? [...(myStep && myStep !== 'documents' ? [] : stats.filter((s) => s.figure)), ...invoiceFacts, ...stats.filter((s) => !s.figure && !(myStep === 'project' && s.label === t('page.wanted', 'Wanted by')))] : invoiceFacts} />
      {(maySetReference || detail.references.request !== null) && <div className="mt-4"><ReferenceField entity="request" entityId={request.id} reference={detail.references.request} canEdit={maySetReference} /></div>}
    </FactsCard>
  );
  const documents = phone && !myStep
    ? <DisclosurePanel endArrow spacious label={t('term.documents', 'Documents')} trailing={count(detail.documents.length)}><div className="-mx-4 mt-2">{documentRows}</div></DisclosurePanel>
    : <RecordSection flush title={t('term.documents', 'Documents')}>{documentRows}</RecordSection>;
  const history = phone
    ? <DisclosurePanel endArrow spacious label={t('term.history', 'History')} trailing={count(historyOf(detail, () => 1).length)}><div className="-mx-4 mt-2"><RequestHistory detail={detail} onView={setChosen} /></div></DisclosurePanel>
    : <RecordSection flush title={t('term.history', 'History')}><RequestHistory detail={detail} onView={setChosen} /></RecordSection>;
  const mayCancelPaused = detail.paused && cancel.item !== null;

  return (
    <div data-testid="payment-request-record" className="max-sm:pb-[var(--mobile-action-bar-height,0px)]">
      <RecordShell
        headerCard
        parentInBreadcrumb
        trail={[{ label: backLabel, href: LIST }, { label: name }]}
        back={{ label: backLabel, onBack: () => navigate(LIST), className: 'hidden max-[920px]:block', phoneOnly: false }}
        items={[{ value: 'overview', label: t('page.overview', 'Overview') }]} value="overview" onChange={() => {}} ariaLabel={t('page.overview', 'Overview')} idBase="payment-request"
        sideFrom="compact"
        sideTop={viewed ? <FileViewer file={viewed} title={viewedDocument} pinned={Boolean(myStep) && fileBeside} onClose={() => setChosen(null)} /> : undefined}
        sidePanel={phone || myStep ? undefined : history}
        beforeTabs={<PausedNotice paused={detail.paused} action={mayCancelPaused && <Button variant="outline" className="max-sm:min-h-11" onClick={cancel.item!.onSelect}>{cancel.item!.label}</Button>} />}
        header={(
          <RecordHeader
            panelInset showAllStats actionsOnTitleRow clampNameOnMobile dockPrimaryOnMobile
            name={name}
            status={(
              <span className="flex flex-wrap items-center gap-2">
                {request.handling !== 'normal' && <StatusBadge tone="warning" icon={<></>}>{t(`handling.${request.handling}`, request.handling)}</StatusBadge>}
                <StatusPill variant={badge.variant} dot>{badge.label}</StatusPill>
              </span>
            )}
            meta={(
              <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
                {/* The number is one token that never breaks, so a long supplier name beside it wraps on its own. */}
                {((phone && supplierName) || request.number) && <span className="min-w-0">{phone && supplierName}{phone && supplierName && request.number && ' · '}{request.number && <span className="record-id">{request.number}</span>}</span>}
                {!phone && asker}
              </span>
            )}
            holder={!phone && holderLine.length > 0 ? <div className="flex flex-col gap-1">{holderLine}</div> : undefined}
            stats={phone ? undefined : stats}
            primaryAction={may.decide_step_id ? <StepActions detail={detail} /> : undefined}
            menuItems={[moveRoute.item, mayCancelPaused ? null : cancel.item].filter((item) => item !== null)}
            menuLabel={t('page.actions', 'Actions of the request')}
            band={phone ? undefined : <>{notices}{/* The cells reach the edges of the header card. */}<div className="-mx-4 -mb-3 overflow-hidden rounded-b-card border-t border-border first:-mt-[calc(0.75rem+1px)] empty:hidden"><StepStrip detail={detail} /></div></>}
          />
        )}
      >
        <div role="tabpanel" id={tabPanelId('payment-request', 'overview')} aria-labelledby={tabId('payment-request', 'overview')}>
          {phone && notices}
          {/* On a phone the person who decides starts with what they decide on. The badge names the step. */}
          {phone && phoneHolders.length > 0 && (
            <StatusNotice tone="warning" density="roomy" foreground role="note" className={cn('mb-[var(--space-panel-gap)]', WAITING_NOTICE)}>
              <div className="flex flex-col gap-2">{phoneHolders.map((h) => (
                <div key={h.step} data-testid="request-holder" className="flex items-start gap-2"><Icon name="user" aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><div><p className="font-semibold">{t(`step.${h.step}`, h.step)}</p><p>{t('page.holderWaits', 'Waiting for {{names}}, since {{date}}', { names: formatList(h.holders.map((p) => p.name ?? '')), date: formatDay(h.opened_at) })}</p></div></div>))}</div>
            </StatusNotice>)}
          <RecordStack>
            <TakeOver detail={detail} />
            {phone && !myStep && steps}
            {request.handling === 'fast_track' && <FastTrack detail={detail} />}
            {may.link_order && <LinkOrder detail={detail} />}
            <DocumentCheck detail={detail} onView={setChosen} openFileId={viewed?.id} files={!phone} />
            <TaxCheck detail={detail} />
            <FinanceApproval detail={detail} />
            {myStep === 'documents' ? <>{facts}{phone && documents}</> : myStep ? <>{documents}{facts}</> : <>{facts}{documents}</>}
            {(phone || myStep) && history}
            {phone && myStep && steps}
            {phone && asker && <p className="text-sm text-muted-foreground">{asker}</p>}
          </RecordStack>
        </div>
      </RecordShell>
      {cancel.dialog}
      {moveRoute.dialog}
    </div>
  );
};

/** `/payment-requests/:id`: one request (`usePaymentRequest`). It hosts the files of `steps/`, `RequestHistory`, `RequiredDocumentRows`, `FileViewer`, `PausedNotice` and `slots/ReferenceField`. Exported from `pages/Procurement.tsx`. */
export const PaymentRequestPage: React.FC = () => <StepEntryProvider><PaymentRequestPageContent /></StepEntryProvider>;
