import { Table } from '@/src/components/shadcn/table';
import { AdministrationActions } from '@/src/components/admin/AdministrationActions';
import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Combobox, SelectField, TextField } from '@/src/components/blocks/fields';
import { Switch } from '@/src/components/blocks/Switch';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Card } from '@/src/components/blocks/Card';
import { SectionHeader } from '@/src/components/blocks/SectionHeader';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useOrgFeatures, invalidateFeatureState } from '@/src/hooks/useOrgFeatures';
import { useOperatorOrgs, useOperatorOrgOverrides, useOperatorResolvedFeatures, useOrgPlan, usePlanCatalogue } from '@/src/hooks/usePlans';
import {
  CORE_FEATURES,
  FEATURE_GROUPS,
  featureLabel,
  type FeatureSource,
  type OrgFeatureKey,
} from '@/src/lib/features';
import type { FeatureResolution } from '@/src/lib/features';
import type { PlanRow } from '@/src/lib/db/orgFeatures';

/**
 * Administration › Features — the Operator console (FR-PLN-013, AC-PLN-012).
 *
 * What it answers, per organisation, from ONE catalogue read + ONE resolved read:
 *   - which plan the org is on, and change it;
 *   - every switch's EFFECTIVE state and WHERE it comes from (global / override / plan / core), so
 *     "turning it on did nothing" is self-explaining instead of a support ticket;
 *   - the per-org override (set / clear) and the all-orgs switch, which outranks every org;
 *   - each plan's default set and limits, the values every un-overridden org inherits.
 *
 * Authority: `isOperator` is the settled `useOperatorMembership()` projection (real JWT, never the
 * preview role) and every write goes through a guarded Operator RPC that re-asserts it server-side.
 * The console is a clarity projection only (ADR-0016).
 *
 * Read integrity: while a read is pending or failed the controls are NOT rendered — a console that
 * offers a toggle over an unknown state is how an Operator flips the wrong thing. Every mutation
 * invalidates the feature/plan prefixes, so the rail and the Admin page follow immediately.
 */

const SOURCE_TONE: Record<FeatureSource, 'won' | 'neutral' | 'progress'> = {
  core: 'won',
  override: 'progress',
  plan: 'neutral',
  global: 'neutral',
  unknown: 'neutral',
};

const sourceLabel = (
  t: (key: string, fallback: string) => string,
  source: FeatureSource): string => {
  switch (source) {
    case 'global':
      return t('console.sourceGlobal', 'All organisations');
    case 'override':
      return t('console.sourceOverride', 'Override');
    case 'plan':
      return t('console.sourcePlan', 'Plan');
    case 'core':
      return t('console.sourceCore', 'Always on');
    default:
      return t('console.sourceUnknown', 'Unknown');
  }
};

/**
 * Group labels as literal `t()` calls. A computed `t(`console.group.${id}`)` would be invisible to
 * the i18n gate's reference collector, and every key it names would read as orphaned.
 */
const groupLabel = (t: (key: string, fallback: string) => string, id: string): string => {
  switch (id) {
    case 'crm':
      return t('console.group.crm', 'CRM');
    case 'delivery':
      return t('console.group.delivery', 'Delivery');
    case 'finance':
      return t('console.group.finance', 'Finance');
    default:
      return t('console.group.platform', 'Platform');
  }
};

const OnOff: React.FC<{ on: boolean }> = ({ on }) => {
  const { t } = useTranslation('plans');
  return <>{on ? t('console.on', 'On') : t('console.off', 'Off')}</>;
};

/** Format a limit: null = unlimited / per contract (spec limits table). */
const limitText = (value: number | null): string => (value === null ? '' : String(value));

interface ConsoleProps {
  /** The Operator's own org — the picker's initial selection. */
  defaultOrgId: string;
}

