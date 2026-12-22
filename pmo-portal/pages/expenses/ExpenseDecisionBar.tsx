import { Icon } from '@/src/components/blocks/Icon';
import { useDecisionSuccess, useQueueReasonCopy } from '@/src/components/blocks/decisionOutcomeContext';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DecisionBar } from '@/src/components/blocks/DecisionBar';
import { useDecisionEvidenceBlocked } from '@/src/components/blocks/decisionBarContext';
import { DecisionContextSummary } from '@/src/components/blocks/DecisionContextSummary';
import type { MobileDecisionAction } from '@/src/components/templates/MobileDecisionBar';
import type { RecordMenuItem } from '@/src/components/templates/RecordMenu';
import { ConfirmDialog, ReasonDialog } from '@/src/components/blocks/dialogs';
import { NumberField, TextArea, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { useExpenseClaimMutations } from '@/src/hooks/useExpenseClaims';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { formatCurrency, parseMoneyInputAtScale } from '@/src/lib/format';
import { settlementPreview, type ExpenseAction } from '@/src/lib/expenses/expenseRules';
import { statusLabel } from '@/src/lib/status/statusMap';
import type { ExpenseClaimStatus, ExpenseClaimWithRefs } from '@/src/lib/db/expenseClaims';
import { safeTrack, trackJobStarted, trackJobDone } from '@/src/lib/analytics';

type Dialog = 'approve' | 'reject' | 'pay' | 'cancel' | 'recordReturn' | null;

/** The permitted decisions and their dialogs for the shared record header. `actions` comes from availableExpenseActions; the RPCs decide. `advanceOutstanding` is null when the advance balance is unknown. */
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
  renderHeader?: (primary: React.ReactNode, secondary: RecordMenuItem[]) => React.ReactNode;
  decisionDisabled?: boolean;
  onDecided?: () => string | void;
}

