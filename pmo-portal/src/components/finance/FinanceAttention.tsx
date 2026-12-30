import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import React from 'react';
import { Figure } from '@/src/components/blocks/figures';
import { Link, useNavigate } from 'react-router';
import { DataTable, type Column } from '@/src/components/templates/table/DataTable';
import { useTranslation } from 'react-i18next';
import { isMostUrgentLateRow } from '@/src/lib/ui/lateTextRows';
import { LateText } from '@/src/components/blocks/LateText';
import { ListState } from '@/src/components/blocks/ListState';
import { loadingCopy } from '@/src/lib/i18n/loading';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import type { FinancePosition } from '@/src/lib/finance/financePosition';
import { deriveArDueDate } from '@/src/lib/repositories/revenueDisplay';
import { formatCurrency, formatDayYear, formatShortMoney, formatTileMoney } from '@/src/lib/format';
import { currencyEntries, currencyLines } from '@/src/lib/finance/currencyFigures';
import { invoiceGross, invoiceNumber, isPartlyPaid } from '@/src/lib/revenue/nativeInvoice';
import { projectDisplayName } from '@/src/lib/projectDisplayName';

export interface FinanceAttentionProps {
  position: FinancePosition;
  scope: 'receivables' | 'all';
  canAct: boolean;
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
  withLayout: (path: string) => string;
  orgCurrency?: string | null;
  showOverdueUnknownCount?: boolean;
  projects?: Map<string, { name?: string | null; short_name?: string | null; pm?: { full_name?: string | null } | null }>;
  /** The read behind `projects`: a project is called unavailable only once this read has answered. */
  projectsRead?: { isPending: boolean; isError: boolean; refetch: () => void };
}

interface WaitingItem {
  key: string;
  count: number;
  label: string;
  detail: string[];
  to: string;
  action?: string;
}

