import { FormDialog } from '@/src/components/blocks/dialogs/FormDialog';
import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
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
import { paymentListKeys, useFastTrackBills, usePaymentList, usePaymentListMutations } from '@/src/hooks/useProcurementRecords';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { isNoReplyError } from '@/src/lib/classifyMutationError';
import { formatDay, formatMoneyInputValue, formatTableMoney, parseTypedMoneyAtScale } from '@/src/lib/format';
import { toCents } from '@/src/lib/moneyCents';
import { ISO_DAY } from '@/src/lib/parseDayInput';
import type { PaymentListDetail, PaymentListLine, RecordListPaymentInput } from '@/src/lib/paymentRequests/contract';
import { parseRefusal, refusalLine, useRefusalText } from '@/src/lib/refusals';
import { TaxChooser } from '../slots/TaxChooser';
import { paymentTaxKey, useChosenTax, useStepReason, useStepStore } from '../steps/stepEntry';
import { heldSibling, lineAmount, lineStanding, movedToList, sumLines, showsChannels } from './listModel';
import { BillCardFacts, BillCell, FigureCell, LINE_CELL, LINE_TABLE, LineHead, ProjectName } from './listParts';

export interface ListPayProps {
  detail: PaymentListDetail;
}

const REFERENCE_MAX = 200;
const COMMENT_MAX = 1000;
type Fields = { date: string; reference: string; amount: string };
type PayField = keyof Fields;
const isPaid = (line: PaymentListLine) => lineStanding(line) === 'paid';

interface PayFormProps {
  line: PaymentListLine;
  lines: readonly PaymentListLine[];
  phone: boolean;
  /** The answer of a payment was lost and the line was not read since. */
  unsure: boolean;
  onClose: () => void;
  onSave: (input: RecordListPaymentInput) => Promise<void>;
  /** Reads the list again after a refusal. */
  onRefused: (err: unknown) => Promise<void>;
  /** Reads the line again after a lost answer. Answers null when that read fails too. */
  onLost: () => Promise<PaymentListLine | null>;
}

