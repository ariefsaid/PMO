import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { DOT_TONE } from '@/src/components/blocks/tone';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { StatusPill, type StatusVariant } from '@/src/components/blocks/StatusPill';
import { DataTable, type Column } from '@/src/components/templates/table';
import { withEnglishOrgTerms } from '@/src/lib/i18n/orgTerms';
import { formatNumberWhole } from '@/src/lib/format';
import { cn } from '@/src/lib/ui/cn';
import type { ImportDescriptor, RowCase, RowOutcome } from '@/src/lib/import';
import { NumberReadingQuestion } from './NumberReadingQuestion';
import { ROW_CASES } from './useServerRows';
import type { UseImportWizard } from './useImportWizard';

/** The header is row 1 of the file and indexes are 0-based: the row number the person sees in the spreadsheet. */
const fileRow = (index: number) => index + 2;
/** A page that fits the window at desktop height, so its pager stays in view. */
const PAGE_SIZE = 10;
const PAGE_SIZES = [PAGE_SIZE, 25, 50, 100];
/** One two-line row, and the filters, header and pager around the rows: the frame has its height before the check ends. */
const ROW_PX = 53;
const CHROME_PX = 140;
const CASE_VARIANT: Record<RowCase, StatusVariant> = { refused: 'lost', changed: 'warn', new: 'won', unchanged: 'neutral' };

/** LITERAL keys per case: the i18n completeness gate scans for them. */
function caseWord(kind: RowCase, t: TFunction): string {
  if (kind === 'refused') return t('import:server.case.refused', 'Refused');
  if (kind === 'changed') return t('import:server.case.changed', 'Changed');
  if (kind === 'new') return t('import:server.case.new', 'New');
  return t('import:server.case.unchanged', 'Unchanged');
}

interface StepProps<Input> { wiz: UseImportWizard; descriptor: ImportDescriptor<Input> }