export const FinanceAttention: React.FC<FinanceAttentionProps> = ({
  position, scope, canAct, isPending, isError, onRetry, withLayout, orgCurrency, showOverdueUnknownCount = true, projects = new Map(), projectsRead,
}) => {
  const { t, i18n } = useTranslation();
  const projectsHold = useHeldFailure(projectsRead?.isError ?? false, projectsRead?.isPending ?? false);
  const copy = loadingCopy(i18n.language);
  const navigate = useNavigate();
  const draftsToApprove = canAct ? position.drafts.canApprove.length : position.drafts.all.length;
  const oldestAge = position.payables.find((payable) => payable.ageDays != null)?.ageDays;
  const unknownBalance = t('financeHub:hub.fix.finding.unknownBalance', 'Balance unknown');
  const waiting: WaitingItem[] = [
    ...(draftsToApprove > 0 ? [{
      key: 'approve', count: draftsToApprove,
      label: t('financeHub:hub.fix.waiting.draftsApprove', { defaultValue: '{{count}} draft to approve', count: draftsToApprove }),
      detail: [],
      to: '/finance/receivables?todo=approve', action: t('financeHub:hub.fix.waiting.review', 'Review'),
    }] : []),
    ...(canAct && position.drafts.awaitingOther.length > 0 ? [{
      key: 'second', count: position.drafts.awaitingOther.length,
      label: t('financeHub:hub.fix.waiting.draftsSecond', { defaultValue: '{{count}} draft waiting for a second approver', count: position.drafts.awaitingOther.length }),
      detail: [],
      to: '/finance/receivables?todo=second', action: t('financeHub:hub.fix.waiting.review', 'Review'),
    }] : []),
    ...(position.toSend.length > 0 ? [{
      key: 'send', count: position.toSend.length,
      label: t('financeHub:hub.fix.waiting.toSend', { defaultValue: '{{count}} approved invoices to record delivery', count: position.toSend.length }),
      detail: [],
      to: '/finance/receivables?todo=send', action: t('financeHub:hub.fix.waiting.markReceived', 'Record delivery'),
    }] : []),
    ...(position.unappliedPayments.length > 0 ? [{
      key: 'unapplied', count: position.unappliedPayments.length,
      label: t('financeHub:hub.fix.waiting.unapplied', { defaultValue: '{{count}} payments not yet applied', count: position.unappliedPayments.length }),
      detail: currencyLines(position.unappliedTotals, orgCurrency),
      to: '/finance/receivables?view=payments&todo=unapplied', action: t('financeHub:hub.fix.waiting.apply', 'Apply'),
    }] : []),
    ...(scope === 'all' && position.payables.length > 0 ? [{
      key: 'payables', count: position.payables.length,
      label: t('financeHub:hub.fix.waiting.payables', { defaultValue: '{{count}} unpaid supplier invoices', count: position.payables.length }),
      // L6: the known amount lives on the Payables figure; this row adds the age (or says the balance is unknown).
      detail: oldestAge == null
        ? (currencyLines(position.payablesTotals, orgCurrency).length > 0 ? [] : [unknownBalance])
        : currencyLines(position.payablesTotals, orgCurrency).length > 0
          ? [t('financeHub:hub.fix.waiting.payablesOldest', { defaultValue: 'Oldest {{days}} days', days: oldestAge })]
          : [t('financeHub:hub.fix.waiting.payablesDetail', { defaultValue: '{{amount}} · oldest {{days}} days', amount: unknownBalance, days: oldestAge })],
      to: '/finance/payables', action: t('financeHub:hub.fix.waiting.openPayables', 'Open payables'),
    }] : []),
  ];

  if (isError) return <ListState variant="error" quiet title={t('finance:area.attentionLoadError', 'Finance activity could not be loaded.')} onRetry={onRetry} />;
  if (isPending) return <ListState variant="loading" shape="cards" rows={4} testId="finance-attention-loading" />;

  const overdueCount = position.overdue.length;
  const overdueRows = position.overdue.slice(0, 5);
  const overdueCurrencyLines = currencyLines(position.overdueTotals, orgCurrency);
  const [leadCurrency, leadCents] = currencyEntries(position.overdueTotals, orgCurrency)[0] ?? [];
  const leadCompact = leadCurrency && leadCents !== undefined ? formatTileMoney(leadCents / 100, leadCurrency) : null;
  const clientOf = (entry: typeof overdueRows[number]) => entry.invoice.customer_name ?? t('finance:area.unknownClient', 'Unknown client');
  const projectOf = (entry: typeof overdueRows[number]) => {
    const project = entry.invoice.project_id ? projects.get(entry.invoice.project_id) : undefined;
    if (project) return projectDisplayName(project);
    if (entry.invoice.project_id && projectsHold.pending) return copy.loading;
    if (entry.invoice.project_id && projectsHold.failed) return copy.valueFailed;
    return t('financeHub:hub.fix.overdue.unknownProject', 'Project unavailable');
  };
  const dueDateOf = (entry: typeof overdueRows[number]) => deriveArDueDate(entry.invoice.invoice_date, entry.invoice.erp_payment_terms_days, entry.invoice.erp_due_date, entry.invoice.received_date);
  const dueOf = (entry: typeof overdueRows[number]) => t('financeHub:hub.fix.overdue.due', { defaultValue: 'Due {{date}}', date: dueDateOf(entry) ? formatDayYear(dueDateOf(entry) as string) : '—' });
  const lateText = (entry: typeof overdueRows[number]) => isPartlyPaid(entry.invoice)
    ? t('finance:receivables.statusPartlyPaidLate', { count: entry.daysOverdue, n: String(entry.daysOverdue), defaultValue_one: 'Partly paid · {{n}} day overdue', defaultValue_other: 'Partly paid · {{n}} days overdue' })
    : t('status:age.overdue', { count: entry.daysOverdue, n: String(entry.daysOverdue), defaultValue_one: '{{n}} day overdue', defaultValue_other: '{{n}} days overdue' });
  const overdueHref = (entry: typeof overdueRows[number]) => withLayout(`/finance/receivables?open=${encodeURIComponent(entry.invoice.id)}`);
  const overdueLabel = (entry: typeof overdueRows[number]) => t('financeHub:hub.fix.overdue.openInvoice', { defaultValue: 'Open {{client}} invoice {{number}}', client: clientOf(entry), number: invoiceNumber(entry.invoice) ?? '—' });
  // One line per row at desktop: long names are cut and carry the full name on hover.
  const cut = (text: string) => <span className="block overflow-hidden text-ellipsis whitespace-nowrap" title={text}>{text}</span>;
  const overdueColumns: Column<typeof overdueRows[number]>[] = [
    {
      key: 'client', header: t('financeHub:hub.fix.overdue.colClient', 'Client · invoice'), sortable: false,
      cell: (entry) => (
        <span className="flex min-w-0 gap-1" title={`${clientOf(entry)} · ${invoiceNumber(entry.invoice) ?? '—'}`}>
          <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{clientOf(entry)}</span>
          <span className="record-id shrink-0 whitespace-nowrap">· {invoiceNumber(entry.invoice) ?? '—'}</span>
        </span>
      ),
    },
    { key: 'project', header: t('financeHub:hub.fix.overdue.colProject', 'Project'), sortable: false, cell: (entry) => <span className="text-muted-foreground">{cut(projectOf(entry))}</span> },
    { key: 'due', header: t('financeHub:hub.fix.overdue.colDue', 'Due'), sortable: false, cell: (entry) => { const due = dueDateOf(entry); return due ? formatDayYear(due) : '—'; } },
    {
      key: 'late', header: t('financeHub:hub.fix.overdue.colOverdue', 'Overdue'), sortable: false, size: 230, minSize: 200,
      cell: (entry) => <LateText className="whitespace-nowrap" emphasis={isMostUrgentLateRow(overdueRows, entry)}>{isPartlyPaid(entry.invoice) ? lateText(entry) : t('financeHub:hub.fix.overdue.daysShort', { count: entry.daysOverdue, defaultValue_one: '{{count}} day', defaultValue_other: '{{count}} days' })}</LateText>,
    },
    {
      key: 'outstanding', header: t('financeHub:hub.fix.overdue.colOutstanding', 'Outstanding'), kind: 'money', align: 'num', sortable: false,
      // C4: an unknown balance is left out here; the heading counts it once ("· 1 balance unknown").
      cell: (entry) => entry.outstanding == null ? null : <Figure className="whitespace-nowrap font-semibold text-foreground">{formatCurrency(entry.outstanding / 100, entry.invoice.currency)}</Figure>,
    },
    {
      key: 'total', header: t('financeHub:hub.fix.overdue.colTotal', 'Invoice total'), kind: 'money', align: 'num', sortable: false,
      cell: (entry) => { const gross = invoiceGross(entry.invoice); return gross == null ? null : <span className="whitespace-nowrap tabular text-muted-foreground">{formatCurrency(gross, entry.invoice.currency)}</span>; },
    },
  ];

  if (overdueCount === 0 && waiting.length === 0) {
    return <p className="py-2 text-sm text-muted-foreground">{t('finance:area.nothingWaiting', 'Nothing overdue or waiting.')}</p>;
  }

  return (
    <section aria-label={t('finance:area.attention', 'Finance attention')} className="@container grid min-w-0 grid-cols-1 gap-0">
      {overdueCount > 0 && (
        <div>
          <h2 className="mb-2.5 text-group font-semibold text-foreground">
              <span className="text-destructive-text">{t('financeHub:hub.fix.overdue.headingCount', { defaultValue: overdueCount === 1 ? 'Overdue · {{count}} invoice' : 'Overdue · {{count}} invoices', count: overdueCount })}</span>
              {overdueCurrencyLines[0] && <span className="font-normal max-sm:block" title={overdueCurrencyLines[0]}><span className="max-sm:hidden"> · </span>{t('financeHub:hub.fix.overdue.outstandingTotal', { defaultValue: '{{amount}} outstanding', amount: leadCompact ?? overdueCurrencyLines[0] })}</span>}
              {showOverdueUnknownCount && position.overdueUnknownCount > 0 && <span className="font-normal text-muted-foreground">{t('financeHub:hub.fix.overdue.unknownCount', { defaultValue: position.overdueUnknownCount === 1 ? ' · {{count}} balance unknown' : ' · {{count}} balances unknown', count: position.overdueUnknownCount })}</span>}
          </h2>
          {overdueCurrencyLines.slice(1).map((amount) => <p key={amount} className="mb-2 text-sm text-muted-foreground">{amount}</p>)}
          <div className="max-sm:-mx-[var(--table-cell-inset)]"><DataTable
            rows={overdueRows}
            columns={overdueColumns}
            rowKey={(entry) => entry.invoice.id}
            rowHref={(entry) => overdueHref(entry)}
            onActivate={(entry) => navigate(overdueHref(entry))}
            rowLabel={(entry) => overdueLabel(entry)}
            mobileCardTitle={(entry) => {
              const gross = invoiceGross(entry.invoice);
              const full = entry.outstanding != null ? formatCurrency(entry.outstanding / 100, entry.invoice.currency) : '';
              return (
                <span className="flex min-w-0 items-baseline justify-between gap-3 font-normal">
                  <span className="flex min-w-0 gap-1"><span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{clientOf(entry)}</span><span className="record-id shrink-0 whitespace-nowrap">· {invoiceNumber(entry.invoice) ?? '—'}</span></span>
                  {entry.outstanding != null && <Figure className="shrink-0 whitespace-nowrap text-foreground" title={gross != null ? `${full} · ${t('financeHub:hub.fix.overdue.ofGross', { defaultValue: 'of {{amount}}', amount: formatCurrency(gross, entry.invoice.currency) })}` : full}>{formatShortMoney(entry.outstanding / 100, entry.invoice.currency)}</Figure>}
                </span>
              );
            }}
            mobileCardDetails={(entry) => (
              <span className="block min-w-0 text-control text-muted-foreground max-sm:text-label">
                {projectOf(entry)} · {dueOf(entry)} · <LateText className="max-sm:text-label" emphasis={isMostUrgentLateRow(overdueRows, entry)}>{lateText(entry)}</LateText>
              </span>
            )}
            accessibleName={t('financeHub:hub.fix.overdue.tableName', 'Overdue invoices')}
            tableId="finance-hub-overdue"
            embedded
            sortable={false}
          /></div>
          {projectsRead && projectsHold.failed && <ListState variant="error" quiet section={t('shell.nav.projects', 'Projects')} retrying={projectsHold.retrying} onRetry={projectsRead.refetch} />}
          {overdueCount > 5 && (
            <Link className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-primary-text underline-offset-2 hover:underline" to={withLayout('/finance/receivables?overdue=true')}>
              {t('finance:area.showAllOverdue', 'Show all {{count}} overdue', { count: overdueCount })}
            </Link>
          )}
        </div>
      )}

      {waiting.length > 0 && (
        <div className={overdueCount > 0 ? 'mt-4' : undefined}>
          {canAct && <h2 className="mb-1 text-group font-semibold text-foreground">{t('finance:area.waitingOnYou', 'Waiting on you')}</h2>}
          <div className="divide-y divide-border">
            {waiting.map((item) => (
              <div key={item.key} className="flex min-w-0 items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-control font-normal">{item.label}</span>
                  {item.detail.map((line, index) => <span key={`${item.key}-${index}`} className="block truncate text-control text-muted-foreground">{line}</span>)}
                </span>
                {item.key === 'payables' ? (
                  <Link to={withLayout(item.to)} className={buttonClasses('outline', 'sm', 'shrink-0')}>{item.action}</Link>
                ) : canAct && <Link to={withLayout(item.to)} className={buttonClasses('outline', 'sm')}>{item.action}</Link>}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
