import { safeTrack, trackJobStarted, trackJobDone } from '@/src/lib/analytics';
import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { FramedList } from '@/src/components/blocks/FramedList';
import React, { useCallback, useMemo, useState } from 'react';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { personOption } from '@/src/lib/personLabel';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Combobox,
  NumberField,
  type ComboboxOption,
} from '@/src/components/blocks/fields';
import { useGoverningCurrency } from '@/src/hooks/useGoverningCurrency';
import { FormGrid, FormSection, useEntityForm } from '@/src/components/blocks/form';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { EntityFormModal, type SubmitError } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { can } from '@/src/auth/policy';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { repositories } from '@/src/lib/repositories';
import { spendApprovalSettingsRepository } from '@/src/lib/repositories/spendApprovalSettings';
import { hasLeft } from '@/src/lib/assignablePeople';
import { useProjectOptions } from '@/src/hooks/useFkOptions';
import { searchSpendApproverPeople } from '@/src/lib/db/spendApproverPeople';
import { usePagedPickerSearch } from '@/src/hooks/usePagedPickerSearch';
import { Constants } from '@/src/lib/supabase/database.types';
import type { SpendApproverRow } from '@/src/lib/db/spendApprovers';
import { formatMoneyInputValue, parseTypedMoneyAtScale } from '@/src/lib/format';

/**
 * Administration › Spend approvers (#803, migration 0242, ADR-0075). Spend charged to a project and
 * within its budget line goes to that project's approver; overhead and over-line spend goes to the
 * overhead set. Any one listed approver decides (DD-APR-1). Admin-only writes, gated on
 * can('manage','orgAccounting') — UX only; the spend_approvers RLS is the authority (ADR-0016).
 */
const approverRoles = Constants.public.Enums.user_role.filter((role) => can('transition', 'procurement', { realRole: role }));

type ApproverChange = {
  key: string;
  error?: string;
  name: string;
  project: string | null;
  minAmount: number | null;
} & ({ action: 'add'; profileId: string; projectId: string | null } | { action: 'remove'; id: string });

function PendingApprover({ change, clear }: { change: ApproverChange; clear: () => void }) {
  const { t } = useTranslation();
  const section = React.useContext(SettingsSaveContext);
  return <li className="flex flex-wrap items-center gap-2 text-control">
    <span>{change.action === 'add' ? t('administration:admin.spendApprovers.pendingAdd', 'Add on save') : t('administration:admin.spendApprovers.pendingRemove', 'Remove on save')}</span>
    <span className="font-medium">{change.name}</span>
    <span>{change.project ?? t('administration:admin.spendApprovers.overhead', 'Overhead')}</span>
    {change.minAmount !== null && <span>{t('administration:admin.spendApprovers.tiers.from', { amount: formatMoneyInputValue(change.minAmount) })}</span>}
    <Button variant="ghost" size="sm" disabled={section?.saving} onClick={clear}>{t('administration:admin.spendApprovers.undo', 'Undo')}</Button>
    {change.error && <span role="alert" className="text-destructive-text">{change.error}</span>}
  </li>;
}

