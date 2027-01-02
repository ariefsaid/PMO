import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { Drawer } from '@/src/components/templates/Drawer';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { useToast } from '@/src/components/blocks/Toast';
import { DateField } from '@/src/components/blocks/fields/DateField';
import { NumberField } from '@/src/components/blocks/fields/NumberField';
import { TextArea } from '@/src/components/blocks/fields/TextArea';
import { TextField } from '@/src/components/blocks/fields/TextField';
import { RowMenu } from '@/src/components/templates/table/RowMenu';
import { Card } from '@/src/components/shadcn/card';
import { Table, TableBody, TableCell, TableRow } from '@/src/components/shadcn/table';
import { useAuth } from '@/src/auth/useAuth';
import { paymentListKeys, useFastTrackBills, usePaymentListMutations } from '@/src/hooks/useProcurementRecords';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { isNoReplyError } from '@/src/lib/classifyMutationError';
import { formatDay, formatMoneyInputValue, formatTableMoney, parseTypedMoneyAtScale } from '@/src/lib/format';
import { ISO_DAY } from '@/src/lib/parseDayInput';
import type { PaymentListDetail, PaymentListLine, RecordListPaymentInput } from '@/src/lib/paymentRequests/contract';
import { parseRefusal, refusalLine, useRefusalText } from '@/src/lib/refusals';
import { TaxChooser } from '../slots/TaxChooser';
import { heldSibling, lineAmount, sumLines, showsChannels } from './listModel';
import { useEstimatedBills } from './lineFacts';
import { BillCardFacts, BillCell, FigureCell, LINE_CELL, LINE_TABLE, LineHead, ListDialog, ListNotice, ProjectName } from './listParts';

export interface ListPayProps {
  detail: PaymentListDetail;
}

const REFERENCE_MAX = 200;
const COMMENT_MAX = 1000;
type Fields = { date: string; reference: string; amount: string };
type PayField = keyof Fields;
const isPaid = (line: PaymentListLine) => Boolean(line.paid_at) && line.paid_amount > 0;

