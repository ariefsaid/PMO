import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { MobileActionBar } from '@/src/components/templates/MobileActionBar';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { DisclosurePanel } from '@/src/components/blocks/DisclosurePanel';
import { useToast } from '@/src/components/blocks/Toast';
import { TextArea } from '@/src/components/blocks/fields/TextArea';
import { Card } from '@/src/components/shadcn/card';
import { Table, TableBody, TableCell, TableRow } from '@/src/components/shadcn/table';
import { useAuth } from '@/src/auth/useAuth';
import { usePaymentList, usePaymentListMutations } from '@/src/hooks/useProcurementRecords';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { isNoReplyError } from '@/src/lib/classifyMutationError';
import { useFormDraft } from '@/src/lib/formDraft/useFormDraft';
import { formatTableMoney } from '@/src/lib/format';
import type { PaymentListDetail, PaymentListLine, TEXT_LIMITS } from '@/src/lib/paymentRequests/contract';
import { parseRefusal, refusalLine, useRefusalText } from '@/src/lib/refusals';
import { DecisionToggle } from './DecisionToggle';
import { choiceOf, decisionCalls, groupLines, lineAmount, sumLines, type Choice, type Choices, type Decided, isChoices, showsChannels } from './listModel';
import { useLineAge } from './lineFacts';
import { BarRows, BillCardFacts, BillCell, FigureCell, LINE_CELL, LINE_TABLE, LineHead, ListDialog, ProjectName } from './listParts';

/** The limit of the contract. The compiler holds the number to it, and the page does not load the contract file for one number. */
const COMMENT_LIMIT: (typeof TEXT_LIMITS)['comment'] = 1000;

export interface ListDecideProps {
  detail: PaymentListDetail;
}

const CommentDialog: React.FC<{ line: PaymentListLine; start: Decided; onClose: () => void; onSave: (choice: Choice) => void }> = ({ line, start, onClose, onSave }) => {
  const { t } = useTranslation('paymentLists');
  const [decision, setDecision] = useState(start.decision);
  const [comment, setComment] = useState(start.comment);
  return (
    <ListDialog title={line.title} onClose={onClose} footer={<>
      <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
      <Button onClick={() => { onSave({ ...(decision ? { decision } : {}), comment: comment.trim() }); onClose(); }}>{t('save')}</Button>
    </>}>
      <p className="text-muted-foreground">{`${line.payee_name} · ${formatTableMoney(lineAmount(line), line.currency)}`}</p>
      <div className="flex"><DecisionToggle bill={line.title} value={decision} onChange={setDecision} /></div>
      <TextArea id="payment-line-comment" rows={2} maxLength={COMMENT_LIMIT} value={comment} onChange={setComment}
        label={<>{t('decide.commentField')} <span className="font-normal text-muted-foreground">{t('decide.optional')}</span></>} />
    </ListDialog>
  );
};

