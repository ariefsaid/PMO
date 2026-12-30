import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/components/shadcn/cn';
import { DataTable, type Column } from '@/src/components/templates/table';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import type { DsrContractItem, DsrLineChange } from '@/src/lib/db/dailySiteReports';
import type { LineColumn } from '@/src/lib/db/dsrLineColumns';
import type { FormLine } from './siteReportForm';
import { lineSummary } from './lineFields';
import { fieldExportColumns } from './progressExport';
import { lineLabel, lineLabelKey } from './lineLabel';
import { FramedListItem } from '@/src/components/blocks/FramedList';
import { LineLabelBadge } from './LineLabelBadge';

const NO_HIDDEN: ReadonlySet<string> = new Set();

/**
 * The lines of a report that the viewer reads and does not edit (pictures sr-validate and the validator frame of sr-phone): the work, the reported quantity,
 * the checked quantity, the unit and, for a person who may see revenue, the amount. A changed line carries the label of the person who changed it last.
 * A removed line stays, struck through, with quantity 0. The foreman's own words stay under the chosen item.
 */
export interface SiteReportReadLinesProps {
  lines: FormLine[];
  itemById: Map<string, DsrContractItem>;
  savedUnit: (line: FormLine) => string | undefined;
  lineChanges: DsrLineChange[];
  viewerIsAuthor: boolean;
  sectionName: (line: FormLine) => string | null;
  /** The amount of a line for a person who may see revenue, or null when money is not shown to this person. */
  amountNode: ((index: number, line: FormLine) => React.ReactNode) | null;
  /** Reported and Checked as two columns. Off while no check ever touched the report: then one Quantity column, so an organisation without the step reads no word of it. */
  checkColumns: boolean;
  /** The organisation's line columns: a value shows in the summary line of its row. */
  columns?: LineColumn[];
}