/** The fields of one payment: in the row on a wide screen, in a sheet on a phone. */
const PayForm: React.FC<{ line: PaymentListLine; lines: readonly PaymentListLine[]; phone: boolean; onClose: () => void; onSave: (input: RecordListPaymentInput) => Promise<void> }> = ({ line, lines, phone, onClose, onSave }) => {
  const { t } = useTranslation('paymentLists');
  const refused = useRefusalText();
  const today = useOrgToday();
  const id = useId();
  const [fields, setFields] = useState<Fields>({ date: today, reference: '', amount: '' });
  // Until the person types an amount, the field follows what is open on the bill: a chosen tax changes it.
  const [typedAmount, setTypedAmount] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<PayField, string>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ held: boolean; lost: boolean; text: string } | null>(null);
  const amountText = typedAmount ? fields.amount : formatMoneyInputValue(line.open_amount);
  const taxFirst = line.pay_refusal === 'PR_TAX_NOT_CHOSEN';
  // A claim is paid in full, as on its own page.
  const wholeOnly = line.source_kind === 'claim';
  const set = (field: PayField) => (value: string) => {
    if (field === 'amount') setTypedAmount(true);
    setFields((now) => ({ ...now, [field]: value })); setErrors((now) => ({ ...now, [field]: undefined }));
  };
  const focus = (field: PayField) => document.getElementById(`${id}-${field}`)?.focus();
  // The reference is the one thing that the form cannot fill in, so the person starts there.
  useEffect(() => { if (!taxFirst) document.getElementById(`${id}-reference`)?.focus(); }, [id, taxFirst]);

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (taxFirst || busy) return;
    const amount = parseTypedMoneyAtScale(amountText);
    const wrong: Partial<Record<PayField, string>> = {
      ...(ISO_DAY.test(fields.date) ? {} : { date: t('pay.needDate') }),
      ...(fields.reference.trim() ? {} : { reference: t('pay.needReference') }),
      ...(amount === null || amount <= 0 ? { amount: t('pay.needAmount') } : amount > line.open_amount ? { amount: t('pay.aboveOpen', { amount: formatTableMoney(line.open_amount, line.currency) }) } : {}),
    };
    setErrors(wrong);
    const first = (['date', 'reference', 'amount'] as const).find((field) => wrong[field]);
    if (first) { focus(first); return; }
    setBusy(true); setFailure(null);
    try { await onSave({ lineId: line.id, date: fields.date, reference: fields.reference.trim(), amount: amount!, openAmount: line.open_amount }); }
    catch (err) {
      const lost = isNoReplyError(err);
      setFailure({ lost, held: Boolean(line.hold) && !lost && !parseRefusal(err), text: refusalLine(refused(err)) });
      setBusy(false);
    }
  };

  const held = line.hold === 'held' ? line : heldSibling(line, lines);
  const alert = failure && (failure.held ? (
    <ListNotice tone="warning" icon="alert" title={t('pay.heldTitle')}>
      <p>{held ? t('pay.heldText', { bill: held.invoice_number ?? held.title }) : t('pay.heldTextOther')}{line.procurement_id && <>{' '}<Link to={`/procurement/${line.procurement_id}/files`} className="font-medium text-primary-text underline-offset-4 hover:underline">{t('pay.review')}</Link></>}</p>
      <p>{t('pay.kept')}</p>
    </ListNotice>
  ) : <ListNotice tone="error" icon="alert" title={t('pay.refused')}><p>{failure.text}</p><p>{t('pay.kept')}</p></ListNotice>);
  const buttons = <>
    <Button variant={phone ? 'outline' : 'ghost'} onClick={onClose} disabled={busy} className={phone ? 'min-h-11' : undefined}>{t('cancel')}</Button>
    <Button onClick={() => void submit()} loading={busy} disabled={taxFirst} aria-describedby={taxFirst ? `${id}-why` : undefined} className={phone ? 'min-h-11' : undefined}>{t('pay.submit')}</Button>
  </>;
  const why = taxFirst && <p id={`${id}-why`} className="flex items-center gap-2 text-muted-foreground"><Icon name="info" aria-hidden className="size-4 shrink-0" />{t('pay.taxFirst')}</p>;
  const body = (
    <form noValidate onSubmit={(event) => void submit(event)} className="grid gap-3 text-control">
      {alert}
      {taxFirst && line.procurement_id && <TaxChooser procurementId={line.procurement_id} invoiceId={line.source_id} />}
      <div className={phone ? 'grid gap-4' : 'grid grid-cols-[180px_minmax(0,1fr)_200px_auto] items-start gap-3'}>
        <DateField id={`${id}-date`} label={t('pay.date')} required value={fields.date} onChange={set('date')} error={errors.date} disabled={busy} />
        <TextField id={`${id}-reference`} label={t('pay.reference')} required code maxLength={REFERENCE_MAX} value={fields.reference} onChange={set('reference')} error={errors.reference} disabled={busy} />
        <NumberField id={`${id}-amount`} label={t('pay.amount')} required localeAware prefix={line.currency} value={amountText} onChange={set('amount')} error={errors.amount} disabled={busy} readOnly={wholeOnly} />
        {!phone && <div className="flex items-center gap-2 pt-7">{buttons}</div>}
      </div>
      {why}
      {/* Enter in a field saves, also where the buttons stand in the foot of the sheet. */}
      <button type="submit" hidden aria-hidden tabIndex={-1} />
    </form>
  );
  if (!phone) return <div data-testid="pay-form" className="px-4 pb-4 pt-1">{body}</div>;
  return (
    <Drawer open sheetOnPhone title={line.title} subtitle={[line.payee_name, line.payment_channel_name].filter(Boolean).join(' · ')} onClose={onClose} loading={busy} footer={buttons} initialFocus={() => (taxFirst ? true : document.getElementById(`${id}-reference`) ?? true)}>{body}</Drawer>
  );
};

