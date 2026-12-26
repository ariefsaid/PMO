import { SettingFieldRow } from '@/src/components/admin/SettingFieldRow';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SwitchState } from '@/src/components/admin/SwitchState';
import { Switch } from '@/src/components/blocks/Switch';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { ListState } from '@/src/components/blocks/ListState';
import { SelectField } from '@/src/components/blocks/fields';
import { useSettingsSaveEntry, useSettingsSaveBusy } from '@/src/components/admin/settingsSaveContext';
import { useConsumableFlags, useDsrStockMutations, useDsrStockSettings } from '@/src/hooks/useDsrStockIssue';
import { FIRST_TABLE_ROWS, useFirstRows } from '@/src/hooks/useFirstRows';
import { useStockErrorText } from './useStockErrorText';
import { useStockSettingDraft } from './useStockSettingDraft';

type SetConsumable = ReturnType<typeof useDsrStockMutations>['setConsumable'];

function ConsumableRow({ id, name, checked, deferred, readOnly, setConsumable, errorText }: { id: string; name: string; checked: boolean; deferred: boolean; readOnly: boolean; setConsumable: SetConsumable; errorText: (err: unknown) => string }) {
  const pageSaving = useSettingsSaveBusy();
  const locked = readOnly || (deferred && pageSaving);
  const row = useStockSettingDraft(checked, deferred && !readOnly, (value) => setConsumable.mutateAsync({ itemId: id, consumable: value }), async () => {}, errorText);
  return <li><Checkbox label={name} disabled={locked} checked={row.value ?? checked} onChange={(c) => deferred ? row.set(c === true) : setConsumable.mutate({ itemId: id, consumable: c === true })}>{name}</Checkbox><SettingsChangedMark changed={row.dirty} />{row.error && <p role="alert">{row.error}</p>}</li>;
}

/** The Admin switch for daily report stock issues, with item-level consumable flags. */
export const DsrStockIssueSetting: React.FC<{ deferred?: boolean; readOnly?: boolean }> = ({ deferred = false, readOnly = false }) => {
  const { t } = useTranslation('stock');
  const pageSaving = useSettingsSaveBusy();
  const locked = readOnly || (deferred && pageSaving);
  const errorText = useStockErrorText();
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<{ enabled: boolean; items: 'all' | 'consumables' } | null>(null);
  const q = useDsrStockSettings(true, deferred);
  const shown = draft ?? q.data;
  const flags = useConsumableFlags(shown?.enabled === true && shown.items === 'consumables');
  const { setSettings, setConsumable } = useDsrStockMutations();
  const shownItems = useFirstRows((flags.data ?? []).length, FIRST_TABLE_ROWS);
  useSettingsSaveEntry(deferred ? { dirty: !readOnly && draft !== null && JSON.stringify(draft) !== JSON.stringify(q.data), reset: () => { setDraft(null); setError(''); }, save: async () => {
    if (!draft || readOnly) return;
    try { await setSettings.mutateAsync(draft); setDraft(null); setError(''); } catch (e) { setError(errorText(e)); throw e; }
  } } : null);
  if (q.isError) return <ListState variant="error" title={t('transferSettings.loadError')} onRetry={() => void q.refetch()} />;
  if (shown === undefined) return null;
  const apply = (enabled: boolean, items: 'all' | 'consumables') => deferred ? setDraft({ enabled, items }) : setSettings.mutate({ enabled, items }, { onSuccess: () => setError(''), onError: (e) => setError(errorText(e)) });
  return <>
    <SettingFieldRow label={t('dsrIssue.setting')} help={t('dsrIssue.settingHelp')} mark={<SettingsChangedMark changed={deferred && draft !== null && draft.enabled !== q.data?.enabled} />}>
      <span className="flex items-center gap-3"><Switch label={t('dsrIssue.setting')} disabled={locked} checked={shown.enabled} onChange={(c) => apply(c, shown.items)} /><SwitchState checked={shown.enabled} /></span>
    </SettingFieldRow>
    {shown.enabled && <SettingFieldRow label={t('dsrIssue.items')} mark={<SettingsChangedMark changed={deferred && draft !== null && draft.items !== q.data?.items} />}>
      <SelectField label={t('dsrIssue.items')} hideLabel fullWidth disabled={locked} value={shown.items} onChange={(v) => apply(true, v as 'all' | 'consumables')} options={[{ value: 'all', label: t('dsrIssue.itemsAll') }, { value: 'consumables', label: t('dsrIssue.itemsConsumables') }]} />
    </SettingFieldRow>}
    <div hidden={!shown.enabled || shown.items !== 'consumables'} className="px-4 py-4">{flags.isError ? <ListState variant="error" title={t('transferSettings.loadError')} onRetry={() => void flags.refetch()} /> : <ul className="max-h-64 space-y-1 overflow-y-auto" aria-label={t('dsrIssue.flagList')}>{(flags.data ?? []).slice(0, shownItems).map((item) => <ConsumableRow setConsumable={setConsumable} errorText={errorText} key={item.id} id={item.id} name={`${item.name} · ${item.code}`} checked={item.consumable} deferred={deferred} readOnly={readOnly} />)}</ul>}</div>
    {error && <p role="alert" className="px-4 py-3 text-control text-destructive-text">{error}</p>}
  </>;
};
