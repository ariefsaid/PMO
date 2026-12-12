import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import React, { useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { usePermission } from '@/src/auth/usePermission';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SettingsPage } from '@/src/components/templates/SettingsPage';
import { useRefusalLine } from '@/src/lib/refusals';
import { useEquipmentPlanSettings, usePlanCategories, usePlanSettingsMutations } from '@/src/hooks/useEquipmentPlans';
import { type ApprovalStep, type PlanCategory } from '@/src/lib/repositories/equipmentPlans';

const CategoryRow: React.FC<{ category: PlanCategory | null; canManage: boolean; nextPosition: number }> = ({ category, canManage, nextPosition }) => {
  const { t } = useTranslation('equipmentPlans');
  const { toast } = useToast();
  const refusal = useRefusalLine();
  const m = usePlanSettingsMutations();
  const [name, setName] = useState(category?.name ?? '');
  const [nameId, setNameId] = useState(category?.nameId ?? '');
  const [error, setError] = useState<string | null>(null);
  const dirty = !category || name !== category.name || nameId !== (category.nameId ?? '');
  const save = async () => {
    setError(null);
    try {
      await m.upsertCategory.mutateAsync({ id: category?.id ?? null, name: name.trim(), nameId: nameId.trim() || null, position: category?.position ?? nextPosition });
      toast(t('settings.saved', 'Plan settings updated'), undefined, 'success');
      if (!category) { setName(''); setNameId(''); }
    } catch (err) { setError(refusal(err)); }
  };
  const pageSave = useSettingsSaveEntry(category && canManage ? { dirty, invalid: !name.trim(), busy: m.upsertCategory.isPending, save } : null);
  const toggle = async () => {
    if (!category) return;
    setError(null);
    try { await m.setCategoryActive.mutateAsync({ id: category.id, active: !category.active }); } catch (err) { setError(refusal(err)); }
  };
  const body = (
    <SettingRow label={category ? category.name : t('settings.add', 'Add category')}>
      {error && <FormErrorStrip>{error}</FormErrorStrip>}
      <div className="grid w-full gap-3 sm:grid-cols-2">
        <TextField label={t('settings.name', 'Name')} value={name} onChange={setName} disabled={!canManage} fullWidth />
        <TextField label={t('settings.nameId', 'Name in Bahasa Indonesia')} value={nameId} onChange={setNameId} disabled={!canManage} fullWidth />
      </div>
      {category && !category.active && !canManage && <StatusPill variant="neutral">{t('settings.retired', 'Retired')}</StatusPill>}
      {canManage && (
        <span className="flex min-h-10 flex-wrap items-center gap-2">
          {category && !category.active && <StatusPill variant="neutral">{t('settings.retired', 'Retired')}</StatusPill>}
          {(!pageSave || !category) && <Button variant={category ? 'outline' : 'primary'} size="sm" disabled={!dirty || !name.trim()} loading={m.upsertCategory.isPending} onClick={() => void save()}>
            {category ? t('settings.save', 'Save') : t('settings.add', 'Add category')}
          </Button>}
          {category && <Button variant="ghost" size="sm" onClick={() => void toggle()}>{category.active ? t('settings.retire', 'Retire') : t('settings.restore', 'Restore')}</Button>}
        </span>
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
  const [draft, setDraft] = useState<{ enabled?: boolean; step?: ApprovalStep; self?: boolean }>({});
  const [error, setError] = useState<string | null>(null);
  const enabled = draft.enabled ?? settings.data?.enabled ?? false;
  const step = draft.step ?? settings.data?.approvalStep ?? 'spend_approvers';
  const self = draft.self ?? settings.data?.allowSelfApproval ?? false;
  const save = async () => {
    setError(null);
    try { await m.setSettings.mutateAsync({ enabled, approvalStep: step, allowSelfApproval: self }); setDraft({}); toast(t('settings.saved', 'Plan settings updated'), undefined, 'success'); }
    catch (err) { setError(refusal(err)); }
  };
  const pageSave = useSettingsSaveEntry(canManage ? { dirty: Object.keys(draft).length > 0, busy: m.setSettings.isPending, save } : null);
  const none = Object.keys(draft).length === 0;
  return (
    <SettingsSection
      title={t('settings.switchTitle', 'Use the monthly plan')}
      description={t('settings.switchSub', "When on, planners list the month's equipment and services.")}
      notice={<>
        {settings.isError && <ListState variant="error" title={t('settings.loadError', "Couldn't load the plan settings")} onRetry={() => void settings.refetch()} />}
        {error && <FormErrorStrip>{error}</FormErrorStrip>}
      </>}
    >
      {!settings.isError && (
        <>
          <SettingRow label={t('settings.enabled', 'The monthly plan is on')}>
            <Checkbox checked={enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} disabled={!canManage || settings.isPending} label={t('settings.enabled', 'The monthly plan is on')} />
          </SettingRow>
          <SettingRow label={t('settings.stepLabel', 'Approval step')}>
            <div className="w-full max-w-xl"><SelectField label={t('settings.stepLabel', 'Approval step')} hideLabel helper={t(`settings.step.${step}`)} value={step} onChange={(v) => setDraft({ ...draft, step: v as ApprovalStep })} disabled={!canManage || settings.isPending}
              options={[{ value: 'spend_approvers', label: t('settings.stepShort.spend_approvers', 'Project approvers') }, { value: 'senior_role', label: t('settings.stepShort.senior_role', 'Senior approvers') }]} fullWidth /></div>
          </SettingRow>
          <SettingRow label={t('settings.selfApproval', 'The author may approve their own plan')}>
            <Checkbox checked={self} onChange={(v) => setDraft({ ...draft, self: v })} disabled={!canManage || settings.isPending} label={t('settings.selfApproval', 'The author may approve their own plan')} />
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
  if (!settings.data?.enabled) return null;
  const list = categories.data ?? [];
  return (
    <SettingsSection
      title={t('settings.categoriesTitle', 'Plan categories')}
      description={t('settings.categoriesSub', 'Your own list. Rename, add or retire them.')}
      notice={<>
        {categories.isPending && <ListState variant="loading" rows={3} />}
        {categories.isError && <ListState variant="error" title={t('settings.loadError', "Couldn't load the plan settings")} onRetry={() => void categories.refetch()} />}
        {categories.data && list.length === 0 && <p className="text-muted-foreground">{t('settings.empty', 'No categories yet.')}</p>}
      </>}
    >
      {categories.data && (
        <>
          <ul className="divide-y divide-border">
            {list.map((c) => <CategoryRow key={`${c.id}:${c.name}:${c.nameId ?? ''}`} category={c} canManage={canManage} nextPosition={0} />)}
          </ul>
          {canManage && <CategoryRow key={`new-${list.length}`} category={null} canManage nextPosition={list.length + 1} />}
        </>
      )}
    </SettingsSection>
  );
};

/** Admin screen for the monthly plan (#2700): the switch, the approval step, the self-approval setting and the category list. Other roles see it read-only. */
const EquipmentPlanSettingsPage: React.FC = () => {
  const { t } = useTranslation('equipmentPlans');
  const navigate = useNavigate();
  const canManage = usePermission()('manage', 'equipmentPlan');
  return (
    <SettingsPage
      title={t('settings.title', 'Monthly plan settings')}
      navLabel={t('settings.navLabel', 'On this page')}
      back={<>
        <BackBar label={t('settings.back', 'Monthly plan')} onBack={() => navigate('/equipment-plans')} />
        {!canManage && <p className="mb-3 text-muted-foreground">{t('settings.adminOnly', 'Only an Admin can change the plan settings.')}</p>}
      </>}
      action={<SettingsSaveAction />}
    >
      <SwitchSection canManage={canManage} />
      <CategoryList canManage={canManage} />
    </SettingsPage>
  );
};
export default function EquipmentPlanSettings() { return <SettingsSaveProvider><EquipmentPlanSettingsPage /></SettingsSaveProvider>; }
