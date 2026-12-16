import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NumberField } from '@/src/components/blocks/fields';
import { CurrencyAmountField } from '@/src/components/blocks/fields/CurrencyAmountField';
import { useGoverningCurrency } from '@/src/hooks/useGoverningCurrency';
import { Switch } from '@/src/components/blocks/Switch';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, FormSection, type SubmitError } from '@/src/components/blocks/form';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatMoneyInputValue, formatMonthYearShort, parseMoneyInput } from '@/src/lib/format';
import { useSaveBillingPlanSettings } from '@/src/hooks/useBillingPlan';
import type { PlanSettings } from '@/src/lib/db/billingPlan';

/**
 * #2682 — the plan's settings, for Admin and Finance (the database enforces it; the control is hidden for everyone else): the default
 * monthly target and its currency, a target for the month on screen, and the done-not-claimed reminder switch (off by default; the
 * reminder itself is information), and the day limit after which a line is flagged (#2675; empty = no limit, nothing flagged).
 */
const asInput = (n: number | null) => (n === null ? '' : formatMoneyInputValue(n));

export const BillingPlanSettingsModal: React.FC<{
  settings: PlanSettings;
  month: string;
  onClose: () => void;
}> = ({ settings, month, onClose }) => {
  const { t } = useTranslation('finance');
  const save = useSaveBillingPlanSettings();
  const existingMonth = settings.monthTargets.find((m) => m.month === month)?.target ?? null;
  const [target, setTarget] = useState(asInput(settings.monthlyTarget));
  // An existing target keeps its currency exactly; a first target takes the organisation's once it has resolved. Never typed, never a placeholder.
  const governing = useGoverningCurrency({ existing: settings.targetCurrency });
  const currency = governing.status === 'ready' ? governing.currency : null;
  const currencyText = { loading: t('billingPlan.settings.currencyLoading', 'Loading the currency. You can enter the target; saving waits.'), unavailable: t('billingPlan.settings.currencyUnavailable', 'The currency could not be loaded. Your target is kept.'),
    retry: t('billingPlan.settings.currencyRetry', 'Try again'), other: '', choose: '', back: '', otherLabel: t('billingPlan.settings.currency', 'Currency') };
  const [monthTarget, setMonthTarget] = useState(asInput(existingMonth));
  const [reminder, setReminder] = useState(settings.reminderOn);
  const initialDays = settings.doneNotClaimedAfterDays == null ? '' : String(settings.doneNotClaimedAfterDays);
  const [days, setDays] = useState(initialDays);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [tried, setTried] = useState(false);

  const parse = (raw: string): { value: number | null; bad: boolean } => {
    if (raw.trim() === '') return { value: null, bad: false };
    const v = parseMoneyInput(raw);
    return { value: v, bad: v === null || v < 0 };
  };
  const t1 = parse(target);
  const t2 = parse(monthTarget);
  const needsCurrency = (t1.value !== null || t2.value !== null) && currency === null;
  const daysTrim = days.trim();
  const daysValue = daysTrim === '' ? null : Number(daysTrim);
  const daysBad = daysTrim !== '' && !(/^\d+$/.test(daysTrim) && daysValue !== null && daysValue >= 1 && daysValue <= 3650);
  const invalid = t1.bad || t2.bad || needsCurrency || daysBad;
  const monthLabel = formatMonthYearShort(month);
  const dirty = target !== asInput(settings.monthlyTarget) || monthTarget !== asInput(existingMonth) || reminder !== settings.reminderOn || days !== initialDays;

  const badMsg = t('billingPlan.settings.badAmount', 'Enter an amount of zero or more.');
  return (
    <EntityFormModal
      open
      title={t('billingPlan.settings.title', 'Plan settings')}
      submitLabel={t('billingPlan.settings.save', 'Save settings')}
      onClose={onClose}
      dirty={dirty}
      loading={save.isPending}
      submitError={submitError}
      onSubmit={(e: React.FormEvent) => {
        e.preventDefault();
        setTried(true);
        if (invalid) return;
        setSubmitError(null);
        const hasTarget = t1.value !== null;
        save.mutate({
          monthlyTarget: t1.value,
          targetCurrency: (hasTarget || t2.value !== null) && currency !== null ? currency : (settings.targetCurrency ?? null),
          reminderOn: reminder,
          afterDays: daysValue,
          month: monthTarget.trim() === '' && existingMonth === null ? undefined : { month, target: t2.value },
        }, {
          onSuccess: onClose,
          onError: (err) => setSubmitError(classifyMutationError(err)),
        });
      }}
    >
      <FormSection legend={t('billingPlan.settings.targetLegend', 'Monthly target')}>
        <FormGrid>
          <CurrencyAmountField id="plan-target" label={t('billingPlan.settings.target', 'Default monthly target')} value={target} onChange={setTarget} governing={governing} text={currencyText}
            error={tried && t1.bad ? badMsg : tried && needsCurrency ? t('billingPlan.settings.currencyNeeded', 'The currency is not loaded yet. Wait for it, then save.') : undefined}
            helper={t('billingPlan.settings.targetHelp', 'Leave empty for no target.')} fullWidth />
          <NumberField id="plan-month-target" label={t('billingPlan.settings.monthTarget', { defaultValue: 'Target for {{month}}', month: monthLabel })} localeAware prefix={currency ?? undefined}
            value={monthTarget} onChange={setMonthTarget} error={tried && t2.bad ? badMsg : undefined}
            helper={t('billingPlan.settings.monthTargetHelp', 'Overrides the default for this month. Empty uses the default.')} fullWidth />
        </FormGrid>
      </FormSection>
      <FormSection legend={t('billingPlan.settings.reminderLegend', 'Reminder')}>
        <div className="flex items-start gap-3">
          <Switch checked={reminder} onChange={setReminder} labelledBy="plan-reminder-label" describedBy="plan-reminder-help" />
          <div>
            <p id="plan-reminder-label" className="text-control font-medium">{t('billingPlan.settings.reminder', 'Remind me about work that is done but not claimed')}</p>
            <p id="plan-reminder-help" className="text-control text-muted-foreground">
              {t('billingPlan.settings.reminderHelp', 'Information only. Off by default. Holding a claim to next month can be deliberate.')}
            </p>
          </div>
        </div>
        <FormGrid>
          <NumberField id="plan-after-days" label={t('billingPlan.settings.afterDays', 'Flag after (days)')} value={days} onChange={setDays}
            error={tried && daysBad ? t('billingPlan.settings.afterDaysBad', 'Enter a whole number of days from 1 to 3650.') : undefined}
            helper={t('billingPlan.settings.afterDaysHelp', 'Lines accepted longer ago than this are flagged. Leave empty for no limit; with no limit nothing is flagged.')} fullWidth />
        </FormGrid>
      </FormSection>
    </EntityFormModal>
  );
};
