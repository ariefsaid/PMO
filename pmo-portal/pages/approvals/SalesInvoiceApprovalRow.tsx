import { InlinePreviewPanel } from '@/src/components/blocks/InlinePreviewPanel';
import React, { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TaxBasisLabel } from '@/src/components/blocks/figures';
import { ApprovalRow } from '@/src/components/blocks/ApprovalRow';
import { ProjectNameLink } from '@/src/components/blocks/ProjectNameLink';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useInvoiceProjectOptions } from '@/src/hooks/useFkOptions';
import { useProfileNames } from '@/src/hooks/useProfileNames';
import { formatCurrency, formatCurrencyCents, formatDay, formatNumberExact } from '@/src/lib/format';
import FxEquivalent from '@/src/components/fx/FxEquivalent';
import { invoiceGross, invoiceNet, nativeInvoiceSummary, nativeLineName } from '@/src/lib/revenue/nativeInvoice';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { FIGURE_LINE_CLASS } from '@/src/components/blocks/figures';

const EYEBROW = 'text-control font-semibold text-muted-foreground';

/**
 * I-1 (#784, FR-NAR-006): what the approver reads before approving a PMO draft — project, customer, customer PO, who
 * raised it, every line, and net / tax / total due. Display only; migration 0275 fixed every figure at creation.
 */
