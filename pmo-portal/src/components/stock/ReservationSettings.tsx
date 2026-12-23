import { SettingFieldRow } from '@/src/components/admin/SettingFieldRow';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useSettingsSaveEntry, useSettingsSaveBusy } from '@/src/components/admin/settingsSaveContext';
import { ListState } from '@/src/components/blocks/ListState';
import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { useReservationRefresh, useReservationSettings } from '@/src/hooks/useStockReservations';
import { stockReservationsRepository as repo, type BorrowMode, type ReservationSettings as Settings } from '@/src/lib/repositories/stockReservations';
import { useStockErrorText } from './useStockErrorText';

const ROLES = ['Engineer', 'Project Manager', 'Finance', 'Executive', 'Admin'] as const;

/** How borrowing from a reservation is handled and who approves it (#2693). Reservations themselves are on for everyone (#2746). Renders nothing until the setting has been read, so a screen without it shows no new control. */
export const ReservationSettings: React.FC<{ deferred?: boolean; readOnly?: boolean }> = ({ deferred = false, readOnly = false }) => {
  const { t } = useTranslation('stock');
  const pageSaving = useSettingsSaveBusy();
  const locked = readOnly || (deferred && pageSaving);
  const q = useReservationSettings();
  const refresh = useReservationRefresh();
  const errorText = useStockErrorText();
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Settings | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: (s: Settings) => repo.setSettings(s),
    onSuccess: async () => { setError(''); await refresh(); },
    onError: (err) => setError(errorText(err)),
  });
  useSettingsSaveEntry(deferred ? { dirty: !readOnly && draft !== null && JSON.stringify(draft) !== JSON.stringify(q.data), invalid: Boolean(draft?.borrowRole && !draft.borrowLabel?.trim()), busy: change.isPending, reset: () => { setDraft(null); setLabel(null); setError(''); }, save: async () => { if (draft && !readOnly) { await change.mutateAsync({ ...draft, borrowLabel: draft.borrowLabel?.trim() ?? null }); setDraft(null); setLabel(null); } } } : null);
  if (q.isError) return <ListState variant="error" title={t('transferSettings.loadError')} onRetry={() => void q.refetch()} />;
  if (!q.data) return null;
  const s = draft ?? q.data;
  const shownLabel = label ?? s.borrowLabel ?? '';
  const apply = (patch: Partial<Settings>) => { if (deferred) setDraft({ ...s, ...patch }); else change.mutate({ ...s, ...patch }); };
  return (
    <>
      <SettingFieldRow label={t('reservations.settings.mode')} help={t('reservations.settings.modeHelp')} mark={<SettingsChangedMark changed={deferred && draft !== null && draft.borrowMode !== q.data.borrowMode} />}>
        <SelectField label={t('reservations.settings.mode')} hideLabel fullWidth disabled={locked} value={s.borrowMode} onChange={(v) => apply({ borrowMode: v as BorrowMode })}
          options={[{ value: 'approve', label: t('reservations.settings.modeApprove') }, { value: 'warn', label: t('reservations.settings.modeWarn') }]} />
      </SettingFieldRow>
      <SettingFieldRow label={t('reservations.settings.role')} help={t('reservations.settings.roleHelp')} mark={<SettingsChangedMark changed={deferred && draft !== null && draft.borrowRole !== q.data.borrowRole} />}>
        <SelectField label={t('reservations.settings.role')} hideLabel fullWidth disabled={locked} value={s.borrowRole ?? ''} placeholder={t('reservations.settings.roleNone')}
          onChange={(v) => apply({ borrowRole: v || null, borrowLabel: v ? (s.borrowLabel ?? t('reservations.settings.labelDefault')) : null })}
          options={ROLES.map((r) => ({ value: r, label: r }))} />
      </SettingFieldRow>
      {s.borrowRole && (
        <SettingFieldRow label={t('reservations.settings.label')} mark={<SettingsChangedMark changed={deferred && draft !== null && draft.borrowLabel !== q.data.borrowLabel} />}>
          <TextField label={t('reservations.settings.label')} hideLabel disabled={locked} value={shownLabel} onChange={(v) => { setLabel(v); if (deferred) apply({ borrowLabel: v }); }}
            onBlur={() => { if (!deferred && label !== null && label.trim() && label.trim() !== s.borrowLabel) apply({ borrowLabel: label.trim() }); }} />
        </SettingFieldRow>
      )}
      {error && <p role="alert" className="px-4 py-3 text-control text-destructive-text">{error}</p>}
    </>
  );
};