/** The sent state: the named person marks each line, sees the running totals and sends the decision. */
export const ListDecide: React.FC<ListDecideProps> = ({ detail }) => {
  const { t } = useTranslation('paymentLists');
  const { list, may } = detail;
  const auth = useAuth();
  const { toast } = useToast();
  const refused = useRefusalText();
  const age = useLineAge();
  const phone = useIsNarrow();
  const { decide, markRestPay } = usePaymentListMutations();
  // Read only at the moment of the send.
  const stored = usePaymentList(list.id, false);
  const [choices, setChoices] = useState<Choices>({});
  const [commenting, setCommenting] = useState<PaymentListLine | null>(null);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<{ lost: boolean; text: string } | null>(null);
  // The choices stay on this device until they are sent, so a lost connection or a closed page does not lose them.
  const kept = useFormDraft<Choices>({
    who: auth, form: `pmo:form:v1:payment-list-decision:${list.id}`, enabled: may.decide,
    value: Object.keys(choices).length ? choices : null, isDraft: isChoices, apply: (draft) => setChoices(draft ?? {}),
  });

  const lines = [...detail.lines].sort((a, b) => a.position - b.position);
  const of = (line: PaymentListLine) => choiceOf(line, choices);
  const pay = lines.filter((line) => of(line).decision === 'pay');
  const notNow = lines.filter((line) => of(line).decision === 'not_now');
  const open = lines.filter((line) => of(line).decision === null);
  const currency = sumLines(lines)[0]?.currency ?? 'IDR';
  const channels = showsChannels(detail);
  const set = (line: PaymentListLine, choice: Choice) => { setFailure(null); setChoices((now) => ({ ...now, [line.id]: { ...now[line.id], ...choice } })); };
  const fillRest = () => { setFailure(null); setChoices((now) => ({ ...now, ...Object.fromEntries(open.map((line) => [line.id, { ...now[line.id], decision: 'pay' as const }])) })); };

  const send = async () => {
    setSending(true); setFailure(null);
    try {
      // Without a connection the call would wait unseen and run later. The person hears it now and sends again.
      if (navigator.onLine === false) throw new TypeError('Failed to fetch');
      // An earlier try may have arrived in part, so what the page shows is compared with what the database holds now.
      const { data } = await stored.refetch({ throwOnError: true });
      const { single, rest } = decisionCalls(data?.lines ?? lines, Object.fromEntries(lines.map((line) => [line.id, { decision: of(line).decision ?? undefined, comment: of(line).comment }])));
      for (const call of single) await decide.mutateAsync(call);
      if (rest) await markRestPay.mutateAsync(list.id);
      kept.clear(); setChoices({});
      toast(t('decide.sent'), undefined, 'success');
    } catch (err) {
      if (parseRefusal(err)?.code === 'PR_LIST_STATE') { kept.clear(); setChoices({}); toast(t('decide.changed'), undefined, 'warning'); }
      else setFailure({ lost: isNoReplyError(err), text: refusalLine(refused(err)) });
    }
    setSending(false);
  };

  const figures = <>
    <FigureCell testId="total-pay" label={t('decide.pay')} sums={sumLines(pay)} of={lines.length} currency={currency} />
    <FigureCell testId="total-not-now" label={t('decide.notNow')} sums={sumLines(notNow)} of={lines.length} currency={currency} />
    <FigureCell testId="total-undecided" label={t('decide.undecided')} sums={sumLines(open)} of={lines.length} currency={currency} />
  </>;
  const bars = <>
    <BarRows label={t('total.paidProject')} groups={groupLines(lines, 'project', pay)} empty={t('noProject')} />
    {channels && <BarRows label={t('total.paidChannel')} groups={groupLines(lines, 'channel', pay)} empty={t('noChannel')} />}
  </>;
  const commentButton = (line: PaymentListLine, large: boolean) => (
    <Button variant={large ? 'outline' : 'ghost'} iconOnly aria-label={t('decide.comment', { bill: line.title })} onClick={() => setCommenting(line)} className={large ? 'size-11' : undefined}><Icon name="message" aria-hidden className="size-4" /></Button>
  );
  const readDecision = (line: PaymentListLine) => { const { decision } = of(line); return decision === 'pay' ? t('decide.pay') : decision === 'not_now' ? t('decide.notNow') : t('decide.undecided'); };
  const reason = open.length ? t('decide.left', { count: open.length }) : null;
  const notice = !may.decide
    ? <StatusNotice tone="plain" density="inset" foreground role="status" icon={<Icon name="lock" aria-hidden />} title={t('decide.only', { name: list.decider_name ?? '' })}><p>{t('decide.canRead')}</p></StatusNotice>
    : failure && (
      <StatusNotice tone={failure.lost ? 'warning' : 'error'} density="inset" foreground role="alert" icon={<Icon name="alert" aria-hidden className={failure.lost ? undefined : 'text-destructive'} />} title={t('decide.notSent')}>
        <p>{failure.lost ? t('decide.offline') : `${failure.text} ${t('decide.kept')}`}</p>
        {failure.lost && <Button variant="outline" className="mt-2 max-sm:min-h-11" onClick={() => void send()}><Icon name="refresh" aria-hidden className="size-4" />{t('decide.again')}</Button>}
      </StatusNotice>
    );

  return (
    <>
      {phone ? (
        <div className="grid gap-3">
          {!may.decide && notice}
          <Card className="gap-0 px-4 py-3 text-control">
            {sumLines(lines).map((sum, i) => (
              <div key={sum.currency} className="flex items-baseline justify-between gap-3"><span className="text-muted-foreground">{i === 0 ? t('total.proposed') : ''}</span><span className="text-page font-semibold tabular-nums">{formatTableMoney(sum.amount, sum.currency)}</span></div>
            ))}
            <DisclosurePanel label={<span className="font-normal">{t('total.both')}</span>} spacious endArrow className="mt-2 rounded-none border-0 border-t px-0 pb-0"><div className="-mx-4">{bars}</div></DisclosurePanel>
          </Card>
          {lines.map((line) => (
            <Card key={line.id} data-testid={`list-line-${line.id}`} className="gap-2 px-4 py-3">
              <BillCardFacts line={line} lines={lines} amount={lineAmount(line)} comment={of(line).comment} />
              {may.decide
                ? <div className="flex gap-2"><DecisionToggle large bill={line.title} value={of(line).decision} onChange={(decision) => set(line, { decision })} disabled={sending} />{commentButton(line, true)}</div>
                : <span className="text-control font-medium">{readDecision(line)}</span>}
            </Card>
          ))}
          {may.decide && open.length > 0 && <Button variant="outline" className="min-h-11 w-full" disabled={sending} onClick={fillRest}>{t('decide.rest')}</Button>}
        </div>
      ) : (
        <>
          {!may.decide && <div className="border-t border-border px-4 py-3">{notice}</div>}
          <div className="grid grid-cols-3 divide-x divide-border border-t border-border">{figures}</div>
          <div className={`grid divide-x divide-border border-t border-border ${channels ? 'grid-cols-2' : ''}`}>{bars}</div>
          <div className="border-t border-border">
            <Table aria-label={t('decide.table')} className={LINE_TABLE}>
              <LineHead columns={[
                { key: 'number', label: t('col.number'), hidden: true, width: 48 }, { key: 'bill', label: t('col.bill') }, { key: 'project', label: t('col.project'), width: 224 },
                { key: 'age', label: t('col.age'), width: 96 }, { key: 'amount', label: t('col.amount'), width: 132, end: true }, { key: 'decision', label: t('col.decision'), width: 246, className: 'pl-6' },
              ]} />
              <TableBody>
                {lines.map((line) => (
                  <TableRow key={line.id} data-testid={`list-line-${line.id}`}>
                    <TableCell className={`${LINE_CELL} tabular-nums text-muted-foreground`}>{line.position}</TableCell>
                    <TableCell className={LINE_CELL}><BillCell line={line} lines={lines} comment={of(line).comment} /></TableCell>
                    <TableCell className={LINE_CELL}><ProjectName line={line} /></TableCell>
                    <TableCell className={LINE_CELL}>{age(line)}</TableCell>
                    <TableCell className={`${LINE_CELL} text-right whitespace-nowrap tabular-nums`}>{formatTableMoney(lineAmount(line), line.currency)}</TableCell>
                    <TableCell className={`${LINE_CELL} pl-6`}>
                      {may.decide
                        ? <div className="flex items-center justify-between gap-1"><DecisionToggle bill={line.title} value={of(line).decision} onChange={(decision) => set(line, { decision })} disabled={sending} />{commentButton(line, false)}</div>
                        : <span className={of(line).decision ? 'font-medium' : 'text-muted-foreground'}>{readDecision(line)}</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
      {may.decide && (
        <MobileActionBar dock="form">
          {notice && <div className="mb-3">{notice}</div>}
          {phone ? (
            <div className="grid gap-2 text-control">
              <div className="flex items-baseline justify-between gap-3">
                <span data-testid="total-pay">{t('decide.pay')} {(sumLines(pay).length ? sumLines(pay) : [{ amount: 0, currency }]).map((sum, i) => <span key={sum.currency} className="font-semibold tabular-nums">{i > 0 && ' + '}{formatTableMoney(sum.amount, sum.currency)}</span>)}</span>
                <span id="payment-list-decide-reason" className="text-muted-foreground">{open.length ? t('decide.leftShort', { count: open.length }) : t('decide.counts', { pay: pay.length, notNow: notNow.length })}</span>
              </div>
              <Button className="min-h-11 w-full" loading={sending} disabled={open.length > 0} aria-describedby={open.length ? 'payment-list-decide-reason' : undefined} onClick={() => void send()}>{t('decide.send')}</Button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-control sm:px-3">
              {reason && <span id="payment-list-decide-reason" className="flex items-center gap-2 text-muted-foreground"><Icon name="info" aria-hidden className="size-4 shrink-0" />{reason}</span>}
              <span className="flex-1" />
              {open.length > 0 && <Button variant="outline" disabled={sending} onClick={fillRest}>{t('decide.rest')}</Button>}
              <Button loading={sending} disabled={open.length > 0} aria-describedby={reason ? 'payment-list-decide-reason' : undefined} onClick={() => void send()}>{t('decide.send')}</Button>
            </div>
          )}
        </MobileActionBar>
      )}
      {commenting && <CommentDialog line={commenting} start={of(commenting)} onClose={() => setCommenting(null)} onSave={(choice) => set(commenting, choice)} />}
    </>
  );
};