/** Takes an unpaid line off a decided list. The bill is then free for another list, and the history keeps the comment. */
const TakeOffDialog: React.FC<{ line: PaymentListLine; onClose: () => void; onSave: (comment: string) => Promise<void> }> = ({ line, onClose, onSave }) => {
  const { t } = useTranslation('paymentLists');
  const refused = useRefusalText();
  const id = useId();
  const [comment, setComment] = useState('');
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const submit = async () => {
    if (!comment.trim()) { setMissing(true); document.getElementById(`${id}-why`)?.focus(); return; }
    setBusy(true); setFailure(null);
    try { await onSave(comment.trim()); } catch (err) { setFailure(refusalLine(refused(err))); setBusy(false); }
  };
  return (
    <ListDialog title={line.title} onClose={onClose} busy={busy} footer={<>
      <Button variant="ghost" onClick={onClose} disabled={busy}>{t('cancel')}</Button>
      <Button onClick={() => void submit()} loading={busy}>{t('pay.takeOff')}</Button>
    </>}>
      {failure && <ListNotice tone="error" icon="alert" title={t('pay.takeFail')}><p>{failure}</p></ListNotice>}
      <p className="text-muted-foreground">{t('pay.takeText')}</p>
      <TextArea id={`${id}-why`} label={t('pay.takeWhy')} required rows={2} maxLength={COMMENT_MAX} value={comment} onChange={(value) => { setComment(value); setMissing(false); }} error={missing ? t('pay.takeNeed') : undefined} disabled={busy} />
    </ListDialog>
  );
};

