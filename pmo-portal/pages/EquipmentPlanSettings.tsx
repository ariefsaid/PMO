import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import { SettingsSaveContext, useSettingsSaveDirty, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useContext, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SwitchState } from '@/src/components/admin/SwitchState';
import { Switch } from '@/src/components/blocks/Switch';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { usePermission } from '@/src/auth/usePermission';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SettingsPage } from '@/src/components/templates/SettingsPage';
import { useRefusalLine } from '@/src/lib/refusals';
import { useFollowedDraft } from '@/src/hooks/useFollowedDraft';
import { useEquipmentPlanSettings, usePlanCategories, usePlanSettingsMutations } from '@/src/hooks/useEquipmentPlans';
import { type ApprovalStep, type PlanCategory } from '@/src/lib/repositories/equipmentPlans';

const CategoryRow: React.FC<{ category: PlanCategory | null; canManage: boolean; nextPosition: number }> = ({ category, canManage, nextPosition }) => {
  const { t } = useTranslation('equipmentPlans');
  const { toast } = useToast();
  const refusal = useRefusalLine();
  const m = usePlanSettingsMutations();
  const saved = { name: category?.name ?? '', nameId: category?.nameId ?? '' };
  const { draft: { name, nameId }, setDraft } = useFollowedDraft(saved);
  const [error, setError] = useState<string | null>(null);
  const adminSave = useContext(SettingsSaveContext)?.administration === true;
  const { draft: { active }, setDraft: setActivation } = useFollowedDraft({ active: category?.active ?? true });
  const dirty = category ? active !== category.active || name !== category.name || nameId !== (category.nameId ?? '') : !!name.trim() || !!nameId.trim();
  const save = async () => {
    setError(null);
    try {
      if (!category || name !== category.name || nameId !== (category.nameId ?? '')) await m.upsertCategory.mutateAsync({ id: category?.id ?? null, name: name.trim(), nameId: nameId.trim() || null, position: category?.position ?? nextPosition });
      if (!adminSave) toast(t('settings.saved', 'Plan settings updated'), undefined, 'success');
      if (!category) setDraft(saved);
    } catch (err) { setError(refusal(err)); if (adminSave) throw err; }
  };
  const nameDirty = category ? name !== category.name || nameId !== (category.nameId ?? '') : !!name.trim() || !!nameId.trim();
  const pageSave = useSettingsSaveEntry(canManage && (category || adminSave) ? { dirty: nameDirty, invalid: !name.trim(), busy: m.upsertCategory.isPending, save, reset: () => { setDraft(saved); setError(null); } } : null);
  const activeShared = useSettingsSaveEntry(adminSave && canManage && category ? { dirty: active !== category.active, busy: m.setCategoryActive.isPending, reset: () => { setActivation({ active: category.active }); setError(null); }, save: async () => { setError(null); try { await m.setCategoryActive.mutateAsync({ id: category.id, active }); } catch (err) { setError(refusal(err)); throw err; } } } : null);
  const nameChanged = pageSave && (category ? name !== category.name : !!name.trim());
  const nameIdChanged = pageSave && (category ? nameId !== (category.nameId ?? '') : !!nameId.trim());
  const toggle = async () => {
    if (!category) return;
    if (adminSave) { setActivation({ active: !active }); return; }
    setError(null);
    try { await m.setCategoryActive.mutateAsync({ id: category.id, active: !category.active }); } catch (err) { setError(refusal(err)); }
  };
  const body = (
    <SettingRow label={category ? category.name : t('settings.add', 'Add category')}>
      {error && <FormErrorStrip>{error}</FormErrorStrip>}
      <div className="grid w-full gap-3 sm:grid-cols-2">
        <div className="min-w-0"><TextField label={t('settings.name', 'Name')} value={name} onChange={(v) => setDraft((d) => ({ ...d, name: v }))} disabled={!canManage} fullWidth /><SettingsChangedMark changed={nameChanged} /></div>
        <div className="min-w-0"><TextField label={t('settings.nameId', 'Name in Bahasa Indonesia')} value={nameId} onChange={(v) => setDraft((d) => ({ ...d, nameId: v }))} disabled={!canManage} fullWidth /><SettingsChangedMark changed={nameIdChanged} /></div>
      </div>
      {category && !category.active && !canManage && <StatusPill variant="neutral">{t('settings.retired', 'Retired')}</StatusPill>}
      {canManage && (
        <>
          <span className="flex min-h-10 flex-wrap items-center gap-2">
            {category && !(adminSave ? active : category.active) && <StatusPill variant="neutral">{t('settings.retired', 'Retired')}</StatusPill>}
            {(!pageSave || (!category && !adminSave)) && <Button variant={category ? 'outline' : 'primary'} size="sm" disabled={!dirty || !name.trim()} loading={m.upsertCategory.isPending} onClick={() => void save()}>
              {category ? t('settings.save', 'Save') : t('settings.add', 'Add category')}
            </Button>}
            {category && <Button variant="ghost" size="sm" onClick={() => void toggle()}>{(adminSave ? active : category.active) ? t('settings.retire', 'Retire') : t('settings.restore', 'Restore')}</Button>}
          </span>
          {category && <SettingsChangedMark changed={activeShared && active !== category.active} />}
        </>
      )}
    </SettingRow>
  );
  return category
    ? <li data-testid="plan-category-row">{body}</li>
    : <div data-testid="plan-category-new">{body}</div>;
};

