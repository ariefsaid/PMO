import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { Popover, PopoverContent, PopoverTrigger } from '@/src/components/shadcn/popover';
import { Separator } from '@/src/components/shadcn/separator';
import { Table, TableBody, TableCell, TableRow } from '@/src/components/shadcn/table';
import { usePermission } from '@/src/auth/usePermission';
import { usePaymentList, usePaymentListMutations, usePaymentLists } from '@/src/hooks/useProcurementRecords';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import type { AddFromPurchasesAnswer } from '@/src/lib/paymentRequests/contract';
import { parseRefusal, refusalLine, useRefusalText } from '@/src/lib/refusals';
import { isDraft } from '../lists/listModel';
import { LINE_CELL, LineHead, ListDialog, ListNotice } from '../lists/listParts';
import { NewListDialog } from '../lists/NewListDialog';

export interface AddToListProps {
  purchaseIds: readonly string[];
  /** Called after the bills were added, so the page clears its selection. */
  onAdded: () => void;
}

interface Target { id: string; title: string; count: number }
interface Answer extends AddFromPurchasesAnswer { list: Target; purchaseIds: readonly string[] }
const ITEM = 'flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-control hover:bg-muted focus-visible:bg-muted disabled:opacity-60 max-sm:min-h-11';

/** What was added and what was left out. The list is read once, to name the held bills that now stand on it. */
const AnswerDialog: React.FC<{ answer: Answer; onClose: () => void }> = ({ answer, onClose }) => {
  const { t } = useTranslation('paymentLists');
  const { list, skipped } = answer;
  const nothing = answer.added === 0;
  const now = usePaymentList(list.id, !nothing);
  const held = nothing ? [] : (now.data?.lines ?? []).filter((line) => line.hold === 'held' && line.procurement_id !== null && answer.purchaseIds.includes(line.procurement_id));
  const title = nothing ? t('add.nothing') : t('add.done', { added: answer.added, purchases: answer.purchases });
  const where = t('add.now', { list: list.title, total: now.data?.lines.length ?? list.count + answer.added });
  const all = !nothing && skipped.length === 0 && held.length === 0;
  const openLink = <Link to={`/finance/payment-lists/${list.id}`} className={buttonClasses('primary')}>{t('add.open')}</Link>;
  const why = (bill: Answer['skipped'][number]) => (bill.reason === 'on_other_list' ? t('add.onList', { list: bill.list_title ?? '' }) : bill.reason === 'nothing_open' ? t('add.nothingOpen') : t('add.notLive'));
  return (
    <ListDialog title={title} titleHidden={all} onClose={onClose} footer={nothing ? <Button onClick={onClose}>{t('close')}</Button> : <><Button variant="ghost" onClick={onClose}>{t('close')}</Button>{openLink}</>}>
      {all ? <ListNotice tone="plain" icon="check" title={title}><p>{where}</p></ListNotice> : !nothing && <p className="text-muted-foreground">{where}</p>}
      {held.map((line) => <ListNotice key={line.id} tone="plain" icon="info" title={t('add.heldTitle', { bill: line.title })}><p>{t('add.heldText')}</p></ListNotice>)}
      {skipped.length > 0 && (
        <section className="grid gap-2">
          {!nothing && <h3 className="font-semibold">{t('add.left', { count: skipped.length })}</h3>}
          <div className="overflow-hidden rounded-lg ring-1 ring-border">
            <Table aria-label={t('add.left', { count: skipped.length })}>
              <LineHead columns={[{ key: 'bill', label: t('add.bill') }, { key: 'reason', label: t('add.reason'), className: 'w-1/2' }]} />
              <TableBody>
                {skipped.map((bill) => <TableRow key={bill.invoice_id}><TableCell className={`${LINE_CELL} break-words font-medium`}>{bill.title}</TableCell><TableCell className={LINE_CELL}>{why(bill)}</TableCell></TableRow>)}
              </TableBody>
            </Table>
          </div>
        </section>
      )}
    </ListDialog>
  );
};

/** Adds the bills of the chosen purchases to a payment list (`addFromPurchases`). Host: `pages/finance/PayablesPage.tsx`. */
export const AddToList: React.FC<AddToListProps> = ({ purchaseIds, onAdded }) => {
  const { t } = useTranslation('paymentLists');
  const may = usePermission()('create', 'paymentList');
  const on = useOrgSwitch('paymentRequests').data === true;
  const refused = useRefusalText();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lists = usePaymentLists(open && may && on);
  const { addFromPurchases } = usePaymentListMutations();
  const drafts = (lists.data?.pages.flatMap((page) => page.rows) ?? []).filter((row) => isDraft(row.status));

  const add = async (list: Target) => {
    setBusy(true); setError(null);
    try {
      const result = await addFromPurchases.mutateAsync({ listId: list.id, purchaseIds: [...purchaseIds] });
      setAnswer({ ...result, list, purchaseIds: [...purchaseIds] });
      if (result.added > 0) onAdded();
    } catch (err) {
      setError(parseRefusal(err)?.code === 'PR_LIST_STATE' ? t('add.sentAlready', { list: list.title }) : `${refusalLine(refused(err))} ${t('add.kept')}`);
    }
    setBusy(false); setOpen(false); setCreating(false);
  };

  // The answer stays on the screen after the page cleared its selection.
  const answered = answer && <AnswerDialog answer={answer} onClose={() => setAnswer(null)} />;
  if (!may || !on) return null;
  if (purchaseIds.length === 0) return answered;
  return (
    <>
      <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) setError(null); }}>
        <PopoverTrigger render={<Button loading={busy}>{t('add.button')}<ChevronDown aria-hidden className="size-4" /></Button>} />
        <PopoverContent align="end" aria-label={t('add.button')} className="w-[340px] max-w-[calc(100vw-2rem)] gap-0 p-2">
          {lists.isPending ? <ListState variant="loading" rows={2} /> : lists.isError ? <ListState variant="error" title={t('index.failed')} onRetry={() => void lists.refetch()} /> : (
            <>
              <p className="px-2.5 py-1.5 text-control text-muted-foreground">{drafts.length ? t('add.choose', { count: purchaseIds.length }) : t('add.none')}</p>
              {drafts.length > 0 && <div className="max-h-72 overflow-y-auto">
                {drafts.map((row) => (
                  <button key={row.id} type="button" disabled={busy} className={ITEM} onClick={() => void add({ id: row.id, title: row.title, count: row.line_count })}>
                    <span className="min-w-0"><span className="block break-words font-medium">{t('shortTitle', { title: row.title })}</span>{' '}<span className="block break-words text-muted-foreground">{[t('add.draft'), t('bills', { count: row.line_count }), row.sender_name].filter(Boolean).join(' · ')}</span></span>
                  </button>
                ))}
              </div>}
              {lists.hasNextPage && <Button variant="ghost" loading={lists.isFetchingNextPage} onClick={() => void lists.fetchNextPage()}>{t('picker.more')}</Button>}
              {drafts.length > 0 && <Separator className="my-1" />}
              <button type="button" disabled={busy} className={ITEM} onClick={() => { setOpen(false); setCreating(true); }}><Icon name="plus" aria-hidden className="size-4" />{t('add.newWith')}</button>
            </>
          )}
        </PopoverContent>
      </Popover>
      {creating && <NewListDialog onClose={() => setCreating(false)} onCreated={({ id, title }) => add({ id, title, count: 0 })} />}
      {error && <div className="basis-full"><ListNotice tone="error" icon="alert" title={t('add.notAdded')}><p>{error}</p></ListNotice></div>}
      {answered}
    </>
  );
};