export const SiteReportReadLines: React.FC<SiteReportReadLinesProps> = ({ lines, itemById, savedUnit, lineChanges, viewerIsAuthor, sectionName, amountNode, checkColumns, columns = [] }) => {
  const { t } = useTranslation('siteReport');
  const isDesktop = useIsDesktop();
  if (lines.length === 0) return <p className="text-muted-foreground">{t('progress.none', 'No progress recorded')}</p>;
  const rows = lines.map((l, i) => {
    const item = itemById.get(l.workOrderLineId);
    const unit = item?.unit || savedUnit(l) || l.reportedUnit || '';
    const words = (l.description ?? '').trim();
    const name = l.workOrderLineId ? (item?.description ?? '—') : words ? `“${words}”` : '—';
    const section = sectionName(l);
    const summary = lineSummary(l, columns, section);
    const tag = lineLabel(lineChanges, l, viewerIsAuthor);
    const label = tag.key ? { text: t(lineLabelKey(tag.key), tag.fallback), tone: tag.tone } : l.removed ? { text: t('lines.removed', 'Removed'), tone: 'grey' as const } : null;
    const reported = l.reportedQuantity != null && l.reportedQuantity !== '' ? String(Number(l.reportedQuantity)) : '—';
    const checked = l.quantity.trim() === '' ? '—' : String(Number(l.quantity));
    // Without the check columns, a quantity that differs from the first reported one says so under the work (the author's own change, REQ-17).
    const wasReported = !checkColumns && reported !== '—' && checked !== reported ? t('lines.reportedWas', { defaultValue: 'Reported {{quantity}} {{unit}}', quantity: reported, unit }).trim() : null;
    return { l, i, unit, name, summary: [l.workOrderLineId && words ? t('lines.writtenByForeman', { defaultValue: 'Written by the foreman: “{{words}}”', words }) : null, summary, wasReported].filter(Boolean).join(' · '), note: (l.remark ?? '').trim(), stage: l.subStage.trim(), section: section ?? '', subArea: (l.subArea ?? '').trim(), scope: (l.scopeOfWork ?? '').trim(), remark: (l.remark ?? '').trim(), extra: l.extra ?? {}, label, reported, checked, differs: reported !== '—' && checked !== reported };
  });
  type Row = (typeof rows)[number];
  const tableColumns: Column<Row>[] = [
    { key: 'work', header: t('check.work', 'Work'), cell: (r) => (
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('break-words font-medium text-foreground', r.l.removed && 'line-through')}>{r.name}</span>
          {r.label && <LineLabelBadge tone={r.label.tone} testId={`dsr-read-label-${r.i}`}>{r.label.text}</LineLabelBadge>}
        </div>
        {r.summary && <p className="text-muted-foreground" data-testid={`dsr-line-summary-${r.i}`}>{r.summary}</p>}
        {r.note && <p className="text-muted-foreground" data-testid={`dsr-line-note-${r.i}`}>{r.note}</p>}
      </div>
    ) },
    ...(checkColumns ? [{ key: 'reported', header: t('check.reported', 'Reported'), kind: 'number' as const, cell: (r: Row) => <span className="tabular-nums" data-testid={`dsr-read-reported-${r.i}`}>{r.reported}</span> }] : []),
    { key: 'checked', header: checkColumns ? t('check.checkedShort', 'Checked') : t('progress.quantity', 'Quantity done'), kind: 'number', cell: (r) => <span className={cn('tabular-nums', r.differs && 'font-semibold')} data-testid={`dsr-read-checked-${r.i}`}>{r.checked}</span> },
    { key: 'unit', header: t('progress.unit', 'Unit'), cell: (r) => r.unit },
    ...fieldExportColumns(rows, columns, { stage: t('progress.stage', 'Sub-stage'), section: t('progress.section', 'Section'), subArea: t('lines.subArea', 'Sub area'), scope: t('lines.scopeOfWork', 'Scope of work'), remark: t('lines.remark', 'Line note') }),
    ...(amountNode ? [{ key: 'amount', header: t('progress.amount', 'Amount'), kind: 'money' as const, align: 'num' as const, cell: (r: Row) => <span className="block text-right">{amountNode(r.i, r.l)}</span> }] : []),
  ];
  return isDesktop ? (
    <div data-testid="dsr-read-table">
      <DataTable tableId="site-report-read-lines" embedded sortable={false} hiddenColumns={NO_HIDDEN} accessibleName={t('progress.title', 'Progress')}
        rows={rows} rowKey={(r) => String(r.l.id ?? r.i)} rowTestId={(r) => `dsr-read-line-${r.i}`} columns={tableColumns} />
    </div>
  ) : (
    <ul className="space-y-3" data-testid="dsr-read-cards">
      {rows.map((r) => (
        <FramedListItem inset surface key={r.l.id ?? r.i} data-testid={`dsr-read-line-${r.i}`} className={cn('p-4', r.l.removed && 'bg-muted/40')}>
          <div className="flex items-start justify-between gap-2">
            <span className={cn('break-words font-medium text-foreground', r.l.removed && 'line-through')}>{r.name}</span>
            {r.label && <LineLabelBadge tone={r.label.tone} testId={`dsr-read-label-${r.i}`}>{r.label.text}</LineLabelBadge>}
          </div>
          {r.summary && <p className="mt-1 text-muted-foreground" data-testid={`dsr-line-summary-${r.i}`}>{r.summary}</p>}
          {r.note && <p className="mt-1 text-muted-foreground" data-testid={`dsr-line-note-${r.i}`}>{r.note}</p>}
          {amountNode && <div className="mt-1 text-muted-foreground">{amountNode(r.i, r.l)}</div>}
          {checkColumns ? (
            <p className="mt-1 flex items-baseline justify-between gap-3 text-muted-foreground">
              <span>{t('check.reportedValue', { defaultValue: 'Reported {{value}}', value: `${r.reported} ${r.unit}`.trim() })}</span>
              <span className={cn('text-foreground', r.differs && 'font-semibold')}>{t('check.checkedValue', { defaultValue: 'Checked {{value}}', value: `${r.checked} ${r.unit}`.trim() })}</span>
            </p>
          ) : <p className="mt-1 text-foreground tabular-nums">{`${r.checked} ${r.unit}`.trim()}</p>}
        </FramedListItem>
      ))}
    </ul>
  );
};