const SpendApprovers: React.FC = () => {
  const { t } = useTranslation();
  const may = usePermission();
  const canManage = may('manage', 'orgAccounting');
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const { toast } = useToast();
  const qc = useQueryClient();
  const [adding, setAdding] = useState<'org' | 'project' | null>(null);
  const [removing, setRemoving] = useState<SpendApproverRow | null>(null);
  const [saveError, setSaveError] = useState<SubmitError | null>(null);

  const listKey = ['spend-approvers', orgId] as const;
  const { data, isPending, isError, refetch } = useQuery<SpendApproverRow[]>({
    queryKey: listKey,
    queryFn: () => repositories.orgSettings.listSpendApprovers(),
    enabled: Boolean(orgId),
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: listKey });
  // #2695: amount tiers on the approver lists. Off unless the organisation turns it on (no row = off).
  const tiersKey = ['spend-approval-tiers', orgId] as const;
  const tiersQuery = useQuery<boolean>({
    queryKey: tiersKey,
    queryFn: () => spendApprovalSettingsRepository.getTiersEnabled(),
    enabled: Boolean(orgId),
  });
  const tiersOn = tiersQuery.isError ? undefined : tiersQuery.data;
  const section = React.useContext(SettingsSaveContext);
  const [pending, setPending] = useState<ApproverChange[]>([]);
  const stage = (change: ApproverChange) => setPending((rows) =>
    rows.some((row) => row.key === change.key) ? rows : [...rows, change]);
  const [tiersDraft, setTiersDraft] = useState<boolean | null>(null);
  const [tiersError, setTiersError] = useState<string>();
  const tiersChanged = tiersDraft !== null && tiersDraft !== tiersOn;
  const tiersMutation = useMutation({
    mutationFn: (enabled: boolean) => spendApprovalSettingsRepository.setTiersEnabled(enabled),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: tiersKey });
      setTiersDraft(null);
    },
    onError: (err) => {
      const { headline, detail } = classifyMutationError(err);
      if (section) setTiersError(detail || headline);
      else toast(headline, detail, 'warning');
    },
  });
  useSettingsSaveEntry(canManage ? {
    dirty: tiersChanged,
    invalid: tiersOn === undefined,
    busy: tiersMutation.isPending,
    reset: () => { setTiersDraft(null); setTiersError(undefined); },
    save: async () => {
      setTiersError(undefined);
      if (tiersDraft !== null) await tiersMutation.mutateAsync(tiersDraft);
    },
  } : null);
  const addMutation = useMutation({
    mutationFn: (v: { profileId: string; projectId: string | null; minAmount: number | null }) =>
      v.minAmount === null
        ? repositories.orgSettings.addSpendApprover(v.profileId, v.projectId)
        : repositories.orgSettings.addSpendApprover(v.profileId, v.projectId, v.minAmount),
    onSuccess: () => {
      safeTrack(() => trackJobDone('ADM-2'));
      return invalidate();
    },
  });
  const removeMutation = useMutation({
    mutationFn: (id: string) => repositories.orgSettings.removeSpendApprover(id),
    onSuccess: invalidate,
  });

  const clearChange = (key: string) => setPending((rows) => rows.filter((row) => row.key !== key));
  useSettingsSaveEntry(canManage && pending.length ? {
    dirty: true,
    invalid: isError || isPending,
    reset: () => setPending([]),
    save: async () => {
      // A replacement must be live before the previous approver is removed, in either staging order.
      for (const action of ['add', 'remove'] as const) {
        for (const row of pending) {
          if (row.action !== action) continue;
          try {
            if (row.action === 'add') {
              await addMutation.mutateAsync({ profileId: row.profileId, projectId: row.projectId, minAmount: row.minAmount });
            } else {
              await removeMutation.mutateAsync(row.id);
            }
            clearChange(row.key);
          } catch (cause) {
            const { headline, detail } = classifyMutationError(cause);
            setPending((rows) => rows.map((item) => item.key === row.key ? { ...item, error: detail || headline } : item));
            throw cause;
          }
        }
      }
    },
  } : null);

  // Who the standard role rules reach: same predicate the add picker applies on the server (ADR-0070).
  const { data: people, isError: peopleError, refetch: peopleRefetch } = useQuery({
    queryKey: ['org-profiles', orgId],
    queryFn: () => repositories.profile.listOrgProfiles(),
    staleTime: 5 * 60_000,
    enabled: Boolean(orgId),
  });
  const eligible = useMemo(
    () =>
      (people ?? []).filter((p) => p.status === 'active' && approverRoles.includes(p.role)),
    [people],
  );

  const orgRows = useMemo(() => (data ?? []).filter((r) => r.projectId === null), [data]);
  const projectRows = useMemo(() => (data ?? []).filter((r) => r.projectId !== null), [data]);
  const projectGroups = useMemo(() => {
    const groups = new Map<string, SpendApproverRow[]>();
    for (const row of projectRows) {
      const id = row.projectId!;
      groups.set(id, [...(groups.get(id) ?? []), row]);
    }
    return [...groups.entries()];
  }, [projectRows]);

  const onRemoveConfirm = async () => {
    if (!removing || !canManage || section?.saving) return;
    if (section) {
      stage({ key: removing.id, action: 'remove', id: removing.id, name: removing.fullName,
        project: removing.projectName, minAmount: removing.minAmount ?? null });
      setRemoving(null);
      return;
    }
    try {
      await removeMutation.mutateAsync(removing.id);
      toast(t('administration:admin.spendApprovers.toast.removed', 'Approver removed'), removing.fullName, 'success');
      setRemoving(null);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };

  const names = eligible.map((p) => p.full_name).join(', ');
  const eligibleIds = new Set(eligible.map((p) => p.id));
  // Eligibility-derived notes wait for the people list; when it fails they stay silent
  // rather than claim something the screen cannot verify.
  const peopleReady = Boolean(people) && !peopleError;
  // Which people hold those roles — only claimed once the list has loaded.
  const holders = peopleError
    ? t('uxs32.holdersUnavailable', "Couldn't check who holds these roles right now.")
    : people
      ? names || t('uxs32.holdersNone', 'Nobody active holds these roles right now.')
      : '';

  const flatRouteNote = (scope: 'org' | 'project') => holders ? (
    <p data-testid={`spend-route-${scope}`} className="mt-2 max-w-[68ch] text-control text-muted-foreground">
      <span className="font-medium text-foreground">{t('administration:admin.spendApprovers.whoNow', 'Who can approve now')}</span>
      {': '}{holders}
    </p>
  ) : null;
  const adminRouteNote = (scope: 'org' | 'project') => (
    <p data-testid={`spend-route-${scope}`} role="status" className="mt-2 max-w-[68ch] text-control text-warning-foreground">
      {t('uxs32.noEligible', 'Nobody listed can approve right now. Only an Admin can decide.')}
    </p>
  );

  /**
   * The resolved route under each list (UX-081), mirroring spend_approval_route (migration 0243):
   * an empty list falls to the flat OD-PROC-1 role rules (FR-APR-013/015); a project list nobody
   * on it can act on escalates to the senior set (FR-APR-014); a senior set nobody can act on
   * leaves the decision to an Admin (DD-APR-4). SoD-a stays: nobody decides their own request.
   * The budget sole-operator exception is not generalized here.
   */
  const renderRoute = (rows: SpendApproverRow[], scope: 'org' | 'project') => {
    if (rows.length === 0) {
      if (scope === 'org') return flatRouteNote(scope);
      // Both lists empty: the standard rules were already said once, under the overhead list.
      if (orgRows.length === 0) return null;
      if (peopleReady && !orgRows.some((r) => eligibleIds.has(r.profileId))) return adminRouteNote(scope);
      return flatRouteNote('project');
    }
    if (peopleError) {
      return (
        <p data-testid={`spend-route-${scope}`} role="status" className="mt-2 max-w-[68ch] text-control text-muted-foreground">
          {t('uxs32.routeUnavailable', "Couldn't verify who can approve right now.")}
        </p>
      );
    }
    if (!peopleReady || rows.some((r) => eligibleIds.has(r.profileId))) return null;
    const senior: 'org' | 'admin' | 'flat' = orgRows.some((r) => eligibleIds.has(r.profileId))
      ? 'org'
      : orgRows.length > 0
        ? 'admin'
        : 'flat';
    if (senior === 'org') {
      return (
        <p data-testid={`spend-route-${scope}`} role="status" className="mt-2 max-w-[68ch] text-control text-warning-foreground">
          {t('uxs32.escalate', 'Nobody listed can approve right now. The overhead approvers decide.')}
        </p>
      );
    }
    return senior === 'admin' ? adminRouteNote(scope) : flatRouteNote(scope);
  };

  const renderRows = (rows: SpendApproverRow[], scope: 'org' | 'project') =>
    rows.length === 0 ? (
      <>
        <p className="text-control text-muted-foreground">
          {t('administration:admin.spendApprovers.empty', 'Nobody listed.')}
        </p>
        {renderRoute(rows, scope)}
      </>
    ) : (
      <>
        <FramedList radius="panel">
          {rows.map((r) => (
            <li key={r.id} data-testid={`spend-approver-row-${r.id}`} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-control">
              <span className="min-w-0">
                <span className="font-medium">{r.fullName}</span>
                {/* #3404: an approver HR has marked as left stays listed — never silently dropped — and is marked inactive. */}
                {hasLeft(r) && <span className="ml-2 text-muted-foreground">{t('administration:admin.spendApprovers.inactive', 'Inactive')}</span>}
                {scope === 'org' && r.projectName && <span className="ml-2 text-muted-foreground">{r.projectName}</span>}
                {tiersOn === true && (
                  <span data-testid="spend-approver-tier" className="ml-2 text-muted-foreground">
                    {r.minAmount !== undefined && r.minAmount > 0
                      ? t('administration:admin.spendApprovers.tiers.from', {
                          defaultValue: 'From {{amount}}',
                          amount: formatMoneyInputValue(r.minAmount),
                        })
                      : t('administration:admin.spendApprovers.tiers.base', 'Base tier')}
                  </span>
                )}
              </span>
              {canManage && (
                <Button variant="ghost" size="sm" disabled={section?.saving || pending.some((row) => row.key === r.id)} onClick={() => setRemoving(r)}>
                  {t('administration:admin.spendApprovers.remove', { defaultValue: 'Remove {{name}}', name: r.fullName })}
                </Button>
              )}
            </li>
          ))}
        </FramedList>
        {renderRoute(rows, scope)}
      </>
    );

  const openAdd = (mode: 'org' | 'project') => {
    setSaveError(null);
    safeTrack(() => trackJobStarted('ADM-2'));
    setAdding(mode);
  };

  return (
    <section id="spend-approvers" tabIndex={-1} className="scroll-mt-4" aria-label={t('administration:admin.spendApprovers.title', 'Spend approvers')}>
      <h2 className="text-group font-semibold tracking-[-0.01em]">
        {t('administration:admin.spendApprovers.title', 'Spend approvers')}
      </h2>
      {isError ? (
        <ListState
          variant="error"
          title={t('administration:admin.spendApprovers.loadError.title', 'Spend approvers could not be loaded.')}
          sub={t('admin.loadErrorSub', 'The request failed. Check your connection and try again.')}
          retryLabel={t('admin.retry', 'Retry')}
          onRetry={() => void refetch()}
        />
      ) : isPending ? (
        <ListState variant="loading" rows={2} testId="spend-approvers-loading" />
      ) : (
        <div className="mt-3 space-y-4">
          {/* C1: the people read is a SECOND read — when it fails the approver lists below stay
              readable, so the failure is said once here, beside them, with a retry of its own
              instead of sending the reader to reload the page. */}
          {peopleError && (
            <ListState
              variant="error"
              title={t('uxs32.peopleLoadError', "Couldn't read the people this screen checks")}
              sub={t('uxs32.peopleLoadErrorSub', 'Who can approve now could not be verified. The approver lists below are unaffected.')}
              retryLabel={t('admin.retry', 'Retry')}
              onRetry={() => void peopleRefetch()}
            />
          )}
          {tiersQuery.isError ? <ListState variant="error" title={t('administration:orgSwitch.loadError', 'This setting could not be loaded.')} onRetry={() => void tiersQuery.refetch()} /> : tiersQuery.isPending ? <ListState variant="loading" rows={1} /> : null}
          {(canManage || tiersOn === true) && (
            <div data-testid="spend-tiers-setting">
              {canManage && tiersChanged && <p className="text-control text-muted-foreground">{t('administration:pageSave.changed', 'Changed')}</p>}
              {canManage && tiersError && <p role="alert" className="text-control text-destructive-text">{tiersError}</p>}
              {canManage ? (
                <Checkbox
                  checked={tiersDraft ?? (tiersOn === true)}
                  onChange={(next) => {
                    setTiersError(undefined);
                    if (section) setTiersDraft(next);
                    else tiersMutation.mutate(next);
                  }}
                  disabled={tiersOn === undefined || tiersMutation.isPending || section?.saving}
                  label={t('administration:admin.spendApprovers.tiers.switch', 'Choose the approver by amount')}
                >
                  {t('administration:admin.spendApprovers.tiers.switch', 'Choose the approver by amount')}
                </Checkbox>
              ) : (
                <p className="text-control text-muted-foreground">
                  {t('administration:admin.spendApprovers.tiers.on', 'The approver is chosen by amount.')}
                </p>
              )}
              <p className="mt-1 max-w-[68ch] text-control text-muted-foreground">
                {t(
                  'administration:admin.spendApprovers.tiers.help',
                  'Each approver decides from the amount you set. A request goes to the highest tier at or below its amount; anyone with no amount sits in the base tier. Add a person to each tier they cover. Amounts are in your organisation currency.',
                )}
              </p>
            </div>
          )}
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-control font-semibold">
                {t('administration:admin.spendApprovers.orgSet.title', 'Overhead and over-budget approvers')}
              </h3>
              {canManage && (
                <Button variant="outline" size="sm" disabled={section?.saving} onClick={() => openAdd('org')}>
                  {t('administration:admin.spendApprovers.addOrg', 'Add overhead approver')}
                </Button>
              )}
            </div>
            {renderRows(orgRows, 'org')}
          </div>
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-control font-semibold">
                {t('administration:admin.spendApprovers.projectSet.title', 'Project approvers')}
              </h3>
              {canManage && (
                <Button variant="outline" size="sm" disabled={section?.saving} onClick={() => openAdd('project')}>
                  {t('administration:admin.spendApprovers.addProject', 'Add project approver')}
                </Button>
              )}
            </div>
            {projectGroups.length === 0 ? renderRows([], 'project') : (
              <div className="space-y-4">
                {projectGroups.map(([id, rows]) => {
                  const name = rows[0].projectName ?? id;
                  return <div key={id} role="group" aria-label={name}>
                    <h4 className="mb-2 text-control font-medium">{name}</h4>
                    {renderRows(rows, 'project')}
                  </div>;
                })}
              </div>
            )}
          </div>
          {!canManage && (
            <AdminOnlyNotice className="text-control text-muted-foreground">
              {t('administration:admin.spendApprovers.adminOnly', 'Only an Admin can change this.')}
            </AdminOnlyNotice>
          )}
        </div>
      )}

      {canManage && section && pending.length > 0 && <ul className="space-y-2">
        {pending.map((change) => <PendingApprover key={change.key} change={change} clear={() => clearChange(change.key)} />)}
      </ul>}
      {adding && canManage && (
        <AddApproverModal
          mode={adding}
          submitError={saveError}
          onClose={() => setAdding(null)}
          onSubmit={async (profileId, projectId, minAmount, name, project) => {
            if (section) {
              const key = JSON.stringify([profileId, projectId]);
              if (data?.some((row) => row.profileId === profileId && row.projectId === projectId)
                || pending.some((row) => row.key === key)) {
                setSaveError({ headline: t('administration:admin.spendApprovers.duplicate', 'This person is already listed for this scope.') });
                return;
              }
              stage({ action: 'add', key,
                profileId, projectId, minAmount, name, project });
              setAdding(null);
              return;
            }
            try {
              await addMutation.mutateAsync({ profileId, projectId, minAmount });
              toast(t('administration:admin.spendApprovers.toast.added', 'Approver added'), '', 'success');
              setAdding(null);
            } catch (err) {
              const { headline, detail } = classifyMutationError(err);
              setSaveError({ headline, detail });
              toast(headline, detail, 'warning');
            }
          }}
        />
      )}

      <ConfirmDialog
        open={!!removing}
        tone="destructive"
        title={
          removing
            ? t('administration:admin.spendApprovers.confirm.title', { defaultValue: 'Remove {{name}}?', name: removing.fullName })
            : ''
        }
        description={t(
          'admin.spendApprovers.confirm.description',
          'They will no longer approve procurement cases. Cases already decided are unchanged.',
        )}
        confirmLabel={t('administration:admin.spendApprovers.confirm.confirm', 'Remove')}
        loading={removeMutation.isPending}
        onConfirm={onRemoveConfirm}
        onCancel={() => setRemoving(null)}
      />
    </section>
  );
};

