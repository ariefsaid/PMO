import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { useAuth } from '@/src/auth/useAuth';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { DisclosurePanel } from '@/src/components/blocks/DisclosurePanel';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { cn } from '@/src/lib/ui/cn';
import { historyOf } from './requestHistoryEntries';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { Card, CardPad } from '@/src/components/blocks/Card';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { useToast } from '@/src/components/blocks/Toast';
import { RecordHeader, type PageStat } from '@/src/components/templates/RecordHeader';
import { RecordMenu, type RecordMenuItem } from '@/src/components/templates/RecordMenu';
import { RecordPageState } from '@/src/components/templates/RecordPageState';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { CreateShell } from '@/src/components/templates/CreateShell';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { usePaymentRequest, usePaymentRequestContext, usePaymentRequestMutations } from '@/src/hooks/useProcurementRecords';
import { usePermission } from '@/src/auth/usePermission';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { formatCurrency, formatDay, formatList } from '@/src/lib/format';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { useRefusalText } from '@/src/lib/refusals';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { FileViewer } from './FileViewer';
import { PausedNotice } from './PausedNotice';
import { RequestFormEditor } from './RequestFormEditor';
import { RequestHistory } from './RequestHistory';
import { RequiredDocumentRows } from './RequiredDocumentRows';
import { invoiceTotal } from './requestForm';
import { requestBadge } from './requestState';
import { ReferenceField } from './slots/ReferenceField';
import { DocumentCheck } from './steps/DocumentCheck';
import { FastTrack } from './steps/FastTrack';
import { FinanceApproval } from './steps/FinanceApproval';
import { LinkOrder } from './steps/LinkOrder';
import { ReturnedForm } from './steps/ReturnedForm';
import { StepActions } from './steps/StepActions';
import { heldStep, STEP_SETTINGS_PATH } from './steps/stepModel';
import { StepStrip } from './steps/StepStrip';
import { TakeOver } from './steps/TakeOver';
import { TaxCheck } from './steps/TaxCheck';

const LIST = '/payment-requests';

