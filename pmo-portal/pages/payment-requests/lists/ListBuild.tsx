import { FormDialog } from '@/src/components/blocks/dialogs/FormDialog';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { GripVerticalIcon } from 'lucide-react';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { DropLine } from '@/src/components/kanban/DropLine';
import { MobileActionBar } from '@/src/components/templates/MobileActionBar';
import { RowMenu } from '@/src/components/templates/table/RowMenu';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { DisclosurePanel } from '@/src/components/blocks/DisclosurePanel';
import { ListState } from '@/src/components/blocks/ListState';
import { useToast } from '@/src/components/blocks/Toast';
import { DateField } from '@/src/components/blocks/fields/DateField';
import { SelectField } from '@/src/components/blocks/fields/SelectField';
import { Card } from '@/src/components/shadcn/card';
import { Input } from '@/src/components/shadcn/input';
import { Table, TableBody, TableCell, TableRow } from '@/src/components/shadcn/table';
import { usePaymentListMutations } from '@/src/hooks/useProcurementRecords';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { formatDay, formatTableMoney } from '@/src/lib/format';
import { ISO_DAY } from '@/src/lib/parseDayInput';
import type { PaymentListDetail, PaymentListLine } from '@/src/lib/paymentRequests/contract';
import { parseRefusal, refusalLine, useRefusalText } from '@/src/lib/refusals';
import { BillPicker } from './BillPicker';
import { dropPosition, groupLines, lineAmount, sumLines, showsChannels } from './listModel';
import { useLineAge } from './lineFacts';
import { BarRows, BillCardFacts, BillCell, FigureCell, LINE_CELL, LINE_TABLE, LineHead, ProjectName } from './listParts';
import { useRowDrag } from './useRowDrag';

export interface ListBuildProps {
  detail: PaymentListDetail;
}

/** The priority of a row as a number that can be typed over. Enter or leaving the field moves the row. */
const PositionField: React.FC<{ line: PaymentListLine; last: number; onMove: (position: number) => void }> = ({ line, last, onMove }) => {
  const { t } = useTranslation('paymentLists');
  const [text, setText] = useState(String(line.position));
  useEffect(() => setText(String(line.position)), [line.position]);
  const commit = () => {
    const position = /^\d+$/.test(text.trim()) ? Math.min(Number(text), last) : 0;
    if (position >= 1 && position !== line.position) onMove(position); else setText(String(line.position));
  };
  return (
    <Input
      value={text} inputMode="numeric" autoComplete="off" aria-label={t('build.position', { bill: line.title })}
      onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setText(String(line.position)); }}
      className="w-10 border-transparent bg-transparent px-1 font-medium tabular-nums hover:enabled:border-input"
    />
  );
};

const DateDialog: React.FC<{ line: PaymentListLine; planned: string | null; onClose: () => void; onSave: (date: string) => Promise<boolean> }> = ({ line, planned, onClose, onSave }) => {
  const { t } = useTranslation('paymentLists');
  const [date, setDate] = useState(planned ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); if (await onSave(date)) onClose(); else setBusy(false); };
  return (
    <FormDialog title={line.title} onClose={onClose} busy={busy} footer={<>
      <Button variant="ghost" onClick={onClose} disabled={busy}>{t('cancel')}</Button>
      <Button onClick={() => void save()} loading={busy} disabled={!ISO_DAY.test(date)}>{t('save')}</Button>
    </>}>
      <DateField id="payment-line-date" label={t('col.planned')} required value={date} onChange={setDate} />
    </FormDialog>
  );
};