export const ExpenseDecisionBar: React.FC<ExpenseDecisionBarProps> = ({ claim, actions, advanceOutstanding, hideReopen = false, returnedToastLabel, cancelOpen = false, onCancelOpenChange, submitBlockedReason, renderHeader, decisionDisabled = false, onDecided }) => {
  const { t } = useTranslation(['common', 'expenseClaims']);
  const { toast } = useToast();
  const decided = useDecisionSuccess();
  const reasonCopy = useQueueReasonCopy('reject', claim.title);
  const { transition, recordReturn } = useExpenseClaimMutations();
  const sourceBlocked = useDecisionEvidenceBlocked();
  const decisionsBlocked = decisionDisabled || sourceBlocked;
  const [dialog, setDialog] = useState<Dialog>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [reference, setReference] = useState('');
  const [returnAmount, setReturnAmount] = useState('');
  useEffect(() => { if (decisionsBlocked) { setDialog(null); setDecisionError(null); } }, [decisionsBlocked]);
  const showReopen = actions.includes('reopen') && !hideReopen;

  const cancelInMenu = onCancelOpenChange !== undefined;
  const close = () => { setDialog(null); setDecisionError(null); setNotes(''); setReference(''); setReturnAmount(''); onCancelOpenChange?.(false); };
  const openDialog = (next: Dialog) => { if (next === 'pay') safeTrack(() => trackJobStarted('AP-4', 'CF-FIN-5')); setDecisionError(null); setDialog(next); };
  const run = async (work: () => Promise<unknown>, success: string, advance = false) => {
    setDecisionError(null);
    try {
      await work();
      const nextTitle = advance ? onDecided?.() : undefined;
      if (advance) decided(success, nextTitle ? `${claim.title}. ${t('expenseClaims:approvals.nextItem', 'Next: {{title}}', { title: nextTitle })}` : claim.title);
      else toast(success, claim.title, 'success');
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

  // One permitted decision is primary; the same handlers and dialogs serve the overflow decisions.
  const cancelLabel = claim.kind === 'claim' ? t('expenseClaims:actions.cancelClaim', 'Cancel claim') : t('expenses.actions.cancel', 'Cancel');
  const barActions: MobileDecisionAction[] = [
    ...(actions.includes('submit') ? [{ key: 'submit', label: t('expenses.actions.submit', 'Submit for approval'), variant: 'primary' as const, disabled: transition.isPending || !!submitBlockedReason, onSelect: () => void move('Submitted', t('expenses.toast.submitted', 'Submitted for approval')) }] : []),
    ...(showReopen ? [{ key: 'reopen', label: t('expenses.actions.reopen', 'Edit and resubmit'), variant: 'primary' as const, disabled: transition.isPending, onSelect: () => void move('Draft', t('expenses.toast.reopened', 'Back to Draft')) }] : []),
    ...(actions.includes('reject') ? [{ key: 'reject', label: t('expenses.actions.reject', 'Reject'), variant: 'outline' as const, disabled: decisionsBlocked, onSelect: () => { safeTrack(() => trackJobStarted('PM-3')); openDialog('reject'); } }] : []),
    ...(actions.includes('approve') ? [{ key: 'approve', label: t('expenses.actions.approve', 'Approve'), variant: 'primary' as const, disabled: decisionsBlocked, onSelect: () => openDialog('approve') }] : []),
    ...(actions.includes('pay') ? [{ key: 'pay', label: t('expenses.actions.pay', 'Mark paid'), variant: 'primary' as const, onSelect: () => openDialog('pay') }] : []),
    ...(actions.includes('recordReturn') ? [{ key: 'recordReturn', label: t('expenses.actions.recordReturn', 'Record cash returned'), variant: 'outline' as const, onSelect: () => openDialog('recordReturn') }] : []),
    ...(actions.includes('cancel') && !cancelInMenu ? [{ key: 'cancel', label: cancelLabel, variant: 'ghost' as const, onSelect: () => openDialog('cancel') }] : []),
  ];
  const primary = barActions.find((action) => action.variant === 'primary') ?? barActions[0];
  const secondary: RecordMenuItem[] = barActions.filter((action) => action !== primary).map((action) => ({
    key: action.key, label: action.label, disabled: action.disabled, onSelect: action.onSelect,
    danger: action.key === 'reject' || action.key === 'cancel',
  }));
  const primaryButton = primary ? <Button variant="primary" disabled={primary.disabled}
    aria-describedby={primary.key === 'submit' && submitBlockedReason ? `${claim.id}-submit-reason` : undefined}
    onClick={primary.onSelect}>{primary.label}</Button> : undefined;

  return (
    <>
      {renderHeader ? renderHeader(primaryButton, secondary) : barActions.length > 0 && (
        <DecisionBar>
          <span className="flex flex-wrap items-center gap-2" data-testid="expense-decision-bar">
            {barActions.map((action) => (
              <Button key={action.key} variant={action.variant} disabled={action.disabled} onClick={action.onSelect}>
                {action.key === 'approve' && <Icon name="check" />}
                {action.label}
              </Button>
            ))}
          </span>
        </DecisionBar>
      )}

      <ConfirmDialog
        open={dialog === 'approve' && actions.includes('approve')}
        title={t('expenses.confirm.approveTitle', 'Approve {{number}} for {{amount}}?', { number: claim.claim_number ?? claim.title, amount: formattedAmount })}
        description={<div className="space-y-3"><DecisionContextSummary identity={identity} amount={formattedAmount} /><TextArea label={t('expenses.confirm.notesLabel', 'Note to the claimant (optional)')} value={notes} onChange={setNotes} /></div>}
        confirmLabel={t('expenses.actions.approve', 'Approve')}
        loading={transition.isPending}
        error={decisionError}
        onConfirm={() => void move('Approved', t('expenses.toast.approved', 'Approved'), { notes: notes.trim() || null })}
        onCancel={close}
      />

      <ReasonDialog
        open={dialog === 'reject' && actions.includes('reject')}
        kind="reject"
        actionsInlineOnMobile
        {...reasonCopy}
        subject={claim.claim_number ?? claim.title}
        context={decisionContext}
        loading={transition.isPending}
        error={decisionError}
        onConfirm={(reason) => void move('Rejected', returnedToastLabel ?? statusLabel('expense', 'Rejected', t), { notes: reason }).then((saved) => { if (saved) safeTrack(() => trackJobDone('PM-3')); })}
        onCancel={close}
      />

      <ConfirmDialog
        open={dialog === 'pay' && actions.includes('pay')}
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
        open={dialog === 'recordReturn' && actions.includes('recordReturn')}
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
        open={actions.includes('cancel') && (cancelInMenu ? cancelOpen : dialog === 'cancel')}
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
