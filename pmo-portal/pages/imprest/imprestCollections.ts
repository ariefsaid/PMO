import React from 'react';
import { Link } from 'react-router';
import { StatusPill } from '@/src/components/ui';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { formatCurrency } from '@/src/lib/format';
import type { Column } from '@/src/components/ui/DataTable';
import type { OpenRequest } from '@/src/lib/imprest/planSeed';
import type { CollectionSpec } from '@/src/lib/collections/spec';

/** The receipt rows the float's history reads (`expense_claims`), narrowed to what the list shows. */
export interface FloatReceiptRow {
  id: string;
  claim_number: string | null;
  title: string;
  amount: number;
  status: string;
  is_plan_exception: boolean;
  imprest_replenishment_id: string | null;
}

/**
 * The site-cash record's Receipts and Open requests collections (map #3277 rules 2–3, 5).
 *
 * Today Receipts is a hand-built `<ul>` and Open requests is a read-only suggestion table with one
 * action ("Start the plan from these"). Neither has search, filter, sort, group, columns or export.
 * Both are collections of records that live elsewhere — an expense claim and a purchase request —
 * so their columns lean on the owning module's labels and marks (plan exception, prices withheld).
 *
 * Money never appears without a currency: the page passes the figure through the same formatter as
 * the rest of the record, so a withheld price renders as the block's "not shown" rather than 0.
 */
export function floatReceiptsCollection(
  t: (key: string, fallback: string) => string,
  currency: string,
): CollectionSpec<FloatReceiptRow> {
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
      exportValue: (c) => c.amount,
    },
    { key: 'status', header: t('common:col.status', 'Status'), kind: 'status', cell: (c) => <StatusPill record="expense" state={c.status} />, exportValue: (c) => c.status },
    {
      key: 'plan', header: t('imprest:plan.title', 'Plan'), kind: 'status',
      cell: (c) => (c.is_plan_exception ? <StatusPill variant="warn">{t('imprest:plan.exception', 'Out of plan')}</StatusPill> : null),
      exportValue: (c) => (c.is_plan_exception ? t('imprest:plan.exception', 'Out of plan') : ''),
    },
  ];
  return {
    key: 'float-receipts',
    title: t('imprest:receipts.title', 'Receipts'),
    search: (c) => [c.claim_number, c.title, c.status].filter(Boolean).join(' '),
    filters: [
      {
        key: 'status',
        label: t('common:col.status', 'Status'),
        options: [{ value: '', label: t('common:filter.all', 'All') }],
        test: (c, v) => c.status === v,
      },
      {
        key: 'plan',
        label: t('imprest:plan.title', 'Plan'),
        options: [
          { value: '', label: t('common:filter.all', 'All') },
          { value: 'out', label: t('imprest:plan.exception', 'Out of plan') },
        ],
        test: (c) => c.is_plan_exception,
      },
    ],
    sorts: [
      { key: 'amount', label: t('imprest:receipts.col.amount', 'Amount'), compare: (a, b) => a.amount - b.amount },
      { key: 'claim', label: t('imprest:receipts.col.receipt', 'Receipt'), compare: (a, b) => (a.claim_number ?? a.title).localeCompare(b.claim_number ?? b.title) },
    ],
    groups: [
      { key: 'status', label: t('common:col.status', 'Status'), of: (c) => c.status },
      { key: 'plan', label: t('imprest:plan.title', 'Plan'), of: (c) => (c.is_plan_exception ? t('imprest:plan.exception', 'Out of plan') : t('imprest:plan.within', 'Within plan')) },
    ],
    columns,
    count: (rows) => rows.length,
  };
}

export function floatOpenRequestsCollection(t: (key: string, fallback: string) => string): CollectionSpec<OpenRequest> {
  const columns: Column<OpenRequest>[] = [
    {
      key: 'request', header: t('imprest:open.col.request', 'Request'), kind: 'primary', rowHeader: true,
      cell: (r) => (
        <div className="min-w-0">
          <Link className="font-medium text-primary-text hover:underline" to={`/procurement/${r.id}`}>{r.prNumber ?? r.title}</Link>
          <span className="block text-control text-muted-foreground">{r.workOrderLabel ?? t('imprest:open.noWorkOrder', 'No work order')}</span>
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
      // A withheld price is null by contract: the column shows nothing rather than a zero.
      cell: (r) => (r.total === null ? '—' : <span className="tabular-nums">{formatCurrency(r.total, r.currency)}</span>),
      exportValue: (r) => r.total ?? '',
    },
  ];
  return {
    key: 'float-open-requests',
    title: t('imprest:open.title', 'Open purchase requests'),
    search: (r) => [r.prNumber, r.title, r.status, r.workOrderLabel, ...r.lines.map((l) => l.name)].filter(Boolean).join(' '),
    filters: [
      {
        key: 'purpose',
        label: t('imprest:open.col.purpose', 'Purpose'),
        options: [{ value: '', label: t('common:filter.all', 'All') }],
        test: (r, v) => (v === 'none' ? r.category === null : r.category === v),
      },
    ],
    sorts: [
      { key: 'amount', label: t('imprest:open.col.amount', 'Amount'), compare: (a, b) => (a.total ?? 0) - (b.total ?? 0) },
      { key: 'request', label: t('imprest:open.col.request', 'Request'), compare: (a, b) => (a.prNumber ?? a.title).localeCompare(b.prNumber ?? b.title) },
    ],
    groups: [
      { key: 'purpose', label: t('imprest:open.col.purpose', 'Purpose'), of: (r) => (r.category ? budgetCategoryLabel(r.category, t) : null) },
      { key: 'status', label: t('imprest:open.col.status', 'Status'), of: (r) => r.status },
    ],
    columns,
    count: (rows) => rows.length,
  };
}
