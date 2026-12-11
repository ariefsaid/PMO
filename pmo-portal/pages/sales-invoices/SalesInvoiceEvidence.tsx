import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Button } from '@/src/components/blocks/ActionButton';
import { useSalesInvoiceEvidence, useIncomingPayments } from '@/src/hooks/useRevenue';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { displayAllocations } from '@/src/lib/revenue/receiptAllocation';
import { nativeLineName } from '@/src/lib/revenue/nativeInvoice';
import { formatCurrency, formatDay } from '@/src/lib/format';
import { useOdooRevenueCommands, useOdooRevenueCreditNotes } from '@/src/hooks/useOdooRevenue';
import { useOdooUnreachable } from '@/src/hooks/useOdooPurchase';
import { odooOutcome } from '@/src/lib/procurement/odooOutcome';
import { OdooOutcome } from '@/src/components/revenue/OdooOutcome';
import { OdooCaseStatus } from '../procurement/OdooCaseStatus';

/** The invoice record's evidence panel; `totals` (net · tax · total) closes it, under the lines they sum. */
type Payments = ReturnType<typeof useIncomingPayments>;
type EvidenceProps = { invoice: SalesInvoiceRow; odoo?: boolean; totals?: React.ReactNode };

// One receipt read per surface: the record page and the drawer each own the invoice-scoped
// `useIncomingPayments` call and hand it down, so this panel never mounts a second read.
export const SalesInvoiceEvidenceWithPayments: React.FC<EvidenceProps & { payments: Payments }> = ({ invoice, odoo = false, totals, payments }) => {
  const { t } = useTranslation();
  // The ERP evidence read serves the ERP tier only; an Odoo invoice has no lines to fetch, so it never shows a load error.
  const canFetchEvidence = !invoice.pmo_native && invoice.erp_docstatus !== null && !odoo;
  const evidence = useSalesInvoiceEvidence(invoice.id, canFetchEvidence);
  const [pendingTimedOut, setPendingTimedOut] = useState(false);
  const commands = useOdooRevenueCommands(invoice.id, odoo);
  const creditNotes = useOdooRevenueCreditNotes(invoice.id, odoo);
  const { unreachable } = useOdooUnreachable(odoo);
  const latestInvoiceCommand = (commands.data ?? []).find((command) => command.kind === 'sales-invoice');
  const outcome = odooOutcome({
    erpState: invoice.odoo_state,
    erpAttention: invoice.odoo_attention,
    erpReadAt: invoice.odoo_read_at,
    outboxState: latestInvoiceCommand?.state,
    outboxUpdatedAt: latestInvoiceCommand?.updatedAt,
    lastError: latestInvoiceCommand?.lastError,
  });
  useEffect(() => {
    if (!canFetchEvidence || !evidence.isPending) {
      setPendingTimedOut(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setPendingTimedOut(true), 3000);
    return () => window.clearTimeout(timer);
  }, [canFetchEvidence, evidence.isPending, invoice.id]);
  const paymentEvidence = useMemo(() => {
    const rows = (payments.data ?? []).filter((payment) =>
      payment.status !== 'Scheduled' && !payment.erp_cancelled_at && !payment.cancelled_at,
    );
    const allocations = rows.flatMap((payment) => {
      const reported = displayAllocations(payment, (id) => id === invoice.id ? invoice.si_number : null);
      return (reported ?? []).filter((allocation) =>
        allocation.invoice_id === invoice.id || Boolean(invoice.si_number && allocation.invoice_number === invoice.si_number),
      ).map((allocation) => ({ payment, allocation }));
    });
    return {
      allocations,
      hasUnknown: rows.some((payment) =>
        (payment.sales_invoice_id === invoice.id || (payment.allocation_details ?? []).some((allocation) => allocation.invoice_id === invoice.id))
        && displayAllocations(payment, (id) => id === invoice.id ? invoice.si_number : null) === null,
      ),
    };
  }, [invoice.id, invoice.si_number, payments.data]);

  const hasReceipts = payments.isError || paymentEvidence.allocations.length > 0 || paymentEvidence.hasUnknown;
  // The ONE lines render on the record page: native lines come from the invoice row, ERP lines from
  // the accounting-system evidence read. The approval preview below passes hideLines so the same
  // lines are not announced twice (the approvals panel keeps the preview as its own lines surface).
  const lines = invoice.pmo_native ? invoice.native_lines : canFetchEvidence ? evidence.data?.lines : null;
  return (
    <RecordSection headingId="invoice-evidence-heading" title={t('uxs17.billEvidence', 'Bill evidence')}>
      {odoo && (
        <div className="mb-4 space-y-3">
          {unreachable && <p role="status" className="text-control text-muted-foreground">{t('finance:odooOutcome.offlineAction', 'Odoo is unavailable. You can still view the last data PMO read; no new changes were sent from this screen.')}</p>}
          {/* An unsettled command is the Waiting on Odoo card's to show; this block carries what Odoo itself says about the invoice. */}
          {outcome && !latestInvoiceCommand && (
            <OdooOutcome outcome={outcome} sentTotal={invoice.odoo_sent_total != null ? { amount: invoice.odoo_sent_total, currency: invoice.currency } : null} />
          )}
          <OdooCaseStatus invoiceId={invoice.id} />
        </div>
      )}
      {canFetchEvidence && evidence.isPending && !pendingTimedOut ? (
        <p className="text-sm text-muted-foreground">{t('uxs17.evidenceLoading', 'Loading invoice evidence…')}</p>
      ) : canFetchEvidence && (evidence.isError || pendingTimedOut) ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted-foreground">{t('finance:receivables.evidenceLoadError', "Couldn't load the invoice lines from the accounting system.")}</p>
          <Button variant="outline" size="sm" onClick={() => void evidence.refetch()}>{t('uxs17.evidenceRetry', 'Retry invoice evidence')}</Button>
        </div>
      ) : odoo && !invoice.pmo_native ? null : (
        <div className="grid gap-5 sm:grid-cols-[minmax(0,2fr)_minmax(12rem,1fr)]">
          <div>
            {/* AC-991-001: the record's line list keeps its accessible "Line items" naming for a
                PMO-native invoice; an ERP invoice's accounting-system lines stay "Invoice lines". */}
            {invoice.pmo_native ? (
              <>
                <h3 className="text-sm font-medium">{t('financeCopy.lineItemsSection', 'Line items')}</h3>
                <ul className="mt-2 divide-y divide-border/70" aria-label={t('financeCopy.lineItemsSection', 'Line items')}>
                  {(lines ?? []).map((line, index) => (
                    <li key={`${line.item_code ?? 'line'}-${index}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
                      <span className="min-w-0 flex-1 break-words">
                        <span className="block">{nativeLineName(line, t) ?? t('uxs17.lineDescriptionUnavailable', 'Description not available')}</span>
                        {line.item_code && line.description && <span className="record-id">{line.item_code}</span>}
                      </span>
                      <span className="tabular text-right text-muted-foreground">
                        {line.qty == null ? '—' : line.qty}{' × '}{line.rate == null ? '—' : formatCurrency(line.rate, invoice.currency, { precision: 'minor' })}{' = '}
                        <span className="font-medium text-foreground">{line.amount == null ? '—' : formatCurrency(line.amount, invoice.currency, { precision: 'minor' })}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                {lines != null && lines.length === 0 ? null : <h3 className="text-sm font-medium">{t('uxs17.invoiceLines', 'Invoice lines')}</h3>}
                {lines == null ? (
                  <p className="mt-1 text-sm text-muted-foreground">{t('uxs17.linesUnknown', 'Line details are not available.')}</p>
                ) : lines.length === 0 ? null : (
                  <ul className="mt-2 divide-y divide-border/70">
                    {lines.map((line, index) => (
                      <li key={`${line.item_code ?? 'line'}-${index}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
                        <span className="min-w-0 flex-1 break-words">
                          <span className="block">{line.description ?? line.item_code ?? t('uxs17.lineDescriptionUnavailable', 'Description not available')}</span>
                          {line.item_code && line.description && <span className="record-id">{line.item_code}</span>}
                        </span>
                        <span className="tabular text-right text-muted-foreground">
                          {line.qty == null ? '—' : line.qty}{' × '}{line.rate == null ? '—' : formatCurrency(line.rate, invoice.currency, { precision: 'minor' })}{' = '}
                          <span className="font-medium text-foreground">{line.amount == null ? '—' : formatCurrency(line.amount, invoice.currency, { precision: 'minor' })}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
          {canFetchEvidence && evidence.data?.contact ? (
            <div>
              <h3 className="text-sm font-medium">{t('uxs17.billingContact', 'Billing contact')}</h3>
              <address className="mt-1 space-y-1 text-sm not-italic">
                {evidence.data.contact.name && <p>{evidence.data.contact.name}</p>}
                {evidence.data.contact.email && <p><a className="underline underline-offset-2" href={`mailto:${evidence.data.contact.email}`}>{evidence.data.contact.email}</a></p>}
                {evidence.data.contact.phone && <p><a className="underline underline-offset-2" href={`tel:${evidence.data.contact.phone}`}>{evidence.data.contact.phone}</a></p>}
              </address>
            </div>
          ) : null}
        </div>
      )}
      {hasReceipts && (
      <div className="mt-5 border-t border-border/70 pt-3">
        <h3 className="mb-1 text-sm font-medium">{t('uxs17.appliedReceipts', 'Applied receipts')}</h3>
        {payments.isError ? (
          <p className="text-sm text-muted-foreground">{t('uxs17.receiptsUnavailable', 'Applied receipt details are unavailable.')}</p>
        ) : paymentEvidence.allocations.length ? (
          <>
            <ul className="divide-y divide-border/70">
              {paymentEvidence.allocations.map(({ payment, allocation }, index) => {
                const amount = allocation.amount == null ? null : Number(allocation.amount);
                return (
                  <li key={`${payment.id}-${index}`} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 text-sm">
                    <span>{payment.ip_number ?? payment.reference_number ?? t('uxs17.receiptReferenceUnavailable', 'Receipt reference not recorded')}
                      {payment.date && <span className="ml-2 text-muted-foreground">{formatDay(payment.date)}</span>}
                    </span>
                    <span className="tabular">{amount == null || !Number.isFinite(amount) || !allocation.currency
                      ? t('uxs17.allocationAmountUnavailable', 'Applied amount not available')
                      : formatCurrency(amount, allocation.currency, { precision: 'minor' })}</span>
                  </li>
                );
              })}
            </ul>
            {paymentEvidence.hasUnknown && <p className="mt-2 text-sm text-muted-foreground">{t('uxs17.receiptsCoverageUnknown', 'Receipt allocations have not all been reported.')}</p>}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t('uxs17.receiptsCoverageUnknown', 'Receipt allocations have not all been reported.')}</p>
        )}
      </div>
      )}
      {odoo && creditNotes.data && creditNotes.data.length > 0 && (
        <div className="mt-5 border-t border-border/70 pt-3">
          <h3 className="mb-1 text-sm font-medium">{t('finance:odooOutcome.creditNotes', 'Credit notes')}</h3>
          <ul className="divide-y divide-border/70" aria-label={t('finance:odooOutcome.creditNotes', 'Credit notes')}>
            {creditNotes.data.map((note) => (
              <li key={note.id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
                <span className="min-w-0 break-words">
                  <span className="record-id text-foreground">{note.number}</span>
                  {note.date && <span className="ml-2 text-muted-foreground">{formatDay(note.date)}</span>}
                </span>
                <span className="tabular text-right">{note.amount == null || !note.currency ? t('finance:odooOutcome.amountUnavailable', 'Amount not available') : formatCurrency(note.amount, note.currency, { precision: 'minor' })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {odoo && creditNotes.isError && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">{t('finance:odooOutcome.creditNotesUnavailable', 'Credit notes could not be read right now.')}</p>
      )}
      {invoice.efaktur_number && (
        <dl className="mt-4 border-t border-border/70 pt-3 text-sm">
          <dt className="text-control font-medium text-muted-foreground">{t('finance:receivables.eFaktur', 'e-Faktur')}</dt>
          <dd className="mt-1 break-words">{invoice.efaktur_number}{invoice.efaktur_date ? ` · ${formatDay(invoice.efaktur_date)}` : ''}</dd>
        </dl>
      )}
      {odoo && (
        <dl className="mt-4 border-t border-border/70 pt-3 text-sm" data-testid="odoo-tax-document">
          <dt className="text-control font-medium text-muted-foreground">{t('finance:odooOutcome.taxDocument', 'Tax document')}</dt>
          <dd className="mt-1 text-sm text-muted-foreground">{invoice.efaktur_number
            ? t('finance:odooOutcome.taxDocumentRecorded', 'Odoo generates no tax document. The e-Faktur number recorded above stands.')
            : t('finance:odooOutcome.taxDocumentUnavailable', 'Tax documents are unavailable in Odoo.')}</dd>
        </dl>
      )}
      {totals != null && <div className="mt-5 border-t border-border pt-3">{totals}</div>}
    </RecordSection>
  );
};
