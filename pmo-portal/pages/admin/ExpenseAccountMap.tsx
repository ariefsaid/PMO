import React, { useMemo, useState } from 'react';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { Link } from 'react-router';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FormGrid, FormSection, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { repositories } from '@/src/lib/repositories';
import type { ExpenseAccountMapRow } from '@/src/lib/repositories/expensePostings';
import { EXPENSE_ACCOUNT_KEYS, type ExpenseAccountKey } from '@/src/lib/adapterSeam/erpnext/expenseAccountRules';
import { useExpensePostingReadiness } from '@/src/hooks/useExpensePostingReadiness';

/**
 * Administration › Accounting › Expense account map (#775 phase B, FR-EXP-116). The 8 keys an expense posting needs
 * (OD-EXP-PB-1: a delivery-project claim posts to Project direct cost, other claims to their expense type).
 * Saving goes through `external-set-company`, which reads the account from ERPNext and refuses one that does not fit
 * (FR-EXP-112 — e.g. the supplier payable account, an untyped advance account); the form states the remedy for the
 * cause its stable code names (the account itself, or the binding) and never the server's own text.
 * Admin-only actions via `can('manage', 'integration')`; the table and the edge action are the authority (ADR-0016).
 *
 * S-12 (UX-080, RF-053): the readiness states are distinct — not connected, connected-but-switched-off,
 * unknown, incomplete and ready each name their own missing step, so a connected org is never sent
 * around a reconnect loop. Readiness comes from the shared `useExpensePostingReadiness` derivation.
 */
const QUERY_KEY = ['expense-account-map'] as const;

