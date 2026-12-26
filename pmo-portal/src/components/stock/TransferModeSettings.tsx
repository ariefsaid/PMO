import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useSettingsSaveBusy } from '@/src/components/admin/settingsSaveContext';
import { useStockSettingDraft } from './useStockSettingDraft';
import { SettingFieldRow } from '@/src/components/admin/SettingFieldRow';
import { SelectField } from '@/src/components/blocks/fields';
import { ListState } from '@/src/components/blocks/ListState';
import { useStockErrorText } from '@/src/components/stock/useStockErrorText';
import { useStockTransfers, useTransferRefresh, useTransferSettings } from '@/src/hooks/useStockTransfers';
import { stockTransfersRepository as repo, type HandoverScope, type ProofTiming, type TransferMode } from '@/src/lib/repositories/stockTransfers';

/**
 * Admin: one-step or two-step stock transfers, and when proof is demanded (#2690). One-step stays the default: two-step adds a receive
 * step, quality checks and proof before a transfer posts. It sits inside the Stock module card in Administration (#2746); the setter still
 * refuses while transfers are in flight or an ERP owns the stock.
 */
export const TransferModeSettings: React.FC<{ deferred?: boolean; readOnly?: boolean }> = ({ deferred = false, readOnly = false }) => {
  const { t } = useTranslation('stock');
  const pageSaving = useSettingsSaveBusy();
  const locked = readOnly || (deferred && pageSaving);
  const settings = useTransferSettings();
  const errorText = useStockErrorText();
  const refresh = useTransferRefresh();
  const sent = useStockTransfers('Sent', settings.data?.mode === 'two_step');   // a refused switch says how many transfers are in transit
  const [error, setError] = useState('');
  const change = useMutation({
    mutationFn: (fn: () => Promise<void>) => fn(),
    onSuccess: async () => { setError(''); await refresh(); },
    onError: (err) => setError(errorText(err)),
  });
  const mode = useStockSettingDraft(settings.data?.mode, deferred && !readOnly, repo.settings.setMode, refresh, errorText);
  const timing = useStockSettingDraft(settings.data?.proofTiming, deferred && !readOnly, repo.settings.setTiming, refresh, errorText);
  const scope = useStockSettingDraft(settings.data?.handoverScope, deferred && !readOnly, repo.settings.setScope, refresh, errorText);
  const photos = useStockSettingDraft(settings.data?.receiptPhotosRequired, deferred && !readOnly, repo.settings.setReceiptPhotos, refresh, errorText);
  if (settings.isError) {
    return <ListState variant="error" title={t('transferSettings.loadError', 'Stock transfer settings could not be loaded.')} onRetry={() => void settings.refetch()} />;
  }
  if (!settings.data) return null;
  const fields: { key: string; label: string; help: string; value: string; error?: string; dirty: boolean; onChange: (v: string) => void; options: { value: string; label: string }[] }[] = [
    { key: 'mode', label: t('transferSettings.mode'), help: t('transferSettings.modeHelp'), value: mode.value ?? settings.data.mode, error: mode.error, dirty: mode.dirty, onChange: (v) => {
        const inTransit = (sent.data ?? []).length;
        if (v === 'one_step' && inTransit > 0) { setError(t('transferSettings.inTransit', { count: inTransit })); return; }
        if (deferred) mode.set(v as TransferMode); else change.mutate(() => repo.settings.setMode(v as TransferMode));
      }, options: [{ value: 'one_step', label: t('transferSettings.oneStep') }, { value: 'two_step', label: t('transferSettings.twoStep') }] },
    { key: 'timing', label: t('transferSettings.timing'), help: t('transferSettings.timingHelp'), value: timing.value ?? settings.data.proofTiming, error: timing.error, dirty: timing.dirty, onChange: (v) => deferred ? timing.set(v as ProofTiming) : change.mutate(() => repo.settings.setTiming(v as ProofTiming)),
      options: [{ value: 'before_posting', label: t('transferSettings.beforePosting') }, { value: 'may_follow', label: t('transferSettings.mayFollow') }] },
    { key: 'scope', label: t('transferSettings.scope'), help: t('transferSettings.scopeHelp'), value: scope.value ?? settings.data.handoverScope, error: scope.error, dirty: scope.dirty, onChange: (v) => deferred ? scope.set(v as HandoverScope) : change.mutate(() => repo.settings.setScope(v as HandoverScope)),
      options: [{ value: 'transfers', label: t('transferSettings.scopeTransfers') }, { value: 'transfers_and_issues', label: t('transferSettings.scopeIssues') }] },
    { key: 'photos', label: t('transferSettings.receiptPhotos'), help: t('transferSettings.receiptPhotosHelp'), value: (photos.value ?? settings.data.receiptPhotosRequired) ? 'required' : 'optional', error: photos.error, dirty: photos.dirty, onChange: (v) => deferred ? photos.set(v === 'required') : change.mutate(() => repo.settings.setReceiptPhotos(v === 'required')),
      options: [{ value: 'required', label: t('transferSettings.receiptPhotosRequired') }, { value: 'optional', label: t('transferSettings.receiptPhotosOptional') }] },
  ];
  return (
    <>
      {fields.map((f) => (
        <SettingFieldRow key={f.key} label={f.label} help={f.help} mark={<SettingsChangedMark changed={f.dirty} />}>
          <SelectField label={f.label} hideLabel fullWidth value={f.value} disabled={locked} error={f.error} onChange={f.onChange} options={f.options} />
        </SettingFieldRow>
      ))}
      {error && <p role="alert" className="px-4 py-3 text-control text-destructive-text">{error}</p>}
    </>
  );
};
