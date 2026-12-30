import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { accountingSetupCapabilities } from '@/src/lib/adapterSeam/capabilityMap';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { repositories } from '@/src/lib/repositories';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/src/auth/useAuth';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { type SubmitError, FormGrid, FormSection, useEntityForm } from '@/src/components/blocks/form';
import { Combobox } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { Constants } from '@/src/lib/supabase/database.types';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import {
  listBudgetCategoryAccountMap,
  createBudgetCategoryAccountMapRow,
  updateBudgetCategoryAccountMapRow,
  deleteBudgetCategoryAccountMapRow,
  setBudgetPushAccount,
  type CategoryAccountMapRow,
  type BudgetCategory,
  listBudgetPostingAccountCatalogue,
} from '@/src/lib/repositories/budgetProjection';
import { isDirectCostPostingAccount, proposeBudgetAccountMap, type BudgetPostingAccount } from '@/src/lib/budget/categoryAccountMap';

import { DataTable, type Column } from '@/src/components/templates/table';
/**
 * Administration › Budget account map (P3c FR-BUD-110..113; #768 FR-BAM-010..013) — the Admin CRUD surface for
 * `budget_category_account_map`. Every PMO `budget_category` is ALWAYS shown, mapped or not: an unmapped
 * category, or one with accounts but no push account, FAILS CLOSED at the next push, so it must stay visible.
 *
 * #768: a category may list several ERP accounts. Its actuals add up across all of them; its budget is pushed
 * only to the ONE marked "Budget push" (0246: at most one per category, DB-enforced). An account still belongs
 * to one category (`unique (org_id, erp_account)`), pre-checked here and re-asserted by the DB.
 *
 * ⚑ Admin-only (FR-BUD-112): gated on `can('manage', 'integration', ctx)`. RLS
 * (`budget_category_account_map_write`) and the SECURITY INVOKER `set_budget_push_account` enforce the same
 * predicate server-side. This is UX only; RLS is the authority (ADR-0016).
 */

const BUDGET_CATEGORIES = Constants.public.Enums.budget_category;

/** One category vocabulary on every screen: the same names the budget and purchase lists use. */
const accountMapCategoryLabel = (value: string, t: (key: string, fallback: string) => string) =>
  budgetCategoryLabel(value, t);

interface FormValues {
  erpAccount: string;
}

/** What the account form does: add an account to a category, or rename one account row. */
type FormTarget =
  | { mode: 'create'; category: BudgetCategory; isPushTarget: boolean }
  | { mode: 'edit'; row: CategoryAccountMapRow };

type MappingChange = {
  category: BudgetCategory;
  account: string;
  before: string;
  error?: string;
  proposal?: boolean;
  staleProposal?: boolean;
  staleWrite?: boolean;
} & (
  | { kind: 'create'; push: boolean }
  | { kind: 'edit' | 'push' | 'remove'; id: string }
);

function categorySnapshot(rows: CategoryAccountMapRow[], category: BudgetCategory) {
  return JSON.stringify(rows.filter(row => row.category === category)
    .map(row => [row.id, row.erpAccount, row.isPushTarget]).sort(([a], [b]) => String(a).localeCompare(String(b))));
}

