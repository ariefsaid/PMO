import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { usePermission } from '@/src/auth/usePermission';
import { TaxBasisLabel } from '@/src/components/blocks/figures';
import { Drawer, DrawerSection, DrawerTotals, type DrawerTotalRow } from '@/src/components/templates/Drawer';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill, type StatusVariant } from '@/src/components/blocks/StatusPill';
import { formatCurrency, formatDayYear } from '@/src/lib/format';
import { clientInvoiceDueNowCents, deriveArDueDate, retentionHeldCents } from '@/src/lib/repositories/revenueDisplay';
import { invoiceNumber } from '@/src/lib/revenue/nativeInvoice';
import type { IncomingPaymentRow, SalesInvoiceRow } from '@/src/lib/db/revenue';
import type { ProfileRow } from '@/src/lib/db/profiles';
import InvoiceStatusTimeline from './InvoiceStatusTimeline';
import { SalesInvoiceEvidenceWithPayments } from './SalesInvoiceEvidence';
import { useIncomingPayments } from '@/src/hooks/useRevenue';
import { salesInvoicePaymentFacts } from './salesInvoicePaymentFacts';

import { MenuButton, type RowMenuItem } from '@/src/components/templates/table';
/** The receivables embedded slide-over: one invoice's figures, timeline, evidence and row actions. */
const SalesInvoicePanelDrawer: React.FC<{
  panelInvoice: SalesInvoiceRow | null;
  panelPayments: IncomingPaymentRow[];
  profileRows: ProfileRow[];
  panelPrimary: { label: string; onClick: () => void } | null;
  invoiceStatus: (inv: SalesInvoiceRow) => { label: string; variant: StatusVariant };
  projectLabelOf: (inv: SalesInvoiceRow) => string | null | undefined;
  projectManagerNameOf: (inv: SalesInvoiceRow) => string;
  deliveryLabelOf: (inv: SalesInvoiceRow) => string;
  rowMenu: (inv: SalesInvoiceRow) => RowMenuItem[];
  odoo: boolean;
  onClose: () => void;
  onOpenFullInvoice: () => void;
  nestedOpen: boolean;
  loading: boolean;
  finalFocus?: React.ComponentProps<typeof Drawer>['finalFocus'];
}> = ({
  panelInvoice,
  panelPayments,
  profileRows,
  panelPrimary,
  invoiceStatus,
  projectLabelOf,
  projectManagerNameOf,
  deliveryLabelOf,
  rowMenu,
  odoo,
  onClose,
  onOpenFullInvoice,
  nestedOpen,
  loading,
  finalFocus,
}) => {
  const { t } = useTranslation();
  return (
    <Drawer
      open={Boolean(panelInvoice)}
      // N5: the title names the client; the amount lives in the figures below, so the title never wraps on money.
      title={panelInvoice ? panelInvoice.customer_name ?? t('finance:receivables.clientUnavailable', 'Client not recorded') : ''}
      subtitle={panelInvoice ? <span className="flex flex-wrap items-center gap-2">
        {invoiceNumber(panelInvoice) && <span className="record-id">{invoiceNumber(panelInvoice)}</span>}
        {projectLabelOf(panelInvoice) && <span className="text-control">{projectLabelOf(panelInvoice)}</span>}
      </span> : undefined}
      icon={<Icon name="doc" />}
      status={panelInvoice ? <StatusPill variant={invoiceStatus(panelInvoice).variant}>{invoiceStatus(panelInvoice).label}</StatusPill> : undefined}
      headerActions={panelInvoice ? <>
        {panelPrimary && <Button type="button" variant="primary" size="sm" onClick={panelPrimary.onClick}>{panelPrimary.label}</Button>}
        <Button type="button" variant="outline" size="sm" onClick={onOpenFullInvoice}>{t('finance:receivables.openFullRecord', 'Open full page')}</Button>
        <MenuButton items={rowMenu(panelInvoice)} ariaLabel={t('finance:receivables.rowActions', 'Invoice actions')} />
      </> : undefined}
      onClose={onClose}
      width="lg"
      loading={loading}
      nestedOpen={nestedOpen}
      finalFocus={finalFocus}
    >
      {panelInvoice && <SalesInvoicePanelContent invoice={panelInvoice} paymentsForTimeline={panelPayments} profileRows={profileRows}
        projectManagerNameOf={projectManagerNameOf} deliveryLabelOf={deliveryLabelOf} odoo={odoo} />}
    </Drawer>
  );
};


