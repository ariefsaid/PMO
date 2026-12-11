import React from 'react';
import { Link } from 'react-router';
import { StatusPill, type StatusVariant } from '@/src/components/blocks/StatusPill';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { formatCurrency } from '@/src/lib/format';
import type { Column } from '@/src/components/templates/table/DataTable';
import type { OpenRequest } from '@/src/lib/imprest/planSeed';
import type { EmbeddedListSpec } from '@/pages/lists/useEmbeddedList';

/** The receipt rows the float's history reads (`expense_claims`), narrowed to what the list shows. */
export interface FloatReceiptRow {
  id: string;
  claim_number: string | null;
  title: string;
  amount: number;
  /** The claim's own status — what the record says; the wording below says where its cash stands. */
  status: string;
  /** The row's one status as the person reads it ("Paid, waiting for top-up" and so on). */
  statusLabel?: string;
  statusVariant?: StatusVariant;
  /** The top-up request number and the ERP posting mark, beside the status they belong to. */
  note?: React.ReactNode;
  is_plan_exception: boolean;
  imprest_replenishment_id: string | null;
}

/**
 * The site-cash record's Receipts and Open requests collections (#3277 rules 2–3, 5–6; #3278).
 *
 * Both are collections of records that live elsewhere — an expense claim and a purchase request — so
 * their columns lean on the owning module's words and marks (the plan exception, a withheld price).
 * Money is always formatted with its currency; a withheld price is null by contract and renders as
 * nothing rather than a zero.
 */
export const FLOAT_RECEIPTS_ID = 'imprest-receipts';
export const FLOAT_OPEN_REQUESTS_ID = 'imprest-open-requests';

type T = (key: string, fallback: string) => string;

export function floatReceiptsCollection(t: T, rows: readonly FloatReceiptRow[], currency: string): EmbeddedListSpec<FloatReceiptRow> {
  const columns: Column<FloatReceiptRow>[] = [
    {
      key: 'claim', header: t('imprest:receipts.col.receipt', 'Receipt'), kind: 'primary', rowHeader: true,
      cell: (c) => <Link className="font-medium text-primary-text hover:underline" to={`/expenses/${c.id}`}>{c.claim_number ?? c.title}</Link>,
      exportValue: (c) => c.claim_number ?? c.title,
    },
    { key: 'title', header: t('imprest:receipts.col.what', 'For'), cell: (c) => c.title, exportValue: (c) => c.title },
    {
      key: 'amount', header: t('imprest:receipts.col.amount', 'Amount'), kind: 'money', align: 'num',
      cell: (c) => <span className="tabular-nums">{formatCurrency(c.amount, currency)}</span>,
      exportValue: (c) => c.amount, exportType: 'number',
    },
    {
      key: 'status', header: t('imprest:receipts.col.status', 'Status'), kind: 'status',
      // One status per receipt: a paid claim says where its cash stands; anything else shows its claim status.
      cell: (c) => (c.statusLabel
        ? <StatusPill variant={c.statusVariant ?? 'progress'}>{c.statusLabel}</StatusPill>
        : <StatusPill record="expense" state={c.status} />),
      exportValue: (c) => c.statusLabel ?? c.status,
    },
    { key: 'note', header: t('imprest:receipts.col.ref', 'Top-up / ERP'), cell: (c) => c.note ?? null },
    {
      key: 'plan', header: t('imprest:plan.title', 'Plan'), kind: 'status',
      cell: (c) => (c.is_plan_exception ? <StatusPill variant="warn">{t('imprest:plan.exception', 'Out of plan')}</StatusPill> : null),
      exportValue: (c) => (c.is_plan_exception ? t('imprest:plan.exception', 'Out of plan') : ''),
    },
  ];
  return {
    search: (c) => [c.claim_number, c.title, c.status].filter(Boolean).join(' '),
    filterDefs: [
      {
        key: 'status',
        label: t('imprest:receipts.col.status', 'Status'),
        kind: 'select',
        options: [...new Set(rows.map((c) => c.status))].sort().map((status) => ({ value: status, label: status })),
      },
      {
        key: 'plan',
        label: t('imprest:plan.title', 'Plan'),
        kind: 'select',
        options: [{ value: 'out', label: t('imprest:plan.exception', 'Out of plan') }],
      },
    ],
    matches: (c, values) => {
      if (values.status && c.status !== values.status) return false;
      if (values.plan === 'out' && !c.is_plan_exception) return false;
      return true;
    },
    group: {
      label: t('imprest:receipts.group.label', 'Group by'),
      options: [{ value: 'status', label: t('imprest:receipts.group.status', 'Group: Status') }],
      of: (c) => c.status,
    },
    columns,
  };
}