/** The ready and the done state: Finance records the payment of each Pay line. A paid line stays with its date. */
export const ListPay: React.FC<ListPayProps> = ({ detail }) => {
  const { t } = useTranslation('paymentLists');
  const { may } = detail;
  const { toast } = useToast();
  const refused = useRefusalText();
  const phone = useIsNarrow();
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const { recordPayment, remove } = usePaymentListMutations();
  const estimated = useEstimatedBills(detail.lines);
  const fast = useFastTrackBills(detail.lines.some((line) => line.source_kind === 'bill'));
  const [openId, setOpenId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<PaymentListLine | null>(null);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const focusAfter = useRef<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const lines = [...detail.lines].sort((a, b) => a.position - b.position);
  const pay = lines.filter((line) => line.decision === 'pay');
  const postponed = lines.filter((line) => line.decision === 'not_now');
  const currency = sumLines(lines)[0]?.currency ?? 'IDR';
  const channels = showsChannels(detail);

  // The tax chooser saves on its own. When a bill has its tax, the list must be read again: the open amount is a new one.
  const taxed = lines.some((line) => line.pay_refusal === 'PR_TAX_NOT_CHOSEN' && fast.data?.some((bill) => bill.invoice_id === line.source_id && bill.tax_confirmed));
  useEffect(() => { if (taxed) void qc.invalidateQueries({ queryKey: paymentListKeys.all(orgId) }); }, [taxed, qc, orgId]);

  // After a save the next "Record payment" takes the focus: the first one below the saved line, else the first one left.
  useEffect(() => {
    if (!focusAfter.current || openId) return;
    const saved = focusAfter.current;
    focusAfter.current = null;
    const from = pay.findIndex((line) => line.id === saved);
    const next = [...pay.slice(from + 1), ...pay.slice(0, from)].map((line) => root.current?.querySelector<HTMLElement>(`[data-record="${line.id}"]`)).find(Boolean);
    (next ?? root.current)?.focus();
  });

  const save = async (input: RecordListPaymentInput) => {
    try { await recordPayment.mutateAsync(input); }
    catch (err) {
      // The line is another one than the person saw. It is read again, and the form stays with the new amount while the line takes a payment.
      const code = parseRefusal(err)?.code;
      if (code === 'PR_LIST_CHANGED' || code === 'PR_LIST_STATE') {
        await qc.refetchQueries({ queryKey: paymentListKeys.all(orgId), type: 'active' });
        const now = qc.getQueryData<PaymentListDetail>(paymentListKeys.detail(orgId, detail.list.id));
        if (now && !now.lines.some((line) => line.id === input.lineId && line.active)) { setOpenId(null); toast(t('pay.refused'), refusalLine(refused(err)), 'error'); return; }
      }
      throw err;
    }
    // The save already started the read of this list. The form waits for it, so the row goes straight to its paid state.
    await qc.refetchQueries({ queryKey: paymentListKeys.all(orgId), type: 'active' }, { cancelRefetch: false });
    focusAfter.current = input.lineId;
    setOpenId(null);
    toast(t('pay.saved'), undefined, 'success');
  };

  const takeOff = async (line: PaymentListLine, comment: string) => {
    await remove.mutateAsync({ lineId: line.id, comment });
    setLeaving(null);
    toast(t('pay.takeDone', { bill: line.title }), undefined, 'success');
    root.current?.focus();
  };
  const menu = (line: PaymentListLine) => may.remove_line && line.active && line.decision === 'pay' && line.paid_amount <= 0 && openId !== line.id
    && <RowMenu ariaLabel={t('build.rowMenu', { bill: line.title })} items={[{ label: t('pay.takeOff'), onClick: () => setLeaving(line), danger: true }]} />;

  /** What the last column says about a line, and whether the person can record its payment. */
  const state = (line: PaymentListLine): React.ReactNode => {
    if (line.decision !== 'pay') return <span className="break-words text-muted-foreground">{line.comment || t('pay.noComment')}</span>;
    if (isPaid(line)) return <><StatusBadge tone="positive">{t('pay.paidOn', { date: formatDay(line.paid_at) })}</StatusBadge>{line.reference && <span className="block break-words text-muted-foreground">{t('pay.ref', { reference: line.reference })}</span>}</>;
    const part = line.paid_amount > 0 && <span className="block text-muted-foreground">{t('pay.part', { paid: formatTableMoney(line.paid_amount, line.currency), open: formatTableMoney(line.open_amount, line.currency) })}</span>;
    if (!line.active) return <><span className="break-words text-muted-foreground">{t('pay.ended')}</span>{part}</>;
    if (!may.pay) return <><span className="text-muted-foreground">{t('pay.unpaid')}</span>{part}</>;
    if (openId === line.id) return <span className="text-muted-foreground">{t('pay.filling')}</span>;
    if (line.pay_refusal && line.pay_refusal !== 'PR_TAX_NOT_CHOSEN') {
      const why = line.pay_refusal === 'PR_PAYER_APPROVER' ? t('pay.approver') : line.pay_refusal === 'PR_PAYER_REQUESTER' ? t('pay.requester') : refusalLine(refused(new Error(`${line.pay_refusal}: `)));
      return <><span className="break-words text-muted-foreground">{why}</span>{part}</>;
    }
    return <>{part}<Button variant="outline" data-record={line.id} aria-label={t('pay.recordFor', { bill: line.title })} onClick={() => setOpenId(line.id)} className={phone ? 'min-h-11 w-full' : undefined}>{t('pay.record')}</Button></>;
  };

  const paid = pay.filter((line) => line.paid_amount > 0);
  const unpaid = pay.filter((line) => !isPaid(line));
  const figures = <>
    <FigureCell testId="total-to-pay" label={t('pay.toPay')} sums={sumLines(unpaid, (line) => line.open_amount)} currency={currency} />
    <FigureCell testId="total-paid" label={t('pay.paid')} sums={sumLines(paid, (line) => line.paid_amount)} currency={currency} />
    <FigureCell testId="total-postponed" label={t('pay.postponed')} sums={sumLines(postponed)} currency={currency} />
  </>;
  const groups = [
    { key: 'pay', label: t('decide.pay'), lines: pay, end: pay.length ? t('pay.paidCount', { count: pay.filter(isPaid).length }) : '' },
    { key: 'not_now', label: t('decide.notNow'), lines: postponed, end: '' },
  ].filter((group) => group.lines.length > 0);
  const toggle = (key: string) => setClosed((now) => { const next = new Set(now); if (!next.delete(key)) next.add(key); return next; });
  const groupHead = (group: (typeof groups)[number]) => (
    <div className="flex min-h-10 items-center gap-2 text-control">
      <button type="button" aria-expanded={!closed.has(group.key)} onClick={() => toggle(group.key)} className="group flex min-h-10 min-w-0 flex-1 items-center gap-2.5 text-left max-sm:min-h-11">
        <ChevronDown aria-hidden className="size-4 shrink-0 group-aria-[expanded=false]:-rotate-90" />
        <span className="font-semibold">{group.label}</span> <span className="text-muted-foreground">{t('bills', { count: group.lines.length })}</span>
      </button>
      {group.end && <span className="shrink-0 text-muted-foreground">{group.end}</span>}
    </div>
  );
  const openLine = lines.find((line) => line.id === openId);
  const span = channels ? 6 : 5;

  return (
    <div ref={root} tabIndex={-1} className="outline-none">
      {leaving && <TakeOffDialog line={leaving} onClose={() => setLeaving(null)} onSave={(comment) => takeOff(leaving, comment)} />}
      {phone ? (
        <div className="grid gap-3">
          <Card className="gap-0 divide-y divide-border py-0">{figures}</Card>
          {groups.map((group) => (
            <section key={group.key} aria-label={group.label} className="grid gap-3">
              {groupHead(group)}
              {!closed.has(group.key) && group.lines.map((line) => (
                <Card key={line.id} data-testid={`list-line-${line.id}`} className="gap-2 px-4 py-3 text-control">
                  <BillCardFacts line={line} lines={lines} estimated={estimated.has(line.source_id)} amount={lineAmount(line)} />
                  <div className="flex items-center gap-2"><div className="min-w-0 flex-1">{state(line)}</div>{menu(line)}</div>
                </Card>
              ))}
            </section>
          ))}
          {openLine && <PayForm key={openLine.id} phone line={openLine} lines={lines} onClose={() => setOpenId(null)} onSave={save} />}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 divide-x divide-border border-t border-border">{figures}</div>
          <div className="border-t border-border">
            <Table aria-label={t('pay.table')} className={LINE_TABLE}>
              <LineHead columns={[
                { key: 'number', label: t('col.number'), hidden: true, width: 48 }, { key: 'bill', label: t('col.bill') }, { key: 'project', label: t('col.project'), width: 212 },
                ...(channels ? [{ key: 'channel', label: t('col.channel'), width: 120 }] : []), { key: 'amount', label: t('col.amount'), width: 138, end: true },
                { key: 'payment', label: t('col.payment'), width: 234, className: 'pl-6' },
              ]} />
              {groups.map((group) => (
                <TableBody key={group.key} className="border-t first-of-type:border-t-0">
                  <TableRow className="bg-muted/40 hover:bg-muted/40"><TableCell colSpan={span} className="px-4 py-0">{groupHead(group)}</TableCell></TableRow>
                  {!closed.has(group.key) && group.lines.map((line) => (
                    <React.Fragment key={line.id}>
                      <TableRow data-testid={`list-line-${line.id}`} className={openId === line.id ? 'border-b-0' : undefined}>
                        <TableCell className={`${LINE_CELL} tabular-nums text-muted-foreground`}>{line.position}</TableCell>
                        <TableCell className={LINE_CELL}><BillCell line={line} lines={lines} estimated={estimated.has(line.source_id)} /></TableCell>
                        <TableCell className={LINE_CELL}><ProjectName line={line} /></TableCell>
                        {channels && <TableCell className={LINE_CELL}>{line.payment_channel_name ?? t('noChannel')}</TableCell>}
                        <TableCell className={`${LINE_CELL} text-right whitespace-nowrap tabular-nums`}>{formatTableMoney(lineAmount(line), line.currency)}</TableCell>
                        <TableCell className={`${LINE_CELL} pl-6`}><div className="flex items-start justify-between gap-2"><div className="min-w-0">{state(line)}</div>{menu(line)}</div></TableCell>
                      </TableRow>
                      {openId === line.id && <TableRow className="bg-muted/40 hover:bg-muted/40"><TableCell colSpan={span} className="p-0 pt-2 whitespace-normal"><PayForm phone={false} line={line} lines={lines} onClose={() => setOpenId(null)} onSave={save} /></TableCell></TableRow>}
                    </React.Fragment>
                  ))}
                </TableBody>
              ))}
            </Table>
          </div>
        </>
      )}
    </div>
  );
};