interface AddValues {
  profileId: string;
  projectId: string | null;
  minAmount: string;
}

interface AddApproverModalProps {
  mode: 'org' | 'project';
  /** #559: owned by the parent (which owns the mutation), rendered here. */
  submitError: SubmitError | null;
  onClose: () => void;
  onSubmit: (profileId: string, projectId: string | null, minAmount: number | null, name: string, project: string | null) => Promise<void>;
}

const AddApproverModal: React.FC<AddApproverModalProps> = ({ mode, submitError, onClose, onSubmit }) => {
  const { t } = useTranslation();
  const orgId = useAuth().currentUser?.org_id;
  const [person, setPerson] = useState<ComboboxOption | null>(null);
  const { rows, ...peopleSearch } = usePagedPickerSearch(
    ['spend-approver-people', orgId], Boolean(orgId),
    (query, offset) => searchSpendApproverPeople({ query, offset, roles: approverRoles }),
  );
  const personOptions = rows.map(personOption);
  const projectQuery = useProjectOptions();
  const projectOptions = projectQuery.data;
  // Tier amounts are in the organisation currency (said in the tier setting help); never a guessed fallback.
  const governing = useGoverningCurrency({});
  const currency = governing.status === 'ready' ? governing.currency : undefined;
  const loadProjects = useCallback(
    async (): Promise<ComboboxOption[]> => projectOptions ?? [],
    [projectOptions],
  );

  const form = useEntityForm<AddValues>({
    initialValues: { profileId: '', projectId: null, minAmount: '' },
    validate: (v) => {
      const errors: Partial<Record<keyof AddValues, string>> = {};
      if (!v.profileId) errors.profileId = t('administration:admin.spendApprovers.form.personRequired', 'Choose a person.');
      if (mode === 'project' && !v.projectId) {
        errors.projectId = t('administration:admin.spendApprovers.form.projectRequired', 'Choose a project.');
      }
      const raw = v.minAmount.trim();
      // min_amount is an unscaled numeric; money is entered to 2 decimals, read in the viewer's number convention. Empty = no minimum, 0 is allowed.
      if (raw !== '' && !(parseTypedMoneyAtScale(raw, 2) !== null && (parseTypedMoneyAtScale(raw, 2) ?? -1) >= 0)) {
        errors.minAmount = t('administration:admin.spendApprovers.tiers.amountInvalid', 'Enter an amount of zero or more.');
      }
      return errors;
    },
    idPrefix: 'spend-approver-form',
    requiredFields: mode === 'project' ? ['profileId', 'projectId'] : ['profileId'],
    module: 'spend-approvers',
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void form.handleSubmit(async (v) => {
      const raw = v.minAmount.trim();
      const projectId = mode === 'project' ? v.projectId : null;
      const project = projectId ? projectOptions?.find((option) => option.value === projectId)?.label ?? projectId : null;
      await onSubmit(v.profileId, projectId, raw === '' ? null : (parseTypedMoneyAtScale(raw, 2) ?? 0), person?.label ?? v.profileId, project);
    });
  };

  return (
    <EntityFormModal
      open
      title={
        mode === 'project'
          ? t('administration:admin.spendApprovers.form.projectTitle', 'Add a project approver')
          : t('administration:admin.spendApprovers.form.orgTitle', 'Add an overhead approver')
      }
      submitLabel={t('administration:admin.spendApprovers.form.save', 'Add')}
      onSubmit={handleSubmit}
      submitError={submitError}
      onClose={onClose}
      loading={form.isSubmitting}
      dirty={form.isDirty}
      submitDisabled={!form.isComplete}
    >
      <FormSection legend={t('administration:admin.spendApprovers.form.legend', 'Approver')}>
        <FormGrid>
          {mode === 'project' && projectQuery.isError && (
            // C1: a failed project read must not read as "no projects exist". Its own retry, in the
            // dialog that needs the list; the picker itself stays available for a second attempt.
            <ListState
              variant="error"
              title={t('administration:admin.spendApprovers.form.projectLoadError', 'The projects could not be loaded.')}
              retryLabel={t('admin.retry', 'Retry')}
              onRetry={() => void projectQuery.refetch()}
            />
          )}
          {mode === 'project' && (
            <Combobox searchSurface="project-picker" module="administration"
              label={t('administration:admin.spendApprovers.form.project', 'Project')}
              noun="project"
              placeholder={t('administration:admin.spendApprovers.form.projectPlaceholder', 'Select a project…')}
              value={form.values.projectId}
              onChange={(v) => form.setValue('projectId', v)}
              loadOptions={loadProjects}
              statusOverride={projectQuery.isPending ? 'loading' : projectQuery.isError ? 'error' : undefined}
              onRetry={() => void projectQuery.refetch()}
            />
          )}
          <Combobox searchSurface="person-picker" module="administration"
            id="spend-approver-person"
            label={t('administration:admin.spendApprovers.form.person', 'Person')}
            noun={t('administration:admin.spendApprovers.form.personNoun', 'person')}
            nounPlural={t('administration:admin.spendApprovers.form.personNounPlural', 'people')}
            value={form.values.profileId}
            selectedOption={person}
            onChange={(id, option) => {
              setPerson(option);
              form.setValue('profileId', id);
            }}
            placeholder={t('administration:admin.spendApprovers.form.personPlaceholder', 'Select a person…')}
            serverSearch={{ ...peopleSearch, options: personOptions, moreLabel: t('administration:admin.spendApprovers.form.morePeople', 'Show more people') }}
          />
          <NumberField
            id="spend-approver-min-amount"
            label={t('administration:admin.spendApprovers.tiers.fromAmount', 'From amount (optional)')}
            helper={t('administration:admin.spendApprovers.tiers.fromAmountHelp', 'Leave empty for the base tier. Used only while choosing the approver by amount is on.')}
            inputMode="decimal"
            prefix={currency}
            value={form.values.minAmount}
            onChange={(v) => form.setValue('minAmount', v)}
            error={form.errors.minAmount}
          />
        </FormGrid>
      </FormSection>
    </EntityFormModal>
  );
};

export default SpendApprovers;