export function floatOpenRequestsCollection(
  t: T,
  rows: readonly OpenRequest[],
  money: (value: number | null, currency: string) => string,
): EmbeddedListSpec<OpenRequest> {
  const columns: Column<OpenRequest>[] = [
    {
      key: 'request', header: t('imprest:open.col.request', 'Request'), kind: 'primary', rowHeader: true,
      cell: (r) => (
        <div className="min-w-0">
          <Link className="font-medium text-primary-text hover:underline" to={`/procurement/${r.id}`}>{r.prNumber ?? r.title}</Link>
          {r.prNumber && <span className="ml-2 text-foreground">{r.title}</span>}
          <span className="block text-control text-muted-foreground">{r.workOrderLabel ?? t('imprest:open.noWorkOrder', 'No work order')}</span>
          {r.lines.map((l) => <span key={l.id} className="block text-control font-normal text-muted-foreground">{l.name} × {l.quantity}</span>)}
        </div>
      ),
      exportValue: (r) => r.prNumber ?? r.title,
    },
    { key: 'status', header: t('imprest:open.col.status', 'Status'), kind: 'status', cell: (r) => <StatusPill record="procurement" state={r.status} />, exportValue: (r) => r.status },
    {
      key: 'purpose', header: t('imprest:open.col.purpose', 'Purpose'),
      cell: (r) => (r.category ? budgetCategoryLabel(r.category, t) : t('imprest:open.noPurpose', 'No purpose set')),
      exportValue: (r) => (r.category ? budgetCategoryLabel(r.category, t) : ''),
    },
    {
      key: 'amount', header: t('imprest:open.col.amount', 'Amount'), kind: 'money', align: 'num',
      // The request total, then each line's amount on the line that belongs to it.
      cell: (r) => (
        <div className="flex flex-col items-end">
          <span className="tabular-nums">{money(r.total, r.currency)}</span>
          {r.lines.map((l) => <span key={l.id} className="tabular-nums text-control text-muted-foreground">{money(l.amount, r.currency)}</span>)}
        </div>
      ),
      exportValue: (r) => r.total ?? '', exportType: 'number',
    },
  ];
  return {
    search: (r) => [r.prNumber, r.title, r.status, r.workOrderLabel, ...r.lines.map((l) => l.name)].filter(Boolean).join(' '),
    filterDefs: [
      {
        key: 'purpose',
        label: t('imprest:open.col.purpose', 'Purpose'),
        kind: 'select',
        options: [...new Set(rows.map((r) => r.category))].filter((c): c is NonNullable<typeof c> => c !== null).map((c) => ({ value: c, label: budgetCategoryLabel(c, t) })),
      },
    ],
    matches: (r, values) => (values.purpose === 'none' ? r.category === null : values.purpose ? r.category === values.purpose : true),
    group: {
      label: t('imprest:open.group.label', 'Group by'),
      options: [{ value: 'purpose', label: t('imprest:open.group.purpose', 'Group: Purpose') }],
      of: (r) => (r.category ? budgetCategoryLabel(r.category, t) : null),
    },
    columns,
  };
}