/** The fields of one payment: in the row on a wide screen, in a sheet on a phone. */
const PayForm: React.FC<PayFormProps> = ({ line, lines, phone, unsure, onClose, onSave, onRefused, onLost }) => {
  const { t } = useTranslation('paymentLists');
  const refused = useRefusalText();
  const today = useOrgToday();
  const id = useId();
  const [fields, setFields] = useState<Fields>({ date: today, reference: '', amount: '' });
  // Until the person types an amount, the field follows what the supplier receives: a chosen tax changes it.
  const [typedAmount, setTypedAmount] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<PayField, string>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ held: boolean; text: string } | null>(null);
  // The answer was lost and the line is read again: the form says what is recorded.
  const [reread, setReread] = useState(false);
  const paidAtSave = useRef(line.paid_amount);
  // The tax of a fast track bill is chosen before its first payment. A tax that was saved here stays open until the payment is saved too.
  const needsTax = line.pay_refusal === 'PR_TAX_NOT_CHOSEN';
  const [opensTax] = useState(needsTax);
  const asksTax = (needsTax || opensTax) && line.paid_amount === 0;
  const taxKey = asksTax && line.procurement_id ? paymentTaxKey(line.procurement_id) : null;
  const chosenTax = useChosenTax(asksTax ? line.source_id : null);
  const untaxed = useRef(line.open_amount);
  if (needsTax) untaxed.current = line.open_amount;
  /** What the supplier still receives: with a tax chosen here, the open amount without any tax less that tax. */
  const open = chosenTax === undefined ? line.open_amount : Math.max(toCents(untaxed.current) - toCents(chosenTax), 0) / 100;
  const { collectStepEntries } = useStepStore();
  const taxReason = useStepReason(taxKey);
  // While the chooser still reads the bill it has no reason of its own.
  const reason = unsure ? t('pay.checkFirst') : taxReason ?? (needsTax && chosenTax === undefined ? t('pay.taxFirst') : null);
  const amountText = typedAmount ? fields.amount : formatMoneyInputValue(open);
  // A claim is paid in full on the day of the action, as on its own page.
  const wholeOnly = line.source_kind === 'claim';
  const set = (field: PayField) => (value: string) => {
    if (field === 'amount') setTypedAmount(true);
    setFields((now) => ({ ...now, [field]: value })); setErrors((now) => ({ ...now, [field]: undefined }));
  };
  const focus = (field: PayField) => document.getElementById(`${id}-${field}`)?.focus();
  // The reference is the one thing that the form cannot fill in, so the person starts there.
  useEffect(() => { if (!opensTax) document.getElementById(`${id}-reference`)?.focus(); }, [id, opensTax]);

  /** After a lost answer: nothing can be saved before the page knows what is recorded. A payment that arrived is not filled in again. */
  const check = async () => {
    setBusy(true); setReread(false); setFailure(null);
    const now = await onLost();
    if (now) {
      setReread(true);
      if (now.paid_amount !== paidAtSave.current) { setFields({ date: today, reference: '', amount: '' }); setTypedAmount(false); }
    }
    setBusy(false);
  };

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (reason || busy) return;
    const amount = parseTypedMoneyAtScale(amountText);
    const wrong: Partial<Record<PayField, string>> = {
      ...(wholeOnly || ISO_DAY.test(fields.date) ? {} : { date: t('pay.needDate') }),
      ...(fields.reference.trim() ? {} : { reference: t('pay.needReference') }),
      ...(amount === null || amount <= 0 ? { amount: t('pay.needAmount') } : amount > open ? { amount: t('pay.aboveOpen', { amount: formatTableMoney(open, line.currency) }) } : {}),
    };
    setErrors(wrong);
    const first = (['date', 'reference', 'amount'] as const).find((field) => wrong[field]);
    if (first) { focus(first); return; }
    setBusy(true); setFailure(null); setReread(false);
    paidAtSave.current = line.paid_amount;
    try {
      if (taxKey) await collectStepEntries(taxKey);
      await onSave({ lineId: line.id, date: wholeOnly ? today : fields.date, reference: fields.reference.trim(), amount: amount!, openAmount: open });
    } catch (err) {
      if (isNoReplyError(err)) { await check(); return; }
      await onRefused(err);
      setFailure({ held: Boolean(line.hold) && !parseRefusal(err), text: refusalLine(refused(err)) });
      setBusy(false);
    }
  };

  const held = line.hold === 'held' ? line : heldSibling(line, lines);
  const alert = unsure && !busy ? (
    <StatusNotice tone="warning" density="inset" foreground role="alert" icon={<Icon name="alert" aria-hidden />} title={t('pay.lost')}>
      <p>{t('pay.lostUnknown')}</p>
      <Button variant="outline" className="mt-2 max-sm:min-h-11" onClick={() => void check()}><Icon name="refresh" aria-hidden className="size-4" />{t('pay.checkAgain')}</Button>
    </StatusNotice>
  ) : reread ? (
    <StatusNotice tone="warning" density="inset" foreground role="alert" icon={<Icon name="alert" aria-hidden />} title={t('pay.lost')}>
      <p>{line.paid_amount > 0 ? t('pay.lostPart', { paid: formatTableMoney(line.paid_amount, line.currency), open: formatTableMoney(line.open_amount, line.currency) }) : t('pay.lostNone')}</p>
    </StatusNotice>
  ) : failure && (failure.held ? (
    <StatusNotice tone="warning" density="inset" foreground role="alert" icon={<Icon name="alert" aria-hidden />} title={t('pay.heldTitle')}>
      <p>{held ? t('pay.heldText', { bill: held.invoice_number ?? held.title }) : t('pay.heldTextOther')}{line.procurement_id && <>{' '}<Link to={`/procurement/${line.procurement_id}/files`} className="font-medium text-primary-text underline-offset-4 hover:underline">{t('pay.review')}</Link></>}</p>
      <p>{t('pay.kept')}</p>
    </StatusNotice>
  ) : <StatusNotice tone="error" density="inset" foreground role="alert" icon={<Icon name="alert" aria-hidden className="text-destructive" />} title={t('pay.refused')}><p>{failure.text}</p><p>{t('pay.kept')}</p></StatusNotice>);
  const buttons = <>
    <Button variant={phone ? 'outline' : 'ghost'} onClick={onClose} disabled={busy} className={phone ? 'min-h-11' : undefined}>{t('cancel')}</Button>
    <Button onClick={() => void submit()} loading={busy} disabled={reason !== null} aria-describedby={reason ? `${id}-why` : undefined} className={phone ? 'min-h-11' : undefined}>{t('pay.submit')}</Button>
  </>;
  const why = reason && <p id={`${id}-why`} className="flex items-center gap-2 text-muted-foreground"><Icon name="info" aria-hidden className="size-4 shrink-0" />{reason}</p>;
  const body = (
    <form noValidate onSubmit={(event) => void submit(event)} className="grid gap-3 text-control">
      {alert}
      {asksTax && line.procurement_id && <TaxChooser procurementId={line.procurement_id} invoiceId={line.source_id} inRow={!phone} />}
      <div className={phone ? 'grid gap-4' : asksTax ? 'grid grid-cols-[180px_minmax(0,1fr)_200px] items-start gap-3' : 'grid grid-cols-[180px_minmax(0,1fr)_200px_auto] items-start gap-3'}>
        {wholeOnly ? <div className="grid gap-2"><span className="font-semibold">{t('pay.date')}</span><span data-testid="claim-day" className="py-2">{formatDay(today)}</span></div>
          : <DateField id={`${id}-date`} label={t('pay.date')} required value={fields.date} onChange={set('date')} error={errors.date} disabled={busy} />}
        <TextField id={`${id}-reference`} label={t('pay.reference')} required code maxLength={REFERENCE_MAX} value={fields.reference} onChange={set('reference')} error={errors.reference} disabled={busy} />
        {(!needsTax || chosenTax !== undefined) && <NumberField id={`${id}-amount`} label={t('pay.amount')} required localeAware prefix={line.currency} value={amountText} onChange={set('amount')} error={errors.amount} disabled={busy} readOnly={wholeOnly} />}
        {!phone && !asksTax && <div className="flex items-center gap-2 pt-7">{buttons}</div>}
      </div>
      {!phone && asksTax ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {why || <p className="text-muted-foreground">{t('pay.receives', { amount: formatTableMoney(open, line.currency) })}</p>}
          <div className="ml-auto flex items-center gap-2">{buttons}</div>
        </div>
      ) : why}
      {/* Enter in a field saves, also where the buttons stand in the foot of the sheet. */}
      <button type="submit" hidden aria-hidden tabIndex={-1} />
    </form>
  );
  if (!phone) return <div data-testid="pay-form" className="px-4 pb-4 pt-1">{body}</div>;
  return (
    <Drawer open sheetOnPhone title={line.title} subtitle={[line.payee_name, line.payment_channel_name].filter(Boolean).join(' · ')} onClose={onClose} loading={busy} footer={buttons} initialFocus={() => (opensTax ? true : document.getElementById(`${id}-reference`) ?? true)}>{body}</Drawer>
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
    <FormDialog title={line.title} onClose={onClose} busy={busy} footer={<>
      <Button variant="ghost" onClick={onClose} disabled={busy}>{t('cancel')}</Button>
      <Button onClick={() => void submit()} loading={busy}>{t('pay.takeOff')}</Button>
    </>}>
      {failure && <StatusNotice tone="error" density="inset" foreground role="alert" icon={<Icon name="alert" aria-hidden className="text-destructive" />} title={t('pay.takeFail')}><p>{failure}</p></StatusNotice>}
      <p className="text-muted-foreground">{t('pay.takeText')}</p>
      <TextArea id={`${id}-why`} label={t('pay.takeWhy')} required rows={2} maxLength={COMMENT_MAX} value={comment} onChange={(value) => { setComment(value); setMissing(false); }} error={missing ? t('pay.takeNeed') : undefined} disabled={busy} />
    </FormDialog>
  );
};

