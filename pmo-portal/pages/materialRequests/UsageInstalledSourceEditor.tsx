import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SelectField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { materialRequestRepository as repo } from '@/src/lib/repositories/materialRequests';
import type { UsageInstalledSource } from '@/src/lib/db/materialRequests';
import { useUsageInstalledSource } from '@/src/hooks/useMaterialRequests';
import { useRefusalLine } from '@/src/lib/refusals';

/** The Admin chooses what counts as installed material for the usage warning: validated site reports (default) or storekeeper issues. */
export const UsageInstalledSourceEditor: React.FC = () => {
  const { t } = useTranslation('materialRequests');
  const { toast } = useToast();
  const refusal = useRefusalLine();
  const q = useUsageInstalledSource();
  const [edited, setEdited] = useState<UsageInstalledSource | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = edited ?? q.data ?? 'site_reports';
  const unavailable = q.isError || q.isPending;
  const save = async () => {
    if (edited === null || unavailable) return;
    setError(null); setSaving(true);
    try { await repo.setUsageInstalledSource(edited); await q.refetch(); setEdited(null); toast(t('usage.installedSaved', 'Source saved'), undefined, 'success'); }
    catch (err) { setError(refusal(err)); throw err; }
    finally { setSaving(false); }
  };
  const pageSave = useSettingsSaveEntry({ dirty: edited !== null && edited !== q.data, invalid: unavailable, busy: saving, save, reset: () => { setEdited(null); setError(null); } });
  return (
    <SettingsSection title={t('usage.installedTitle', 'What counts as installed')} description={t('usage.installedSub', 'The usage warning compares installed material with the plan. Choose where installed quantities come from.')}
      notice={<>
        {error && <FormErrorStrip>{error}</FormErrorStrip>}
        {q.isError && <ListState variant="error" quiet title={t('usage.sourceLoadError', 'The installed material source could not be loaded.')} onRetry={() => void q.refetch()} />}
        {q.isPending && <ListState variant="loading" rows={1} />}
      </>}>
      <SettingRow label={t('usage.installedLabel', 'Installed material comes from')}>
        <SelectField disabled={unavailable || saving} label={t('usage.installedLabel', 'Installed material comes from')} hideLabel fullWidth value={value} onChange={(v) => setEdited(v as UsageInstalledSource)}
          options={[{ value: 'site_reports', label: t('usage.installedSiteReports', 'Validated site reports') }, { value: 'stock_issues', label: t('usage.installedStockIssues', 'Storekeeper issues to the work order (less returns)') }]} />
        <SettingsChangedMark changed={pageSave && edited !== null && edited !== q.data} />
        {!pageSave && <Button variant="primary" disabled={unavailable || edited === null || edited === q.data} loading={saving} onClick={() => { void save().catch(() => undefined); }}>{t('usage.installedSave', 'Save source')}</Button>}
      </SettingRow>
    </SettingsSection>
  );
};