const SwitchSection: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const { t } = useTranslation('equipmentPlans');
  const { toast } = useToast();
  const refusal = useRefusalLine();
  const settings = useEquipmentPlanSettings();
  const m = usePlanSettingsMutations();
  const adminSave = useContext(SettingsSaveContext)?.administration === true;
  const [draft, setDraft] = useState<{ enabled?: boolean; step?: ApprovalStep; self?: boolean }>({});
  const [error, setError] = useState<string | null>(null);
  const savedEnabled = settings.data?.enabled ?? false;
  const savedStep = settings.data?.approvalStep ?? 'spend_approvers';
  const savedSelf = settings.data?.allowSelfApproval ?? false;
  const enabled = draft.enabled ?? savedEnabled;
  const step = draft.step ?? savedStep;
  const self = draft.self ?? savedSelf;
  const changeEnabled = (v: boolean) => setDraft((prev) => { const next = { ...prev }; if (v === savedEnabled) delete next.enabled; else next.enabled = v; return next; });
  const changeStep = (v: ApprovalStep) => setDraft((prev) => { const next = { ...prev }; if (v === savedStep) delete next.step; else next.step = v; return next; });
  const changeSelf = (v: boolean) => setDraft((prev) => { const next = { ...prev }; if (v === savedSelf) delete next.self; else next.self = v; return next; });
  const save = async () => {
    setError(null);
    try { await m.setSettings.mutateAsync({ enabled, approvalStep: step, allowSelfApproval: self }); setDraft({}); if (!adminSave) toast(t('settings.saved', 'Plan settings updated'), undefined, 'success'); }
    catch (err) { setError(refusal(err)); if (adminSave) throw err; }
  };
  const pageSave = useSettingsSaveEntry(canManage ? { dirty: Object.keys(draft).length > 0, busy: m.setSettings.isPending, save, reset: () => { setDraft({}); setError(null); } } : null);
  const none = Object.keys(draft).length === 0;
  return (
    <SettingsSection
      id="monthly-plan"
      title={t('settings.switchTitle', 'Use the monthly plan')}
      description={t('settings.switchSub', "When on, planners list the month's equipment and services.")}
      notice={<>
        {settings.isError && <ListState variant="error" title={t('settings.loadError', 'The plan settings could not be loaded.')} onRetry={() => void settings.refetch()} />}
        {error && <FormErrorStrip>{error}</FormErrorStrip>}
      </>}
    >
      {!settings.isError && (
        <>
          <SettingRow label={t('settings.enabled', 'The monthly plan is on')}>
            <div className="flex flex-col items-start gap-1"><span className="flex items-center gap-3"><Switch checked={enabled} onChange={changeEnabled} disabled={!canManage || settings.isPending} label={t('settings.enabled', 'The monthly plan is on')} /><SwitchState checked={enabled} /></span><SettingsChangedMark changed={pageSave && enabled !== savedEnabled} /></div>
          </SettingRow>
          <SettingRow label={t('settings.stepLabel', 'Approval step')}>
            <div className="w-full max-w-xl"><SelectField label={t('settings.stepLabel', 'Approval step')} hideLabel helper={t(`settings.step.${step}`)} value={step} onChange={(v) => changeStep(v as ApprovalStep)} disabled={!canManage || settings.isPending}
              options={[{ value: 'spend_approvers', label: t('settings.stepShort.spend_approvers', 'Project approvers') }, { value: 'senior_role', label: t('settings.stepShort.senior_role', 'Senior approvers') }]} fullWidth /><SettingsChangedMark changed={pageSave && step !== savedStep} /></div>
          </SettingRow>
          <SettingRow label={t('settings.selfApproval', 'The author may approve their own plan')}>
            <div className="flex flex-col items-start gap-1"><span className="flex items-center gap-3"><Switch checked={self} onChange={changeSelf} disabled={!canManage || settings.isPending} label={t('settings.selfApproval', 'The author may approve their own plan')} /><SwitchState checked={self} /></span><SettingsChangedMark changed={pageSave && self !== savedSelf} /></div>
          </SettingRow>
          {canManage && !pageSave && (
            <SettingRow label={t('settings.save', 'Save')}>
              <Button variant="primary" size="sm" disabled={none} loading={m.setSettings.isPending} onClick={() => void save()}>{t('settings.save', 'Save')}</Button>
            </SettingRow>
          )}
        </>
      )}
    </SettingsSection>
  );
};

