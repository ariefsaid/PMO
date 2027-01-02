import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { ProgressBar } from '@/src/components/blocks/figures/ProgressBar';
import { StatTiles } from '@/src/components/blocks/figures/StatTiles';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useToast } from '@/src/components/blocks/Toast';
import { DataTable, type Column } from '@/src/components/templates/table';
import { usePaymentRequestImportResult } from '@/src/hooks/useProcurementRecords';
import { triggerBlobDownload } from '@/src/lib/download';
import { exportFilename } from '@/src/lib/export';
import { isValidCalendarDate } from '@/src/lib/export/cellType';
import { formatCurrency, formatDay, formatNumberWhole } from '@/src/lib/format';
import { buildFailedRowsWorkbook } from '@/src/lib/import/failedRowsFile';
import { historyStateOf, paymentHistoryWords, willLoad, type HistoryImportSession } from '@/src/lib/import/paymentHistoryDescriptor';
import { minusMoney } from '@/src/lib/moneyCents';
import type { PaymentHistoryImportResult, PaymentHistoryImportRow } from '@/src/lib/paymentRequests/contract';
import { checkPaymentRequestImportLinks } from '@/src/lib/repositories/paymentRequestImportLinks';
import { FormDialog } from '@/src/components/blocks/dialogs/FormDialog';

type ResultRow = PaymentHistoryImportResult['rows'][number];
type Total = PaymentHistoryImportResult['totals'][number];
type DeadLink = PaymentHistoryImportResult['links'][number];
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// eslint-disable-next-line react-refresh/only-export-components -- the card under the dialog asks the same
export const isNotLoaded = (row: ResultRow) => row.outcome === 'refused' || row.outcome === 'left_out';

/** How many of the source rows got each outcome. A loaded row is a history record or a draft, by its status in the file, so those two need the session. */
// eslint-disable-next-line react-refresh/only-export-components -- the card under the dialog counts the same rows
export function historyCounts(result: PaymentHistoryImportResult, session?: HistoryImportSession) {
  const source = new Map(session?.rows.map((row) => [row.n, row]));
  const loaded = result.rows.filter((row) => row.outcome === 'loaded');
  const drafts = loaded.filter((row) => historyStateOf(source.get(row.n)?.status ?? null) === 'open').length;
  const of = (outcome: ResultRow['outcome']) => result.rows.filter((row) => row.outcome === outcome).length;
  return { all: result.rows.length, loaded: loaded.length, records: loaded.length - drafts, drafts, unchanged: of('unchanged'), refused: of('refused'), leftOut: of('left_out') };
}

/** The rows that were not loaded, as the file had them, with the reason in the last column. */
// eslint-disable-next-line react-refresh/only-export-components -- the card under the dialog downloads the same rows
export function useDownloadNotLoaded(session: HistoryImportSession) {
  const { t } = useTranslation('paymentRequestsImport');
  const { toast } = useToast();
  return async (result: PaymentHistoryImportResult) => {
    const { label, effect } = paymentHistoryWords(t);
    const keys = Object.keys(label) as (keyof typeof label)[];
    const cells: string[][] = [];
    for (const row of session.rows) cells[row.n - 2] = keys.map((key) => [row[key] ?? ''].flat().join('|'));
    const source = new Map(session.rows.map((row) => [row.n, row]));
    try {
      const buffer = await buildFailedRowsWorkbook({
        headers: keys, rows: cells, skipped: [],
        failed: result.rows.filter(isNotLoaded).flatMap((row) => { const from = source.get(row.n); return from ? [{ index: row.n - 2, reason: effect(row.outcome, row.reason, from) }] : []; }),
        labels: {
          sheet: t('paymentRequestsImport:history.file.sheet', 'Not loaded'), alreadyThere: t('paymentRequestsImport:unchanged', 'Unchanged'),
          rowInFile: t('paymentRequestsImport:history.file.row', 'Row in your file'), reason: t('paymentRequestsImport:history.file.reason', 'Reason'),
        },
      });
      triggerBlobDownload(new Blob([buffer], { type: XLSX_MIME }), exportFilename('PaymentHistoryNotLoaded'));
    } catch {
      toast(t('paymentRequestsImport:history.file.failed', 'The file could not be made'), t('paymentRequestsImport:tryAgain', 'Try again'), 'warning');
    }
  };
}

interface LinkState { status: 'checking' | 'done' | 'failed'; checked: number; reached: number; notReached: number; remaining: number | null }
const START: LinkState = { status: 'checking', checked: 0, reached: 0, notReached: 0, remaining: null };

