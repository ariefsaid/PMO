import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NumberField } from '@/src/components/blocks/fields';
import { SettingSwitch } from '@/src/components/admin/SettingSwitch';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { FieldError } from '@/src/components/blocks/form';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useBillingPlanSettings, useSaveDoneNotClaimedReminder } from '@/src/hooks/useBillingPlan';

/**
 * #2675: the reminder about work that is done but not claimed: a switch (off by default; the reminder is information) and the day limit
 * after which a line is flagged (empty = no limit, nothing flagged). It sits inside the Billing extras module card (#2746) as well as in the plan settings dialog Finance uses. Admin and
 * Finance may write it (`set_billing_plan_reminder` is the authority, ADR-0016); this card is Admin-only, the dialog is not.
 */
export const DoneNotClaimedReminder: React.FC = () => {
  const { t } = useTranslation('finance');
  const q = useBillingPlanSettings();
  const save = useSaveDoneNotClaimedReminder();
  const [reminder, setReminder] = useState<boolean | null>(null);
  const [days, setDays] = useState<string | null>(null);
  const stored = q.data;
  const initialDays = stored?.doneNotClaimedAfterDays == null ? '' : String(stored.doneNotClaimedAfterDays);
  const shownOn = reminder ?? stored?.reminderOn ?? false;
  const shownDays = days ?? initialDays;
  const trimmed = shownDays.trim();
  const value = trimmed === '' ? null : Number(trimmed);
  const bad = trimmed !== '' && !(/^\d+$/.test(trimmed) && value !== null && value >= 1 && value <= 3650);
  const dirty = (reminder !== null && reminder !== stored?.reminderOn) || (days !== null && days !== initialDays);
  const clear = () => { setReminder(null); setDays(null); };
  // On the Administration page the change waits for the one Save bar; in the plan dialog it keeps its own button.
  const held = useSettingsSaveEntry(stored ? { dirty, invalid: bad, busy: save.isPending, reset: clear, save: async () => { await save.mutateAsync({ reminderOn: shownOn, afterDays: value }); clear(); } } : null);
  if (q.isError) return <ListState variant="error" title={t('billingPlan.settings.reminderLoadError', 'The reminder setting could not be loaded.')} onRetry={() => void q.refetch()} />;
  if (!stored) return <ListState variant="loading" rows={1} />;
  const err = save.isError ? classifyMutationError(save.error) : null;
  return (
    <div className="space-y-3">
      <SettingSwitch controlPosition="end" checked={shownOn} onChange={setReminder}
        label={t('billingPlan.settings.reminder', 'Remind me about work that is done but not claimed')}
        consequence={t('billingPlan.settings.reminderHelp', 'Information only. Off by default. Holding a claim to next month can be deliberate.')}
        mark={held ? <SettingsChangedMark changed={reminder !== null && reminder !== stored.reminderOn} /> : undefined} />
      <NumberField id="plan-after-days" label={t('billingPlan.settings.afterDays', 'Flag after (days)')} value={shownDays} onChange={setDays}
        error={bad ? t('billingPlan.settings.afterDaysBad', 'Enter a whole number of days from 1 to 3650.') : undefined}
        helper={t('billingPlan.settings.afterDaysHelp', 'Lines accepted longer ago than this are flagged. Leave empty for no limit; with no limit nothing is flagged.')} fullWidth />
      {err && <FieldError>{err.detail || err.headline}</FieldError>}
      {!held && <Button variant="primary" size="sm" disabled={!dirty || bad} loading={save.isPending}
        onClick={() => save.mutate({ reminderOn: shownOn, afterDays: value }, { onSuccess: () => { setReminder(null); setDays(null); } })}>
        {t('billingPlan.settings.reminderSave', 'Save reminder')}
      </Button>}
    </div>
  );
};