const OperatorConsole: React.FC<ConsoleProps> = ({ defaultOrgId }) => {
  const { t } = useTranslation('plans');
  const { toast } = useToast();
  const qc = useQueryClient();

  const orgs = useOperatorOrgs();
  const [selectedOrgId, setSelectedOrgId] = useState(defaultOrgId);
  const selectedOrg = orgs.data?.find((org) => org.id === selectedOrgId);

  const catalogue = usePlanCatalogue();
  const resolved = useOperatorResolvedFeatures(selectedOrgId);
  const orgPlan = useOrgPlan(selectedOrgId);
  const orgOverrides = useOperatorOrgOverrides(selectedOrgId);

  const [planEditorId, setPlanEditorId] = useState<string | null>(null);
  /** Global switch awaiting confirmation (turning an all-orgs switch OFF). */
  const [view, setView] = useState<'organisation' | 'plans'>('organisation');
  const [queued, setQueued] = useState<Record<string, () => Promise<unknown>>>({});
  const [values, setValues] = useState<Record<string, boolean | string>>({});
  const stage = (id: string, value: boolean | string, apply: () => Promise<unknown>) => { setValues((v) => ({ ...v, [id]: value })); setQueued((q) => ({ ...q, [id]: apply })); };
  const shown = (id: string, fallback: boolean): boolean => typeof values[id] === 'boolean' ? values[id] as boolean : fallback;
  const [pendingGlobalOff, setPendingGlobalOff] = useState<OrgFeatureKey | null>(null);
  /** Plan awaiting confirmation: a plan can switch modules off for everyone in the organisation. */
  const [pendingPlanId, setPendingPlanId] = useState<string | null>(null);
  const stagePlan = (planId: string) => stage(`org-plan:${selectedOrgId}`, planId, () => planMutation.mutateAsync({ orgId: selectedOrgId, planId }));

  const plans = useMemo(() => catalogue.data?.plans ?? [], [catalogue.data?.plans]);
  const planEditor: PlanRow | undefined =
    plans.find((plan) => plan.planId === planEditorId) ?? plans.find((plan) => plan.planId === orgPlan.data) ?? plans[0];

  /**
   * The limit draft belongs to the plan it was typed against. A draft made while inspecting one
   * organisation must never be saved onto another plan after the organisation (and with it the
   * editor's fallback plan) changes — the inputs fall back to the new plan's own values instead.
   */
  const [limitDraft, setLimitDraft] = useState<{
    planId: string;
    seats: string;
    projects: string;
    aiMessages: string;
  } | null>(null);
  const activeDraft = limitDraft && limitDraft.planId === planEditor?.planId ? limitDraft : null;

  // The limit inputs mirror the selected plan until the Operator edits them. Derived, not synced in
  // an effect: a plan switch re-seeds the fields, and a saved value arrives through the catalogue.
  const limits = activeDraft ?? {
    seats: limitText(planEditor?.seatLimit ?? null),
    projects: limitText(planEditor?.projectLimit ?? null),
    aiMessages: limitText(planEditor?.aiMonthlyMessages ?? null),
  };

  const updateDraft = (patch: Partial<{ seats: string; projects: string; aiMessages: string }>) => {
    if (!planEditor) return;
    setLimitDraft({ planId: planEditor.planId, ...limits, ...patch });
  };

  const refresh = () => invalidateFeatureState(qc);
  const onError = (err: unknown, coreMessageKey = 'console.coreRefused') => {
    const { headline, detail } = classifyMutationError(err, {
      P0001: t(coreMessageKey, "Core modules and the Admin-owned switch can't be changed here."),
      '23503': t('console.unknownRef', 'That organisation or plan no longer exists.'),
    });
    toast(headline, detail, 'warning');
  };

  const planMutation = useMutation({
    mutationFn: (args: { orgId: string; planId: string }) => repositories.orgFeature.setOrgPlan(args),
    onSuccess: async () => {
      await refresh();
      toast(t('console.planSaved', 'Plan assigned'), t('console.planSavedBody', 'The organisation now resolves that plan’s switches.'), 'success');
    },
    onError: (err) => onError(err),
  });

  const overrideMutation = useMutation({
    mutationFn: (args: { orgId: string; key: OrgFeatureKey; enabled: boolean }) =>
      repositories.orgFeature.toggle(args),
    onSuccess: () => refresh(),
    onError: (err) => onError(err),
  });

  const clearMutation = useMutation({
    mutationFn: (args: { orgId: string; key: OrgFeatureKey }) => repositories.orgFeature.clearOverride(args),
    onSuccess: async () => {
      await refresh();
      toast(t('console.cleared', 'Override cleared'), t('console.clearedBody', 'The switch follows the plan again.'), 'success');
    },
    onError: (err) => onError(err),
  });

  const globalMutation = useMutation({
    mutationFn: (args: { key: OrgFeatureKey; enabled: boolean }) => repositories.orgFeature.setGlobal(args),
    onSuccess: async (_data, args) => {
      setPendingGlobalOff(null);
      await refresh();
      toast(
        t('console.globalSaved', 'All-organisations switch updated'),
        args.enabled
          ? t('console.globalOnBody', 'Every organisation can use this switch again.')
          : t('console.globalOffBody', 'Every organisation loses it, whatever its plan or override.'),
        'success',
      );
    },
    onError: (err) => {
      setPendingGlobalOff(null);
      onError(err);
    },
  });

  const planFeatureMutation = useMutation({
    mutationFn: (args: { planId: string; key: OrgFeatureKey; enabled: boolean }) =>
      repositories.orgFeature.setPlanFeature(args),
    onSuccess: () => refresh(),
    onError: (err) => onError(err),
  });

  const planLimitsMutation = useMutation({
    mutationFn: (args: {
      planId: string;
      seatLimit: number | null;
      projectLimit: number | null;
      aiMonthlyMessages: number | null;
    }) => repositories.orgFeature.setPlanLimits(args),
    onSuccess: async () => {
      setLimitDraft(null);
      await refresh();
      toast(t('console.limitsSaved', 'Limits saved'), t('console.limitsSavedBody', 'New organisations on this plan inherit them.'), 'success');
    },
    onError: (err) => onError(err, 'console.limitRefused'),
  });

  const anyPending =
    planMutation.isPending ||
    overrideMutation.isPending ||
    clearMutation.isPending ||
    globalMutation.isPending ||
    planFeatureMutation.isPending ||
    planLimitsMutation.isPending;

  // The page save runs its writes one by one; holding the notice for the whole save announces it once (#2087).
  const pageSaving = useSettingsSaveBusy();
  const pageSave = useSettingsSaveEntry({
    dirty: Object.keys(queued).length > 0 || limitDraft !== null, busy: anyPending,
    reset: () => { setQueued({}); setValues({}); setLimitDraft(null); },
    save: async () => {
      for (const [id, apply] of Object.entries(queued)) {
        await apply();
        setQueued((q) => { const next = { ...q }; delete next[id]; return next; });
        setValues((v) => { const next = { ...v }; delete next[id]; return next; });
      }
      if (limitDraft && planEditor) {
        const toLimit = (raw: string): number | null => raw.trim() === '' ? null : Number(raw);
        await planLimitsMutation.mutateAsync({ planId: planEditor.planId, seatLimit: toLimit(limits.seats), projectLimit: toLimit(limits.projects), aiMonthlyMessages: toLimit(limits.aiMessages) });
      }
    },
  });
  const orgOptions = useMemo(
    () => (orgs.data ?? []).map((org) => ({ value: org.id, label: org.name })),
    [orgs.data],
  );
  const planOptions = useMemo(
    () => plans.map((plan) => ({ value: plan.planId, label: plan.name })),
    [plans],
  );

  // AC-NBR-036: the header and selectors need only the org list and the catalogue. The switch table and plan
  // editor need the org's resolved state, plan and overrides; no switch is offered over an unknown state.
  if (orgs.isError || catalogue.isError) {
    return (
      <ListState
        variant="error"
        title={t('console.loadFailed', 'The plan registry could not be loaded.')}
        sub={t('console.loadFailedBody', 'Nothing was changed. Try again; if it keeps failing, the registry read is unavailable.')}
        onRetry={() => {
          void orgs.refetch();
          void catalogue.refetch();
        }}
      />
    );
  }
  if (orgs.isPending || catalogue.isPending) {
    return <ListState variant="loading" rows={8} testId="operator-console-loading" />;
  }
  const bodyError = resolved.isError || orgPlan.isError || orgOverrides.isError;
  const bodyPending = resolved.isPending || orgPlan.isPending || orgOverrides.isPending;

  const states = resolved.data?.states ?? {};
  const effectivePlanId = orgPlan.data ?? 'enterprise';
  // Every org-scoped value in the switches table describes THIS organisation's resolved plan, never
  // the plan the editor happens to be pointing at (the two are chosen independently below).
  const orgPlanDefaults = catalogue.data?.defaults[effectivePlanId] ?? {};
  // The defaults editor's own list follows the plan it is editing.
  const editorPlanDefaults = (planEditor ? catalogue.data?.defaults[planEditor.planId] : undefined) ?? {};
  const global = catalogue.data?.global ?? {};
  const orgPlanRow = plans.find((plan) => plan.planId === effectivePlanId);
  const overrideKeys = orgOverrides.data;

  return (
    <div className="min-w-0 space-y-6">
      {(Object.keys(queued).length > 0 || limitDraft !== null) && <AdministrationActions><Button variant="outline" onClick={() => { setQueued({}); setValues({}); setLimitDraft(null); }}><Icon name="x" />{t('console.discard', 'Discard changes')}</Button></AdministrationActions>}
      <ViewToggle semantics="toggle" ariaLabel={t('console.viewLabel', 'Feature settings view')} value={view} onChange={setView} options={[{ value: 'organisation', label: t('console.orgView', 'This organisation') }, { value: 'plans', label: t('console.planDefaultsHeading', 'Plan defaults and limits') }]} />
      {view === 'organisation' && <div data-testid="console-header"><SettingsSection
        title={t('console.organisationHeading', 'Organisation and plan')}
        notice={anyPending || pageSaving ? <span role="status" className="text-control text-muted-foreground">{t('console.saving', 'Saving…')}</span> : undefined}
      >
        <SettingRow label={t('console.organisation', 'Organisation')} help={t('console.organisationHelper', 'Effective state shows saved settings. Changes apply when you select Save.')}>
          <Combobox
            label={t('console.organisation', 'Organisation')}
            hideLabel
            noun={t('console.organisation', 'Organisation').toLowerCase()}
            value={selectedOrgId || null}
            selectedOption={orgOptions.find((o) => o.value === selectedOrgId) ?? null}
            loadOptions={() => Promise.resolve(orgOptions)}
            onChange={(value) => setSelectedOrgId(value)}
            disabled={anyPending || Object.keys(queued).length > 0 || limitDraft !== null}
            className="w-full"
          />
        </SettingRow>
        <SettingRow
          label={t('console.plan', 'Plan')}
          help={
            !orgPlan.isSuccess
              ? <span aria-hidden="true" data-testid="plan-helper-reserve" className="block h-10 lg:h-5" />
              : orgPlanRow
              ? t('console.planHelper', 'Plan limits: {{seats}} seats, {{projects}} active projects, {{messages}} AI messages a month.', {
                  seats: orgPlanRow.seatLimit ?? t('console.unlimitedShort', 'unlimited'),
                  projects: orgPlanRow.projectLimit ?? t('console.unlimitedShort', 'unlimited'),
                  messages: orgPlanRow.aiMonthlyMessages ?? t('console.unlimitedShort', 'unlimited'),
                })
              : t('console.planHelperUnassigned', 'No plan assigned. This organisation is treated as Enterprise.')
          }
        >
          <SelectField
            label={t('console.plan', 'Plan')}
            hideLabel
            value={values[`org-plan:${selectedOrgId}`] as string ?? (orgPlan.isSuccess ? effectivePlanId : '')}
            options={planOptions}
            placeholder={orgPlan.isError ? t('console.planUnknown', 'Plan unavailable') : t('console.planLoading', 'Loading plan…')}
            onChange={(value) => value === effectivePlanId ? stagePlan(value) : setPendingPlanId(value)}
            disabled={anyPending || bodyPending || bodyError}
            fullWidth
          />
        </SettingRow>
      </SettingsSection></div>}

      {bodyError ? (
        <ListState
          variant="error"
          title={t('console.loadFailed', 'The plan registry could not be loaded.')}
          sub={t('console.loadFailedBody', 'Nothing was changed. Try again; if it keeps failing, the registry read is unavailable.')}
          onRetry={() => {
            void resolved.refetch();
            void orgPlan.refetch();
            void orgOverrides.refetch();
          }}
        />
      ) : bodyPending ? (
        <ListState variant="loading" rows={8} testId="operator-console-loading" />
      ) : (
        <>

      {view === 'organisation' && <section aria-labelledby="console-switches" className="@container min-w-0">
        <SectionHeader
          title={t('console.switchesHeading', 'Switches for {{org}}', {
            org: selectedOrg?.name ?? t('console.thisOrganisation', 'this organisation'),
          })}
        />
        <Card className="hidden overflow-visible overflow-x-auto @min-[722px]:block">
          <Table containerClassName="contents" className="w-full min-w-[720px] border-collapse text-control">
            <caption className="sr-only">
              {t('console.switchesCaption', 'Effective switch state, its source, the plan default, the per-organisation override and the all-organisations switch.')}
            </caption>
            <thead>
              <tr className="border-b border-border text-left text-control text-muted-foreground">
                <th scope="col" className="px-4 py-2 font-semibold">{t('console.colFeature', 'Feature')}</th>
                <th scope="col" className="px-4 py-2 font-semibold">{t('console.colEffective', 'Effective')}</th>
                <th scope="col" className="px-4 py-2 font-semibold">{t('console.colSource', 'Source')}</th>
                <th scope="col" className="px-4 py-2 font-semibold">{t('console.colPlanDefault', 'Plan default')}</th>
                <th scope="col" className="px-4 py-2 font-semibold">{t('console.colOverride', 'This organisation')}</th>
                <th scope="col" className="px-4 py-2 font-semibold">{t('console.colGlobal', 'All organisations')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {FEATURE_GROUPS.map((group) => (
                <React.Fragment key={group.id}>
                  <tr className="bg-secondary/40">
                    <th scope="colgroup" colSpan={6} className="px-4 py-1.5 text-left text-control font-semibold text-muted-foreground">
                      {groupLabel(t, group.id)}
                    </th>
                  </tr>
                  {group.keys.map((key) => {
                    const state: FeatureResolution | undefined = states[key];
                    const enabled = Boolean(state?.displayEnabled);
                    const source = state?.source ?? 'unknown';
                    // Presence comes from the override rows too: an all-orgs off reports source
                    // 'global' while a dormant override still exists and must stay clearable.
                    const hasOverride = source === 'override' || Boolean(overrideKeys?.includes(key));
                    const globalOn = global[key];
                    const globalOffWins = source === 'global' && globalOn === false;
                    const planDefault = orgPlanDefaults[key];
                    const label = featureLabel(t, key);
                    const isAdminOwned = key === 'feedback_surveys';
                    return (
                      <tr key={key} data-testid={`feature-row-${key}`}>
                        <th scope="row" className="px-4 py-2 text-left font-medium">
                          {label}
                        </th>
                        <td className="px-4 py-2">
                          <span data-testid={`effective-${key}`}>
                            <StatusPill variant={enabled ? 'won' : 'neutral'}>
                              <OnOff on={enabled} />
                            </StatusPill>
                          </span>
                        </td>
                        <td className="px-4 py-2">
                          <span data-testid={`source-${key}`}>
                            <StatusPill variant={SOURCE_TONE[source]}>{sourceLabel(t, source)}</StatusPill>
                          </span>
                        </td>
                        <td className="px-4 py-2 text-muted-foreground" data-testid={`plan-default-cell-${key}`}>
                          {planDefault === undefined ? t('console.noPlanDefault', 'No plan default') : <OnOff on={planDefault} />}
                        </td>
                        <td className="px-4 py-2">
                          {isAdminOwned ? (
                            <span className="text-control text-muted-foreground">{t('console.adminOwnedRow', 'Admin-owned')}</span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <Switch
                                checked={shown(`org:${selectedOrgId}:${key}`, enabled)}
                                onChange={() => { const next = !shown(`org:${selectedOrgId}:${key}`, enabled); stage(`org:${selectedOrgId}:${key}`, next, () => overrideMutation.mutateAsync({ orgId: selectedOrgId, key, enabled: next })); }}
                                label={t('console.overrideSwitch', '{{feature}}: override for this organisation', { feature: label })}
                                disabled={anyPending || globalOffWins}
                              />
                              {hasOverride && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={anyPending}
                                  onClick={() => stage(`org:${selectedOrgId}:${key}`, Boolean(orgPlanDefaults[key]), () => clearMutation.mutateAsync({ orgId: selectedOrgId, key }))}
                                >
                                  {t('console.clearOverride', 'Clear')}
                                </Button>
                              )}
                              {globalOffWins && (
                                <span className="text-control text-muted-foreground">
                                  {t('console.globalOffWins', 'All-organisations off wins')}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2">
                          {globalOn === null || globalOn === undefined ? (
                            <span className="text-control text-muted-foreground">
                              {key === 'feedback_surveys'
                                ? t('console.adminOwnedRow', 'Admin-owned')
                                : t('console.noGlobalRow', 'No organisation-wide default')}
                            </span>
                          ) : (
                            <Switch
                              checked={shown(`global:${key}`, Boolean(globalOn))}
                              onChange={() => {
                                if (shown(`global:${key}`, Boolean(globalOn))) setPendingGlobalOff(key);
                                else stage(`global:${key}`, true, () => globalMutation.mutateAsync({ key, enabled: true }));
                              }}
                              label={t('console.globalSwitch', '{{feature}}: switch for all organisations', { feature: label })}
                              disabled={anyPending}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
              <tr className="bg-secondary/25">
                <th scope="row" className="px-4 py-2 text-left font-medium">
                  {t('console.coreHeading', 'Core modules (never switchable)')}
                </th>
                <td colSpan={5} className="px-4 py-2 text-control text-muted-foreground">
                  {CORE_FEATURES.map((key) => featureLabel(t, key)).join(' · ')}
                </td>
              </tr>
            </tbody>
          </Table>
        </Card>
        <div className="space-y-4 @min-[722px]:hidden" data-testid="feature-phone-rows">
          {FEATURE_GROUPS.map((group) => (
            <Card key={group.id} role="region" aria-label={groupLabel(t, group.id)} className="min-w-0">
              <h3 className="bg-secondary/40 px-3 py-2 text-control font-semibold text-muted-foreground">{groupLabel(t, group.id)}</h3>
              <ul className="divide-y divide-border">
                {group.keys.map((key) => {
                  const state: FeatureResolution | undefined = states[key];
                  const enabled = Boolean(state?.displayEnabled);
                  const source = state?.source ?? 'unknown';
                  const hasOverride = source === 'override' || Boolean(overrideKeys?.includes(key));
                  const globalOn = global[key];
                  const globalOffWins = source === 'global' && globalOn === false;
                  const planDefault = orgPlanDefaults[key];
                  const label = featureLabel(t, key);
                  const isAdminOwned = key === 'feedback_surveys';
                  return (
                    <li key={key} data-testid={`feature-phone-row-${key}`} className="min-w-0 space-y-2 p-3">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                        <h4 className="min-w-0 break-words text-control font-semibold text-foreground">{label}</h4>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span data-testid={`effective-${key}`}><StatusPill variant={enabled ? 'won' : 'neutral'}><OnOff on={enabled} /></StatusPill></span>
                          <span data-testid={`source-${key}`}><StatusPill variant={SOURCE_TONE[source]}>{sourceLabel(t, source)}</StatusPill></span>
                        </div>
                      </div>
                      <p className="text-control text-muted-foreground">
                        {t('console.colPlanDefault', 'Plan default')}: {planDefault === undefined ? t('console.noPlanDefault', 'No plan default') : <OnOff on={planDefault} />}
                      </p>
                      {isAdminOwned ? (
                        <p className="text-control text-muted-foreground">{t('console.adminOwnedRow', 'Admin-owned')}</p>
                      ) : (
                        <div className="grid gap-2 border-t border-border pt-2">
                          <div className="flex min-w-0 items-center justify-between gap-3">
                            <span className="min-w-0 text-control">{t('console.colOverride', 'This organisation')}</span>
                            <div className="flex shrink-0 items-center gap-2">
                              {hasOverride && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={anyPending}
                                  onClick={() => stage(`org:${selectedOrgId}:${key}`, Boolean(orgPlanDefaults[key]), () => clearMutation.mutateAsync({ orgId: selectedOrgId, key }))}
                                >
                                  {t('console.clearOverride', 'Clear')}
                                </Button>
                              )}
                              <Switch
                                checked={shown(`org:${selectedOrgId}:${key}`, enabled)}
                                onChange={() => { const next = !shown(`org:${selectedOrgId}:${key}`, enabled); stage(`org:${selectedOrgId}:${key}`, next, () => overrideMutation.mutateAsync({ orgId: selectedOrgId, key, enabled: next })); }}
                                label={t('console.overrideSwitch', '{{feature}}: override for this organisation', { feature: label })}
                                disabled={anyPending || globalOffWins}
                              />
                            </div>
                          </div>
                          {globalOffWins && (
                            <span className="text-control text-muted-foreground">{t('console.globalOffWins', 'All-organisations off wins')}</span>
                          )}
                          <div className="flex min-w-0 items-center justify-between gap-3">
                            <span className="min-w-0 text-control">{t('console.colGlobal', 'All organisations')}</span>
                            {globalOn === null || globalOn === undefined ? (
                              <span className="text-control text-muted-foreground">
                                {t('console.noGlobalRow', 'No organisation-wide default')}
                              </span>
                            ) : (
                              <Switch
                                checked={shown(`global:${key}`, Boolean(globalOn))}
                                onChange={() => {
                                  if (shown(`global:${key}`, Boolean(globalOn))) setPendingGlobalOff(key);
                                  else stage(`global:${key}`, true, () => globalMutation.mutateAsync({ key, enabled: true }));
                                }}
                                label={t('console.globalSwitch', '{{feature}}: switch for all organisations', { feature: label })}
                                disabled={anyPending}
                              />
                            )}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
          <Card role="region" aria-label={t('console.coreHeading', 'Core modules (never switchable)')} className="p-3">
            <h3 className="text-control font-semibold text-foreground">{t('console.coreHeading', 'Core modules (never switchable)')}</h3>
            <p className="mt-2 text-control text-muted-foreground">{CORE_FEATURES.map((key) => featureLabel(t, key)).join(' · ')}</p>
          </Card>
        </div>
      </section>}

      {view === 'plans' && <section aria-labelledby="console-plan-defaults" className="min-w-0">
        <SectionHeader title={t('console.planDefaultsHeading', 'Plan defaults and limits')} />
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Card>
            <div className="border-b border-border px-4 py-3">
              <SelectField
                label={t('console.planToEdit', 'Plan to edit')}
                value={planEditor?.planId ?? ''}
                disabled={anyPending || Object.keys(queued).length > 0 || limitDraft !== null}
                options={planOptions}
                onChange={(value) => {
                  setPlanEditorId(value);
                  setLimitDraft(null);
                }}
                helper={t('console.planDefaultsHelper', 'These are the values an organisation without an override inherits.')}
                fullWidth
              />
            </div>
            <ul className="divide-y divide-border">
              {FEATURE_GROUPS.map((group) => (
                <React.Fragment key={group.id}>
                  {group.keys.filter((key) => key !== 'feedback_surveys').map((key) => {
                    const on = Boolean(editorPlanDefaults[key]);
                    return (
                      <li key={key} data-testid={`plan-default-${key}`} className="flex items-center justify-between gap-3 px-4 py-2">
                        <span className="text-control">{featureLabel(t, key)}</span>
                        <Switch
                          checked={shown(`plan:${planEditor?.planId}:${key}`, on)}
                          onChange={() =>
                            planEditor &&
                            stage(`plan:${planEditor.planId}:${key}`, !shown(`plan:${planEditor.planId}:${key}`, on), () => planFeatureMutation.mutateAsync({ planId: planEditor.planId, key, enabled: !shown(`plan:${planEditor.planId}:${key}`, on) }))
                          }
                          label={t('console.planDefaultSwitch', '{{feature}}: default for the {{plan}} plan', {
                            feature: featureLabel(t, key),
                            plan: planEditor?.name ?? t('console.thisPlan', 'selected'),
                          })}
                          disabled={anyPending || !planEditor}
                        />
                      </li>
                    );
                  })}
                </React.Fragment>
              ))}
            </ul>
          </Card>

          <Card className="px-4 py-3">
            <h3 className="text-control font-semibold">{t('console.limitsHeading', 'Limits')}</h3>
            <p className="mt-0.5 text-control text-muted-foreground">
              {t('console.limitsHelper', 'Leave a field blank for unlimited / per contract.')}
            </p>
            <div className="mt-3 space-y-3">
              <TextField
                label={t('console.seats', 'Included seats')}
                type="number"
                min={0}
                value={limits.seats}
                onChange={(value) => updateDraft({ seats: value })}
                fullWidth
              />
              <TextField
                label={t('console.activeProjects', 'Active projects')}
                type="number"
                min={0}
                value={limits.projects}
                onChange={(value) => updateDraft({ projects: value })}
                fullWidth
              />
              <TextField
                label={t('console.aiMessages', 'AI messages per month')}
                type="number"
                min={0}
                value={limits.aiMessages}
                onChange={(value) => updateDraft({ aiMessages: value })}
                fullWidth
              />
              {!pageSave && <Button
                variant="primary"
                disabled={anyPending || !planEditor}
                onClick={() => {
                  if (!planEditor) return;
                  const toLimit = (raw: string): number | null => (raw.trim() === '' ? null : Number(raw));
                  planLimitsMutation.mutate({
                    planId: planEditor.planId,
                    seatLimit: toLimit(limits.seats),
                    projectLimit: toLimit(limits.projects),
                    aiMonthlyMessages: toLimit(limits.aiMessages),
                  });
                }}
              >
                {t('console.saveLimits', 'Save limits')}
              </Button>}
            </div>
          </Card>
        </div>
      </section>}
        </>
      )}

      <ConfirmDialog
        open={pendingPlanId !== null}
        title={t('console.planConfirmTitle', 'Change the plan for {{organisation}}?', { organisation: selectedOrg?.name ?? '' })}
        description={t(
          'console.planConfirmBody',
          'The plan changes from {{from}} to {{to}} when you select Save. Modules that {{to}} leaves out switch off for everyone in the organisation, unless an override keeps them on.',
          { from: orgPlanRow?.name ?? effectivePlanId, to: plans.find((plan) => plan.planId === pendingPlanId)?.name ?? '' },
        )}
        confirmLabel={t('console.planConfirmAction', 'Change plan')}
        onConfirm={() => {
          if (pendingPlanId) stagePlan(pendingPlanId);
          setPendingPlanId(null);
        }}
        onCancel={() => setPendingPlanId(null)}
      />

      <ConfirmDialog
        open={pendingGlobalOff !== null}
        tone="destructive"
        title={t('console.globalConfirmTitle', 'Switch this off for every organisation?')}
        description={t(
          'console.globalConfirmBody',
          '{{feature}} will be off for every organisation, whatever its plan or override. Data is kept; switching it back on restores it.',
          { feature: pendingGlobalOff ? featureLabel(t, pendingGlobalOff) : '' },
        )}
        confirmLabel={t('console.globalConfirmAction', 'Switch off for all')}
        loading={globalMutation.isPending}
        onConfirm={() => {
          if (pendingGlobalOff) { const key = pendingGlobalOff; stage(`global:${key}`, false, () => globalMutation.mutateAsync({ key, enabled: false })); setPendingGlobalOff(null); }
        }}
        onCancel={() => setPendingGlobalOff(null)}
      />
    </div>
  );
};

/**
 * Non-Operator fallback: the own-org read-only list (unchanged behaviour). The Administration route
 * already blocks non-Operators from `/administration/features`; this path keeps the section honest
 * if it is ever mounted elsewhere (e.g. an Admin preview).
 */
const ReadOnlyFeatures: React.FC = () => {
  const { t } = useTranslation('plans');
  const { states } = useOrgFeatures();
  return (
    <SettingsSection title={t('console.readOnlyHeading', 'Features')}>
      {FEATURE_GROUPS.map((group) => group.keys.map((key) => {
        const on = Boolean(states?.[key]?.displayEnabled);
        return (
          <SettingRow key={key} label={featureLabel(t, key)}>
            <StatusPill variant={on ? 'won' : 'neutral'}>
              {key === 'feedback_surveys'
                ? t('console.adminOwnedRow', 'Admin-owned')
                : <OnOff on={on} />}
            </StatusPill>
          </SettingRow>
        );
      }))}
      {CORE_FEATURES.map((key) => (
        <SettingRow key={key} label={featureLabel(t, key)}>
          <StatusPill variant="neutral">{t('console.sourceCore', 'Always on')}</StatusPill>
        </SettingRow>
      ))}
    </SettingsSection>
  );
};

export interface AdministrationFeaturesProps {
  /** Clarity projection only (ADR-0016/0019) — the RPC re-asserts Operator server-side. */
  isOperator: boolean;
  /** The org the Operator's console starts on (their own org). */
  orgId: string;
}

export const AdministrationFeatures: React.FC<AdministrationFeaturesProps> = ({ isOperator, orgId }) =>
  isOperator ? <OperatorConsole defaultOrgId={orgId} /> : <ReadOnlyFeatures />;

export default AdministrationFeatures;