const ExpenseAccountMap: React.FC = () => {
  const { t } = useTranslation();
  const canManage = usePermission()('manage', 'integration');
  const readiness = useExpensePostingReadiness();
  const isReady = readiness.state === 'ready';
  const { toast } = useToast();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<ExpenseAccountKey | null>(null);
  const [clearing, setClearing] = useState<ExpenseAccountKey | null>(null);
  // #559 / AC-ERR-001: the form fires and forgets — this component owns the mutation and its rejection.
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const { data, isPending, isError, refetch } = useQuery<ExpenseAccountMapRow[]>({
    queryKey: QUERY_KEY,
    queryFn: () => repositories.expensePostings.listAccountMap(),
  });
  const byKey = useMemo(() => new Map((data ?? []).map((r) => [r.accountKey, r.erpAccount])), [data]);
  // Posting off and nothing mapped: "Not mapped" is said once above the list, not on every row.
  const allIdle = !isReady && byKey.size === 0;
  const unmappedCount = useMemo(
    () => EXPENSE_ACCOUNT_KEYS.filter((key) => !byKey.get(key)).length,
    [byKey],
  );
  const label = (key: ExpenseAccountKey): string => ({
    employee_payable: t('admin.expenseMap.key.employeePayable', 'Employee payable'),
    employee_advance: t('admin.expenseMap.key.employeeAdvance', 'Employee advances'),
    project_direct_cost: t('expenseClaims:accountMap.projectDirectCost', 'Project direct cost'),
    Travel: t('admin.expenseMap.key.travel', 'Travel'),
    Accommodation: t('admin.expenseMap.key.accommodation', 'Accommodation'),
    Meals: t('admin.expenseMap.key.meals', 'Meals'),
    'Local transport': t('admin.expenseMap.key.localTransport', 'Local transport'),
    Other: t('admin.expenseMap.key.other', 'Other'),
  })[key];
  const invalidate = () => qc.invalidateQueries({ queryKey: QUERY_KEY });
  const save = useMutation({
    mutationFn: (v: { accountKey: ExpenseAccountKey; erpAccount: string }) => repositories.integrations.saveExpenseAccount(v),
    onSuccess: invalidate,
  });
  const clear = useMutation({
    mutationFn: (key: ExpenseAccountKey) => repositories.integrations.clearExpenseAccount(key),
    onSuccess: invalidate,
  });

  if (isPending) {
    return (
      <div className="rounded-lg border border-border bg-card">
        <ListState variant="loading" rows={EXPENSE_ACCOUNT_KEYS.length} testId="expense-account-map-loading" />
      </div>
    );
  }
  if (isError) {
    return (
      <ListState
        variant="error"
        title={t('admin.expenseMap.error.title', "Couldn't load the expense account map")}
        sub={t('admin.loadErrorSub', 'The request failed. Check your connection and try again.')}
        retryLabel={t('admin.retry', 'Retry')}
        onRetry={() => refetch()}
      />
    );
  }

  const onSubmit = async (key: ExpenseAccountKey, erpAccount: string) => {
    try {
      await save.mutateAsync({ accountKey: key, erpAccount });
      toast(t('admin.expenseMap.toast.saved', 'Expense account saved'), `${label(key)} → ${erpAccount}`, 'success');
      setEditing(null);
    } catch (err) {
      // FR-EXP-112 refusal, stated once for the cause the code actually names. The endpoint uses
      // TWO distinct codes that differ only in case, and each has its own remedy:
      //   'CONFIG_REJECTED' — its ENTRY refuses binding-level problems (inactive binding, no site
      //                       URL, unreadable Vault secret): the ERPNext connection is the remedy.
      //   'config-rejected' — the account rule refuses THIS account: the account name/type is.
      // Anything else (a Postgres code such as 23505, FORBIDDEN, a network failure) names no cause
      // this screen can know, so its copy must not send the admin to the connection setup — that is
      // a refusal telling them the wrong reason.
      const code = (err as { code?: unknown } | null)?.code;
      setSaveError({
        headline: t('admin.expenseMap.error.saveHeadline', 'Couldn’t save the expense account'),
        detail: code === 'CONFIG_REJECTED'
          ? t('uxs12.expensePosting.saveRefused', 'Expense posting isn\'t ready right now, so the account was not saved. Check the ERPNext connection setup in Integrations.')
          : code === 'config-rejected'
            ? t('admin.expenseMap.error.accountRemedy', 'Check the account name and type in ERPNext, then try again. Your entry is kept.')
            : t('admin.expenseMap.error.noCauseRemedy', 'The account was not saved. Your entry is kept; try again.'),
      });
    }
  };

  const onClearConfirm = async () => {
    if (!clearing) return;
    try {
      await clear.mutateAsync(clearing);
      setClearing(null);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };

  return (
    <section id="expense-account-map" tabIndex={-1} className="scroll-mt-4" aria-label={t('admin.expenseMap.title', 'Expense account map')}>
      <h2 className="text-group font-semibold tracking-[-0.01em]">{t('admin.expenseMap.title', 'Expense account map')}</h2>
      {!canManage && <AdminOnlyNotice className="mt-2 text-control text-muted-foreground">{t('administration:admin.accountMap.adminOnly', 'Only an Admin can change this.')}</AdminOnlyNotice>}
      {/* S-12 (UX-080/RF-053): one gate banner per readiness state, each naming its own missing step.
          The map stays readable in every state; only mapping actions wait for readiness. */}
      {readiness.state === 'notConnected' && (
        <GateNotice inline variant="blocked" className="mt-3">
          <p>{t('admin.expenseMap.notReady', 'Connect ERPNext before mapping expense accounts.')}</p>
          <Link to="/administration/integrations" className={buttonClasses('outline', 'sm', 'mt-2')}>{t('admin.expenseMap.openIntegrations', 'Open integrations')}</Link>
        </GateNotice>
      )}
      {readiness.state === 'inactive' && (
        <GateNotice inline variant="blocked" className="mt-3">
          <p>{t('uxs12.expensePosting.adminInactive', 'Expense posting is off. Switch it on in Integrations, under ERPNext setup.')}</p>
          <Link to="/administration/integrations#erp-setup-domains" className={buttonClasses('outline', 'sm', 'mt-2')}>{t('admin.expenseMap.openIntegrations', 'Open integrations')}</Link>
        </GateNotice>
      )}
      {readiness.state === 'unavailable' && (
        <GateNotice inline variant="blocked" className="mt-3">
          <p>{t('uxs12.expensePosting.adminUnknown', 'Couldn\'t check whether expense posting is ready. Try checking again.')}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={readiness.retry}>{t('uxs12.expensePosting.retryReadiness', 'Check again')}</Button>
        </GateNotice>
      )}
      {isReady && unmappedCount > 0 && (
        <p role="status" className="mt-3 text-control text-muted-foreground">
          {t('uxs12.expensePosting.mapIncomplete', '{{count}} of {{total}} accounts are not mapped; a posting that needs one stops.', { count: unmappedCount, total: EXPENSE_ACCOUNT_KEYS.length })}
        </p>
      )}
      {/* AC-MOBILE-OVERFLOW-001 — each row wraps (`flex-wrap`, `break-words`), so a long account name never pushes
          past 390px. */}
      {allIdle && <p className="mt-3.5 text-control text-muted-foreground">{t('admin.expenseMap.unmappedIdle', 'Not mapped')}</p>}
      <ul className="mt-3.5 flex flex-col">
        {EXPENSE_ACCOUNT_KEYS.map((key) => {
          const account = byKey.get(key);
          return (
            <li
              key={key}
              data-testid="expense-account-row"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 text-control"
            >
              <span className="font-medium">{label(key)}</span>
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                {account
                  ? <span className="break-words">{account}</span>
                  // Until the `expenses` domain can be employed (#901, like ErpSetupChecklist), nothing posts, so an
                  // unmapped key stops nothing: say so plainly instead of warning.
                  : isReady
                    ? <StatusPill variant="warn">{t('admin.expenseMap.unmapped', 'Not mapped')}</StatusPill>
                    : allIdle ? null : <span className="text-muted-foreground">{t('admin.expenseMap.unmappedIdle', 'Not mapped')}</span>}
                {canManage && (
                  <>
                    {(isReady || account) && <Button variant="ghost" size="sm" disabled={!isReady} onClick={() => { setSaveError(null); setEditing(key); }}>
                      {account
                        ? t('admin.expenseMap.change', { defaultValue: 'Change {{key}}', key: label(key) })
                        : t('admin.expenseMap.map', { defaultValue: 'Map {{key}}', key: label(key) })}
                    </Button>}
                    {account && (
                      <Button variant="ghost" size="sm" onClick={() => setClearing(key)}>
                        {t('admin.expenseMap.clear', { defaultValue: 'Clear {{key}}', key: label(key) })}
                      </Button>
                    )}
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>

      {editing && (
        <AccountForm
          title={label(editing)}
          initial={byKey.get(editing) ?? ''}
          submitError={saveError}
          onClose={() => setEditing(null)}
          onSubmit={(erpAccount) => onSubmit(editing, erpAccount)}
        />
      )}

      <ConfirmDialog
        open={!!clearing}
        tone="destructive"
        title={clearing ? t('admin.expenseMap.confirmClear.title', { defaultValue: 'Clear {{key}}?', key: label(clearing) }) : ''}
        description={t('admin.expenseMap.confirmClear.description', 'Postings that need this account will stop until it is mapped again.')}
        confirmLabel={t('admin.expenseMap.confirmClear.confirm', 'Clear')}
        loading={clear.isPending}
        onConfirm={onClearConfirm}
        onCancel={() => setClearing(null)}
      />
    </section>
  );
};

interface AccountFormProps {
  title: string;
  initial: string;
  /** #559: owned by the parent (which owns the mutation), rendered here. */
  submitError: SubmitError | null;
  onClose: () => void;
  onSubmit: (erpAccount: string) => Promise<void>;
}

const AccountForm: React.FC<AccountFormProps> = ({ title, initial, submitError, onClose, onSubmit }) => {
  const { t } = useTranslation();
  const form = useEntityForm<{ erpAccount: string }>({
    initialValues: { erpAccount: initial },
    validate: (v) => (v.erpAccount.trim() ? {} : { erpAccount: t('admin.expenseMap.form.required', 'An ERP account is required.') }),
    idPrefix: 'expense-account-form',
    requiredFields: ['erpAccount'],
    module: 'expense-account-map',
  });
  const field = form.fieldProps('erpAccount');
  return (
    <EntityFormModal
      open
      title={title}
      submitLabel={t('admin.expenseMap.form.save', 'Save account')}
      onSubmit={(e: React.FormEvent) => {
        e.preventDefault();
        void form.handleSubmit(async (v) => onSubmit(v.erpAccount.trim()));
      }}
      submitError={submitError}
      onClose={onClose}
      loading={form.isSubmitting}
      dirty={form.isDirty}
      submitDisabled={!form.isComplete}
      errorSummary={form.errors.erpAccount ? [{ fieldId: field.id, message: form.errors.erpAccount }] : undefined}
    >
      <FormSection legend={t('admin.expenseMap.form.legend', 'Account')}>
        <FormGrid>
          <TextField
            id={field.id}
            label={t('admin.expenseMap.form.account', 'ERP account')}
            required
            spellCheck={false}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={field.error}
            placeholder={t('admin.expenseMap.form.placeholder', 'e.g. Employee Payable - ABC')}
            helper={t('admin.expenseMap.form.subtitle', 'ERPNext checks the account before it is saved')}
            fullWidth
          />
        </FormGrid>
      </FormSection>
    </EntityFormModal>
  );
};

export default ExpenseAccountMap;
