import React, { useContext, useState } from 'react';
import { can } from '@/src/auth/policy';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useTranslation } from 'react-i18next';
import { useQuantityChangeLimit, useQuantityChangeMutations } from '@/src/hooks/useQuantityChanges';
import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { SettingSlot } from '../SettingSlot';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { TextField } from '@/src/components/blocks/fields';
import { ListState } from '@/src/components/blocks/ListState';

export default function QuantityLimit() {
  const { t } = useTranslation('quantityChanges');
  const saving = useContext(SettingsSaveContext)?.saving ?? false;
  const { realRole } = useEffectiveRole();
  const mayEdit = can('manage', 'quantityChange', { realRole });
  const query = useQuantityChangeLimit();
  const { setLimit } = useQuantityChangeMutations();
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState(false);
  const baseline = query.data == null ? '' : String(query.data);
  const value = draft ?? baseline;
  const invalid = value.trim() !== '' && !/^[1-9]\d{0,5}$/.test(value.trim());
  const changed = draft !== null && value !== baseline;
  const shared = useSettingsSaveEntry({ dirty: changed, invalid: !mayEdit || invalid, busy: setLimit.isPending,
    reset: () => { setDraft(null); setProblem(false); },
    save: async () => { try { await setLimit.mutateAsync(value.trim() === '' ? null : Number(value.trim())); setDraft(null); setProblem(false); } catch (error) { setProblem(true); throw error; } },
  });
  return <SettingsSection title={t('limit.title', 'Request limit')}><SettingSlot>
    {!mayEdit && <SettingsReadOnlyNotice>{t('administration:orgSwitch.adminOnly', 'Only an Admin can change this.')}</SettingsReadOnlyNotice>}
    {query.isPending ? <ListState variant="loading" rows={1} /> : query.isError ? <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void query.refetch()} /> : <><TextField label={t('limit.label', 'Limit per work order')} inputMode="numeric" disabled={!mayEdit || saving} value={value} onChange={setDraft} helper={t('limit.help', 'The most quantity change requests one work order may raise. Leave empty for no limit.')} error={invalid ? t('limit.invalid', 'A whole number of 1 or more') : problem ? t('administration:pageSave.failed', 'Some changes were not saved. Try again.') : undefined} /><SettingsChangedMark changed={shared && changed} /></>}
  </SettingSlot></SettingsSection>;
}
