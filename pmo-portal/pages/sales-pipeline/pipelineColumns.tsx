import React from 'react';
import type { TFunction } from 'i18next';
import { TaxBasisLabel } from '@/src/components/blocks/figures';
import { Badge, StatusPill } from '@/src/components/blocks/StatusPill';
import { formatCurrency, formatPercent } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { PipelineProject } from '@/src/lib/db/dashboard';
import {
  weightedValue,
  daysSinceLatestTouch,
  isStaleBid,
  ATTENTION_THRESHOLD_DAYS,
} from '../../components/salesPipeline';

import { type Column } from '@/src/components/templates/table';
export interface BuildPipelineColumnsOptions {
  t: TFunction | ((key: string, fallback?: string, options?: Record<string, unknown>) => string);
  /** The list says once that amounts exclude PPN, so exclusive rows carry no label of their own. */
  hideExclusiveTaxBasis?: boolean;
}

export interface PipelineColumnsResult {
  tableColumns: Column<PipelineProject>[];
  exportColumns: Column<PipelineProject>[];
}

/**
 * Builds table and export columns for sales pipeline (THEME-CROSS-76).
 * Maintains per-row currencies and inserts the export-only Currency column
 * immediately after Value per AC-L10N-052.
 */
export function buildPipelineColumns({
  t,
  hideExclusiveTaxBasis = false,
}: BuildPipelineColumnsOptions): PipelineColumnsResult {
  const identifiers = (r: PipelineProject) =>
    [r.pmo_project_number, r.code].filter((v): v is string => Boolean(v));

  const identifierLabels = (r: PipelineProject) =>
    [
      r.pmo_project_number && `${t('projects.identifiers.pmo', 'PMO Project Number')}: ${r.pmo_project_number}`,
      r.code && `${t('projects.identifiers.client', 'Client Project Code')}: ${r.code}`,
    ]
      .filter(Boolean)
      .join(' · ');

  const tableColumns: Column<PipelineProject>[] = [
    {
      key: 'opp',
      header: t('sales.column.project', 'Project'),
      kind: 'primary',
      size: 180,
      minSize: 180,
      cell: (r) => <span title={r.name}>{projectDisplayName(r)}</span>,
      primaryTitle: (r) => r.name,
      secondaryCell: (r) =>
        identifiers(r).length > 0 ? (
          <span className="record-id" title={identifierLabels(r)}>
            {identifiers(r).join(' · ')}
          </span>
        ) : undefined,
      exportValue: (r) => r.name,
    },
    {
      key: 'customer',
      header: t('sales.column.customer', 'Customer'),
      kind: 'text',
      size: 134,
      minSize: 134,
      cell: (r) => (
        <span className="block min-w-0">
          <span className="block truncate" title={r.client_name ?? undefined}>
            {r.client_name ?? '—'}
          </span>
          {r.end_client_name && (
            <span className="block truncate text-control text-muted-foreground" title={r.end_client_name}>
              {t('sales:pipeline.endCustomerLine', 'for {{name}}', { name: r.end_client_name })}
            </span>
          )}
        </span>
      ),
      exportValue: (r) => r.client_name ?? '',
    },
    {
      key: 'stage',
      header: t('sales.column.stage', 'Stage'),
      kind: 'status',
      size: 163,
      minSize: 163,
      cell: (r) => (
        <span className="flex min-w-0 max-w-[131px] flex-wrap items-center gap-1.5 [&>*]:max-w-full">
          <StatusPill record="project" state={r.status} />
          {isStaleBid(r) && (
            <Badge role="status" data-testid={`stale-bid-${r.id}`}>
              {t('sales:pipeline.staleBid', 'Stale bid · stage unchanged for 90+ days')}
            </Badge>
          )}
        </span>
      ),
      exportValue: (r) => r.status,
    },
    {
      key: 'value',
      header: t('sales.column.value', 'Value'),
      kind: 'money',
      size: 110,
      minSize: 110,
      align: 'num',
      cell: (r) => (
        <span className="inline-flex items-baseline gap-1.5">
          {r.contract_value == null ? '—' : formatCurrency(r.contract_value, r.currency)}
          {!(hideExclusiveTaxBasis && r.tax_treatment === 'exclusive') && <TaxBasisLabel
            treatment={r.tax_treatment}
            taxRate={r.tax_rate}
            taxBaseNumerator={r.tax_base_numerator}
            taxBaseDenominator={r.tax_base_denominator}
            showDetails={false}
          />}
        </span>
      ),
      exportValue: (r) => r.contract_value,
    },
    {
      key: 'weighted',
      header: t('sales.column.weighted', 'Weighted'),
      kind: 'money',
      size: 110,
      minSize: 110,
      align: 'num',
      cell: (r) => (
        <span className="text-muted-foreground">{r.contract_value == null || (r.go_probability ?? r.win_probability) == null ? '—' : formatCurrency(weightedValue(r), r.currency)}</span>
      ),
      exportValue: (r) => r.contract_value == null || (r.go_probability ?? r.win_probability) == null ? '' : weightedValue(r),
    },
    {
      key: 'go',
      header: t('sales:column.goPct', '% Go'),
      kind: 'percent',
      size: 64,
      minSize: 64,
      align: 'num',
      cell: (r) => {
        const pct = Math.round((r.go_probability ?? r.win_probability) * 100);
        return (
          <span aria-label={`${t('sales:goProbability', '% Go')} ${formatPercent(pct / 100, 0)}`} role="img" className="tabular-nums">{formatPercent(pct / 100, 0)}</span>
        );
      },
      exportValue: (r) => Math.round((r.go_probability ?? r.win_probability) * 100),
    },
    {
      key: 'get',
      header: t('sales:column.getPct', '% Get'),
      kind: 'percent',
      size: 64,
      minSize: 64,
      align: 'num',
      cell: (r) => {
        const pct = Math.round((r.get_probability ?? 1) * 100);
        return (
          <span aria-label={`${t('sales:getProbability', '% Get')} ${formatPercent(pct / 100, 0)}`} role="img" className="tabular-nums">{formatPercent(pct / 100, 0)}</span>
        );
      },
      exportValue: (r) => Math.round((r.get_probability ?? 1) * 100),
    },
    {
      key: 'owner',
      header: t('sales.column.owner', 'Owner'),
      kind: 'meta',
      size: 104,
      minSize: 104,
      cell: (r) => {
        if (!r.pm_name) {
          return (
            <span className="text-muted-foreground" aria-label={t('sales.ownerUnavailable', 'Owner not available')}>
              —
            </span>
          );
        }
        return (
          <span className="line-clamp-2 break-words leading-tight" title={r.pm_name}>{r.pm_name}</span>
        );
      },
      exportValue: (r) => r.pm_name ?? '',
    },
    {
      key: 'last_touch',
      header: <span className="inline-block whitespace-normal leading-tight">{t('sales.column.lastTouch', 'Last touch')}</span>,
      size: 90,
      minSize: 90,
      align: 'num',
      cell: (r) => {
        const days = daysSinceLatestTouch(r);
        if (days === null) {
          return (
            <span
              className="text-muted-foreground"
              aria-label={t('sales.lastTouchUnavailable', 'Last touch not available')}
            >
              —
            </span>
          );
        }
        const stale = days >= ATTENTION_THRESHOLD_DAYS;
        const label =
          days === 0
            ? t('sales.lastTouch.today', 'today')
            : days === 1
              ? t('sales.lastTouch.oneDayAgo', '1 day ago')
              : `${days} ${t('sales.lastTouch.daysAgo', 'days ago')}`;
        return (
          <span
            className={`tabular text-control ${stale ? 'font-semibold text-warning-foreground' : 'text-muted-foreground'}`}
            title={
              stale
                ? t('sales.lastTouch.stale', 'Untouched for {{days}} days: needs attention', {
                    days: String(days),
                  })
                : undefined
            }
          >
            {label}
          </span>
        );
      },
      exportValue: (r) => {
        const days = daysSinceLatestTouch(r);
        if (days === null) return '';
        return days === 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`;
      },
    },
  ];

  const exportColumns: Column<PipelineProject>[] = [];
  for (const col of tableColumns) {
    // The download header stays plain text: the table heading is a wrapping element.
    exportColumns.push(col.key === 'last_touch' ? { ...col, header: t('sales.column.lastTouch', 'Last touch') } : col);
    if (col.key === 'customer') {
      exportColumns.push({
        key: 'end-customer',
        // #758 — the end customer is a second line on screen but stays its own column in the download.
        header: t('sales.column.endCustomer', 'End customer'),
        cell: (r) => r.end_client_name ?? '—',
        exportValue: (r) => r.end_client_name ?? '',
      });
    }
    if (col.key === 'value') {
      exportColumns.push({
        key: 'currency',
        header: 'Currency',
        cell: (r) => r.currency,
        exportValue: (r) => r.currency,
      });
    }
  }

  return { tableColumns, exportColumns };
}