export const SalesInvoiceApprovalPreview: React.FC<{
  inv: SalesInvoiceRow;
  showFx?: boolean;
  hideLines?: boolean;
  /** Record-only movement of facts into the shared record header. */
  hideProject?: boolean;
  hideInvoiceDate?: boolean;
  /** Record-only: the remaining facts (customer PO, raised by, draft number) live in the record header. */
  hideFacts?: boolean;
}> = ({ inv, showFx = false, hideLines = false, hideProject = false, hideInvoiceDate = false, hideFacts = false }) => {
  const { t } = useTranslation();
  const { data: projects } = useInvoiceProjectOptions();
  const { data: profiles } = useProfileNames(!hideFacts && inv.pmo_native === true);
  const projectName = useMemo(() => projects?.find((p) => p.value === inv.project_id)?.contractualName ?? null, [projects, inv.project_id]);
  const authorName = useMemo(() => profiles?.find((p) => p.id === inv.author_user_id)?.full_name ?? null, [profiles, inv.author_user_id]);
  const money = (n: number | null) => (n != null ? formatCurrency(n, inv.currency, { precision: 'minor' }) : '—');
  const net = invoiceNet(inv);
  const lines = inv.native_lines ?? [];

  const facts: Array<{ label: string; value: React.ReactNode }> = [
    ...(!hideProject ? [{ label: t('financeCopy.project', 'Project'), value: <ProjectNameLink projectId={inv.project_id} name={projectName} className="text-control" /> }] : []),
    // The record page (showFx) already headlines the customer; the approval card still names it.
    ...(showFx ? [] : [{ label: t('financeCopy.customer', 'Customer'), value: inv.customer_name ?? '—' }]),
    ...(!hideInvoiceDate && !inv.pmo_native && inv.invoice_date ? [{ label: t('finance:receivables.invoiceDate', 'Invoice date'), value: formatDay(inv.invoice_date) }] : []),
    ...(inv.pmo_native || inv.reference_number ? [{ label: t('financeCopy.customerPO', 'Customer PO'), value: inv.reference_number ?? '—' }] : []),
    ...(inv.pmo_native ? [{ label: t('approvals.salesInvoices.raisedBy', 'Raised by'), value: authorName ?? '—' }] : []),
    ...(!inv.pmo_native && inv.status === 'Draft' && !inv.si_number ? [{ label: t('finance:financeCopy.invoiceNumber', 'Invoice number'), value: t('finance:financeCopy.odooDraftNumber', 'Draft — Odoo assigns the number on approval') }] : []),
  ];

  return (
    <div className="space-y-3">
      {!hideFacts && <dl className="grid gap-2 sm:grid-cols-2">
        {facts.map((f) => (
          <div key={f.label} className="min-w-0 rounded-lg border border-border/70 px-3 py-2">
            <dt className={EYEBROW}>{f.label}</dt>
            <dd title={f.label === t('financeCopy.project', 'Project') ? projectName ?? undefined : undefined} className="mt-1 break-words text-control font-medium">{f.value}</dd>
          </div>
        ))}
      </dl>}

      {(inv.pmo_native || Boolean(lines.length)) && !hideLines ? (
        <section>
          <h3 className={`mb-2 ${EYEBROW}`}>{t('financeCopy.lineItemsSection', 'Line items')}</h3>
          <ul className="space-y-1.5" aria-label={t('financeCopy.lineItemsSection', 'Line items')}>
            {lines.map((line, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-lg border border-border/70 px-3 py-2 text-control">
                {/* The line text wraps rather than truncates: the approver must read every word of what is billed. */}
                <span className="min-w-[12rem] flex-1 break-words">
                  <span className="block">{nativeLineName(line, t) ?? '—'}</span>
                  {line.description && line.item_code && (
                    <span className="block record-id">{line.item_code}</span>
                  )}
                </span>
                <span className="ml-auto shrink-0 tabular text-muted-foreground">
                  {/* #2089: the quantity renders in the viewer's locale, grouped. */}
                  {formatNumberExact(line.qty)} × {money(line.rate)} ={' '}
                  <span className={`${FIGURE_LINE_CLASS} font-medium text-foreground`}>{money(line.amount)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : !inv.pmo_native ? (
        showFx ? null : (
          <p className="text-sm text-muted-foreground">
            {t('finance:financeCopy.erpLineItemsStoredExternally', 'Line items are kept in the accounting system for this invoice.')}
          </p>
        )
      ) : null}

      <dl className="space-y-1 text-control">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">{t('approvals.salesInvoices.net', 'Net (before tax)')}</dt>
          <dd className={`${FIGURE_LINE_CLASS} text-right`}>
            {money(net)}
            {showFx && <FxEquivalent amount={net} currency={inv.currency} date={inv.invoice_date} />}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">{t('approvals.salesInvoices.tax', 'Tax')}</dt>
          <dd className="flex flex-wrap items-baseline justify-end gap-x-1.5 tabular">
            <TaxBasisLabel treatment={inv.tax_treatment} taxRate={inv.tax_rate} taxBaseNumerator={inv.tax_base_numerator} taxBaseDenominator={inv.tax_base_denominator} showDetails={false} />
            <span className={FIGURE_LINE_CLASS}>{money(inv.tax_amount)}</span>
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 border-t border-border pt-1 font-semibold">
          {/* #2345 row 2: on a PAID invoice nothing is due any more — the gross reads as the invoice
              total (the catalogue's existing word for it, en "Invoice total" / id "Total invoice",
              finance:receivables.invoiceTotal); before approval/unpaid it stays "Total due". The
              figure itself never changes. */}
          <dt>{inv.status === 'Paid'
            ? t('finance:receivables.invoiceTotal', 'Invoice total')
            : t('approvals.salesInvoices.gross', 'Total due')}</dt>
          <dd className={`${FIGURE_LINE_CLASS} text-right`}>
            {money(invoiceGross(inv))}
            {showFx && <FxEquivalent amount={invoiceGross(inv)} currency={inv.currency} date={inv.invoice_date} />}
          </dd>
        </div>
      </dl>
    </div>
  );
};

/**
 * One PMO draft awaiting the viewer: the collapsed row reads customer, first line and amount; the disclosure opens the
 * full invoice with Approve at its foot, so an invoice is never approved unseen (I-1). Mirrors `ProcurementApprovalRow`.
 */
export const SalesInvoiceApprovalRow: React.FC<{ inv: SalesInvoiceRow; onApprove: (inv: SalesInvoiceRow) => void }> = ({ inv, onApprove }) => {
  const { t } = useTranslation();
  const panelId = `si-approval-panel-${useId()}`;
  const [expanded, setExpanded] = useState(false);
  const customer = inv.customer_name ?? '—';

  const subtitle = (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
      <span className="min-w-0 truncate">{nativeInvoiceSummary(inv) ?? '—'}</span>
      <span className="inline-flex items-baseline gap-1.5">
        <span className="tabular font-medium text-foreground">{inv.amount != null ? formatCurrencyCents(inv.amount, inv.currency) : '—'}</span>
        <TaxBasisLabel
          treatment={inv.tax_treatment}
          taxRate={inv.tax_rate}
          taxBaseNumerator={inv.tax_base_numerator}
          taxBaseDenominator={inv.tax_base_denominator}
          taxBaseUnknown={inv.erp_docstatus != null}
          detailsMode="disclosure"
        />
      </span>
    </span>
  );

  return (
    <>
      <ApprovalRow
        name={customer}
        subtitle={subtitle}
        onActivate={() => setExpanded((v) => !v)}
        disclosure={
          <Button
            variant="ghost"
            size="icon"
            aria-expanded={expanded}
            aria-controls={panelId}
            aria-label={t('approvals.salesInvoices.showDetails', 'Show invoice details for {{customer}}', { customer })}
            onClick={() => setExpanded((v) => !v)}
            className={expanded ? '[&_svg]:rotate-90 [&_svg]:transition-transform' : '[&_svg]:transition-transform'}
          >
            <Icon name="chev" />
          </Button>
        }
        className="border-b-0 px-4"
      />
      {expanded && (
        <InlinePreviewPanel id={panelId}>
          <SalesInvoiceApprovalPreview inv={inv} />
          <div className="mt-3 flex justify-end">
            <Button variant="primary" size="sm" className="max-sm:min-h-11" onClick={() => onApprove(inv)}>
              <Icon name="check" />
              {t('financeCopy.approve', 'Approve')}
            </Button>
          </div>
        </InlinePreviewPanel>
      )}
    </>
  );
};
