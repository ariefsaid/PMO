import type { TFunction } from 'i18next';
import { Link } from 'react-router';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { formatCurrencyCents, formatMonthYearShort } from '@/src/lib/format';
import type { CertificateRow, CertificateStatus } from '@/src/lib/db/subcontractCertificates';
import { STATUSES, STATUS_DEFAULT, STATUS_VARIANT } from '../certificateUi';

import { type Column } from '@/src/components/templates/table';
/**
 * `/subcontract-certificates`' half of the list block (#3277 rule 2, #3284 phase B). The certificates tab is
 * the page's one collection; the rate card is a line list (#3277 rule 1) — it holds rates, not records — and
 * keeps the table only. This module is the collection's single description: columns (table and export), the
 * status pills and the group options, so the block's toolbar and the table cannot drift. Tabs keep their own
 * address (`?view=`), unchanged (rule 6).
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
      // The certificates move draft → billed, not alphabetically.
      sortValue: (r) => STATUSES.indexOf(r.status),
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

/** The view pills: every certificate state, with "All certificates" first and "To prepare" leading the states. */
export function certificateViewOptions(t: TFunction): Array<{ value: string; label: string }> {
  const statuses = STATUSES.map((s) => ({ value: s, label: certificateStatusLabel(t, s) }));
  const toPrepare = statuses.find((s) => s.value === 'draft')!;
  return [
    { value: '', label: t('views.all', { defaultValue: 'All certificates' }) },
    toPrepare,
    ...statuses.filter((s) => s.value !== 'draft'),
  ];
}

/** The group options: none, or one of the two facts a section of certificates shares. */
export function certificateGroupOptions(t: TFunction): Array<{ value: string; label: string }> {
  return [
    { value: 'none', label: t('group.none', { defaultValue: 'Group: None' }) },
    { value: 'status', label: t('group.status', { defaultValue: 'Group: Status' }) },
    { value: 'vendor', label: t('group.vendor', { defaultValue: 'Group: Subcontractor' }) },
  ];
}

/** A row's group label for `DataTable.groupBy`; null stays ungrouped. */
export function certificateGroupOf(mode: string, r: CertificateRow, t: TFunction, vendorName: Map<string, string>): string | null {
  if (mode === 'status') return certificateStatusLabel(t, r.status);
  if (mode === 'vendor') return vendorName.get(r.vendor_company_id) ?? null;
  return null;
}
