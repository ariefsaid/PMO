import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog, UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { TextArea, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { CanWrite, usePermission, useBuiltInRoleKey } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useDecideFloatChange, useImprestFloatChanges, useImprestRequesterRoute, useProposeFloatAmount } from '@/src/hooks/useImprest';
import { availableFloatChangeActions } from '@/src/lib/imprest/imprestRules';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import type { ImprestFloatChangeListRow } from '@/src/lib/db/imprest';
import { formatCurrency, formatDay, parseMoneyInputAtScale } from '@/src/lib/format';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';

import { DataTable, type Column } from '@/src/components/templates/table';
/** The float's amount and its change proposals (FR-IMP-002): a new float starts at zero until a second person approves the
 *  proposed amount. The proposer and the custodian never decide; the RPC refuses anyone the senior route excludes. */
export const FloatAmountSection: React.FC<{ floatId: string; custodianId: string; currency: string }> = ({ floatId, custodianId, currency }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const userId = useAuth().currentUser?.id ?? null;
  const { realRole } = useEffectiveRole();
  const builtInRoleKey = useBuiltInRoleKey();
  const may = usePermission();
  const changes = useImprestFloatChanges(floatId);
  const decide = useDecideFloatChange();
  const propose = useProposeFloatAmount();
  const [dialog, setDialog] = useState<'approve' | 'reject' | 'propose' | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [amount, setAmount] = useState('');
  const [pendingLeave, setPendingLeave] = useState<{ leave: () => void; stay: () => void } | null>(null);
  const money = (v: number | string) => formatCurrency(Number(v), currency);
  // The approve/reject confirm names the exact amount being decided — minor units (owner ruling D4).
  const moneyCents = (v: number | string) => formatCurrency(Number(v), currency, { precision: 'minor' });
  const rows = changes.data?.rows ?? [];
  const open = rows.find((c) => c.status === 'Proposed');
  const route = useImprestRequesterRoute('limit_change', open?.id, 'approve');
  const routeAllows = may('decide', 'imprestFloat', { currentUserId: userId, record: {
    imprestLimitRoute: !route.isPending && !route.isError ? route.data : null,
  } });
  const actions = open && routeAllows ? availableFloatChangeActions({ userId, realRole, custodianId, change: open, builtInRoleKey }) : [];
  const history = rows.filter((c) => c.status !== 'Proposed');
  const columns: Column<ImprestFloatChangeListRow>[] = [
    { key: 'date', header: t('imprest:amount.history.date', 'Date'), rowHeader: true, cell: (r) => <span className="whitespace-nowrap font-semibold">{formatDay(r.proposed_at)}</span> },
    { key: 'amount', header: t('imprest:amount.history.amount', 'Amount'), align: 'num', cell: (r) => <span className="tabular-nums">{money(r.proposed_amount)}</span> },
    { key: 'status', header: t('imprest:amount.history.status', 'Status'), cell: (r) => <StatusPill record="imprest" state={r.status} /> },
    { key: 'who', header: t('imprest:amount.history.who', 'Proposed by'), cell: (r) => <span>{r.proposer?.full_name ?? '—'}{r.decider ? <span className="text-muted-foreground">{t('imprest:amount.history.decidedBy', ' · decided by {{name}}', { name: r.decider.full_name })}</span> : null}</span> },
    {
      key: 'note',
      header: t('imprest:amount.history.note', 'Note'),
      cell: (r) => r.notes ? (
        <>
          <span className="block max-w-xs truncate text-muted-foreground" title={r.notes}>{r.notes}</span>
          <details className="mt-1 max-w-xs">
            <summary className="cursor-pointer text-control text-primary-text underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              {t('imprest:note.readFull', 'Read full note')}
            </summary>
            <p className="break-words pt-1 text-control text-muted-foreground">{r.notes}</p>
          </details>
        </>
      ) : null,
    },
  ];
  const parsed = parseMoneyInputAtScale(amount, 2);
  const dirty = Boolean(amount || notes);
  const holdLeave = useCallback((leave: () => void, stay: () => void) => setPendingLeave({ leave, stay }), []);
  const guardLeave = useUnsavedChangesGuard({ dirty, guardHistory: true, onBlocked: holdLeave });
  const close = () => { setDialog(null); setDecisionError(null); setNotes(''); setAmount(''); };
  const run = async (work: () => Promise<unknown>, success: string) => {
    setDecisionError(null);
    try { await work(); toast(success, undefined, 'success'); close(); }
    catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setDecisionError(detail ? joinSentences(headline, detail) : headline);
      toast(headline, detail, 'warning');
    }
  };

  return (
    <RecordSection
      title={t('imprest:amount.title', 'Limit')}
      flush
      actions={changes.data && !changes.isError && !open ? (
        <CanWrite entity="imprestFloat" action="edit">
          <Button variant="outline" size="sm" onClick={() => setDialog('propose')}>{t('imprest:amount.propose', 'Propose new limit')}</Button>
        </CanWrite>
      ) : undefined}
    >
      {changes.isPending && <div className="px-[var(--panel-inset)] pb-[var(--panel-inset)]"><ListState variant="loading" rows={2} /></div>}
      {!changes.isPending && (changes.isError || !changes.data) && (
        <div className="px-[var(--panel-inset)] pb-[var(--panel-inset)]"><ListState variant="error" title={t('imprest:amount.error', 'The limit changes could not be loaded.')} onRetry={() => void changes.refetch()} /></div>
      )}
      {!changes.isPending && !changes.isError && changes.data && (open || history.length > 0) && (
        <div className="text-sm">
          {open && (
            <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-[var(--panel-inset)] pb-[var(--panel-inset)]">
              <span>{t('imprest:amount.open', 'Proposed {{amount}} on {{date}}: awaiting a senior approver.', { amount: money(open.proposed_amount), date: formatDay(open.proposed_at) })}</span>
              {actions.includes('rejectFloatChange') && <Button variant="outline" size="sm" onClick={() => { setDecisionError(null); setDialog('reject'); }}>{t('imprest:actions.reject', 'Reject')}</Button>}
              {actions.includes('approveFloatChange') && <Button variant="primary" size="sm" onClick={() => { setDecisionError(null); setDialog('approve'); }}>{t('imprest:actions.approve', 'Approve')}</Button>}
            </div>
          )}
          {history.length > 0 && (
            <DataTable<ImprestFloatChangeListRow> embedded rows={history} columns={columns} rowKey={(r) => r.id} tableId="imprest-float-changes" />
          )}
        </div>
      )}
      <ConfirmDialog
        open={dialog === 'approve' || dialog === 'reject'}
        tone={dialog === 'reject' ? 'destructive' : 'default'}
        title={dialog === 'reject' ? t('imprest:amount.rejectTitle', 'Reject the proposed limit?') : t('imprest:amount.approveTitle', 'Approve the proposed limit?')}
        description={<div className="space-y-3">
          <p>{open ? moneyCents(open.proposed_amount) : ''}</p>
          {dialog === 'reject' && <TextArea label={t('imprest:confirm.notes', 'Note (optional)')} value={notes} onChange={setNotes} />}
        </div>}
        confirmLabel={dialog === 'reject' ? t('imprest:actions.reject', 'Reject') : t('imprest:actions.approve', 'Approve')}
        loading={decide.isPending}
        error={decisionError}
        onConfirm={() => { if (open) void run(() => decide.mutateAsync({ changeId: open.id, approve: dialog === 'approve', ...(notes.trim() ? { notes: notes.trim() } : {}) }), t('imprest:toast.updated', 'Updated')); }}
        onCancel={() => guardLeave(close)}
      />
      <ConfirmDialog
        open={dialog === 'propose'}
        title={t('imprest:amount.proposeTitle', 'Propose a new limit')}
        description={<TextField label={t('imprest:amount.newAmount', 'New limit')} inputMode="decimal" value={amount} onChange={setAmount} />}
        confirmLabel={t('imprest:amount.proposeConfirm', 'Propose limit')}
        confirmDisabled={parsed === null || !(parsed > 0)}
        loading={propose.isPending}
        error={decisionError}
        onConfirm={() => void run(() => propose.mutateAsync({ floatId, amount: parsed as number }), t('imprest:amount.proposed', 'Amount proposed'))}
        onCancel={() => guardLeave(close)}
      />
      <UnsavedChangesDialog
        open={pendingLeave !== null}
        onDiscard={() => { const pending = pendingLeave; setPendingLeave(null); pending?.leave(); }}
        onKeepEditing={() => { const pending = pendingLeave; setPendingLeave(null); pending?.stay(); }}
      />
    </RecordSection>
  );
};