/** The name of the list that took the rest of a line. */
const RestMoved: React.FC<{ listId: string }> = ({ listId }) => {
  const { t } = useTranslation('paymentLists');
  const { data, isPending } = usePaymentList(listId);
  if (isPending) return null;
  return <span className="block break-words text-muted-foreground">{data ? t('pay.restOn', { list: data.list.title }) : t('pay.restOther')}</span>;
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
  const fast = useFastTrackBills(detail.lines.some((line) => line.source_kind === 'bill'));
  // Read again only after a payment that was refused or whose answer was lost.
  const again = usePaymentList(detail.list.id, false);
  const [unsure, setUnsure] = useState<ReadonlySet<string>>(new Set());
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

  // When a bill has its tax, the list must be read again: the open amount is a new one.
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
    await recordPayment.mutateAsync(input);
    // The save already started the read of this list. The form waits for it, so the row goes straight to its paid state.
    await qc.refetchQueries({ queryKey: paymentListKeys.all(orgId), type: 'active' }, { cancelRefetch: false });
    focusAfter.current = input.lineId;
    setOpenId(null);
    toast(t('pay.saved'), undefined, 'success');
  };

  /** Reads the list again after a refusal. The form stays with the new amount while the line takes a payment. */
  const afterRefusal = async (input: PaymentListLine, err: unknown) => {
    const now = (await again.refetch()).data;
    if (!now || now.lines.some((line) => line.id === input.id && line.active)) return;
    setOpenId(null);
    toast(t('pay.refused'), refusalLine(refused(err)), 'error');
  };

  const takeOff = async (line: PaymentListLine, comment: string) => {
    await remove.mutateAsync({ lineId: line.id, comment });
    setLeaving(null);
    toast(t('pay.takeDone', { bill: line.title }), undefined, 'success');
    root.current?.focus();
  };
  const menu = (line: PaymentListLine) => may.remove_line && line.active && line.decision === 'pay' && line.paid_amount <= 0 && openId !== line.id
    && <RowMenu ariaLabel={t('build.rowMenu', { bill: line.title })} items={[{ label: t('pay.takeOff'), onClick: () => setLeaving(line), danger: true }]} />;

  const readAgain = async (line: PaymentListLine): Promise<PaymentListLine | null> => {
    setUnsure((now) => new Set(now).add(line.id));
    let now: PaymentListLine | undefined;
    try {
      if (navigator.onLine === false) return null;
      now = (await again.refetch({ throwOnError: true })).data?.lines.find((other) => other.id === line.id);
    } catch { return null; }
    setUnsure((all) => { const rest = new Set(all); rest.delete(line.id); return rest; });
    if (now && lineStanding(now) !== 'open') {
      focusAfter.current = line.id;
      setOpenId(null);
      if (isPaid(now)) toast(t('pay.recordedNow', { bill: line.title }), undefined, 'success');
    }
    return now ?? null;
  };

  /** What the last column says about a line, and whether the person can record its payment. */
  const state = (line: PaymentListLine): React.ReactNode => {
    if (line.decision !== 'pay') return <span className="break-words text-muted-foreground">{line.comment || t('pay.noComment')}</span>;
    if (isPaid(line)) return <><StatusBadge tone="positive">{t('pay.paidOn', { date: formatDay(line.paid_at) })}</StatusBadge>{line.reference && <span className="block break-words text-muted-foreground">{t('pay.ref', { reference: line.reference })}</span>}</>;
    if (lineStanding(line) === 'ended') {
      const next = movedToList(line.id, detail.events);
      if (line.paid_amount <= 0) return <span className="text-muted-foreground">{t('pay.ended')}</span>;
      return <><StatusBadge tone="info">{t('pay.partly')}</StatusBadge><span className="block text-muted-foreground">{t('pay.paidHere', { paid: formatTableMoney(line.paid_amount, line.currency) })}</span>{next && <RestMoved listId={next} />}</>;
    }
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
  const unpaid = pay.filter((line) => lineStanding(line) === 'open');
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
  const formOf = (line: PaymentListLine) => ({ unsure: unsure.has(line.id), onClose: () => setOpenId(null), onSave: save, onRefused: (err: unknown) => afterRefusal(line, err), onLost: () => readAgain(line) });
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
                  <BillCardFacts line={line} lines={lines} amount={lineAmount(line)} />
                  <div className="flex items-center gap-2"><div className="min-w-0 flex-1">{state(line)}</div>{menu(line)}</div>
                </Card>
              ))}
            </section>
          ))}
          {openLine && <PayForm key={openLine.id} phone line={openLine} lines={lines} {...formOf(openLine)} />}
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
                        <TableCell className={LINE_CELL}><BillCell line={line} lines={lines} /></TableCell>
                        <TableCell className={LINE_CELL}><ProjectName line={line} /></TableCell>
                        {channels && <TableCell className={LINE_CELL}>{line.payment_channel_name ?? t('noChannel')}</TableCell>}
                        <TableCell className={`${LINE_CELL} text-right whitespace-nowrap tabular-nums`}>{formatTableMoney(lineAmount(line), line.currency)}</TableCell>
                        <TableCell className={`${LINE_CELL} pl-6`}><div className="flex items-start justify-between gap-2"><div className="min-w-0">{state(line)}</div>{menu(line)}</div></TableCell>
                      </TableRow>
                      {openId === line.id && <TableRow className="bg-muted/40 hover:bg-muted/40"><TableCell colSpan={span} className="p-0 pt-2 whitespace-normal"><PayForm phone={false} line={line} lines={lines} {...formOf(line)} /></TableCell></TableRow>}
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