const BudgetAccountMap: React.FC = () => {
  const { t } = useTranslation(['common', 'nativeEquipment']);
  const categoryLabel = (value: string) => accountMapCategoryLabel(value, t);
  const may = usePermission();
  const canManage = may('manage', 'integration');
  // Finance and Executive are shown the suggestions block while categories are unmapped, so their chart read
  // starts WITH the map read (as before #2114), not after it. Other roles wait for the map.
  const { realRole } = useEffectiveRole();
  const readsChartWithMap = realRole === 'Finance' || realRole === 'Executive';
  const { toast } = useToast();
  const qc = useQueryClient();
  const sectionRef = useRef<HTMLElement>(null);

  const { data, isPending, isError, isFetching, refetch } = useQuery<CategoryAccountMapRow[]>({
    queryKey: ['budget-category-account-map'],
    queryFn: listBudgetCategoryAccountMap,
  });
  const rows = useMemo(() => data ?? [], [data]);
  const [drafts, setDrafts] = useState(new Map<BudgetCategory, MappingChange>());
  const [openedRows, setOpenedRows] = useState<CategoryAccountMapRow[]>([]);
  const pending = [...drafts.values()];
  const reservedRows = useMemo(() => [...rows, ...[...drafts.values()]
    .filter(change => change.kind === 'create' || change.kind === 'edit')
    .map(change => ({ id: 'draft-' + change.category, category: change.category, erpAccount: change.account, isPushTarget: false }))], [rows, drafts]);
  const categoriesNeedingPosting = useMemo(
    () => BUDGET_CATEGORIES.filter((category) =>
      !drafts.has(category) && !(data ?? []).some((row) => row.category === category && row.isPushTarget),
    ),
    [data, drafts],
  );
  // Same cache entry as the other Accounting panels. Read for anyone who can change the map, and for
  // anyone who is shown the suggestions block (categories still unmapped); nobody else sees any of it.
  const orgId = useAuth().currentUser?.org_id;
  const basisQuery = useQuery({
    queryKey: ['integrations', 'bindings', orgId],
    queryFn: () => repositories.integrations.listBindings(orgId!),
    enabled: Boolean(orgId),
  });
  const nativeCosting = basisQuery.data !== undefined && !basisQuery.data.some((binding) =>
    binding.status === 'active' && accountingSetupCapabilities(binding.external_tier).accounting);
  const catalogueQuery = useQuery({
    queryKey: ['uxs11', 'account-catalogue', orgId],
    queryFn: listBudgetPostingAccountCatalogue,
    enabled: basisQuery.isSuccess && !nativeCosting && (canManage || readsChartWithMap || (data !== undefined && categoriesNeedingPosting.length > 0)),
  });
  const catalogue = catalogueQuery.data;
  const proposals = useMemo(
    () => proposeBudgetAccountMap(catalogue?.accounts ?? [], categoriesNeedingPosting, reservedRows.map((row) => row.erpAccount)),
    [catalogue?.accounts, categoriesNeedingPosting, reservedRows],
  );
  const accountsByCategory = useMemo(() => {
    const byCategory = new Map<string, CategoryAccountMapRow[]>();
    for (const row of rows) byCategory.set(row.category, [...(byCategory.get(row.category) ?? []), row]);
    return byCategory;
  }, [rows]);

  const [formTarget, setFormTarget] = useState<FormTarget | null>(null);
  const [removeTarget, setRemoveTarget] = useState<CategoryAccountMapRow | null>(null);
  const [pushTarget, setPushTarget] = useState<CategoryAccountMapRow | null>(null);
  const [proposalRows, setProposalRows] = useState<CategoryAccountMapRow[]>([]);
  const [reviewed, setReviewed] = useState<typeof proposals | null>(null);
  const [retryChoices, setRetryChoices] = useState<typeof proposals>([]);
  const [confirming, setConfirming] = useState(false);
  const confirmProposals = reviewed !== null && canManage;
  const [proposalError, setProposalError] = useState<string | null>(null);
  // #559 / AC-ERR-001: the form fires and forgets — this component owns the mutation and its rejection.
  const [staleWrite, setStaleWrite] = useState(false);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);

  const invalidate = () => qc.invalidateQueries({ queryKey: ['budget-category-account-map'] });

  // AC-ADMIA-004 (fragment deep-link) — unchanged: the ROUTER hash is the source of truth; scroll/focus the
  // map once it has rendered. Declared before the early returns (Rules of Hooks).
  const { hash } = useLocation();
  const basisPending = Boolean(orgId) && basisQuery.isPending;
  const mapLoaded = !isPending && !isError && !basisPending;
  useEffect(() => {
    if (!mapLoaded || !sectionRef.current) return;
    if (hash !== '#budget-account-map') return;
    sectionRef.current.scrollIntoView({ block: 'start' });
    sectionRef.current.focus({ preventScroll: true });
  }, [mapLoaded, hash]);

  const createMutation = useMutation({
    mutationFn: (v: { category: BudgetCategory; erpAccount: string; isPushTarget: boolean; before: string }) =>
      createBudgetCategoryAccountMapRow(v.category, v.erpAccount, v.isPushTarget, v.before),
    onSuccess: invalidate,
  });
  const updateMutation = useMutation({
    mutationFn: (v: { id: string; erpAccount: string; category: BudgetCategory; before: string }) => updateBudgetCategoryAccountMapRow(v.id, v.erpAccount, v.category, v.before),
    onSuccess: invalidate,
  });
  const deleteMutation = useMutation({
    mutationFn: (v: { id: string; category: BudgetCategory; before: string }) => deleteBudgetCategoryAccountMapRow(v.id, v.category, v.before),
    onSuccess: invalidate,
  });
  const pushMutation = useMutation({
    mutationFn: (v: { id: string; category: BudgetCategory; before: string }) => setBudgetPushAccount(v.id, v.category, v.before),
    onSuccess: invalidate,
  });

  const isConflict = (err: unknown) => typeof err === 'object' && err !== null && 'code' in err && err.code === '40001';
  const refreshConflict = async (err: unknown) => {
    if (!isConflict(err)) return false;
    setStaleWrite(true);
    await refetch();
    return true;
  };
  const saving = useSettingsSaveBusy();
  const undo = (category: BudgetCategory) => setDrafts(previous => {
    const next = new Map(previous);
    next.delete(category);
    return next;
  });
  const stage = (change: MappingChange) => setDrafts(previous => new Map(previous).set(change.category, change));
  const conflict = (change: MappingChange, current: CategoryAccountMapRow[]) =>
    change.before !== categorySnapshot(current, change.category) ||
    ((change.kind === 'edit' || change.kind === 'create') && current.some(row =>
      row.erpAccount === change.account && (change.kind !== 'edit' || row.id !== change.id)));
  const unavailable = (change: MappingChange) => {
    if (change.kind !== 'edit' && change.kind !== 'create') return false;
    const push = change.kind === 'create' ? change.push : rows.some(row => row.id === change.id && row.isPushTarget);
    return !catalogueQuery.isSuccess || !catalogue?.accounts.some(account =>
      account.account === change.account && !account.disabled && !account.isGroup && account.rootType === 'Expense'
      && (!push || isDirectCostPostingAccount(account)));
  };
  const shared = useSettingsSaveEntry({
    dirty: drafts.size > 0,
    count: drafts.size,
    busy: isFetching || basisQuery.isFetching || catalogueQuery.isFetching,
    invalid: !canManage || !basisQuery.isSuccess || nativeCosting || isError || isPending ||
      pending.some(change => change.staleProposal || change.staleWrite || conflict(change, rows) || unavailable(change)),
    reset: () => setDrafts(new Map()),
    save: async () => {
      let failed = false;
      for (const change of pending) {
        try {
          if (change.proposal) {
            const [map, chart, basis] = await Promise.all([refetch(), catalogueQuery.refetch(), basisQuery.refetch()]);
            const connected = basis.isSuccess && basis.data.some(binding =>
              binding.status === 'active' && accountingSetupCapabilities(binding.external_tier).accounting);
            const stillSuggested = map.isSuccess && chart.isSuccess && connected &&
              !conflict(change, map.data) &&
              proposeBudgetAccountMap(chart.data.accounts,
                BUDGET_CATEGORIES.filter(key => !map.data.some(row => row.category === key && row.isPushTarget)),
                map.data.map(row => row.erpAccount))
                .some(item => item.category === change.category && item.account === change.account);
            if (!stillSuggested) {
              failed = true;
              stage({ ...change, staleProposal: true });
              continue;
            }
          }
          const current = qc.getQueryState<CategoryAccountMapRow[]>(['budget-category-account-map']);
          if (current?.status !== 'success' || !current.data || conflict(change, current.data)) {
            throw new Error('Budget account map changed');
          }
          switch (change.kind) {
            case 'create':
              await createMutation.mutateAsync({ category: change.category, erpAccount: change.account, isPushTarget: change.push, before: change.before });
              break;
            case 'edit':
              await updateMutation.mutateAsync({ id: change.id, erpAccount: change.account, category: change.category, before: change.before });
              break;
            case 'remove':
              await deleteMutation.mutateAsync({ id: change.id, category: change.category, before: change.before });
              break;
            case 'push':
              await pushMutation.mutateAsync({ id: change.id, category: change.category, before: change.before });
              break;
          }
          undo(change.category);
        } catch (err) {
          failed = true;
          if (isConflict(err)) {
            await refetch();
            stage({ ...change, staleWrite: true });
          } else {
            const { headline, detail } = classifyMutationError(err);
            stage({ ...change, error: detail || headline });
          }
        }
      }
      if (failed) throw new Error('Budget mapping changes failed');
    },
  });

  // Removing a category's LAST account unmaps it (the shipped unmap copy); removing a read-only sibling only
  // stops its actuals counting.
  const removeIsLast = removeTarget ? (accountsByCategory.get(removeTarget.category)?.length ?? 0) <= 1 : false;

  const onRemoveConfirm = async () => {
    if (!removeTarget || !canManage || saving || staleWrite) return;
    const target = removeTarget;
    if (shared) {
      stage({ kind: 'remove', category: target.category, id: target.id, account: target.erpAccount, before: categorySnapshot(openedRows, target.category) });
      setRemoveTarget(null);
      return;
    }
    const wasLast = removeIsLast;
    try {
      await deleteMutation.mutateAsync({ id: target.id, category: target.category, before: categorySnapshot(openedRows, target.category) });
      toast(
        wasLast ? t('admin.budgetMap.toast.unmapped', 'Category unmapped') : t('admin.budgetMap.toast.removed', 'Account removed'),
        wasLast ? categoryLabel(target.category) : `${categoryLabel(target.category)} · ${target.erpAccount}`,
        'success',
      );
      setRemoveTarget(null);
    } catch (err) {
      if (await refreshConflict(err)) {
        toast(t('administration:listChange.stale', 'This row changed. Undo your edit and check the latest value.'), '', 'warning');
      } else {
        const { headline, detail } = classifyMutationError(err);
        toast(headline, detail, 'warning');
      }
    }
  };

  const onProposalConfirm = async () => {
    if (!canManage || saving || confirming || staleWrite) return;
    if (shared) {
      if (!reviewed) return;
      for (const proposal of reviewed) {
        const category = proposal.category as BudgetCategory;
        stage({ kind: 'create', push: true, category, account: proposal.account, before: categorySnapshot(proposalRows, category), proposal: true });
      }
      setReviewed(null);
      return;
    }
    const choices = reviewed ?? retryChoices;
    if (!choices.length) return;
    setConfirming(true);
    setProposalError(null);
    const refused: typeof proposals = [];
    for (const proposal of choices) {
      const category = proposal.category as BudgetCategory;
      try {
        const [map, chart, basis] = await Promise.all([refetch(), catalogueQuery.refetch(), basisQuery.refetch()]);
        const connected = basis.isSuccess && basis.data.some(binding =>
          binding.status === 'active' && accountingSetupCapabilities(binding.external_tier).accounting);
        const stillSuggested = map.isSuccess && chart.isSuccess && connected &&
          categorySnapshot(map.data, category) === categorySnapshot(proposalRows, category) &&
          proposeBudgetAccountMap(chart.data.accounts,
            BUDGET_CATEGORIES.filter(key => !map.data.some(row => row.category === key && row.isPushTarget)),
            map.data.map(row => row.erpAccount))
            .some(item => item.category === category && item.account === proposal.account);
        if (!stillSuggested) {
          refused.push(proposal);
          continue;
        }
        await createMutation.mutateAsync({ category, erpAccount: proposal.account, isPushTarget: true, before: categorySnapshot(proposalRows, category) });
      } catch (err) {
        await refreshConflict(err);
        refused.push(proposal);
      }
    }
    setConfirming(false);
    setRetryChoices(refused);
    if (refused.length) {
      if (reviewed) setReviewed(refused);
      const failures = refused.map(item => item.category);
      setProposalError(t('uxs10.proposalPartial', { defaultValue: 'Some proposals were not saved ({{categories}}). Existing choices remain unchanged; review those categories and try again.', categories: failures.join(', ') }));
    } else {
      setReviewed(null);
      toast(t('uxs10.proposalSaved', 'Posting map confirmed'), t('uxs10.proposalSavedDetail', { defaultValue_one: '{{count}} category choice was saved.', defaultValue_other: '{{count}} category choices were saved.', count: choices.length }), 'success');
    }
  };

  const onPushConfirm = async () => {
    if (!pushTarget || !canManage || saving || staleWrite) return;
    const target = pushTarget;
    if (shared) {
      stage({ kind: 'push', category: target.category, id: target.id, account: target.erpAccount, before: categorySnapshot(openedRows, target.category) });
      setPushTarget(null);
      return;
    }
    try {
      await pushMutation.mutateAsync({ id: target.id, category: target.category, before: categorySnapshot(openedRows, target.category) });
      toast(
        t('admin.budgetMap.toast.pushSet', 'Push account changed'),
        `${categoryLabel(target.category)} → ${target.erpAccount}`,
        'success',
      );
      setPushTarget(null);
    } catch (err) {
      if (await refreshConflict(err)) {
        toast(t('administration:listChange.stale', 'This row changed. Undo your edit and check the latest value.'), '', 'warning');
      } else {
        const { headline, detail } = classifyMutationError(err);
        toast(headline, detail, 'warning');
      }
    }
  };

  // Keep the keyed form mounted across read failures so retry restores its unsaved selection.
  const editor = formTarget && (
    <MapFormModal
      key="mapping-editor"
      paused={isError || isPending || basisPending}
      stale={staleWrite}
      submitError={saveError}
      canManage={canManage}
      target={formTarget}
      hasAccounts={(accountsByCategory.get(formTarget.mode === 'edit' ? formTarget.row.category : formTarget.category)?.length ?? 0) > 0}
      shared={shared}
      allRows={reservedRows}
      catalogueAccounts={catalogue?.accounts ?? []}
      onClose={() => setFormTarget(null)}
      onSubmit={async (erpAccount) => {
        if (!canManage || saving || staleWrite || isError || isPending || basisPending) return;
        const target = formTarget;
        const category = target.mode === 'edit' ? target.row.category : target.category;
        if (shared) {
          const base = { account: erpAccount, category, before: categorySnapshot(openedRows, category) };
          stage(target.mode === 'edit' ? { ...base, kind: 'edit', id: target.row.id } : { ...base, kind: 'create', push: target.isPushTarget });
          setFormTarget(null);
          return;
        }
        try {
          if (target.mode === 'edit') {
            await updateMutation.mutateAsync({ id: target.row.id, erpAccount, category, before: categorySnapshot(openedRows, category) });
          } else {
            await createMutation.mutateAsync({ category: target.category, erpAccount, isPushTarget: target.isPushTarget, before: categorySnapshot(openedRows, category) });
          }
          toast(t('admin.budgetMap.toast.saved', 'Account map saved'), `${categoryLabel(category)} → ${erpAccount}`, 'success');
          setFormTarget(null);
        } catch (err) {
          await refreshConflict(err);
          const { headline, detail } = classifyMutationError(err);
          setSaveError({ headline, detail });
          toast(headline, detail, 'warning');
        }
      }}
    />
  );

  const pendingList = canManage && pending.length > 0 && <ul className="mt-3 space-y-2">
        {pending.map(change => <li key={change.category} className="flex flex-wrap items-center gap-2 text-control">
          <span>{categoryLabel(change.category)} · {change.kind === 'remove'
            ? t('admin.budgetMap.removeAccount', { defaultValue: 'Remove {{account}}', account: change.account })
            : change.kind === 'push' ? t('admin.budgetMap.usePush', { defaultValue: 'Use {{account}} for budget push', account: change.account })
              : change.account}</span>
          {change.staleWrite ? <span role="alert">{t('administration:listChange.stale', 'This row changed. Undo your edit and check the latest value.')}</span> : change.staleProposal
            ? <span role="alert">{t('administration:accountMappingProposalStale', 'This proposal is no longer current. Undo it and review the latest suggestions.')}</span>
            : conflict(change, rows) || unavailable(change)
            ? <span role="alert">{t('administration:listChange.stale', 'This row changed. Undo your edit and check the latest value.')}</span>
            : change.error && <span role="alert">{change.error}</span>}
          <Button variant="ghost" size="sm" disabled={saving} onClick={() => undo(change.category)}>{t('administration:listChange.undo', 'Undo')}</Button>
        </li>)}
      </ul>;

  // #3409: the map paints once, with the accounting-system answer. Painting rows first and then swapping to
  // native costing repainted the whole page and flashed a map a native org never uses.
  if (isPending || basisPending) {
    return (
      <section><ListState variant="loading" rows={BUDGET_CATEGORIES.length} testId="budget-account-map-loading" framed />{pendingList}{editor}</section>
    );
  }

  if (isError) {
    return (
      <section>
        <ListState
          variant="error"
          title={t('admin.budgetMap.error.title', 'The account map could not be loaded.')}
          sub={t('admin.loadErrorSub', 'The request failed. Check your connection and try again.')}
          retryLabel={t('admin.retry', 'Retry')}
          onRetry={() => refetch()}
        />
        {pendingList}
        {editor}
      </section>
    );
  }

  type CategoryRow = (typeof BUDGET_CATEGORIES)[number];
  const columns: Column<CategoryRow>[] = [
    {
      key: 'category',
      header: t('admin.budgetMap.columns.category', 'Category'),
      kind: 'text',
      size: 180,
      cell: (category) => (
        <div>
          <span className="font-medium">{categoryLabel(category)}</span>
          {category === 'Overheads' && (
            <p className="mt-0.5 text-control text-muted-foreground">
              {t('finance:budgetMap.overheadsHint', 'Direct project cost, not company overhead.')}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'erpAccount',
      header: t('admin.budgetMap.columns.erpAccount', 'ERP account'),
      kind: 'text',
      size: 360,
      cell: (category) => {
        const accounts = accountsByCategory.get(category) ?? [];
        const hasPush = accounts.some((a) => a.isPushTarget);
        if (accounts.length === 0) {
          return <StatusPill variant="warn">{t('admin.budgetMap.unmapped', 'Not mapped')}</StatusPill>;
        }
        return (
          <div className="space-y-2">
            {!hasPush && <StatusPill variant="warn">{t('admin.budgetMap.noPush', 'No push account')}</StatusPill>}
            {accounts.filter((account) => account.isPushTarget).map((account) => (
              <div key={account.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="break-words">{account.erpAccount}</span>
                {/* Only worth saying when the category has more than one account; alone, it is the push account by definition. */}
                {/* violet (the non-interactive category accent), never the action-blue: the Freed-Blue rule
                    (DESIGN.md / statusVariants CW-2) reserves `open` for the one interactive affordance. */}
                {accounts.length > 1 && <StatusPill variant="violet">{t('admin.budgetMap.pushBadge', 'Budget push')}</StatusPill>}
              </div>
            ))}
            {accounts.some((account) => !account.isPushTarget) && (
              <details className="text-control">
                <summary className="w-fit cursor-pointer text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground">
                  {t('uxs10.countOnlyAccounts', { defaultValue: '{{count}} more, actuals only', count: accounts.filter((account) => !account.isPushTarget).length })}
                </summary>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {accounts.filter((account) => !account.isPushTarget).map((account) => <li key={account.id} className="break-words">{account.erpAccount}</li>)}
                </ul>
              </details>
            )}
          </div>
        );
      },
    },
    ...(canManage ? [{
      key: 'actions',
      header: t('admin.budgetMap.columns.actions', 'Actions'),
      kind: 'text' as const,
      align: 'num' as const,
      size: 220,
      cell: (category: CategoryRow) => {
        const accounts = accountsByCategory.get(category) ?? [];
        const hasPush = accounts.some((a) => a.isPushTarget);
        return (
          <details className="text-left">
            <summary
              aria-label={t('uxs10.rowOptions', 'Account options')}
              className="touch-target ml-auto grid size-7 list-none cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <span aria-hidden className="text-base leading-none">⋯</span>
            </summary>
            <div className="mt-2 flex flex-wrap justify-end gap-1">
              <Button
                variant="outline"
                size="sm"
                disabled={saving || drafts.has(category)} onClick={() => { setStaleWrite(false); setOpenedRows(rows); setSaveError(null); setFormTarget({ mode: 'create', category, isPushTarget: !hasPush }); }}
              >
                {accounts.length === 0
                  ? t('admin.budgetMap.map', { defaultValue: 'Map {{category}}', category: categoryLabel(category) })
                  : t('admin.budgetMap.addAccount', { defaultValue: 'Add account to {{category}}', category: categoryLabel(category) })}
              </Button>
              {accounts.map((account) => {
                const removeBlocked = account.isPushTarget && accounts.length > 1;
                return <React.Fragment key={account.id}>
                  <Button variant="ghost" size="sm" disabled={saving || drafts.has(category)} onClick={() => { setStaleWrite(false); setOpenedRows(rows); setSaveError(null); setFormTarget({ mode: 'edit', row: account }); }}>
                    {t('admin.budgetMap.editAccount', { defaultValue: 'Edit {{account}}', account: account.erpAccount })}
                  </Button>
                  {!account.isPushTarget && <Button variant="ghost" size="sm" disabled={saving || drafts.has(category)} onClick={() => { setStaleWrite(false); setOpenedRows(rows); setPushTarget(account); }}>
                    {t('admin.budgetMap.usePush', { defaultValue: 'Use {{account}} for budget push', account: account.erpAccount })}
                  </Button>}
                  {removeBlocked
                    ? <span className="self-center text-control text-muted-foreground">{t('admin.budgetMap.removePushHint', 'Make another account the push account to remove this one.')}</span>
                    : <Button variant="ghost" size="sm" disabled={saving || drafts.has(category)} onClick={() => { setStaleWrite(false); setOpenedRows(rows); setRemoveTarget(account); }}>{t('admin.budgetMap.removeAccount', { defaultValue: 'Remove {{account}}', account: account.erpAccount })}</Button>}
                </React.Fragment>;
              })}
            </div>
          </details>
        );
      },
    }] : []),
  ];

  if (nativeCosting) return (
    <section id="budget-account-map" aria-label={t('admin.budgetMap.title', 'Budget account map')}>
      <h2 className="text-group font-semibold">{t('nativeEquipment:title', 'Native equipment costing')}</h2>
      <p className="mt-2 text-control text-muted-foreground">{t('nativeEquipment:setup', 'Equipment hire uses native rates and the Equipment category. Set real rates and effective dates in equipment costing; record and approve usage. Account mapping is for connected accounting.')}</p>
      {pendingList}
    </section>
  );

  return (
    // ⚑ I-8 — the budget projection's banner LINKS here (`/administration/accounting#budget-account-map`).
    <section
      id="budget-account-map"
      className="scroll-mt-4"
      aria-label={t('admin.budgetMap.sectionLabel', 'Budget category to ERP account map')}
      ref={sectionRef}
      tabIndex={-1}
    >
      <h2 className="text-group font-semibold tracking-[-0.01em]">
        {t('admin.budgetMap.title', 'Budget account map')}
      </h2>
      {!canManage && <AdminOnlyNotice className="mt-2 text-control text-muted-foreground">{t('administration:admin.accountMap.adminOnly', 'Only an Admin can change this.')}</AdminOnlyNotice>}

      {categoriesNeedingPosting.length > 0 && <div className="mt-3 border-b border-border pb-3" role="region" aria-label={t('uxs10.proposalsLabel', 'Suggested posting accounts')}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">{t('uxs10.proposalsTitle', 'Review suggested posting accounts')}</h3>
          </div>
          {proposals.length > 0 && canManage && (
            <Button variant="primary" disabled={saving} onClick={() => { setStaleWrite(false); setProposalRows(rows); setProposalError(null); setRetryChoices([]); setReviewed(proposals); }}>
              {t('uxs10.reviewProposals', { defaultValue_one: 'Review {{count}} proposal', defaultValue_other: 'Review {{count}} proposals', count: proposals.length })}
            </Button>
          )}
        </div>
        {catalogueQuery.isLoading && <p className="mt-2 text-control text-muted-foreground" role="status">{t('uxs10.catalogueLoading', 'Loading the account chart…')}</p>}
        {catalogue?.source === 'erp-fallback' && <p className="mt-2 text-control text-muted-foreground">{t('uxs10.catalogueFallback', 'The saved account chart is empty; choices come from the current ERP chart.')}</p>}
        {catalogue && proposals.length === 0 && <p className="mt-2 text-control text-muted-foreground">{t('uxs10.noProposal', 'No clear direct-cost match. Resolve it with your operator.')}</p>}
        {canManage && proposalError && !confirmProposals && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="text-control text-destructive-text" role="alert">{proposalError}</p>
            {/* C1: the sentence naming the failed categories is not a dead end — it retries the same
                loop in place, instead of leaving the Review control as the only way back. */}
            <Button variant="outline" size="sm" loading={confirming || createMutation.isPending} onClick={() => void onProposalConfirm()}>
              {t('uxs10.proposalRetry', 'Try again')}
            </Button>
          </div>
        )}
      </div>}
      <div className="mt-2">
        <DataTable
          rows={[...BUDGET_CATEGORIES]}
          columns={columns}
          rowKey={(category) => category}
          tableId="budget-account-map"
          accessibleName={t('admin.budgetMap.title', 'Budget account map')}
          embedded
          cardInset="none"
          cardBelow={760}
        />
      </div>

      {pendingList}

      {editor}

      <ConfirmDialog
        open={!!removeTarget}
        tone="destructive"
        title={
          !removeTarget
            ? t('admin.budgetMap.confirm.fallbackTitle', 'Unmap category?')
            : removeIsLast
              ? t('admin.budgetMap.confirm.title', { defaultValue: 'Unmap {{category}}?', category: categoryLabel(removeTarget.category) })
              : t('admin.budgetMap.confirmRemove.title', { defaultValue: 'Remove {{account}}?', account: removeTarget.erpAccount })
        }
        description={
          removeIsLast
            ? t('admin.budgetMap.confirm.description', 'The category will have no ERP account. Pushing a budget with a non-zero amount in this category will fail closed until it is mapped again.')
            : t('admin.budgetMap.confirmRemove.description', 'Actuals posted to this account will stop counting toward this category. The budget push is unchanged.')
        }
        confirmLabel={removeIsLast ? t('admin.budgetMap.confirm.confirm', 'Unmap') : t('admin.budgetMap.confirmRemove.confirm', 'Remove')}
        loading={deleteMutation.isPending}
        confirmDisabled={staleWrite}
        error={staleWrite ? t('administration:listChange.stale', 'This row changed. Undo your edit and check the latest value.') : undefined}
        onConfirm={onRemoveConfirm}
        onCancel={() => setRemoveTarget(null)}
      />

      <ConfirmDialog
        open={confirmProposals}
        title={t('uxs10.confirmTitle', 'Confirm proposed posting accounts?')}
        description={t('uxs10.confirmDescription', { defaultValue: 'This will set the proposed direct-cost account for: {{choices}}. Your existing mappings will not change.', choices: (reviewed ?? proposals).map((item) => `${categoryLabel(item.category)} → ${item.account}`).join('; ') })}
        confirmLabel={t('uxs10.confirmAction', 'Confirm proposals')}
        loading={confirming || createMutation.isPending}
        confirmDisabled={staleWrite}
        error={proposalError}
        onConfirm={() => void onProposalConfirm()}
        onCancel={() => setReviewed(null)}
      />

      <ConfirmDialog
        open={!!pushTarget}
        title={
          pushTarget
            ? t('admin.budgetMap.confirmPush.title', {
              defaultValue: 'Push {{category}} to {{account}}?',
              category: categoryLabel(pushTarget.category),
              account: pushTarget.erpAccount,
            })
            : t('admin.budgetMap.confirmPush.fallbackTitle', 'Change push account?')
        }
        description={t(
          'admin.budgetMap.confirmPush.description',
          "Future budget pushes send this category's whole total to this account. A budget already in the ERP keeps its current account until it is pushed again.",
        )}
        confirmLabel={t('admin.budgetMap.confirmPush.confirm', 'Use for push')}
        loading={pushMutation.isPending}
        confirmDisabled={staleWrite}
        error={staleWrite ? t('administration:listChange.stale', 'This row changed. Undo your edit and check the latest value.') : undefined}
        onConfirm={onPushConfirm}
        onCancel={() => setPushTarget(null)}
      />
    </section>
  );
};

// ── Add / rename account form ───────────────────────────────────────────────

interface MapFormModalProps {
  /** #559: owned by the parent (which owns the mutation), rendered here. */
  submitError: SubmitError | null;
  shared: boolean;
  canManage: boolean;
  paused: boolean;
  stale: boolean;
  target: FormTarget;
  /** Does the category already list at least one account? (title: "Map X" vs "Add account to X") */
  hasAccounts: boolean;
  /** Every account row (for the client-side one-category-per-account pre-check). */
  allRows: CategoryAccountMapRow[];
  catalogueAccounts: BudgetPostingAccount[];
  onClose: () => void;
  onSubmit: (erpAccount: string) => Promise<void>;
}

/** An ERPNext account id carries its name; an Odoo account is its code alone, so the name is added to tell them apart (#1507). */
const accountLabel = (account: BudgetPostingAccount) =>
  account.account === account.accountNumber && account.accountName !== account.account ? `${account.account} - ${account.accountName}` : account.account;

const MapFormModal: React.FC<MapFormModalProps> = ({ shared, canManage, paused, stale, target, hasAccounts, allRows, catalogueAccounts, submitError, onClose, onSubmit }) => {
  const { t } = useTranslation();
  const categoryLabel = (value: string) => accountMapCategoryLabel(value, t);
  const isEdit = target.mode === 'edit';
  const category = target.mode === 'edit' ? target.row.category : target.category;
  const editingId = target.mode === 'edit' ? target.row.id : null;
  const isPushTarget = target.mode === 'edit' ? target.row.isPushTarget : target.isPushTarget;

  const validate = (v: FormValues): Partial<Record<keyof FormValues, string>> => {
    const errors: Partial<Record<keyof FormValues, string>> = {};
    const trimmed = v.erpAccount.trim();
    if (!trimmed) {
      errors.erpAccount = t('admin.budgetMap.form.required', 'An ERP account is required.');
      return errors;
    }
    // ⚑ FR-BAM-001 client-side pre-check: an account already listed (under ANY category, this row excepted) is
    // named here — the DB's unique(org, erp_account) re-asserts it regardless.
    const conflict = allRows.find((r) => r.erpAccount === trimmed && r.id !== editingId);
    if (conflict) {
      errors.erpAccount = t('admin.budgetMap.form.conflict', {
        defaultValue: '{{account}} is already mapped to {{category}}.',
        account: trimmed,
        category: categoryLabel(conflict.category),
      });
    }
    return errors;
  };

  const form = useEntityForm<FormValues>({
    initialValues: { erpAccount: target.mode === 'edit' ? target.row.erpAccount : '' },
    validate,
    idPrefix: 'budget-account-map-form',
    requiredFields: ['erpAccount'],
    module: 'budget-account-map',
  });

  if (paused) return null;
  if (!canManage) return <p role="alert">{t('administration:budgetMapAccessChanged', 'Your draft is kept. You need Admin access to continue.')}</p>;

  const field = form.fieldProps('erpAccount');
  const availableAccounts = catalogueAccounts.filter((account) =>
    !account.disabled && !account.isGroup && account.rootType === 'Expense' &&
    (isPushTarget ? isDirectCostPostingAccount(account) : true) &&
    !allRows.some((row) => row.erpAccount === account.account && row.id !== editingId),
  );
  const selectedAccount = catalogueAccounts.find((account) => account.account === field.value);

  const errorSummary = form.errors.erpAccount
    ? [{ fieldId: field.id, message: form.errors.erpAccount }]
    : undefined;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void form.handleSubmit(async (values) => {
      await onSubmit(values.erpAccount.trim());
    });
  };

  const title = isEdit
    ? t('admin.budgetMap.form.editTitle', { defaultValue: 'Edit {{category}} mapping', category: categoryLabel(category) })
    : hasAccounts
      ? t('admin.budgetMap.addAccount', { defaultValue: 'Add account to {{category}}', category: categoryLabel(category) })
      : t('admin.budgetMap.map', { defaultValue: 'Map {{category}}', category: categoryLabel(category) });

  return (
    <EntityFormModal
      open
      title={title}
      submitLabel={shared ? t('administration:applyExpenseAccount', 'Apply account') : t('admin.budgetMap.form.save', 'Save mapping')}
      onSubmit={handleSubmit}
      submitError={stale ? { headline: t('administration:listChange.stale', 'This row changed. Undo your edit and check the latest value.') } : submitError}
      onClose={onClose}
      loading={form.isSubmitting}
      dirty={form.isDirty}
      submitDisabled={!form.isComplete || stale}
      errorSummary={errorSummary}
    >
      <FormSection legend={t('admin.budgetMap.form.legend', 'Account')}>
        <FormGrid>
          <Combobox searchSurface="erp-account-picker" module="administration"
            id={field.id}
            label={t('admin.budgetMap.columns.erpAccount', 'ERP account')}
            required
            value={field.value || null}
            selectedOption={selectedAccount ? {
              value: selectedAccount.account,
              label: accountLabel(selectedAccount),
              sub: selectedAccount.parentAccount ?? selectedAccount.rootType,
            } : null}
            onChange={(value) => field.onChange(value)}
            loadOptions={async () => availableAccounts.map((account) => ({
              value: account.account,
              label: accountLabel(account),
              sub: account.parentAccount ?? account.rootType,
            }))}
            error={field.error}
            placeholder={t('admin.budgetMap.form.placeholder', 'e.g. 5100 - Direct Costs')}
            searchPlaceholder={t('uxs10.accountSearch', 'Search account name or number')}
            noun={t('uxs10.accountNoun', 'account')}
          />
          {isPushTarget && availableAccounts.length === 0 && <p className="text-control text-muted-foreground">{t('uxs10.noPostingAccounts', 'No unused direct-cost ledger accounts are available.')}</p>}
          {!isPushTarget && <p className="text-control text-muted-foreground">{t('uxs10.countOnlyHelp', 'Counts toward actuals; budgets are never posted here.')}</p>}
        </FormGrid>
      </FormSection>
    </EntityFormModal>
  );
};

export default BudgetAccountMap;