/** Asks for the next links until none is left. The rows are saved already, so a check that stops loses nothing. */
// eslint-disable-next-line react-refresh/only-export-components -- the card under the dialog reads the same check
export function useLinkCheck(batchId: string) {
  const [state, setState] = useState<LinkState>(START);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        for (;;) {
          const answer = await checkPaymentRequestImportLinks(batchId);
          if (!live) return;
          // A call that checks nothing while links are left would repeat without end.
          if (answer.remaining > 0 && answer.checked === 0) throw new Error('The link check does not move on.');
          const done = answer.remaining === 0;
          setState((now) => ({
            status: done ? 'done' : 'checking', checked: now.checked + answer.checked, reached: now.reached + answer.reached,
            notReached: now.notReached + answer.not_reached, remaining: answer.remaining,
          }));
          if (done) return;
        }
      } catch {
        if (live) setState((now) => ({ ...now, status: 'failed' }));
      }
    })();
    return () => { live = false; };
  }, [batchId, attempt]);
  return { ...state, retry: () => { setState((now) => ({ ...now, status: 'checking' })); setAttempt((n) => n + 1); } };
}
export type LinkCheck = ReturnType<typeof useLinkCheck>;

function Bar({ label, done, all }: { label: string; done: number; all: number }) {
  const { t } = useTranslation('paymentRequestsImport');
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto] items-center gap-3">
      <span>{label}</span>
      <ProgressBar widthless tone="primary" aria-label={label} value={all > 0 ? (done / all) * 100 : 100} className="w-full" />
      <span className="text-right font-medium tabular-nums">{t('paymentRequestsImport:history.progress', '{{done}} of {{all}}', { done: formatNumberWhole(done), all: formatNumberWhole(all) })}</span>
    </div>
  );
}

/** What happened to each row of one history import, the totals of each project and the links that were not reached. */
export function HistoryResult({ session, links, onClose }: { session: HistoryImportSession; links: LinkCheck; onClose: () => void }) {
  const { t } = useTranslation('paymentRequestsImport');
  const checking = links.status === 'checking';
  const { data: result, isError, isFetching, refetch } = usePaymentRequestImportResult(session.batchId, !checking);
  const download = useDownloadNotLoaded(session);
  // The result may be open from before a second link check: what it read then is old.
  const wasChecking = useRef(checking);
  useEffect(() => {
    if (wasChecking.current && !checking && result) void refetch();
    wasChecking.current = checking;
  }, [checking, result, refetch]);
  const close = t('paymentRequestsImport:done', 'Done');

  if (checking) {
    const sent = session.rows.filter((row) => willLoad(session, row));
    const all = links.remaining === null ? sent.reduce((sum, row) => sum + (row.document_links?.length ?? 0), 0) : links.checked + links.remaining;
    return (
      <FormDialog frame="ruled" title={t('paymentRequestsImport:history.loading', 'Loading…')} onClose={onClose} footer={<Button variant="primary" disabled>{close}</Button>}>
        <div role="status" className="flex flex-col gap-3">
          <Bar label={t('paymentRequestsImport:history.saving', 'Saving')} done={sent.length} all={sent.length} />
          <Bar label={t('paymentRequestsImport:history.links', 'Links')} done={links.checked} all={all} />
        </div>
        <p className="text-muted-foreground">{t('paymentRequestsImport:history.savedFirst', 'The data is saved. The link check only adds information. If it stops, the addresses stay.')}</p>
      </FormDialog>
    );
  }
  const counts = result && historyCounts(result, session);
  return (
    <FormDialog frame="ruled"
      wide onClose={onClose}
      title={t('paymentRequestsImport:history.finished', 'History import finished')}
      description={counts && t('paymentRequestsImport:history.loadedOf', '{{loaded}} of {{all}} rows loaded.', { loaded: formatNumberWhole(counts.loaded), all: formatNumberWhole(counts.all) })}
      footer={<>
        {result && result.rows.some(isNotLoaded) && (
          <Button variant="outline" className="sm:mr-auto" onClick={() => void download(result)}><Icon name="download" />{t('paymentRequestsImport:history.download', 'Download refused and left out rows')}</Button>
        )}
        <Button variant="primary" onClick={onClose}>{close}</Button>
      </>}
    >
      {links.status === 'failed' && (
        <StatusNotice tone="warning" density="inset" role="alert" foreground>
          <b className="font-semibold">{t('paymentRequestsImport:history.linksStopped', 'The link check stopped')}</b>
          <span>{t('paymentRequestsImport:history.linksStoppedSub', 'The rows are saved and the addresses stay. Check the remaining links again.')}</span>
          <span className="mt-2"><Button variant="outline" size="sm" onClick={links.retry}><Icon name="refresh" />{t('paymentRequestsImport:tryAgain', 'Try again')}</Button></span>
        </StatusNotice>
      )}
      {result && counts ? <ResultBody result={result} counts={counts} session={session} links={links} />
        : isError ? <ListState variant="error" title={t('paymentRequestsImport:history.resultFailed', 'The result could not be loaded')} sub={t('paymentRequestsImport:history.resultFailedSub', 'The rows are saved.')} onRetry={() => void refetch()} />
          : <ListState variant="loading" aria-busy={isFetching} />}
    </FormDialog>
  );
}

