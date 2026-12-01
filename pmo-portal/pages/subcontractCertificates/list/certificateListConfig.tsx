import type { TFunction } from 'i18next';
import { Link } from 'react-router';
import { StatusPill, type Column } from '@/src/components/ui';
import { formatCurrencyCents, formatMonthYearShort } from '@/src/lib/format';
import type { CertificateRow, CertificateStatus } from '@/src/lib/db/subcontractCertificates';
import type { DeliveryListConfig, ListSortDef } from '@/src/lib/listBlockConfig';
import { STATUSES, STATUS_DEFAULT, STATUS_VARIANT } from '../certificateUi';

/**
 * `/subcontract-certificates`' half of the list block (#3277 rule 2, #3284 phase A).
 *
 * The certificates tab is the page's one collection. The rate card is a line list (#3277 rule 1) — it holds
 * rates, not records — and keeps the table only. Tabs keep their own address (`?view=`), unchanged (rule 6).
 */

export function certificateStatusLabel(t: TFunction, status: CertificateStatus): string {
  return t(`status.${status}`, STATUS_DEFAULT[status]);
}

export function certificateColumns(t: TFunction, vendorName: Map<string, string>): Column<CertificateRow>[] {
  return [
    {
      key: 'period',
      header: t('col.period', 'Period'),
      rowHeader: true,
      sortKey: 'period',
      cell: (r) => (
        <Link className="text-primary-text hover:underline" to={`/subcontract-certificates/${r.id}`}>{formatMonthYearShort(r.period_start)}</Link>
      ),
      exportValue: (r) => r.period_start,
      exportType: 'date',
    },
    {
      key: 'vendor',
      header: t('col.vendor', 'Subcontractor'),
      sortKey: 'vendor',
      cell: (r) => vendorName.get(r.vendor_company_id) ?? '—',
      exportValue: (r) => vendorName.get(r.vendor_company_id) ?? '',
    },
    {
      key: 'status',
      header: t('col.status', 'Status'),
      sortKey: 'status',
      cell: (r) => <StatusPill variant={STATUS_VARIANT[r.status]}>{certificateStatusLabel(t, r.status)}</StatusPill>,
      exportValue: (r) => certificateStatusLabel(t, r.status),
    },
    {
      key: 'gross',
      header: t('col.gross', 'Certified'),
      align: 'num',
      kind: 'money',
      sortKey: 'gross',
      cell: (r) => (r.gross === null ? '—' : formatCurrencyCents(r.gross, r.currency)),
      exportValue: (r) => r.gross ?? '',
      exportType: 'number',
    },
    {
      key: 'backcharge',
      header: t('col.backcharge', 'Backcharges'),
      align: 'num',
      kind: 'money',
      sortKey: 'backcharge',
      cell: (r) => (r.backcharge_total === null ? '—' : formatCurrencyCents(r.backcharge_total, r.currency)),
      exportValue: (r) => r.backcharge_total ?? '',
      exportType: 'number',
    },
    {
      key: 'net',
      header: t('col.net', 'Payable'),
      align: 'num',
      kind: 'money',
      sortKey: 'net',
      cell: (r) => (r.net === null ? '—' : formatCurrencyCents(r.net, r.currency)),
      exportValue: (r) => r.net ?? '',
      exportType: 'number',
    },
  ];
}

export function certificateSortKeys(t: TFunction, vendorName: Map<string, string>): ListSortDef<CertificateRow>[] {
  const text = (a: string, b: string) => a.localeCompare(b);
  return [
    { key: 'period', label: t('col.period', 'Period'), compare: (a, b) => a.period_start.localeCompare(b.period_start) },
    { key: 'vendor', label: t('col.vendor', 'Subcontractor'), compare: (a, b) => text(vendorName.get(a.vendor_company_id) ?? '', vendorName.get(b.vendor_company_id) ?? '') },
    { key: 'status', label: t('col.status', 'Status'), compare: (a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) },
    { key: 'gross', label: t('col.gross', 'Certified'), compare: (a, b) => (a.gross ?? 0) - (b.gross ?? 0) },
    { key: 'net', label: t('col.net', 'Payable'), compare: (a, b) => (a.net ?? 0) - (b.net ?? 0) },
  ];
}

export function certificateListConfig(t: TFunction, vendorName: Map<string, string>): DeliveryListConfig<CertificateRow> {
  return {
    key: 'subcontractCertificates',
    title: t('tabs.certificates', 'Certificates'),
    columns: certificateColumns(t, vendorName),
    filters: [
      { key: 'status', label: t('filter.status', 'Status'), kind: 'pills', options: STATUSES.map((s) => ({ value: s, label: certificateStatusLabel(t, s) })) },
    ],
    sortKeys: certificateSortKeys(t, vendorName),
    groupBy: [
      { key: 'status', label: t('col.status', 'Status'), of: (r) => certificateStatusLabel(t, r.status) },
      { key: 'vendor', label: t('col.vendor', 'Subcontractor'), of: (r) => vendorName.get(r.vendor_company_id) ?? null },
    ],
    views: [
      { key: 'all', label: t('views.all', { defaultValue: 'All certificates' }), params: {} },
      { key: 'to-prepare', label: t('views.toPrepare', { defaultValue: 'To prepare' }), params: { status: 'draft' } },
      { key: 'waiting-approval', label: t('views.waitingApproval', { defaultValue: 'Waiting approval' }), params: { status: 'submitted' } },
    ],
    export: {
      entity: t('title', 'Progress certificates'),
      columns: certificateColumns(t, vendorName),
      // The read is 50 rows and `hasMore`: there is no export-everything read yet (exception 2).
      scope: 'loaded',
    },
    search: {
      server: false,
      missingRead: 'useCertificates filters on status and offset only; it must take a text term (period, subcontractor) before search can reach beyond the loaded page',
    },
    exceptions: [
      'Import: a certificate is prepared from a subcontract purchase order, never imported.',
      'Export covers the rows in view: the read is paged and has no export-everything variant.',
      'Search filters the loaded page until the read takes a text term.',
      'The rate card is a line list (rule 1): table only, no search, group or columns.',
    ],
  };
}