const CategoryList: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const { t } = useTranslation('equipmentPlans');
  const settings = useEquipmentPlanSettings();
  const categories = usePlanCategories();
  const administration = useContext(SettingsSaveContext)?.administration === true;
  const dirty = useSettingsSaveDirty();
  const wasEnabled = useRef(false);
  if (settings.data?.enabled) wasEnabled.current = true;
  else if (!dirty) wasEnabled.current = false;
  if (!settings.data?.enabled && !(administration && wasEnabled.current && dirty)) return null;
  const list = categories.data ?? [];
  return (
    <SettingsSection
      id="categories"
      title={t('settings.categoriesTitle', 'Plan categories')}
      notice={<>
        {categories.isPending && <ListState variant="loading" rows={3} />}
        {categories.isError && <ListState variant="error" title={t('settings.loadError', 'The plan settings could not be loaded.')} onRetry={() => void categories.refetch()} />}
        {categories.data && list.length === 0 && <p className="text-muted-foreground">{t('settings.empty', 'No categories yet.')}</p>}
      </>}
    >
      {categories.data && (
        <>
          <ul className="divide-y divide-border">
            {list.map((c) => <CategoryRow key={c.id} category={c} canManage={canManage} nextPosition={0} />)}
          </ul>
          {canManage && <CategoryRow key="new" category={null} canManage nextPosition={list.length + 1} />}
        </>
      )}
    </SettingsSection>
  );
};

/** Admin screen for the monthly plan (#2700): the switch, the approval step, the self-approval setting and the category list. Other roles see it read-only. */
export const EquipmentPlanSettingsContent: React.FC = () => {
  const { t } = useTranslation('equipmentPlans');
  const canManage = usePermission()('manage', 'equipmentPlan');
  return <>{!canManage && <p>{t('settings.adminOnly', 'Only an Admin can change the plan settings.')}</p>}<SwitchSection canManage={canManage} /><CategoryList canManage={canManage} /></>;
};

const EquipmentPlanSettingsPage: React.FC = () => {
  const { t } = useTranslation('equipmentPlans');
  const canManage = usePermission()('manage', 'equipmentPlan');
  return (
    <SettingsPage
      title={t('settings.title', 'Monthly plan settings')}
      navLabel={t('settings.navLabel', 'On this page')}
      readOnlyNotice={!canManage && t('settings.adminOnly', 'Only an Admin can change the plan settings.')}
      action={<SettingsSaveAction />}
    >
      <SwitchSection canManage={canManage} />
      <CategoryList canManage={canManage} />
    </SettingsPage>
  );
};
export default function EquipmentPlanSettings() { return <SettingsSaveProvider><EquipmentPlanSettingsPage /></SettingsSaveProvider>; }
