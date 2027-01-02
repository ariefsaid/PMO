import { FormDialog } from '@/src/components/blocks/dialogs/FormDialog';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { Input } from '@/src/components/shadcn/input';
import { Table, TableBody, TableCell, TableRow } from '@/src/components/shadcn/table';
import { usePaymentListCandidates, usePaymentListMutations } from '@/src/hooks/useProcurementRecords';
import { formatTableMoney } from '@/src/lib/format';
import type { AddItemsAnswer, PaymentListCandidate } from '@/src/lib/paymentRequests/contract';
import { refusalLine, useRefusalText } from '@/src/lib/refusals';
import { useLineAge, useLineParty } from './lineFacts';
import { HoldBadge, LINE_CELL, LineHead } from './listParts';
import { SkippedBills } from './SkippedBills';

export interface BillPickerProps {
  listId: string;
  onClose: () => void;
}

/** A pause in the typing before the server is asked. */
const SEARCH_MS = 250;
const keyOf = (row: PaymentListCandidate) => `${row.source_kind}:${row.source_id}`;

/** Picks unpaid bills and approved claims for a list (`usePaymentListCandidates`). It reads only while it is open. */
export const BillPicker: React.FC<BillPickerProps> = ({ listId, onClose }) => {
  const { t } = useTranslation('paymentLists');
  const refused = useRefusalText();
  const age = useLineAge();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_MS);
    return () => clearTimeout(timer);
  }, [search]);
  const read = usePaymentListCandidates(listId, query);
  const { addItems } = usePaymentListMutations();
  // The chosen rows are kept with their facts, so a new search does not drop them.
  const [chosen, setChosen] = useState<ReadonlyMap<string, PaymentListCandidate>>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The last addition that left bills out. The picker stays open with it until an addition takes every chosen bill.
  const [answer, setAnswer] = useState<AddItemsAnswer | null>(null);
  const rows = read.data?.pages.flatMap((page) => page.rows) ?? [];
  const party = useLineParty(rows);
  const toggle = (row: PaymentListCandidate) => setChosen((now) => {
    const next = new Map(now);
    if (!next.delete(keyOf(row))) next.set(keyOf(row), row);
    return next;
  });
  const add = async () => {
    setBusy(true); setError(null);
    try {
      const result = await addItems.mutateAsync({ listId, items: [...chosen.values()].map(({ source_kind, source_id }) => ({ source_kind, source_id })) });
      if (result.skipped.length === 0) { onClose(); return; }
      setAnswer(result); setChosen(new Map());
    } catch (err) { setError(refusalLine(refused(err))); }
    setBusy(false);
  };
  return (
    <FormDialog title={t('build.add')} wide onClose={onClose} busy={busy} footer={<>
      <Button variant="ghost" onClick={onClose} disabled={busy}>{answer ? t('close') : t('cancel')}</Button>
      <Button onClick={() => void add()} loading={busy} disabled={chosen.size === 0}>{chosen.size ? t('picker.add', { count: chosen.size }) : t('picker.addNone')}</Button>
    </>}>
      <div className="relative">
        <Icon name="search" aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t('picker.search')} placeholder={t('picker.search')} autoComplete="off" className="pl-11 max-sm:pl-10 max-sm:pr-2 max-sm:placeholder:text-control" />
      </div>
      {error && <StatusNotice tone="error" density="inset" foreground role="alert" icon={<Icon name="alert" aria-hidden className="text-destructive" />} title={t('picker.notAdded')}><p>{error}</p></StatusNotice>}
      {answer && (
        <div role="status" className="grid gap-2">
          <p>{answer.added ? t('picker.added', { count: answer.added }) : t('picker.notAdded')}</p>
          <SkippedBills skipped={answer.skipped.map((bill) => ({ ...bill, id: `${bill.source_kind}:${bill.source_id}` }))} />
        </div>
      )}
      {read.isPending ? <ListState variant="loading" rows={4} />
        : read.isError ? <ListState variant="error" title={t('picker.failed')} onRetry={() => void read.refetch()} />
        : rows.length === 0 ? <ListState variant="empty" icon="inbox" title={query ? t('picker.noMatch') : t('picker.empty')} />
        : <div className="-mx-6 border-y border-border max-sm:-mx-4 [&_td:first-child]:pl-6 [&_td:last-child]:pr-6 [&_th:first-child]:pl-6 [&_th:last-child]:pr-6 max-sm:[&_td:first-child]:pl-4 max-sm:[&_th:first-child]:pl-4">
          <Table aria-label={t('picker.table')}>
            <LineHead columns={[
              { key: 'pick', label: t('col.actions'), hidden: true, width: 56, className: 'max-sm:w-11!' }, { key: 'bill', label: t('col.bill') },
              { key: 'age', label: t('col.age'), width: 84, end: true, className: 'max-sm:hidden' }, { key: 'amount', label: t('col.amount'), width: 140, end: true, className: 'max-sm:w-auto!' },
            ]} />
            <TableBody>
              {rows.map((row) => {
                // The rest of a partly paid bill stands on a decided list and may move to this one, so the name of that list blocks nothing.
                const where = row.on_list_title !== null ? t('picker.onList', { list: row.on_list_title }) : row.postponed_by ? t('picker.postponed', { list: row.postponed_by }) : null;
                return (
                  <TableRow key={keyOf(row)}>
                    <TableCell className={LINE_CELL}><Checkbox checked={chosen.has(keyOf(row))} onChange={() => toggle(row)} label={t('picker.select', { bill: row.title })} className="max-sm:after:-inset-3.5" /></TableCell>
                    <TableCell className={LINE_CELL}>
                      <span className="block break-words font-medium">{row.title}</span>
                      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-muted-foreground">{where ? `${row.payee_name} · ${where}` : party(row)}<span className="sm:hidden">{age(row)}</span><HoldBadge hold={row.hold} /></span>
                    </TableCell>
                    <TableCell className={`${LINE_CELL} text-right whitespace-nowrap max-sm:hidden`}>{age(row)}</TableCell>
                    <TableCell className={`${LINE_CELL} text-right whitespace-nowrap tabular-nums`}>{formatTableMoney(row.open_amount, row.currency)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>}
      {read.hasNextPage && <Button variant="outline" className="justify-self-center" loading={read.isFetchingNextPage} onClick={() => void read.fetchNextPage()}>{t('picker.more')}</Button>}
      <p className="text-muted-foreground">{t('picker.foot')}</p>
    </FormDialog>
  );
};