/** A refused row reads in red and a left out row in the normal colour. A loaded row needs no attention. */
const NOTE_TONE: Partial<Record<ResultRow['outcome'], string>> = { refused: 'text-destructive-text', left_out: 'text-foreground' };

function ResultBody({ result, counts, session, links }: { result: PaymentHistoryImportResult; counts: ReturnType<typeof historyCounts>; session: HistoryImportSession; links: LinkCheck }) {
  const { t } = useTranslation('paymentRequestsImport');
  const [page, setPage] = useState(1);
  const { label, effect, overhead } = paymentHistoryWords(t);
  const source = new Map(session.rows.map((row) => [row.n, row]));
  const from = (row: ResultRow): PaymentHistoryImportRow | undefined => source.get(row.n);

  const why = (total: Total) => result.rows.filter((row) => {
    const sent = from(row);
    return isNotLoaded(row) && sent?.project_code === total.project_code && (sent?.currency ?? '').toUpperCase() === total.currency.toUpperCase();
  }).map((row) => (row.outcome === 'refused'
    ? t('paymentRequestsImport:history.totals.refused', '{{key}} refused', { key: row.source_row_id ?? row.n })
    : t('paymentRequestsImport:history.totals.leftOut', '{{key}} left out', { key: row.source_row_id ?? row.n }))).join(', ');
  const money = (amount: number, total: Total) => <span className="whitespace-nowrap tabular-nums">{formatCurrency(amount, total.currency, { precision: Number.isInteger(amount) ? 'whole' : 'minor' })}</span>;
  const gap = (total: Total) => minusMoney(total.source_amount, total.stored_amount);
  const totalColumns: Column<Total>[] = [
    { key: 'project', header: label.project_code, kind: 'primary', cell: (row) => row.project_code ?? overhead },
    { key: 'source', header: t('paymentRequestsImport:history.totals.source', 'Amount in the file'), kind: 'money', align: 'num', cell: (row) => money(row.source_amount, row) },
    { key: 'stored', header: t('paymentRequestsImport:history.totals.stored', 'Amount stored'), kind: 'money', align: 'num', cell: (row) => money(row.stored_amount, row) },
    { key: 'gap', header: t('paymentRequestsImport:history.totals.gap', 'Difference'), kind: 'money', align: 'num', cell: (row) => (gap(row) === 0 ? <StatusBadge tone="positive">{t('paymentRequestsImport:history.totals.same', 'Same')}</StatusBadge> : money(gap(row), row)) },
    { key: 'why', header: t('paymentRequestsImport:history.totals.why', 'Explanation'), kind: 'text', size: 260, cell: (row) => (
      <span className={`break-words ${gap(row) === 0 ? 'text-muted-foreground' : 'text-warning-foreground'}`}>{why(row) || (gap(row) === 0 ? t('paymentRequestsImport:history.totals.all', 'Every row is loaded') : '—')}</span>) },
  ];

  const linkReason: Record<DeadLink['reason'], string> = {
    host_not_allowed: t('paymentRequestsImport:history.dead.host', 'Host is not allowed'), timeout: t('paymentRequestsImport:history.dead.timeout', 'No answer after 5 seconds'),
    status: t('paymentRequestsImport:history.dead.status', 'The address answered with an error'), private_address: t('paymentRequestsImport:history.dead.private', 'A private network address is not opened'),
  };
  const linkColumns: Column<DeadLink>[] = [
    { key: 'number', header: label.request_number, kind: 'primary', size: 140, cell: (row) => row.number },
    // The address stays text. A person who opens an address that was not checked leaves the app without a warning.
    { key: 'url', header: t('paymentRequestsImport:history.dead.address', 'Address'), kind: 'text', size: 460, cell: (row) => <span className="break-all">{row.url}</span> },
    { key: 'reason', header: t('paymentRequestsImport:history.file.reason', 'Reason'), kind: 'text', size: 260, cell: (row) => <span className="text-warning-foreground">{linkReason[row.reason] ?? row.reason}</span> },
  ];

  const badge = (row: ResultRow) => {
    if (row.outcome === 'refused') return <StatusBadge tone="danger">{t('paymentRequestsImport:refused', 'Refused')}</StatusBadge>;
    if (row.outcome === 'left_out') return <StatusBadge>{t('paymentRequestsImport:history.badge.leftOut', 'Left out')}</StatusBadge>;
    if (row.outcome === 'unchanged') return <StatusBadge>{t('paymentRequestsImport:unchanged', 'Unchanged')}</StatusBadge>;
    return historyStateOf(from(row)?.status ?? null) === 'open'
      ? <StatusBadge tone="info">{t('paymentRequestsImport:history.badge.draft', 'Draft')}</StatusBadge>
      : <StatusBadge tone="positive">{t('paymentRequestsImport:history.badge.record', 'History')}</StatusBadge>;
  };
  const rowColumns: Column<ResultRow>[] = [
    { key: 'row', header: t('paymentRequestsImport:history.row', 'Row'), kind: 'number', align: 'num', size: 64, cell: (row) => row.n },
    { key: 'number', header: label.request_number, kind: 'text', size: 130, cell: (row) => from(row)?.request_number ?? '—' },
    { key: 'status', header: label.status, kind: 'text', size: 120, cell: (row) => from(row)?.status ?? '—' },
    { key: 'date', header: label.requested_on, kind: 'date', size: 120, cell: (row) => { const day = from(row)?.requested_on; return day && isValidCalendarDate(day) ? formatDay(day) : day ?? '—'; } },
    { key: 'project', header: label.project_code, kind: 'text', size: 120, cell: (row) => from(row)?.project_code ?? overhead },
    { key: 'outcome', header: t('paymentRequestsImport:history.outcome', 'Outcome'), kind: 'status', size: 120, cell: badge },
    { key: 'note', header: t('paymentRequestsImport:history.note', 'Note'), kind: 'text', size: 320, cell: (row) => { const sent = from(row); return <span className={`break-words ${NOTE_TONE[row.outcome] ?? 'text-muted-foreground'}`}>{sent ? effect(row.outcome, row.reason, sent) : '—'}</span>; } },
  ];
  const section = (title: string, sub: string | null, table: React.ReactNode) => (
    <section aria-label={title} className="flex flex-col gap-2"><h3 className="font-semibold">{title}</h3>{sub && <p className="text-muted-foreground">{sub}</p>}{table}</section>
  );
  return (
    <div className="flex flex-col gap-6" data-ph-mask="true">
      <StatTiles columns={5} tiles={[
        { label: t('paymentRequestsImport:history.count.records', 'History records'), value: formatNumberWhole(counts.records), testId: 'history-records' },
        { label: t('paymentRequestsImport:history.count.drafts', 'Drafts to send'), value: formatNumberWhole(counts.drafts), testId: 'history-drafts' },
        { label: t('paymentRequestsImport:unchanged', 'Unchanged'), value: formatNumberWhole(counts.unchanged), testId: 'history-unchanged' },
        { label: t('paymentRequestsImport:refused', 'Refused'), value: formatNumberWhole(counts.refused), tone: counts.refused > 0 ? 'neg' : undefined, testId: 'history-refused' },
        { label: t('paymentRequestsImport:history.badge.leftOut', 'Left out'), value: formatNumberWhole(counts.leftOut), testId: 'history-left-out' },
      ]} />
      {section(t('paymentRequestsImport:history.totals.title', 'Total per project'), t('paymentRequestsImport:history.totals.sub', 'A difference comes from the rows that were refused or left out. Each currency has its own line.'),
        <DataTable rows={result.totals} columns={totalColumns} rowKey={(row) => `${row.project_code ?? ''} ${row.currency}`} sortable={false}
          mobileCardTitle={(row) => `${row.project_code ?? overhead} · ${row.currency}`} accessibleName={t('paymentRequestsImport:history.totals.title', 'Total per project')} tableId="payment-history-totals" />)}
      {(result.links.length > 0 || links.checked > 0) && section(t('paymentRequestsImport:history.dead.title', 'Document links that were not reached'),
        t('paymentRequestsImport:history.dead.sub', '{{checked}} addresses checked. {{reached}} reached. {{notReached}} not reached. Each address stays on its request.',
          { checked: formatNumberWhole(links.checked), reached: formatNumberWhole(links.reached), notReached: formatNumberWhole(links.notReached) }),
        result.links.length > 0 ? <DataTable rows={result.links} columns={linkColumns} rowKey={(row) => `${row.request_id} ${row.url}`} sortable={false} paginateRows
          mobileCardTitle={(row) => row.number} accessibleName={t('paymentRequestsImport:history.dead.title', 'Document links that were not reached')} tableId="payment-history-links" /> : null)}
      {section(t('paymentRequestsImport:history.every', 'Every row in the file'), null,
        <DataTable rows={result.rows} columns={rowColumns} rowKey={(row) => String(row.n)} sortable={false} paginateRows
          total={result.rows.length} pagination={{ page, pageSize: 10, onPageChange: setPage }}
          mobileCardTitle={(row) => t('paymentRequestsImport:history.rowNumber', 'Row {{n}}', { n: row.n })} accessibleName={t('paymentRequestsImport:history.every', 'Every row in the file')} tableId="payment-history-rows" />)}
    </div>
  );
}
