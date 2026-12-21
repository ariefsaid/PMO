import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DecisionBar } from '@/src/components/blocks/DecisionBar';
import { useDecisionBarTarget, useDecisionEvidenceBlocked } from '@/src/components/blocks/decisionBarContext';
import { DecisionContextSummary } from '@/src/components/blocks/DecisionContextSummary';
import { MobileDecisionBar, type MobileDecisionAction } from '@/src/components/templates/MobileDecisionBar';
import { ConfirmDialog, ReasonDialog } from '@/src/components/blocks/dialogs';
import { NumberField, TextArea, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { useExpenseClaimMutations } from '@/src/hooks/useExpenseClaims';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { formatCurrency, parseMoneyInputAtScale } from '@/src/lib/format';
import { settlementPreview, type ExpenseAction } from '@/src/lib/expenses/expenseRules';
import { statusLabel } from '@/src/lib/status/statusMap';
import type { ExpenseClaimStatus, ExpenseClaimWithRefs } from '@/src/lib/db/expenseClaims';
import { safeTrack, trackJobStarted, trackJobDone } from '@/src/lib/analytics';

type Dialog = 'approve' | 'reject' | 'pay' | 'cancel' | 'recordReturn' | null;

/** Rendered in the record header's action slot (desktop) or the sticky bar (phone). The actions the server would allow this viewer (FR-EXP-063). `actions` comes from availableExpenseActions; the
 *  RPCs decide. `advanceOutstanding`: for a claim, its linked advance's; for an advance, its own; null = unknown. */
export interface ExpenseDecisionBarProps {
  claim: ExpenseClaimWithRefs;
  actions: ExpenseAction[];
  advanceOutstanding: number | null;
  hideReopen?: boolean;
  returnedToastLabel?: string;
  /** Cancel lives in the record's ⋯ menu: the parent owns the menu item and opens the confirm through these two props. */
  cancelOpen?: boolean;
  onCancelOpenChange?: (open: boolean) => void;
  /** Why Submit is held (e.g. a claim with no lines): Submit shows disabled with this reason beside it. The server refuses too. */
  submitBlockedReason?: string;
  decisionDisabled?: boolean;
  onDecided?: () => string | void;
}

export const ExpenseDecisionBar: React.FC<ExpenseDecisionBarProps> = ({ claim, actions, advanceOutstanding, hideReopen = false, returnedToastLabel, cancelOpen = false, onCancelOpenChange, submitBlockedReason, decisionDisabled = false, onDecided }) => {
  const { t } = useTranslation(['common', 'expenseClaims']);
  const { toast } = useToast();
  const { transition, recordReturn } = useExpenseClaimMutations();
  const isNarrow = useIsNarrow();
  const inQueue = useDecisionBarTarget() !== undefined;
  const sourceBlocked = useDecisionEvidenceBlocked();
  const decisionsBlocked = decisionDisabled || sourceBlocked;
  const [dialog, setDialog] = useState<Dialog>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [reference, setReference] = useState('');
  const [returnAmount, setReturnAmount] = useState('');
  useEffect(() => { if (decisionsBlocked) { setDialog(null); setDecisionError(null); } }, [decisionsBlocked]);
  const showReopen = actions.includes('reopen') && !hideReopen;
  if (actions.length === 0 || (hideReopen && actions.every((action) => action === 'reopen'))) return null;

  const cancelInMenu = onCancelOpenChange !== undefined;
  const close = () => { setDialog(null); setDecisionError(null); setNotes(''); setReference(''); setReturnAmount(''); onCancelOpenChange?.(false); };
  const openDialog = (next: Dialog) => { if (next === 'pay') safeTrack(() => trackJobStarted('AP-4', 'CF-FIN-5')); setDecisionError(null); setDialog(next); };
  const run = async (work: () => Promise<unknown>, success: string, advance = false) => {
    setDecisionError(null);
    try {
      await work();
      const nextTitle = advance ? onDecided?.() : undefined;
      toast(success, nextTitle ? `${claim.title}. ${t('expenseClaims:approvals.nextItem', 'Next: {{title}}', { title: nextTitle })}` : claim.title, 'success');
      close();
      return true;
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setDecisionError(detail ? joinSentences(headline, detail) : headline);
      toast(headline, detail, 'warning');
      return false;
    }
  };
  const move = (to: ExpenseClaimStatus, success: string, opts: { notes?: string | null; paymentReference?: string | null } = {}) =>
    decisionsBlocked && (to === 'Approved' || to === 'Rejected') ? Promise.resolve(false) : run(() => transition.mutateAsync({ id: claim.id, to, ...opts }), success, to === 'Approved' || to === 'Rejected');

  // A wrong number on screen is worse than none: with a linked advance whose outstanding is not yet known, show "—".
  const previewKnown = !claim.advance_id || advanceOutstanding !== null;
  const preview = settlementPreview(Number(claim.amount), claim.advance_id ? advanceOutstanding : null);
  const parsedReturn = parseMoneyInputAtScale(returnAmount, 2);
  const returnValid = parsedReturn !== null && parsedReturn > 0 && advanceOutstanding !== null && parsedReturn <= advanceOutstanding;
  const identity = [claim.claim_number, claim.title].filter(Boolean).join(' · ');
  const money = (amount: number) => formatCurrency(amount, claim.currency, { precision: 'minor' });
  const formattedAmount = money(Number(claim.amount));
  const decisionContext = <DecisionContextSummary identity={identity} amount={formattedAmount} />;

  // #2061: on a phone the SAME actions render in the sticky bottom bar (same dialogs, same
  // handlers, same SoD checks) instead of the in-flow row — one placement, never two paths.
  const cancelLabel = claim.kind === 'claim' ? t('expenseClaims:actions.cancelClaim', 'Cancel claim') : t('expenses.actions.cancel', 'Cancel');
  const barActions: MobileDecisionAction[] = [
    ...(actions.includes('submit') ? [{ key: 'submit', label: t('expenses.actions.submit', 'Submit for approval'), variant: 'primary' as const, disabled: transition.isPending || !!submitBlockedReason, onSelect: () => void move('Submitted', t('expenses.toast.submitted', 'Submitted for approval')) }] : []),
    ...(showReopen ? [{ key: 'reopen', label: t('expenses.actions.reopen', 'Edit and resubmit'), variant: 'primary' as const, disabled: transition.isPending, onSelect: () => void move('Draft', t('expenses.toast.reopened', 'Back to Draft')) }] : []),
    ...(actions.includes('reject') ? [{ key: 'reject', label: t('expenses.actions.reject', 'Reject'), variant: 'outline' as const, disabled: decisionsBlocked, onSelect: () => openDialog('reject') }] : []),
    ...(actions.includes('approve') ? [{ key: 'approve', label: t('expenses.actions.approve', 'Approve'), variant: 'primary' as const, disabled: decisionsBlocked, onSelect: () => openDialog('approve') }] : []),
    ...(actions.includes('pay') ? [{ key: 'pay', label: t('expenses.actions.pay', 'Mark paid'), variant: 'primary' as const, onSelect: () => openDialog('pay') }] : []),
    ...(actions.includes('recordReturn') ? [{ key: 'recordReturn', label: t('expenses.actions.recordReturn', 'Record cash returned'), variant: 'outline' as const, onSelect: () => openDialog('recordReturn') }] : []),
    ...(actions.includes('cancel') && !cancelInMenu ? [{ key: 'cancel', label: cancelLabel, variant: 'ghost' as const, onSelect: () => openDialog('cancel') }] : []),
  ];
  const showButtons = barActions.length > 0;

  return (
    <>
    {(!isNarrow || inQueue) && showButtons && (
    <DecisionBar><span className="flex flex-wrap items-center gap-2" data-testid="expense-decision-bar">
      {actions.includes('submit') && submitBlockedReason && <span id={`${claim.id}-submit-reason`} className="text-control text-muted-foreground">{submitBlockedReason}</span>}
      {actions.includes('submit') && (
        <Button variant="primary" disabled={transition.isPending || !!submitBlockedReason} aria-describedby={submitBlockedReason ? `${claim.id}-submit-reason` : undefined}
          onClick={() => void move('Submitted', t('expenses.toast.submitted', 'Submitted for approval'))}>
          <Icon name="arrow-up" />{t('expenses.actions.submit', 'Submit for approval')}
        </Button>
      )}
      {showReopen && (
        <Button variant="primary" disabled={transition.isPending}
          onClick={() => void move('Draft', t('expenses.toast.reopened', 'Back to Draft'))}>
          <Icon name="pencil" />{t('expenses.actions.reopen', 'Edit and resubmit')}
        </Button>
      )}
      {actions.includes('reject') && <Button variant="outline" disabled={decisionsBlocked} onClick={() => { safeTrack(() => trackJobStarted('PM-3')); openDialog('reject'); }}><Icon name="back" />{t('expenses.actions.reject', 'Reject')}</Button>}
      {actions.includes('approve') && <Button variant="primary" disabled={decisionsBlocked} onClick={() => openDialog('approve')}><Icon name="check" />{t('expenses.actions.approve', 'Approve')}</Button>}
      {actions.includes('pay') && <Button variant="primary" onClick={() => openDialog('pay')}><Icon name="dollar" />{t('expenses.actions.pay', 'Mark paid')}</Button>}
      {actions.includes('recordReturn') && (
        <Button variant="outline" onClick={() => openDialog('recordReturn')}><Icon name="dollar" />{t('expenses.actions.recordReturn', 'Record cash returned')}</Button>
      )}
      {actions.includes('cancel') && !cancelInMenu && <Button variant="ghost" onClick={() => openDialog('cancel')}><Icon name="x" />{cancelLabel}</Button>}
    </span></DecisionBar>
    )}
    {!inQueue && <MobileDecisionBar actions={barActions} label={identity}
      context={actions.includes('submit') && submitBlockedReason ? <span className="text-control">{submitBlockedReason}</span> : undefined} />}

      <ConfirmDialog
        open={dialog === 'approve'}
        title={t('expenses.confirm.approveTitle', 'Approve {{number}} for {{amount}}?', { number: claim.claim_number ?? claim.title, amount: formattedAmount })}
        description={<div className="space-y-3"><DecisionContextSummary identity={identity} amount={formattedAmount} /><TextArea label={t('expenses.confirm.notesLabel', 'Note to the claimant (optional)')} value={notes} onChange={setNotes} /></div>}
        confirmLabel={t('expenses.actions.approve', 'Approve')}
        loading={transition.isPending}
        error={decisionError}
        onConfirm={() => void move('Approved', t('expenses.toast.approved', 'Approved'), { notes: notes.trim() || null })}
        onCancel={close}
      />

      <ReasonDialog
        open={dialog === 'reject'}
        kind="reject"
        subject={claim.claim_number ?? claim.title}
        context={decisionContext}
        loading={transition.isPending}
        error={decisionError}
        onConfirm={(reason) => void move('Rejected', returnedToastLabel ?? statusLabel('expense', 'Rejected', t), { notes: reason }).then((saved) => { if (saved) safeTrack(() => trackJobDone('PM-3')); })}
        onCancel={close}
      />

      <ConfirmDialog
        open={dialog === 'pay'}
        title={claim.advance_id && !previewKnown
          ? `${t('expenses.actions.pay', 'Mark paid')} · ${claim.claim_number ?? claim.title}`
          : t('expenses.confirm.payTitle', 'Mark {{number}} paid: {{amount}}?', { number: claim.claim_number ?? claim.title, amount: claim.advance_id ? money(preview.cash) : formattedAmount })}
        description={
          <div className="space-y-3">
            {decisionContext}
            {claim.advance_id && (
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <dt>{t('expenses.confirm.previewApplied', 'Advance applied')}</dt>
                <dd className="text-right tabular-nums" data-testid="pay-preview-applied">
                  {previewKnown ? money(preview.applied) : '—'}
                </dd>
                <dt>{t('expenses.confirm.previewCash', 'Cash to pay')}</dt>
                <dd className="text-right tabular-nums" data-testid="pay-preview-cash">
                  {previewKnown ? money(preview.cash) : '—'}
                </dd>
              </dl>
            )}
            <TextField label={t('expenses.confirm.referenceLabel', 'Payment reference (optional)')} value={reference} onChange={setReference} />
          </div>
        }
        confirmLabel={t('expenses.actions.pay', 'Mark paid')}
        loading={transition.isPending}
        error={decisionError}
        onConfirm={() => void move('Paid', t('expenses.toast.paid', 'Marked paid'), { paymentReference: reference.trim() || null })}
        onCancel={close}
      />

      <ConfirmDialog
        open={dialog === 'recordReturn'}
        title={t('expenses.confirm.returnTitle', 'Record cash returned')}
        description={
          <div className="space-y-3">
            {decisionContext}
            <NumberField label={t('expenses.confirm.returnAmountLabel', 'Amount returned')} inputMode="decimal" prefix={claim.currency} value={returnAmount} onChange={setReturnAmount}
              helper={advanceOutstanding !== null
                ? t('expenses.confirm.returnAmountHelper', 'Up to {{amount}} is outstanding.', { amount: money(advanceOutstanding) })
                : undefined} />
            <TextField label={t('expenses.confirm.returnReferenceLabel', 'Reference (optional)')} value={reference} onChange={setReference} />
          </div>
        }
        confirmLabel={t('expenses.confirm.returnConfirm', 'Record return')}
        confirmDisabled={!returnValid}
        loading={recordReturn.isPending}
        error={decisionError}
        onConfirm={() =>
          void run(
            () => recordReturn.mutateAsync({ id: claim.id, amount: parsedReturn as number, reference: reference.trim() || null }),
            t('expenses.toast.returned', 'Return recorded'),
          )
        }
        onCancel={close}
      />

      <ConfirmDialog
        open={cancelInMenu ? cancelOpen : dialog === 'cancel'}
        tone="destructive"
        title={t('expenses.confirm.cancelTitle', 'Cancel {{number}}?', { number: claim.claim_number ?? claim.title })}
        description={<div className="space-y-3"><p>{t('expenses.confirm.cancelDescription', 'It stays on record as Cancelled and can no longer be approved or paid.')}</p><DecisionContextSummary identity={identity} amount={formattedAmount} /></div>}
        confirmLabel={t('expenses.confirm.cancelConfirm', 'Cancel it')}
        cancelLabel={t('expenses.confirm.keep', 'Keep it')}
        loading={transition.isPending}
        error={decisionError}
        onConfirm={() => void move('Cancelled', t('expenses.toast.cancelled', 'Cancelled'))}
        onCancel={close}
      />
    </>
  );
};
