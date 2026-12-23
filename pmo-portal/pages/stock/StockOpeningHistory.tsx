import { orgDayNow } from '@/src/hooks/useOrgToday';
import React, { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ListPage } from '@/src/components/templates/ListPage';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { DateField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { FileInput } from '@/src/components/blocks/FileInput';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import { useRefusalText } from '@/src/lib/refusals';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { formatQuantity, formatStockValue } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { triggerBlobDownload } from '@/src/lib/download';
import { exportFilename } from '@/src/lib/export';
import { autoMap, parseWorkbook, rowToCells, validateRows, type Mapping, type ParsedSheet } from '@/src/lib/import';
import { NumberReadingQuestion } from '@/src/components/import/NumberReadingQuestion';
import { useNumberReading, useNumberReadingWords } from '@/src/components/import/useNumberReading';
import { buildTemplateWorkbook } from '@/src/lib/import/templateFile';
import { ImportParseError } from '@/src/lib/import/types';
import { makeStockMovementHistoryDescriptor, movementRowFromCells, STOCK_MOVEMENT_MAX_ROWS, type StockMovementRow } from '@/src/lib/import/stockMovementHistoryDescriptor';
import type { OpeningPreviewRow } from '@/src/lib/db/stockOpening';

import { DataTable, type Column } from '@/src/components/templates/table';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_SHOWN_CLIENT_ERRORS = 100;

interface ClientError { row: number; column: string; message: string }
/** What the file said, before its number reading: the sheet and its column match, or the problem that stopped it. */
interface PickedFile { id: number; name: string; sheet: ParsedSheet | null; mapping: Mapping; problem: string | null }
interface LoadedFile { id: number; name: string; rows: StockMovementRow[]; clientErrors: ClientError[]; problem: string | null }
interface Closing { key: string; location: string; item: string; qty: number; value: number | null; zeroCost: boolean }

const todayIso = orgDayNow;

/** The last accepted row per location and item, in the order the database applied them (date, then file order). */
function closingBalances(rows: readonly OpeningPreviewRow[]): Closing[] {
  const last = new Map<string, OpeningPreviewRow>();
  for (const r of rows) {
    if (r.verdict !== 'ok' || r.locationCode === null || r.itemCode === null) continue;
    const key = `${r.locationCode}\u0000${r.itemCode}`;
    const prev = last.get(key);
    if (!prev || (r.occurredOn ?? '') > (prev.occurredOn ?? '') || ((r.occurredOn ?? '') === (prev.occurredOn ?? '') && r.rowNo > prev.rowNo)) last.set(key, r);
  }
  return [...last.entries()]
    .map(([key, r]) => ({ key, location: r.locationCode ?? '', item: r.itemCode ?? '', qty: r.runQty ?? 0, value: r.runVal, zeroCost: r.zeroCost }))
    .sort((a, b) => a.location.localeCompare(b.location) || a.item.localeCompare(b.item));
}

/**
 * Opening stock with movement history (docs/specs/opening-stock-history.spec.md): an Admin loads the dated in-and-out movements of
 * each item and location from one template. Nothing posts until the preview is clean and the Admin confirms; the database runs the
 * same checks for the preview and the confirm.
 */
const StockOpeningHistory: React.FC = () => {
  const { t } = useTranslation(['stock', 'import']);
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const { toast } = useToast();
  const refusal = useRefusalText();
  const navigate = useNavigate();
  const currency = useOrgCurrency();
  const loc = getNumberLocale();
  const orgId = useAuth().currentUser?.org_id;
  const canLoad = may('manage', 'warehouse', { record: { viewOnly: realRole !== effectiveRole } });
  const descriptor = useMemo(() => makeStockMovementHistoryDescriptor(t), [t]);

  const [asOf, setAsOf] = useState('');
  const [picked, setFile] = useState<PickedFile | null>(null);
  const numberWords = useNumberReadingWords();
  const numberColumns = useMemo(
    () => descriptor.fields.flatMap((f) => (f.numeric && picked?.mapping[f.key] != null ? [picked.mapping[f.key] as number] : [])),
    [descriptor.fields, picked],
  );
  const numberReading = useNumberReading(picked?.sheet ?? null, numberColumns);
  // The one reading of the file's dotted numbers feeds the checks and the rows sent: preview and confirm see the same number.
  const file = useMemo<LoadedFile | null>(() => {
    if (!picked) return null;
    const { sheet, mapping } = picked;
    if (!sheet) return { id: picked.id, name: picked.name, rows: [], clientErrors: [], problem: picked.problem };
    const checks = validateRows(numberReading.rows, descriptor.fields, mapping);
    const clientErrors: ClientError[] = checks.flatMap((c) => {
      const errors = { ...c.errors };
      if (numberReading.pending) {
        for (const col of numberReading.ambiguous.cells.get(c.index) ?? []) {
          const field = descriptor.fields.find((f) => mapping[f.key] === col);
          if (field && !errors[field.key]) errors[field.key] = numberWords.rowMarked(numberReading.rows[c.index][col].trim());
        }
      }
      return Object.entries(errors).map(([key, message]) => ({ row: c.index + 1, column: descriptor.fields.find((x) => x.key === key)?.label ?? key, message: message ?? '' }));
    });
    const rows = numberReading.rows.map((r) => movementRowFromCells(rowToCells(r, descriptor.fields, mapping)));
    return { id: picked.id, name: picked.name, rows, clientErrors, problem: null };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the words are stable per language
  }, [picked, numberReading.rows, numberReading.pending, numberReading.ambiguous, descriptor.fields]);
  const [loaded, setLoaded] = useState<number | null>(null);
  const requestId = useRef<string>('');
  const seq = useRef(0);

  const ready = Boolean(file) && file!.problem === null && file!.clientErrors.length === 0 && !numberReading.pending && asOf !== '';
  const preview = useQuery({
    queryKey: ['stock-opening-preview', orgId, file?.id, asOf, numberReading.reading],
    queryFn: () => repositories.stockOpening.preview(asOf, file?.rows ?? []),
    enabled: ready && canLoad,
    retry: false,
    gcTime: 0,
  });
  const confirm = useMutation({
    mutationFn: () => repositories.stockOpening.load(asOf, file?.rows ?? [], requestId.current),
    onSuccess: (ids) => { setLoaded(ids.length); setFile(null); },
    onError: (err) => { const r = refusal(err); toast(r.headline, r.detail || undefined, 'warning'); },
  });

  const selectFile = async (f: File) => {
    setLoaded(null); setFile(null);
    const id = ++seq.current;
    requestId.current = crypto.randomUUID();
    try {
      const sheet = await parseWorkbook(await f.arrayBuffer(), STOCK_MOVEMENT_MAX_ROWS);
      if (id !== seq.current) return;
      const mapping = autoMap(sheet.headers, descriptor.fields);
      const missing = descriptor.fields.find((x) => x.required && mapping[x.key] == null);
      if (missing) { setFile({ id, name: f.name, sheet: null, mapping: {}, problem: t('stock:opening.errors.missingColumn', { column: missing.label }) }); return; }
      setFile({ id, name: f.name, sheet, mapping, problem: null });
    } catch (err) {
      if (id !== seq.current) return;
      const tooMany = err instanceof ImportParseError && err.code === 'too_many_rows';
      setFile({ id, name: f.name, sheet: null, mapping: {}, problem: tooMany ? t('stock:opening.errors.tooMany', { max: formatQuantity(String(STOCK_MOVEMENT_MAX_ROWS), loc) }) : t('stock:opening.errors.file') });
    }
  };

  const downloadTemplate = () => {
    void buildTemplateWorkbook(descriptor, {
      sheet: t('import:template.sheet', 'Template'), notes: t('import:template.notes', 'Notes'), field: t('import:template.field', 'Field'),
      required: t('import:template.required', 'Required'), optional: t('import:template.optional', 'Optional'),
      meaning: t('import:template.meaning', 'Meaning'), accepted: t('import:template.accepted', 'Accepted values'),
      rowCap: t('import:template.rowCap', 'Up to {{max}} rows per file.'),
    }).then((buf) => triggerBlobDownload(new Blob([buf], { type: XLSX_MIME }), exportFilename('opening-stock-template')));
  };

  const rows = useMemo(() => preview.data ?? [], [preview.data]);
  const refused = rows.filter((r) => r.verdict === 'refused').length;
  const closing = useMemo(() => closingBalances(rows), [rows]);
  const previewing = ready && preview.isPending;

  const blocker = !file ? t('stock:opening.confirm.noFile')
    : numberReading.pending ? numberWords.blocked
    : file.problem || file.clientErrors.length > 0 ? t('stock:opening.confirm.fixFile')
    : asOf === '' ? t('stock:opening.confirm.noDate')
    : preview.isError ? t('stock:opening.confirm.checkFailed')
    : previewing ? t('stock:opening.confirm.checking')
    : refused > 0 ? t('stock:opening.confirm.refused', { count: refused })
    : null;

  const templateColumns: Column<(typeof descriptor.fields)[number]>[] = [
    { key: 'column', header: t('stock:opening.template.column'), rowHeader: true, cell: (f) => <span className="font-medium text-foreground">{f.label}</span> },
    { key: 'required', header: t('stock:opening.template.required'), cell: (f) => <span className="text-sm">{f.required ? t('stock:opening.template.yes') : t('stock:opening.template.no')}</span> },
    { key: 'holds', header: t('stock:opening.template.holds'), cell: (f) => <span className="text-sm text-muted-foreground">{f.hint ?? ''}</span> },
  ];
  const errorColumns: Column<ClientError>[] = [
    { key: 'row', header: t('stock:opening.preview.row'), align: 'num', cell: (e) => <span className="tabular-nums">{e.row}</span> },
    { key: 'column', header: t('stock:opening.preview.column'), cell: (e) => e.column },
    { key: 'message', header: t('stock:opening.preview.status'), cell: (e) => <span className="text-sm text-destructive-text">{e.message}</span> },
  ];
  const verdictText = (r: OpeningPreviewRow): string => {
    if (r.verdict === 'ok') return t('stock:opening.preview.accepted');
    const code = (r.message ?? '').split(':')[0];
    return refusal({ message: `${code}: ` }).headline;
  };
  const previewColumns: Column<OpeningPreviewRow>[] = [
    { key: 'row', header: t('stock:opening.preview.row'), align: 'num', cell: (r) => <span className="tabular-nums">{r.rowNo}</span> },
    { key: 'date', header: t('stock:opening.preview.date'), cell: (r) => <span className="tabular-nums">{r.occurredOn ?? ''}</span> },
    { key: 'location', header: t('stock:opening.preview.location'), cell: (r) => r.locationCode ?? '' },
    { key: 'item', header: t('stock:opening.preview.item'), cell: (r) => r.itemCode ?? '' },
    { key: 'direction', header: t('stock:opening.preview.direction'), cell: (r) => (r.direction === 'out' ? t('stock:opening.preview.out') : r.direction === 'in' ? t('stock:opening.preview.in') : '') },
    { key: 'quantity', header: t('stock:opening.preview.quantity'), align: 'num', cell: (r) => <span className="tabular-nums">{r.quantity === null ? '' : formatQuantity(String(r.quantity), loc)}</span> },
    { key: 'status', header: t('stock:opening.preview.status'), cell: (r) => <span className={r.verdict === 'ok' ? 'text-sm text-muted-foreground' : 'text-sm font-medium text-destructive-text'}>{verdictText(r)}</span> },
  ];
  const closingColumns: Column<Closing>[] = [
    { key: 'location', header: t('stock:opening.preview.location'), rowHeader: true, cell: (c) => c.location },
    { key: 'item', header: t('stock:opening.preview.item'), cell: (c) => c.item },
    { key: 'qty', header: t('stock:opening.preview.quantity'), align: 'num', cell: (c) => <span className="tabular-nums">{formatQuantity(String(c.qty), loc)}</span> },
    { key: 'value', header: t('stock:opening.closing.value'), align: 'num', cell: (c) => (c.zeroCost ? <span className="text-sm text-muted-foreground">{t('stock:opening.closing.clientSupplied')}</span> : <span className="tabular-nums">{formatStockValue(c.value === null ? null : String(c.value), currency, loc)}</span>) },
  ];

  return (
    <ListPage forceFrame bodyInset={false} sectionNavigation={<StockTabs />} title={t('stock:opening.title')}>
      {!canLoad ? (
        <ListState variant="empty" icon="folder" title={t('stock:opening.notAdmin.title')} sub={t('stock:opening.notAdmin.sub')} />
      ) : loaded !== null ? (
        <ListState variant="empty" icon="folder" title={t('stock:opening.done.title')} sub={t('stock:opening.done.sub', { count: loaded })}
          action={{ label: t('stock:opening.done.openLedger'), onClick: () => navigate('/stock/ledger') }} />
      ) : (
        <div className="flex flex-col gap-3 pb-24 md:pb-0">
          <RecordSection className="rounded-none border-0 border-t bg-transparent shadow-none ring-0 first:border-t-0" title={t('stock:opening.template.title')} headingId="osh-template" flush>
            <DataTable
              rows={descriptor.fields} columns={templateColumns} rowKey={(f) => f.key} tableId="stock-opening-template" accessibleName={t('stock:opening.template.title')}
              mobileCardTitle={(f) => <span className="block min-h-11 font-semibold text-foreground">{f.label}</span>}
              mobileCardDetails={(f) => (
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-control">
                  <dt className="text-muted-foreground">{t('stock:opening.template.required')}</dt><dd>{f.required ? t('stock:opening.template.yes') : t('stock:opening.template.no')}</dd>
                  <dt className="text-muted-foreground">{t('stock:opening.template.holds')}</dt><dd className="min-w-0">{f.hint ?? ''}</dd>
                </dl>
              )}
            />
            <div className="px-4 py-3"><Button variant="outline" size="sm" onClick={downloadTemplate} data-testid="opening-download-template">{t('stock:opening.template.download')}</Button></div>
          </RecordSection>

          <RecordSection className="rounded-none border-0 border-t bg-transparent shadow-none ring-0 first:border-t-0" title={t('stock:opening.file.title')} headingId="osh-file" bodyClassName="flex flex-col gap-3">
            <div className="max-w-xs">
              <DateField label={t('stock:opening.asOf')} value={asOf} onChange={setAsOf} max={todayIso()} required />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <FileInput
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-testid="opening-file"
                aria-label={t('stock:opening.file.choose')}
                chooseLabel={file ? t('stock:opening.file.change') : t('stock:opening.file.choose')}
                hideFileName
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void selectFile(f); e.target.value = ''; }}
              />
              {file && <span className="text-sm text-muted-foreground">{file.name} · {t('stock:opening.file.rows', { count: file.rows.length })}</span>}
            </div>
            {file?.problem && <p role="alert" className="text-sm font-medium text-destructive-text">{file.problem}</p>}
          </RecordSection>

          {file && numberReading.ambiguous.count > 0 && <div className="px-4 py-3"><NumberReadingQuestion state={numberReading} /></div>}

          {file && file.clientErrors.length > 0 && (
            <RecordSection className="rounded-none border-0 border-t bg-transparent shadow-none ring-0 first:border-t-0" title={t('stock:opening.preview.title')} headingId="osh-errors" flush>
              <DataTable rows={file.clientErrors.slice(0, MAX_SHOWN_CLIENT_ERRORS)} columns={errorColumns} rowKey={(e) => `${e.row}-${e.column}`} tableId="stock-opening-file-errors" accessibleName={t('stock:opening.preview.title')}
                mobileCardTitle={(e) => <span className="block min-h-11 font-semibold text-foreground">{t('stock:opening.preview.rowN', { n: e.row })} · {e.column}</span>}
                mobileCardDetails={(e) => <p className="text-sm text-destructive-text">{e.message}</p>} />
            </RecordSection>
          )}

          {ready && (
            <RecordSection className="rounded-none border-0 border-t bg-transparent shadow-none ring-0 first:border-t-0" title={t('stock:opening.preview.title')} headingId="osh-preview" flush>
              {previewing && <ListState variant="loading" rows={4} />}
              {preview.isError && (
                <p role="alert" className="px-4 pb-3 text-sm font-medium text-destructive-text">{refusal(preview.error).headline}</p>
              )}
              {preview.isSuccess && (
                <>
                  <p className="px-4 pb-2 text-sm text-muted-foreground">
                    {t('stock:opening.preview.summary', { accepted: rows.length - refused, refused })}
                  </p>
                  <DataTable<OpeningPreviewRow>
                    rows={rows} columns={previewColumns} rowKey={(r) => String(r.rowNo)} tableId="stock-opening-preview" accessibleName={t('stock:opening.preview.title')}
                    mobileCardTitle={(r) => <span className="block min-h-11 font-semibold text-foreground">{t('stock:opening.preview.rowN', { n: r.rowNo })} · {r.itemCode ?? ''}</span>}
                    mobileCardDetails={(r) => (
                      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-control">
                        <dt className="text-muted-foreground">{t('stock:opening.preview.location')}</dt><dd>{r.locationCode ?? ''}</dd>
                        <dt className="text-muted-foreground">{t('stock:opening.preview.date')}</dt><dd className="tabular-nums">{r.occurredOn ?? ''}</dd>
                        <dt className="text-muted-foreground">{t('stock:opening.preview.quantity')}</dt><dd className="tabular-nums">{r.quantity === null ? '' : formatQuantity(String(r.quantity), loc)}</dd>
                        <dt className="text-muted-foreground">{t('stock:opening.preview.status')}</dt><dd className={r.verdict === 'ok' ? '' : 'font-medium text-destructive-text'}>{verdictText(r)}</dd>
                      </dl>
                    )}
                  />
                  {closing.length > 0 && (
                    <>
                      <h3 className="px-4 pt-4 pb-2 text-sm font-semibold text-foreground">{t('stock:opening.closing.title')}</h3>
                      <DataTable<Closing>
                        rows={closing} columns={closingColumns} rowKey={(c) => c.key} tableId="stock-opening-closing" accessibleName={t('stock:opening.closing.title')}
                        mobileCardTitle={(c) => <span className="block min-h-11 font-semibold text-foreground">{c.location} · {c.item}</span>}
                        mobileCardDetails={(c) => (
                          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-control">
                            <dt className="text-muted-foreground">{t('stock:opening.preview.quantity')}</dt><dd className="tabular-nums">{formatQuantity(String(c.qty), loc)}</dd>
                            <dt className="text-muted-foreground">{t('stock:opening.closing.value')}</dt>
                            <dd>{c.zeroCost ? t('stock:opening.closing.clientSupplied') : formatStockValue(c.value === null ? null : String(c.value), currency, loc)}</dd>
                          </dl>
                        )}
                      />
                    </>
                  )}
                </>
              )}
            </RecordSection>
          )}

          <div className="flex flex-wrap items-center gap-3 border-t px-3 py-3">
            <Button variant="primary" disabled={blocker !== null || confirm.isPending} onClick={() => confirm.mutate()} aria-describedby={blocker ? 'osh-blocker' : undefined} data-testid="opening-confirm">
              {t('stock:opening.confirm.button')}
            </Button>
            {blocker && <span id="osh-blocker" className="text-sm text-muted-foreground">{blocker}</span>}
          </div>
        </div>
      )}
    </ListPage>
  );
};

export default StockOpeningHistory;
