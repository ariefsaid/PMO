import { SettingFieldRow } from '@/src/components/admin/SettingFieldRow';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useSettingsSaveEntry, useSettingsSaveBusy } from '@/src/components/admin/settingsSaveContext';
import { ListState } from '@/src/components/blocks/ListState';
import { InsetSection } from '@/src/components/blocks/RecordSection';
import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useStockErrorText } from '@/src/components/stock/useStockErrorText';
import { parseThreshold } from '@/src/lib/workOrderIssueThreshold';
import { unitCostFieldText } from '@/src/lib/stockFormat';
import { workOrderMaterialProgressRepository } from '@/src/lib/repositories/workOrderMaterialProgress';

/** Admin sets or clears the issued-versus-progress warning threshold (#2674, FR-MIP-023). Empty = off. The database refuses non-Admins. */
export function WorkOrderIssueThresholdPanel({ deferred = false, readOnly = false }: { deferred?: boolean; readOnly?: boolean }) {
  const { t } = useTranslation('stock');
  const pageSaving = useSettingsSaveBusy();
  const errorText = useStockErrorText();
  const qc = useQueryClient();
  const current = useQuery({
    queryKey: ['wo-issue-threshold'],
    queryFn: async () => { const v = await workOrderMaterialProgressRepository.threshold(); return v === null ? '' : unitCostFieldText(String(v)); },
  });
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const value = draft ?? current.data ?? '';
  const parsed = parseThreshold(value);
  const save = useMutation({
    mutationFn: async () => {
      if (!parsed.ok) throw new Error('range');
      return workOrderMaterialProgressRepository.setThreshold(parsed.value);
    },
    onSuccess: async () => { setError(''); setSaved(true); setDraft(null); await Promise.all([qc.invalidateQueries({ queryKey: ['wo-issue-threshold'] }), qc.invalidateQueries({ queryKey: ['wo-material-progress'] })]); },
    onError: (err) => { setSaved(false); setError(errorText(err) || t('siteWork.materialProgress.setting.saveError')); },
  });
  useSettingsSaveEntry(deferred ? { dirty: !readOnly && draft !== null && draft !== current.data, invalid: !parsed.ok, busy: save.isPending, reset: () => { setDraft(null); setError(''); }, save: async () => { if (!readOnly) await save.mutateAsync(); } } : null);
  if (current.isError) return <ListState variant="error" title={t('siteWork.materialProgress.setting.saveError')} onRetry={() => void current.refetch()} />;
  const field = <TextField id="wo-issue-threshold" label={t('siteWork.materialProgress.setting.label')} hideLabel={deferred} helper={deferred ? undefined : t('siteWork.materialProgress.setting.help')}
    inputMode="decimal" value={value} onChange={(v) => { setDraft(v); setSaved(false); setError(''); }}
    error={error || (!parsed.ok ? t('siteWork.materialProgress.setting.range') : undefined)} disabled={current.isPending || readOnly || (deferred && pageSaving)} />;
  const mark = <SettingsChangedMark changed={deferred && draft !== null && draft !== current.data} />;
  if (deferred) return <SettingFieldRow label={t('siteWork.materialProgress.setting.label')} help={t('siteWork.materialProgress.setting.help')} mark={mark}>{field}</SettingFieldRow>;
  return (
    <InsetSection aria-label={t('siteWork.materialProgress.setting.manage')}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (deferred || readOnly || current.isPending || save.isPending) return; setSaved(false); if (!parsed.ok) { setError(t('siteWork.materialProgress.setting.range')); return; } save.mutate(); }}>
        {field}
        {mark}
        {saved && <p role="status" className="text-sm text-muted-foreground">{t('siteWork.materialProgress.setting.saved')}</p>}
        {!deferred && <Button variant="primary" type="submit" disabled={!parsed.ok || save.isPending || current.isPending}>{t('siteWork.materialProgress.setting.save')}</Button>}
      </form>
    </InsetSection>
  );
}