/** The draft state: bills in order of priority, the planned dates, and the person who decides. */
export const ListBuild: React.FC<ListBuildProps> = ({ detail }) => {
  const { t } = useTranslation('paymentLists');
  const { list, decider_choices: people, may } = detail;
  const navigate = useNavigate();
  const { toast } = useToast();
  const refused = useRefusalText();
  const age = useLineAge();
  const phone = useIsNarrow();
  const mutations = usePaymentListMutations();
  const [picking, setPicking] = useState(false);
  const [dating, setDating] = useState<PaymentListLine | null>(null);
  const [spoken, setSpoken] = useState('');
  const [sending, setSending] = useState(false);
  const [notSent, setNotSent] = useState<string | null>(null);
  // A recalled list keeps its person; a list that only one person can decide names that person.
  const [decider, setDecider] = useState(() => people.find((p) => p.id === list.decider_id)?.id ?? (people.length === 1 ? people[0].id : ''));
  // The rows show the new order at once. The next read from the server replaces it.
  const [order, setOrder] = useState<string[] | null>(null);
  const seen = useRef(detail.lines);
  useEffect(() => { if (seen.current !== detail.lines) { seen.current = detail.lines; setOrder(null); } }, [detail.lines]);

  const sorted = [...detail.lines].sort((a, b) => a.position - b.position);
  const lines = order ? order.flatMap((id, i) => { const line = sorted.find((l) => l.id === id); return line ? [{ ...line, position: i + 1 }] : []; }) : sorted;
  const ids = lines.map((line) => line.id);
  const channels = showsChannels(detail);
  const fail = (err: unknown) => { const { headline, detail: more } = refused(err); toast(headline || t('actionFailed'), more, 'error'); };

  const move = async (line: PaymentListLine, position: number) => {
    const next = ids.filter((id) => id !== line.id);
    next.splice(position - 1, 0, line.id);
    setOrder(next);
    try { await mutations.move.mutateAsync({ lineId: line.id, position }); setSpoken(t('build.moved', { bill: line.title, position })); }
    catch (err) { setOrder(null); fail(err); }
  };
  const drag = useRowDrag((movedId, anchorId, edge) => {
    const line = lines.find((l) => l.id === movedId);
    const position = dropPosition(ids, movedId, anchorId, edge);
    if (line && position !== line.position) void move(line, position);
  });
  // The field shows the new date at once. A refused change puts the stored date back.
  const [listDate, setListDate] = useState(list.planned_date ?? '');
  useEffect(() => setListDate(list.planned_date ?? ''), [list.planned_date]);
  const saveListDate = async (date: string) => {
    setListDate(date);
    try { await mutations.setPlannedDate.mutateAsync({ listId: list.id, plannedDate: date || null }); } catch (err) { setListDate(list.planned_date ?? ''); fail(err); }
  };
  const remove = async (line: PaymentListLine) => { try { await mutations.remove.mutateAsync({ lineId: line.id }); } catch (err) { fail(err); } };
  const saveDate = async (line: PaymentListLine, plannedDate: string) => {
    try { await mutations.setDate.mutateAsync({ lineId: line.id, plannedDate }); return true; } catch (err) { fail(err); return false; }
  };
  const person = people.find((p) => p.id === decider);
  const send = async () => {
    if (!person) return;
    setSending(true); setNotSent(null);
    try { await mutations.send.mutateAsync({ listId: list.id, deciderId: person.id }); toast(t('build.sent', { name: person.name }), undefined, 'success'); }
    catch (err) {
      const refusal = parseRefusal(err);
      // The database names the line in words: the number and the title of the bill.
      const bill = refusal?.code === 'PR_LIST_DECIDER' ? refusal.values.line : undefined;
      setNotSent(bill ? t('build.deciderLine', { name: person.name, bill }) : refusalLine(refused(err)));
    }
    setSending(false);
  };

  const sums = sumLines(lines);
  const currency = sums[0]?.currency ?? 'IDR';
  const menu = (line: PaymentListLine) => (
    <RowMenu ariaLabel={t('build.rowMenu', { bill: line.title })} items={[
      { label: t('build.up'), onClick: () => void move(line, line.position - 1), disabled: line.position === 1 },
      { label: t('build.down'), onClick: () => void move(line, line.position + 1), disabled: line.position === lines.length },
      { label: t('build.changeDate'), onClick: () => setDating(line) },
      { label: t('build.remove'), onClick: () => void remove(line), danger: true },
    ]} />
  );
  const projects = <BarRows label={t('total.project')} groups={groupLines(lines, 'project')} empty={t('noProject')} />;
  const channelRows = channels && <BarRows label={t('total.channel')} groups={groupLines(lines, 'channel')} empty={t('noChannel')} />;
  const addButton = may.edit && <Button variant="outline" onClick={() => setPicking(true)} className="max-sm:min-h-11 max-sm:w-full"><Icon name="plus" aria-hidden className="size-4" />{t('build.add')}</Button>;
  const dateField = may.edit && <DateField id="payment-list-planned-date" label={t('create.date')} value={listDate} onChange={(date) => void saveListDate(date)} disabled={mutations.setPlannedDate.isPending} wrapperClassName="max-sm:w-full" className="sm:w-48" />;
  const reason = lines.length === 0 ? t('build.needBill') : people.length === 0 ? t('build.nobody') : !person ? t('build.needPerson') : null;

  return (
    <>
      {phone ? (
        <div className="grid gap-3">
          <Card className="gap-0 py-0">
            <FigureCell testId="total-proposed" label={t('total.proposed')} sums={sums} currency={currency} />
            <DisclosurePanel label={t('total.both')} spacious endArrow className="rounded-none border-0 border-t">{projects}{channelRows}</DisclosurePanel>
          </Card>
          {dateField}{addButton}
          {may.edit && lines.length > 1 && <p className="text-control text-muted-foreground">{t('build.orderHintPhone')}</p>}
          {lines.map((line) => (
            <Card key={line.id} data-testid={`list-line-${line.id}`} className="gap-2 px-4 py-3">
              <BillCardFacts line={line} lines={lines} amount={lineAmount(line)} />
              <div className="flex items-center gap-2 text-control text-muted-foreground">
                {may.edit ? <PositionField line={line} last={lines.length} onMove={(position) => void move(line, position)} /> : <span className="tabular-nums">{line.position}</span>}
                <span className="flex-1">{formatDay(line.planned_date ?? list.planned_date ?? '')}</span>
                {may.edit && menu(line)}
              </div>
            </Card>
          ))}
          {lines.length === 0 && <Card><ListState variant="empty" icon="inbox" title={t('build.empty')} /></Card>}
        </div>
      ) : (
        <>
          <div className={`grid divide-x divide-border border-t border-border ${channels ? 'grid-cols-[250px_minmax(0,1.15fr)_minmax(0,1fr)]' : 'grid-cols-[250px_minmax(0,1fr)]'}`}>
            <FigureCell testId="total-proposed" label={t('total.proposed')} sums={sums} currency={currency} />
            {projects}{channelRows}
          </div>
          {may.edit && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-control">
              <div className="flex flex-wrap items-end gap-3">{dateField}{addButton}</div>{lines.length > 1 && <span className="text-muted-foreground">{t('build.orderHint')}</span>}
            </div>
          )}
          {lines.length === 0 ? <div className="border-t border-border"><ListState variant="empty" icon="inbox" title={t('build.empty')} /></div> : (
            <div className="border-t border-border">
              <Table aria-label={t('build.table')} className={LINE_TABLE}>
                <LineHead columns={[
                  { key: 'priority', label: t('col.priority'), width: 88 }, { key: 'bill', label: t('col.bill') }, { key: 'project', label: t('col.project'), width: 178 },
                  { key: 'age', label: t('col.age'), width: 100 }, ...(channels ? [{ key: 'channel', label: t('col.channel'), width: 128 }] : []),
                  { key: 'planned', label: t('col.planned'), width: 124 }, { key: 'amount', label: t('col.amount'), width: 144, end: true },
                  ...(may.edit ? [{ key: 'menu', label: t('col.actions'), width: 56, hidden: true }] : []),
                ]} />
                <TableBody>
                  {lines.map((line) => (
                    <TableRow key={line.id} data-testid={`list-line-${line.id}`} data-list-line={line.id} className={drag.heldId === line.id ? 'bg-muted opacity-60' : undefined}>
                      <TableCell className={LINE_CELL}>
                        {may.edit ? (
                          <span className="flex items-center gap-1">
                            <span {...drag.grip(line.id)} aria-hidden title={t('build.drag')} data-testid={`drag-${line.id}`} className="grid h-8 w-5 shrink-0 cursor-grab touch-none place-items-center text-muted-foreground/70"><GripVerticalIcon className="size-4" /></span>
                            <PositionField line={line} last={lines.length} onMove={(position) => void move(line, position)} />
                          </span>
                        ) : <span className="tabular-nums">{line.position}</span>}
                      </TableCell>
                      <TableCell className={LINE_CELL}><BillCell line={line} lines={lines} /></TableCell>
                      <TableCell className={LINE_CELL}><ProjectName line={line} /></TableCell>
                      <TableCell className={LINE_CELL}>{age(line)}</TableCell>
                      {channels && <TableCell className={LINE_CELL}>{line.payment_channel_name ?? t('noChannel')}</TableCell>}
                      <TableCell className={LINE_CELL}>{formatDay(line.planned_date ?? list.planned_date ?? '')}</TableCell>
                      <TableCell className={`${LINE_CELL} text-right whitespace-nowrap tabular-nums`}>{formatTableMoney(lineAmount(line), line.currency)}</TableCell>
                      {may.edit && <TableCell className={`${LINE_CELL} text-right`}><div className="flex justify-end">{menu(line)}</div></TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}
      <p role="status" data-testid="order-status" className="sr-only">{spoken}</p>
      <DropLine target={drag.target} />
      {!may.edit && <div className="p-4 max-sm:px-0"><StatusNotice tone="plain" density="inset" foreground role="status" icon={<Icon name="lock" aria-hidden />} title={t('build.readOnly')}><p>{t('decide.canRead')}</p></StatusNotice></div>}
      {may.send && (
        <MobileActionBar dock="form">
          {notSent && <StatusNotice tone="error" density="inset" foreground role="alert" icon={<Icon name="alert" aria-hidden className="text-destructive" />} title={t('build.sendFailed')} className="mb-3"><p>{notSent}</p></StatusNotice>}
          <div className="flex flex-wrap items-center gap-2 text-control sm:px-3">
            <span aria-hidden className="font-medium max-sm:basis-full">{t('build.decidedBy')}</span>
            <SelectField id="payment-list-decider" label={t('build.decidedBy')} hideLabel value={decider} onChange={(id) => { setDecider(id); setNotSent(null); }} placeholder={t('build.choose')} wrapperClassName="w-60 max-sm:w-full"
              options={people.map((p) => ({ value: p.id, label: p.name }))} />
            {reason && <span id="payment-list-send-reason" className="flex items-center gap-1.5 text-muted-foreground"><Icon name="info" aria-hidden className="size-4 shrink-0" />{reason}</span>}
            <span className="flex-1 max-sm:hidden" />
            <Button variant="outline" className="max-sm:min-h-11 max-sm:flex-1" onClick={() => { toast(t('build.draftSaved'), undefined, 'success'); navigate('/finance/payment-lists'); }}>{t('build.saveDraft')}</Button>
            <Button className="max-sm:min-h-11 max-sm:flex-[2]" loading={sending} disabled={Boolean(reason)} aria-describedby={reason ? 'payment-list-send-reason' : undefined} onClick={() => void send()}>
              {person ? t('build.sendTo', { count: lines.length, name: person.name.split(' ')[0] }) : t('build.send', { count: lines.length })}
            </Button>
          </div>
        </MobileActionBar>
      )}
      {picking && <BillPicker listId={list.id} onClose={() => setPicking(false)} />}
      {dating && <DateDialog line={dating} planned={dating.planned_date ?? list.planned_date} onClose={() => setDating(null)} onSave={(date) => saveDate(dating, date)} />}
    </>
  );
};