/** Mount the invoice-specific read only while the drawer has an invoice. */
function SalesInvoicePanelContent({ invoice: panelInvoice, paymentsForTimeline: panelPayments, profileRows, projectManagerNameOf, deliveryLabelOf, odoo }: {
  invoice: SalesInvoiceRow;
  paymentsForTimeline: IncomingPaymentRow[];
  profileRows: ProfileRow[];
  projectManagerNameOf: (invoice: SalesInvoiceRow) => string;
  deliveryLabelOf: (invoice: SalesInvoiceRow) => string;
  odoo: boolean;
}) {
  const { t } = useTranslation();
  const may = usePermission();
  const payments = useIncomingPayments(undefined, true, panelInvoice.id);
  const { amount: paidAmount, date: paidDate } = salesInvoicePaymentFacts(panelInvoice, payments);
  return (
    <div className="p-4 sm:p-5">
        {(() => {
          // C4: a field with nothing recorded is left out; an unknown open balance is said once, never shown as a dash.
          const due = deriveArDueDate(panelInvoice.invoice_date, panelInvoice.erp_payment_terms_days, panelInvoice.erp_due_date, panelInvoice.received_date);
          const outstandingUnknown = panelInvoice.erp_outstanding_amount == null && (panelInvoice.status === 'Unpaid' || panelInvoice.status === 'Submitted');
          const field = (key: string, label: string, value: React.ReactNode) => <div key={key}><dt className="text-control text-muted-foreground">{label}</dt><dd className="mt-1">{value}</dd></div>;
          const money: DrawerTotalRow[] = [];
          if (panelInvoice.amount != null) money.push({ label: <span className="flex flex-col"><span>{t('finance:receivables.amount', 'Amount')}</span><TaxBasisLabel treatment={panelInvoice.tax_treatment} showDetails taxRate={panelInvoice.tax_rate} taxBaseNumerator={panelInvoice.tax_base_numerator} taxBaseDenominator={panelInvoice.tax_base_denominator} /></span>, value: <span className="font-semibold">{formatCurrency(panelInvoice.amount, panelInvoice.currency, { precision: 'minor' })}</span> });
          // #2625 (ADR-0105): the retention still held is owed but not due until released; due now is the rest.
          if ((retentionHeldCents(panelInvoice) ?? 0) > 0) {
            money.push({ label: <span className="flex flex-col"><span>{t('finance:receivables.retentionHeldField', 'Retention held')}</span>
              {/* #3138: a release is scheduled on the claim; a PMO claim invoice carries the claim's id. */}
              {panelInvoice.pmo_native && panelInvoice.project_id && may('edit', 'billingStage') && <Link className="text-control font-medium text-primary-text hover:underline"
                to={`/projects/${panelInvoice.project_id}/contract?open=${encodeURIComponent(panelInvoice.id)}&openType=billingClaim`}>{t('finance:receivables.scheduleRelease', 'Schedule the release')}</Link>}</span>,
              value: formatCurrency((retentionHeldCents(panelInvoice) ?? 0) / 100, panelInvoice.currency, { precision: 'minor' }) });
            money.push({ label: t('finance:receivables.dueNow', 'Due now'), value: formatCurrency((clientInvoiceDueNowCents(panelInvoice) ?? 0) / 100, panelInvoice.currency, { precision: 'minor' }) });
          }
          if (panelInvoice.status === 'Paid') money.push({ label: t('finance:receivables.paidAmount', 'Amount paid'), value: paidAmount == null ? t('finance:receivables.paidAmountUnavailable', 'Not available in this view') : formatCurrency(paidAmount, panelInvoice.currency, { precision: 'minor' }) });
          if (panelInvoice.status !== 'Paid' && panelInvoice.erp_outstanding_amount != null) money.push({ label: t('finance:receivables.outstanding', 'Outstanding · tax included'), value: formatCurrency(panelInvoice.erp_outstanding_amount, panelInvoice.currency, { precision: 'minor' }), strong: true });
          return <>
            {money.length > 0 && <DrawerSection title={t('finance:receivables.panelAmounts', 'Amounts')}>
              <DrawerTotals rows={money} />
              {outstandingUnknown && <p className="mt-3 text-control text-muted-foreground">{t('finance:receivables.outstandingUnknown', 'The outstanding balance is not known yet: the accounting system has not reported it for this invoice.')}</p>}
            </DrawerSection>}
            <DrawerSection title={t('finance:receivables.panelDetails', 'Details')}>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                {panelInvoice.status === 'Paid' && field('paidDate', t('financeCopy.paymentDateLabel', 'Payment date'), paidDate ? formatDayYear(paidDate) : t('finance:receivables.paymentDateUnavailable', 'Payment date not available'))}
                {panelInvoice.status !== 'Paid' && due && field('due', t('finance:receivables.dueDate', 'Due date'), formatDayYear(due))}
                {panelInvoice.invoice_date && field('invoiceDate', t('finance:receivables.invoiceDate', 'Invoice date'), formatDayYear(panelInvoice.invoice_date))}
                {panelInvoice.erp_payment_terms_days != null && field('terms', t('finance:receivables.paymentTerms', 'Terms'), t('finance:receivables.paymentTermsDays', '{{count}} days', { count: panelInvoice.erp_payment_terms_days }))}
                {field('projectManager', t('finance:receivables.projectManager', 'Project manager'), projectManagerNameOf(panelInvoice))}
                {/* #2442: this drawer states every date with its year (the list keeps the short form), so the
                    delivery date matches its neighbours; the non-date delivery states come from the shared label. */}
                {field('delivery', t('finance:receivables.delivery', 'Delivery'), panelInvoice.received_date
                  ? t('finance:receivables.deliveryReceived', 'Delivered {{date}}', { date: formatDayYear(panelInvoice.received_date) })
                  : deliveryLabelOf(panelInvoice))}
                {panelInvoice.efaktur_number && field('efaktur', t('finance:receivables.eFaktur', 'e-Faktur'), `${panelInvoice.efaktur_number}${panelInvoice.efaktur_date ? ` · ${formatDayYear(panelInvoice.efaktur_date)}` : ''}`)}
              </dl>
            </DrawerSection>
          </>;
        })()}
        <DrawerSection><InvoiceStatusTimeline invoice={panelInvoice} payments={panelPayments} profiles={profileRows} /></DrawerSection>
        <DrawerSection><SalesInvoiceEvidenceWithPayments invoice={panelInvoice} odoo={odoo} payments={payments} /></DrawerSection>
    </div>
  );
}

export default SalesInvoicePanelDrawer;