/** `/payment-requests/:id`: one request (`usePaymentRequest`). It hosts the files of `steps/`, `RequestHistory`, `RequiredDocumentRows`, `FileViewer`, `PausedNotice` and `slots/ReferenceField`. Exported from `pages/Procurement.tsx`. */
export const PaymentRequestPage: React.FC = () => {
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
  if (detail.may.edit && detail.request.status === 'returned') return <ReturnedRequest key={detail.request.id} detail={detail} />;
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

/** A returned request: the comment that came back, and the one form that corrects it and sends it again. */
const ReturnedRequest: React.FC<{ detail: PaymentRequestDetail }> = ({ detail }) => {
  const { t } = useTranslation('paymentRequests');
  const navigate = useNavigate();
  const phone = !useIsDesktop(640);
  const badge = requestBadge({ status: detail.request.status, waiting: [], paymentState: null }, t);
  const state = <span className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground"><StatusPill variant={badge.variant} dot>{badge.label}</StatusPill>{detail.request.number && <span className="record-id">{detail.request.number}</span>}</span>;
  return (
    <CreateShell backLabel={t('setting.name', 'Payment requests')} onBack={() => navigate(LIST)}>
      <PageHeader title={nameOf(detail, t('page.untitled', 'Request without a description'))} titleAddon={!phone && state} subtitleLine={phone && state} />
      <PausedNotice paused={detail.paused} />
      <ReturnedForm detail={detail} />
    </CreateShell>
  );
};

/** A saved draft, as its form. */
const EditRequest: React.FC<{ detail: PaymentRequestDetail; onSaved: () => Promise<void> }> = ({ detail, onSaved }) => {
  const { t } = useTranslation('paymentRequests');
  const navigate = useNavigate();
  const { request } = detail;
  const context = usePaymentRequestContext({ procurementId: request.procurement_id && !request.purchase_made_by_request ? request.procurement_id : undefined });
  const cancel = useCancelRequest(detail);
  return (
    <>
      <RequestFormEditor context={context.data} detail={detail} title={t('form.title', 'Request payment')}
        action={cancel.item && <RecordMenu items={[cancel.item]} ariaLabel={t('page.actions', 'Actions of the request')} />}
        onCancel={() => navigate(LIST)} onSaved={() => void onSaved()} onSent={() => void onSaved()} />
      {cancel.dialog}
    </>
  );
};

const Facts: React.FC<{ facts: { label: string; value: React.ReactNode; lead?: boolean }[] }> = ({ facts }) => (
  <dl className="flex flex-wrap gap-x-10 gap-y-3 max-sm:flex-col max-sm:gap-y-2">
    {facts.map((f) => (
      <div key={f.label} className="min-w-0 max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-4">
        <dt className="text-sm text-muted-foreground">{f.label}</dt><dd className={cn('break-words font-medium text-foreground max-sm:text-end', f.lead ? 'text-xl font-semibold tabular-nums' : 'text-sm')}>{f.value}</dd>
      </div>
    ))}
  </dl>
);

/** The amber of a step that waits, as the step strip shows it. */
const WAITING_NOTICE = 'border-warning/25 bg-waiting-surface';

/** The facts of the invoice. A phone shows them without a heading, because its top bar and its header name the request. */
const FactsCard: React.FC<{ phone: boolean; title: string; children: React.ReactNode }> = ({ phone, title, children }) => (phone
  ? <Card role="region" aria-label={title}><CardPad>{children}</CardPad></Card>
  : <RecordSection title={title}>{children}</RecordSection>);

/** A request that the reader follows or checks. */
const RequestRecord: React.FC<{ detail: PaymentRequestDetail }> = ({ detail }) => {
  const { t } = useTranslation(['paymentRequests', 'paymentRequestsSteps', 'common']);
  const navigate = useNavigate();
  const phone = !useIsDesktop(640);
  const me = useAuth().currentUser?.id;
  const can = usePermission();
  const cancel = useCancelRequest(detail);
  const { request, holders, may } = detail;
  const [viewed, setViewed] = useState<PaymentRequestDetail['files'][number] | null>(null);
  const backLabel = t('setting.name', 'Payment requests');
  const name = nameOf(detail, t('page.untitled', 'Request without a description'));
  const currency = request.currency ?? '';
  const money = (value: number | null) => (value === null || !currency ? '—' : formatCurrency(value, currency));
  const amount = request.amount === null ? null : Number(request.amount);
  const tax = Number(request.tax_amount ?? 0);
  const inclusive = request.tax_treatment === 'inclusive';
  const total = amount === null ? null : invoiceTotal({ amount: String(amount), taxAmount: String(tax), taxTreatment: inclusive ? 'inclusive' : 'exclusive' }) ?? (inclusive ? amount : amount + tax);
  const nobody = detail.stuck;
  // With no person for the step, the badge names the state and the notice names the step.
  const badge = requestBadge({ status: request.status, waiting: nobody ? [] : holders, paymentState: detail.paid_amount > 0 ? (total !== null && detail.paid_amount >= total ? 'paid' : 'part_paid') : null }, t);
  const myStep = heldStep(detail)?.step;
  const isRequester = request.requester_id === me;
  const closing = [...detail.events].sort((a, b) => b.at.localeCompare(a.at)).find((e) => e.kind === request.status);
  const closedByPurchase = closing && typeof closing.data === 'object' && closing.data !== null && !Array.isArray(closing.data) && closing.data.reason === 'purchase_cancelled';
  const purchaseLink = (text: string) => <Link to={`/procurement/${request.procurement_id}`} className="text-primary-text hover:underline">{text}</Link>;

  const holderLine = request.status === 'waiting' ? holders.map((h) => {
    const step = t(`step.${h.step}`, h.step);
    const mine = h.holders.some((p) => p.id === me) && may.decide_step_id !== null;
    return (
      <div key={h.step} data-testid="request-holder" className="flex items-start gap-2 text-sm text-foreground">
        <Icon name="user" aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <span>{h.holders.length === 0 ? t('page.noHolder', '{{step}}: no other approver.', { step })
          : mine ? t('page.waitsForYou', 'Waiting for you: {{step}}, since {{date}}.', { step, date: formatDay(h.opened_at) })
            : <>{t('page.waitsFor', '{{step}}: waiting for', { step })} <strong className="font-semibold">{formatList(h.holders.map((p) => p.name ?? ''))}</strong>{t('page.since', ', since {{date}}.', { date: formatDay(h.opened_at) })}</>}</span>
      </div>
    );
  }) : [];
  // A phone gives the holder a notice of its own: the step, then the person. The person who decides needs no such notice.
  const phoneHolders = request.status === 'waiting' && !myStep ? holders.filter((h) => h.holders.length > 0) : [];
  const supplierName = request.supplier_name ?? request.new_supplier_name;
  const asker = request.requester_name && <span>{t('page.askedBy', 'Requested by')} <strong className="font-semibold text-foreground">{request.requester_name}</strong>, {formatDay(request.sent_at ?? request.created_at)}</span>;

  const stats: PageStat[] = [
    { label: t('term.supplier', 'Supplier'), value: supplierName ?? '—' },
    { label: t('term.project', 'Project'), value: request.project_id ? <Link to={`/projects/${request.project_id}`} className="text-primary-text hover:underline">{request.project_name ?? '—'}</Link> : t('term.overhead', 'Overhead') },
    ...(request.procurement_id ? [{ label: t('form.purchase', 'Purchase'), value: purchaseLink(request.procurement_title ?? request.procurement_code ?? t('form.purchase', 'Purchase')) }] : []),
    { label: t('page.invoiceAmount', 'Invoice amount'), value: money(total), figure: true },
    ...(request.wanted_payment_date ? [{ label: t('page.wanted', 'Wanted by'), value: formatDay(request.wanted_payment_date) }] : []),
  ];
  // The panel of the decision gives these amounts already, beside the order.
  const amountsAbove = myStep === 'finance' || (myStep === 'project' && !phone);
  const beforeTax = { label: t('page.beforeTax', 'Before tax'), value: money(amount === null ? null : inclusive ? Math.round((amount - tax) * 100) / 100 : amount) };
  const wanted = t('page.wanted', 'Wanted by');
  // On a phone the project approver reads first what the decision needs.
  const deciding = phone && myStep === 'project';
  const decisionFacts = deciding ? [
    beforeTax,
    ...(detail.order_comparison ? [{ label: t('paymentRequestsSteps:amounts.unbilled', 'Received, not billed yet'), value: money(Math.max(0, Math.round((detail.order_comparison.received_value - detail.order_comparison.billed_total) * 100) / 100)) }] : []),
    ...stats.filter((s) => s.label === wanted),
  ] : [];
  const invoiceFacts = [
    request.invoice_number ? { label: t('term.invoiceNumber', 'Invoice number'), value: request.invoice_number } : { label: t('form.noNumberKind', 'Type of document'), value: request.no_number_kind ?? '—' },
    { label: t('term.invoiceDate', 'Invoice date'), value: request.invoice_date ? formatDay(request.invoice_date) : '—' },
    ...(amountsAbove || deciding ? [] : [beforeTax]),
    ...(amountsAbove ? [] : [{ label: t('page.vat', 'VAT'), value: money(tax) }]),
    { label: t('term.category', 'Budget category'), value: request.budget_category ? budgetCategoryLabel(request.budget_category, t) : '—' },
    ...(request.payment_channel_name ? [{ label: t('term.channel', 'Payment channel'), value: request.payment_channel_name }] : []),
  ];
  const steps = request.origin !== 'imported' && <RecordSection title={t('page.steps', 'Steps')}><StepStrip detail={detail} short={!myStep} /></RecordSection>;
  const documents = <RequiredDocumentRows documents={detail.documents} files={detail.files} requestId={request.id} canEdit={false} onView={setViewed} />;

  const notice = (tone: 'plain' | 'warning', icon: IconName, title: string, text: React.ReactNode, action?: React.ReactNode) => (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <StatusNotice tone={tone} density="roomy" layout="row" foreground role="status" className={cn('min-w-0 flex-[1_1_18rem]', tone === 'warning' && WAITING_NOTICE)}>
        <Icon name={icon} aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div><p className="font-semibold">{title}</p><p>{text}</p></div>
      </StatusNotice>
      {action}
    </div>
  );
  const settingsLink = <Link to={STEP_SETTINGS_PATH} className={buttonClasses('outline', 'sm')}>{t('page.openStepSettings', 'Open the step settings')}</Link>;
  const checkers = [...new Set(holders.flatMap((h) => h.holders.map((p) => p.name ?? '')))];
  const ownText = checkers.length > 1 ? t('page.ownTextOthers', '{{name}} or another checker checks it.', { name: checkers[0] }) : t('page.ownText', '{{names}} checks it.', { names: checkers[0] });
  const notices = (
    <>
      {request.status === 'cancelled' && closedByPurchase && notice('plain', 'info', t('page.purchaseCancelledTitle', 'This request was cancelled because its purchase was cancelled'),
        <>{t('page.purchaseCancelledBy', '{{name}} cancelled', { name: closing?.actor_name ?? 'PMO' })} {purchaseLink(request.procurement_title ?? request.procurement_code ?? t('form.purchase', 'Purchase'))} {t('page.purchaseCancelledOn', 'on {{date}}. Files and history stay. If the invoice must still be paid, ask again from a new purchase.', { date: formatDay(closing!.at) })}</>)}
      {request.status === 'rejected' && notice('plain', 'info', t('page.rejectedTitle', 'The project approver rejected the purchase without an order'),
        <>{closing?.comment && <>{t('term.reason', 'Reason')}: “{closing.comment}” </>}{t('page.rejectedText', 'This request is closed and cannot be sent again.')}</>)}
      {nobody && (can('manage', 'paymentRequest')
        ? notice('warning', 'user', t('page.stuckAdminTitle', 'No person can take this step'), t('page.stuckAdminText', 'The last approver is no longer active. Name a person in the step settings. The request then opens for that person.'), settingsLink)
        : notice('warning', 'alert', t('page.stuckTitle', 'This request waits for another approver'), isRequester ? t('page.stuckText', 'You are the only person who holds this step. An Admin was told and must name another person.') : t('page.stuckOtherText', 'No person holds this step. An Admin was told and must name one.')))}
      {request.status === 'waiting' && isRequester && !nobody && holders.some((h) => h.holders.length > 0) && can('reassign', 'paymentRequest') && notice('plain', 'lock', t('page.ownTitle', 'You asked for this payment'), ownText)}
    </>
  );

  return (
    <div data-testid="payment-request-record" className="max-sm:pb-[var(--mobile-action-bar-height,0px)]">
      <RecordShell
        headerCard
        parentInBreadcrumb
        trail={[{ label: backLabel, href: LIST }, { label: name }]}
        back={{ label: backLabel, onBack: () => navigate(LIST), className: 'hidden max-[920px]:block', phoneOnly: false }}
        items={[{ value: 'overview', label: t('page.overview', 'Overview') }]} value="overview" onChange={() => {}} ariaLabel={t('page.overview', 'Overview')} idBase="payment-request"
        sideFrom="compact"
        sideTop={viewed ? <FileViewer file={viewed} onClose={() => setViewed(null)} /> : undefined}
        sidePanel={phone ? undefined : <RecordSection flush title={t('term.history', 'History')}><RequestHistory detail={detail} /></RecordSection>}
        beforeTabs={<PausedNotice paused={detail.paused} />}
        header={(
          <RecordHeader
            panelInset showAllStats actionsOnTitleRow clampNameOnMobile dockPrimaryOnMobile
            name={name}
            status={<StatusPill variant={badge.variant} dot>{badge.label}</StatusPill>}
            meta={(
              <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
                {(phone || request.number) && <span className="record-id">{(phone ? [supplierName, request.number] : [request.number]).filter(Boolean).join(' · ')}</span>}
                {request.handling !== 'normal' && <StatusPill variant="warn">{t(`handling.${request.handling}`, request.handling)}</StatusPill>}
                {!phone && asker}
              </span>
            )}
            holder={!phone && holderLine.length > 0 ? <div className="flex flex-col gap-1">{holderLine}</div> : undefined}
            stats={phone ? undefined : stats}
            primaryAction={may.decide_step_id ? <StepActions detail={detail} /> : undefined}
            menuItems={cancel.item ? [cancel.item] : []}
            menuLabel={t('page.actions', 'Actions of the request')}
            band={phone ? undefined : <>{notices}{/* The cells reach the edges of the header card. */}<div className="-mx-4 -mb-3 overflow-hidden rounded-b-card border-t border-border first:-mt-[calc(0.75rem+1px)] empty:hidden"><StepStrip detail={detail} /></div></>}
          />
        )}
      >
        <div role="tabpanel" id={tabPanelId('payment-request', 'overview')} aria-labelledby={tabId('payment-request', 'overview')}>
          {phone && notices}
          <RecordStack>
            {phone && phoneHolders.length > 0 && (
              <StatusNotice tone="warning" density="roomy" foreground role="note" className={WAITING_NOTICE}>
                <div className="flex flex-col gap-2">{phoneHolders.map((h) => (
                  <div key={h.step} data-testid="request-holder" className="flex items-start gap-2"><Icon name="user" aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><div><p className="font-semibold">{t(`step.${h.step}`, h.step)}</p><p>{t('page.holderWaits', 'Waiting for {{names}}, since {{date}}', { names: formatList(h.holders.map((p) => p.name ?? '')), date: formatDay(h.opened_at) })}</p></div></div>))}</div>
              </StatusNotice>)}
            {phone && !myStep && steps}
            {(may.move_route || request.handling === 'fast_track') && <FastTrack detail={detail} />}
            <TakeOver detail={detail} />
            {may.link_order && <LinkOrder detail={detail} />}
            {myStep === 'documents' && <DocumentCheck detail={detail} onView={setViewed} />}
            {myStep === 'tax' && <TaxCheck detail={detail} />}
            {(myStep === 'finance' || myStep === 'project') && <FinanceApproval detail={detail} amountsInFacts={phone} />}
            <FactsCard phone={phone} title={t('form.invoice', 'Invoice')}>
              <Facts facts={phone ? [...stats.filter((s) => s.figure).map((s) => ({ ...s, lead: Boolean(myStep) })), ...decisionFacts, ...invoiceFacts, ...stats.filter((s) => !s.figure && !(deciding && s.label === wanted))] : invoiceFacts} />
              {may.set_reference && <div className="mt-4 empty:hidden"><ReferenceField entity="request" entityId={request.id} reference={null} canEdit /></div>}
            </FactsCard>
            {phone ? (
              <>
                {/* The project approver decides beside the files, so they are open. The document check shows them above. */}
                {myStep === 'project' ? <RecordSection flush title={t('term.documents', 'Documents')}>{documents}</RecordSection>
                  : myStep !== 'documents' && <DisclosurePanel endArrow spacious label={t('term.documents', 'Documents')} trailing={<span className="text-sm text-muted-foreground">{detail.documents.length}</span>}><div className="-mx-4 mt-2">{documents}</div></DisclosurePanel>}
                <DisclosurePanel endArrow spacious label={t('term.history', 'History')} trailing={<span className="text-sm text-muted-foreground">{historyOf(detail, () => 1).length}</span>}><div className="-mx-4 mt-2"><RequestHistory detail={detail} /></div></DisclosurePanel>
                {myStep && steps}
              </>
            ) : myStep !== 'documents' && <RecordSection flush title={t('term.documents', 'Documents')}>{documents}</RecordSection>}
            {phone && asker && <p className="text-sm text-muted-foreground">{asker}</p>}
          </RecordStack>
        </div>
      </RecordShell>
      {cancel.dialog}
    </div>
  );
};
