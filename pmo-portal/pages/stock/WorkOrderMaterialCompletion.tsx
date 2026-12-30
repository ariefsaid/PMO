import React, { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { ListPage } from '@/src/components/templates/ListPage';
import { ListState } from '@/src/components/blocks/ListState';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { MaterialProgressBanner } from './WorkOrderMaterialProgressBanner';
import { useOrgName } from '@/src/hooks/useOrgName';
import { useWorkOrder } from '@/src/hooks/useWorkOrderRecord';
import { useWorkOrderMaterialCompletion } from '@/src/hooks/useStockSiteWork';
import { PrintDocument, PrintActionBar, PrintHeader, PrintTable, PrintSignatureBlocks, type PrintTableColumn } from '@/src/components/print';
import type { MaterialCompletionRow } from '@/src/lib/repositories/stockSiteWork';
import { formatQuantity, formatStockValue } from '@/src/lib/stockFormat';
import { cn } from '@/src/lib/ui/cn';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';

/**
 * Material completion of one work order (1124d), read as one sum (#3848): issued, minus used, plus returned, plus or minus the count difference,
 * equals left, with totals. Moves are not part of the sum, so they stand under the material name. Read-only, one database read that also carries the issued-ahead-of-progress warning above it (#3344); print it to PDF and attach it
 * to the close-out item as its document. Cost figures show only when the database sent them (roles without cost access never receive them).
 */
const isNegative = (r: MaterialCompletionRow) => Number(r.balance) < 0;

const WorkOrderMaterialCompletion: React.FC = () => {
  const { t } = useTranslation('stock');
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const orgName = useOrgName();
  const validId = Boolean(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
  const wo = useWorkOrder(validId ? id : undefined);
  const q = useWorkOrderMaterialCompletion(id, validId);
  // A retry is one request per failed read. The ref blocks a second press before the state update lands (#3551).
  const [retryingId, setRetryingId] = useState<string>();
  const retryBusy = useRef<string | undefined>(undefined);
  const retrying = Boolean(id && retryingId === id);
  const retry = () => {
    if (!id || !validId || retryBusy.current === id) return;
    // Only a failed read that is not already fetching repeats. The completion read never starts without a valid order.
    const reads: Promise<unknown>[] = [];
    if (wo.isError && !wo.isFetching) reads.push(wo.refetch());
    if (q.isError && !q.isFetching) reads.push(q.refetch());
    if (reads.length === 0) return;
    retryBusy.current = id;
    setRetryingId(id);
    void Promise.allSettled(reads).finally(() => {
      if (retryBusy.current !== id) return;
      retryBusy.current = undefined;
      setRetryingId(undefined);
    });
  };
  const loc = getNumberLocale();
  const back = () => navigate(id ? `/work-orders/${id}` : '/projects');
  const notFound = <AccessDenied variant="notFound" title={t('materialCompletion.notFound')} sub={t('materialCompletion.notFoundSub')} backLabel={t('materialCompletion.backToOrders')} onBack={() => navigate('/work-orders')} />;
  const error = <ListState variant="error" title={t('states.errorTitle')} sub={t('states.errorSub')} retryLabel={t('actions.retry')} onRetry={retry} retrying={retrying} />;
  if (!validId) return notFound;
  // Keep the error on screen while its retry runs, so Retry stays mounted and keeps keyboard focus.
  if (retrying) return error;
  if (wo.isPending) return <ListState variant="loading" rows={4} />;
  if (wo.isError) return error;
  if (!wo.data) return notFound;
  if (q.isPending) return <ListState variant="loading" rows={4} />;
  if (q.isError) return error;
  const row = wo.data;
  const data = q.data;
  const showValue = data.valueTotals !== null;
  const currency = row.currency;
  const num = (v: string) => <span className="whitespace-nowrap tabular-nums">{formatQuantity(v, loc)}</span>;
  const money = (v: string | undefined) => (v === undefined ? '' : <span className="whitespace-nowrap tabular-nums">{formatStockValue(v, currency, loc)}</span>);
  const title = t('materialCompletion.title');
  const moves = (r: Pick<MaterialCompletionRow, 'movedIn' | 'movedOut'>) => (Number(r.movedIn) !== 0 || Number(r.movedOut) !== 0) && <> · {t('materialCompletion.moves', { in: formatQuantity(r.movedIn, loc), out: formatQuantity(r.movedOut, loc) })}</>;
  const cell = 'py-2 px-2 sm:px-3 text-sm text-right';
  const columns: PrintTableColumn<MaterialCompletionRow>[] = [
    { key: 'item', header: t('materialCompletion.item'), render: (r) => (
      <span>
        <span className="font-mono font-medium">{r.itemCode}</span> {r.itemName}
        <span className="block text-xs text-muted-foreground">
          {stockUnitCode(r.unitCode, t)}
          {moves(r)}
        </span>
      </span>) },
    { key: 'issued', header: t('materialCompletion.issued'), align: 'right', render: (r) => num(r.issued) },
    { key: 'used', header: `− ${t('materialCompletion.used')}`, align: 'right', render: (r) => num(r.used) },
    { key: 'returned', header: `+ ${t('materialCompletion.returned')}`, align: 'right', render: (r) => num(r.returned) },
    { key: 'counted', header: `± ${t('materialCompletion.counted')}`, align: 'right', render: (r) => num(r.countedDifference) },
    { key: 'balance', header: `= ${t('materialCompletion.balance')}`, align: 'right', render: (r) => <span className={cn('font-semibold', isNegative(r) && 'text-destructive-text')}>{num(r.balance)}</span> },
    ...(showValue ? [
      { key: 'issuedValue', header: t('materialCompletion.issuedValue'), align: 'right' as const, render: (r: MaterialCompletionRow) => money(r.issuedValue) },
      { key: 'balanceValue', header: t('materialCompletion.balanceValue'), align: 'right' as const, render: (r: MaterialCompletionRow) => money(r.balanceValue) },
    ] : []),
  ];
  return (
    <div className="min-h-screen bg-surface-canvas print:bg-transparent" data-testid="material-completion-page">
      <PrintActionBar title={`${title} ${row.wo_number ?? ''}`.trim()} onBack={back} printLabel={t('materialCompletion.print')} backLabel={t('materialCompletion.back')} />
      <main className="p-4 sm:p-6 print:p-0">
        <ListPage
          title={title}
          className="print:[&>[data-testid=list-page-header]]:hidden print:[&>div]:border-0 print:[&>div]:shadow-none print:[&>div]:ring-0"
          banner={<div className="print:hidden"><MaterialProgressBanner progress={data.progress} /></div>}
        >
        <div className="p-3 print:p-0">
        <PrintDocument flush>
          <PrintHeader orgName={orgName} documentTitle={title} documentNumber={row.wo_number ?? ''} metaItems={[
            { label: t('materialCompletion.workOrder'), value: row.title ?? '' },
          ]} />
          {data.rows.length === 0
            ? <p className="py-6 text-sm text-muted-foreground">{t('materialCompletion.empty')}</p>
            : <PrintTable<MaterialCompletionRow> columns={columns} data={data.rows} keyExtractor={(r) => r.itemId}
              rowNote={(r) => isNegative(r) ? <p className="rounded-md bg-destructive/10 px-3 py-2 text-destructive-text" data-testid="material-completion-negative">{t('materialCompletion.negativeLeft')}</p> : null}
              footer={<>
                {data.totals.map((x, i) => (
                  <tr key={x.unitCode} className="break-inside-avoid" data-testid="material-completion-total">
                    <th scope="row" className="py-2 px-2 sm:px-3 text-left text-sm font-semibold">{i === 0 ? t('materialCompletion.totals') : ''} <span className="font-normal text-muted-foreground">{stockUnitCode(x.unitCode, t)}{moves(x)}</span></th>
                    <td className={cell}>{num(x.issued)}</td><td className={cell}>{num(x.used)}</td><td className={cell}>{num(x.returned)}</td>
                    <td className={cell}>{num(x.countedDifference)}</td><td className={cn(cell, 'font-semibold')}>{num(x.balance)}</td>
                    {showValue && <><td /><td /></>}
                  </tr>))}
                {data.valueTotals && (
                  <tr className="border-t border-border break-inside-avoid" data-testid="material-completion-value-totals">
                    <th scope="row" colSpan={6} className="py-2 px-3 text-left text-sm font-semibold">{t('materialCompletion.valueTotal')}</th>
                    <td className="py-2 px-3 text-sm text-right font-semibold">{money(data.valueTotals.issued)}</td>
                    <td className="py-2 px-3 text-sm text-right font-semibold">{money(data.valueTotals.balance)}</td>
                  </tr>)}
              </>} />}
          <PrintSignatureBlocks blocks={[t('materialCompletion.preparedBy'), t('materialCompletion.checkedBy')]} nameLabel={t('transfers.print.name')} dateLabel={t('transfers.print.signatureDate')} />
        </PrintDocument>
        </div>
        </ListPage>
      </main>
    </div>
  );
};
export default WorkOrderMaterialCompletion;
