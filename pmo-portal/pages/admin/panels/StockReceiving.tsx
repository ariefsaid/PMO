import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useSettingsSaveEntry, useSettingsSaveBusy } from '@/src/components/admin/settingsSaveContext';
import { SwitchState } from '@/src/components/admin/SwitchState';
import { Switch } from '@/src/components/blocks/Switch';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingFieldRow } from '@/src/components/admin/SettingFieldRow';
import { useOrderReceivingEnabled } from '@/src/hooks/useOrderReceiving';
import { orderReceivingRepository } from '@/src/lib/repositories/orderReceiving';
import { useRefusalLine } from '@/src/lib/refusals';

export default function StockReceiving() {
  const { t } = useTranslation('stock');
  const pageSaving = useSettingsSaveBusy();
  const flag = useOrderReceivingEnabled();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const canEdit = may('manage', 'orderReceiving', { record: { viewOnly: realRole !== effectiveRole } });
  const qc = useQueryClient();
  const refusal = useRefusalLine();
  const [draft, setDraft] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  useSettingsSaveEntry({ dirty: canEdit && draft !== null && draft !== flag.data, reset: () => { setDraft(null); setError(''); }, save: async () => {
    if (draft === null || !canEdit) return;
    try { await orderReceivingRepository.setEnabled(draft); await qc.invalidateQueries({ queryKey: ['order-receiving-enabled'] }); setDraft(null); setError(''); }
    catch (e) { setError(refusal(e)); throw e; }
  } });
  return <SettingsSection title={t('administration:adminShell.settingsCard', 'Settings')} notice={!canEdit ? <SettingsReadOnlyNotice>{t('administration:stockReceiving.readOnly', 'Only an Admin can change this.')}</SettingsReadOnlyNotice> : undefined}>
    {flag.isPending ? <ListState variant="loading" rows={1} /> : flag.isError ? <ListState variant="error" title={t('receiving.loadError')} onRetry={() => void flag.refetch()} /> :
      <SettingFieldRow label={t('receiving.enable')} error={error} mark={<SettingsChangedMark changed={draft !== null && draft !== flag.data} />}>
        <span className="flex items-center gap-3"><Switch checked={draft ?? flag.data === true} disabled={!canEdit || pageSaving} label={t('receiving.enable')} onChange={(value) => { setDraft(value); setError(''); }} /><SwitchState checked={draft ?? flag.data === true} /></span>
      </SettingFieldRow>}
  </SettingsSection>;
}
