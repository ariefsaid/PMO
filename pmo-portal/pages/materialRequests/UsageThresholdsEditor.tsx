import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { materialRequestRepository as repo, parseUsageThresholds } from '@/src/lib/repositories/materialRequests';
import { useUsageThresholds } from '@/src/hooks/useUsageThresholds';
import { useRefusalText } from './useMaterialRequestText';

const text = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));

/** #2686: the Admin sets two usage thresholds (percent of plan). Empty = off, which is every organisation's default. */
export const UsageThresholdsEditor: React.FC = () => {
  const { t } = useTranslation('materialRequests');
  const { toast } = useToast();
  const refusal = useRefusalText();
  const { thresholds, reload, isPending, isError } = useUsageThresholds();
  const unavailable = isPending || isError;
  const [first, setFirst] = useState<string | null>(null);
  const [second, setSecond] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savedFirst = text(thresholds?.pct1);
  const savedSecond = text(thresholds?.pct2);
  const a = first ?? savedFirst;
  const b = second ?? savedSecond;
  const parsed = parseUsageThresholds(a, b);
  const dirty = (first !== null && a !== savedFirst) || (second !== null && b !== savedSecond);
  const save = async () => {
    if (!parsed.ok || unavailable) return;
    setError(null); setSaving(true);
    try { await repo.setUsageThresholds(parsed.value); reload(); setFirst(null); setSecond(null); toast(t('usage.saved', 'Usage warnings saved'), undefined, 'success'); }
    catch (err) { setError(refusal(err)); throw err; }
    finally { setSaving(false); }
  };
  const rangeError = dirty && !parsed.ok && parsed.error === 'range' ? t('usage.invalidRange', 'Enter a percentage from 1 to 1000.') : undefined;
  const orderError = dirty && !parsed.ok && parsed.error === 'order' ? t('usage.invalidOrder', 'The second warning must be higher than the first.') : undefined;
  const pageSave = useSettingsSaveEntry({ dirty, invalid: unavailable || !parsed.ok, busy: saving, save, reset: () => { setFirst(null); setSecond(null); setError(null); } });
  return (
    <SettingsSection id="usage-warnings" title={t('usage.title', 'Usage warnings')} description={t('usage.sub', "Warn when a work order's material use reaches these percentages of plan. Leave a field empty to switch that warning off. Warnings never block a request. The first warning also tells the work order's site engineer when installed material reaches it.")}
      notice={<>
        {error && <FormErrorStrip>{error}</FormErrorStrip>}
        {isError && <ListState variant="error" quiet title={t('usage.thresholdLoadError', 'Usage warning thresholds could not be loaded.')} onRetry={reload} />}
        {isPending && <ListState variant="loading" rows={1} />}
      </>}>
      <SettingRow label={t('usage.first', 'First warning (% of plan)')}>
        <TextField disabled={unavailable || saving} label={t('usage.first', 'First warning (% of plan)')} hideLabel inputMode="decimal" value={a} onChange={setFirst} error={rangeError} />
        <SettingsChangedMark changed={pageSave && first !== null && a !== savedFirst} />
      </SettingRow>
      <SettingRow label={t('usage.second', 'Second warning (% of plan)')}>
        <TextField disabled={unavailable || saving} label={t('usage.second', 'Second warning (% of plan)')} hideLabel inputMode="decimal" value={b} onChange={setSecond} error={rangeError ?? orderError} />
        <SettingsChangedMark changed={pageSave && second !== null && b !== savedSecond} />
        {!pageSave && <Button variant="primary" disabled={unavailable || !dirty || !parsed.ok} loading={saving} onClick={() => { void save().catch(() => undefined); }}>{t('usage.save', 'Save warnings')}</Button>}
      </SettingRow>
    </SettingsSection>
  );
};