/** The preview of an import whose rows the server decides: the counts filter one table of all rows. */
export function ServerPreview<Input>({ wiz, descriptor }: StepProps<Input>) {
  const { t, i18n } = useTranslation('import');
  const [chosen, setChosen] = React.useState<RowCase | null>(null);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(PAGE_SIZE);
  const { status, rows, counts, retryCheck } = wiz.server!;
  // A new check can empty the chosen case; its button is then inactive, so the table shows every row.
  const filter = chosen && counts[chosen] > 0 ? chosen : null;
  const checking = status === 'checking';
  const frameRows = Math.min(wiz.counts.total, PAGE_SIZE);
  const shown = filter ? rows.filter((row) => row.case === filter) : rows;
  const show = (next: RowCase | null) => { setChosen(next); setPage(1); };

  const locale = i18n.resolvedLanguage ?? i18n.language;
  const fields = descriptor.fields.filter((field) => !field.hideInPreview && !field.internal);
  const cellOf = (row: RowOutcome, key: string) => {
    const col = wiz.mapping[key];
    return col == null ? '' : (wiz.parsed?.rows[row.index]?.[col] ?? '');
  };
  // `__` keeps the built-in columns apart from a field of the same name. The table writes each key into the name of a CSS
  // variable with the column's width, so a key holds only letters, digits, `-` and `_`.
  const columns: Column<RowOutcome>[] = [
    { key: '__row', header: t('import:preview.row', 'Row'), kind: 'number', align: 'num', size: 64, cell: (row) => fileRow(row.index), exportValue: (row) => fileRow(row.index) },
    { key: '__status', header: t('import:preview.status', 'Status'), kind: 'status', size: 130, exportValue: (row) => caseWord(row.case, t), cell: (row) => <StatusPill variant={CASE_VARIANT[row.case]} dot>{caseWord(row.case, t)}</StatusPill> },
    ...fields.map((field, position): Column<RowOutcome> => ({
      key: field.key,
      header: field.labelIsAppCopy ? withEnglishOrgTerms(field.label, locale) : field.label,
      kind: 'text',
      size: field.previewSize ?? 120,
      ...(field.numeric ? { align: 'num' as const } : {}),
      cell: (row) => {
        const raw = cellOf(row, field.key);
        const display = row.display?.[field.key];
        if (display?.standard) return <span className="text-muted-foreground">{display.text} · {t('import:server.standard', 'standard')}</span>;
        const text = display?.text ?? (field.format?.(raw) ?? raw);
        // A bare "—" lets the table drop an optional column left blank on every row.
        if (!text) return '—';
        if (position > 0) return <span className={field.numeric ? 'whitespace-nowrap tabular-nums' : 'break-words'}>{text}</span>;
        // The first column names the row: the looked-up name, over the file's own cell.
        return (
          <span className="flex min-w-0 flex-col">
            <span className="break-words font-medium text-foreground">{text}</span>
            {display && raw && raw !== text && <span className="break-words text-muted-foreground">{raw}</span>}
          </span>
        );
      },
    })),
    { key: '__effect', stickyEnd: true, header: t('import:server.effect', 'What happens'), kind: 'text', size: 300, minSize: 260, exportValue: (row) => row.effect, cell: (row) => <span className={cn('break-words', row.case === 'refused' && 'text-destructive-text', row.case === 'unchanged' && 'text-muted-foreground')}>{row.effect}</span> },
  ];

  // While the check runs the same table holds grey shapes, so nothing moves when the answers come.
  const waitingRows = Array.from({ length: frameRows }, (_, index): RowOutcome => ({ index, case: 'unchanged', effect: '' }));
  const waitingColumns = columns.map((col) => ({ ...col, cell: () => <Skeleton className={col.key === fields[0]?.key ? 'h-9 w-full min-w-12' : 'h-4 w-full min-w-8'} /> }));

  return (
    <div className="flex flex-col gap-3">
      <NumberReadingQuestion state={wiz.numberReading} />
      {status !== 'waiting' && (
        <div className="flex flex-col gap-3" style={{ minHeight: frameRows * ROW_PX + CHROME_PX }} aria-busy={checking || undefined} data-ph-mask="true">
          {status === 'failed' ? (
            <ListState
              variant="error"
              title={t('import:server.checkFailed', 'The rows could not be checked')}
              sub={t('import:wizard.nothingSaved', 'Nothing is saved yet')}
              retryLabel={t('import:match.retry', 'Try again')}
              onRetry={retryCheck}
            />
          ) : <>
          <div role="group" aria-label={t('import:server.filter', 'Show rows')} className="flex flex-wrap gap-2">
            {[null, ...ROW_CASES].map((kind) => {
              const count = kind ? counts[kind] : rows.length;
              return (
                <Button
                  key={kind ?? 'all'}
                  variant="outline"
                  size="sm"
                  className="touch-target aria-pressed:border-primary aria-pressed:bg-accent"
                  aria-pressed={filter === kind}
                  disabled={checking || count === 0}
                  onClick={() => show(kind)}
                >
                  {kind === 'refused' && count > 0 && <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', DOT_TONE.danger)} />}
                  {kind ? caseWord(kind, t) : t('import:server.all', 'All')}
                  {status === 'ready' && <> <span className="tabular-nums text-muted-foreground">{formatNumberWhole(count)}</span></>}
                </Button>
              );
            })}
          </div>
          <DataTable
            rows={checking ? waitingRows : shown}
            columns={checking ? waitingColumns : columns}
            rowKey={(row) => String(row.index)}
            sortable={!checking}
            mobileCardTitle={(row) => checking ? <Skeleton className="h-5 w-20" /> : t('import:preview.rowNumber', 'Row {{n}}', { n: fileRow(row.index) })}
            accessibleName={t('import:preview.tableName', 'Import row preview')}
            tableId={`components-import-importwizard-server-${descriptor.entity.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
            total={checking ? undefined : shown.length}
            paginateRows
            pagination={{ page, pageSize, pageSizes: PAGE_SIZES, onPageChange: setPage, onPageSizeChange: (size) => { setPageSize(size); setPage(1); } }}
            // One left edge (screen rule 1): rows run to the panel edge so the cell text sits on the panel's own inset.
            embedded
            className="-mx-[var(--table-cell-inset)] w-[calc(100%+2*var(--table-cell-inset))] max-w-none text-control"
          />
          </>}
        </div>
      )}
    </div>
  );
}

/** The save stopped before its last call: what is saved, why it stopped, and the way on. */
export function ServerInterrupted({ wiz }: { wiz: UseImportWizard }) {
  const { t } = useTranslation('import');
  const { saved, toSave, interruption } = wiz.server!;
  return (
    <div className="flex flex-col items-start gap-3">
      <StatusNotice role="alert" tone="warning" density="inset" className="w-full">
        <p className="font-semibold">{t('import:server.savedOf', '{{saved}} of {{total}} rows saved', { saved: formatNumberWhole(saved), total: formatNumberWhole(toSave) })}</p>
        {!interruption?.connectionLost && interruption?.reason && <p>{interruption.reason}</p>}
        <p>{interruption?.connectionLost
          ? t('import:server.connectionLost', 'The connection was lost. Continue, or import the same file again later. Rows that are already saved do not change.')
          : t('import:server.stopped', 'The import stopped. Rows that are already saved do not change.')}</p>
      </StatusNotice>
      <Button variant="outline" onClick={() => void wiz.continueSave()}>
        <Icon name="refresh" />
        {t('import:server.continue', 'Continue the import')}
      </Button>
    </div>
  );
}

/** What really happened, in the words of the import. */
export function ServerResult<Input>({ wiz, descriptor }: StepProps<Input>) {
  const { counts } = wiz.server!;
  const order: RowCase[] = ['new', 'changed', 'unchanged', 'refused'];
  return (
    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-control" data-testid="import-server-result">
      {order.map((kind) => (
        <React.Fragment key={kind}>
          <dt className="text-muted-foreground">{descriptor.serverRows!.resultLabels[kind]}</dt>
          <dd className="text-right font-medium tabular-nums text-foreground">{formatNumberWhole(counts[kind])}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}
