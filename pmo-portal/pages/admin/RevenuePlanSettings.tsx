import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatWeekday } from '@/src/lib/format';
import { useRevenuePlanSettings, useSetRevenuePlanSettings } from '@/src/hooks/useWorkOrderRevenuePlan';

/**
 * Administration › Projects › Revenue plan (#2671, FR-WRP-001, migration 1275): the weekdays a month amount is spread over. The plan
 * itself is on for everyone (#2746) and hidden with the Billing extras module. Admin only (`can('manage', 'revenuePlanSettings')`, UX);
 * the set_revenue_plan_settings RPC is the authority (ADR-0016).
 */
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

const RevenuePlanSettings: React.FC = () => {
  const { t } = useTranslation('workOrderRevenuePlan');
  const { toast } = useToast();
  const may = usePermission();
  const q = useRevenuePlanSettings();
  const m = useSetRevenuePlanSettings();
  const [draft, setDraft] = useState<{ enabled: boolean; weekdays: number[] } | null>(null);
  const [error, setError] = useState<string>();
  const canManage = may('manage', 'revenuePlanSettings');
  const section = React.useContext(SettingsSaveContext);

  // 1 January 2024 was a Monday, so ISO weekday n is day n of that January (noon UTC keeps the day in every zone).
  const dayName = (iso: number) => formatWeekday(new Date(Date.UTC(2024, 0, iso, 12)));
  const current = draft ?? (q.data ? { enabled: q.data.enabled, weekdays: q.data.workingWeekdays } : null);
  const save = async () => {
    if (!current) return;
    setError(undefined);
    try {
      await m.mutateAsync({ enabled: current.enabled, weekdays: [...current.weekdays].sort() });
      setDraft(null);
      if (!section) toast(t('settings.saved', 'Revenue plan settings saved'), undefined, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(detail || headline);
      if (section) throw err;
    }
  };
  const changed = draft !== null && [...draft.weekdays].sort().join(',') !== [...(q.data?.workingWeekdays ?? [])].sort().join(',');
  useSettingsSaveEntry(canManage ? {
    dirty: changed,
    invalid: !current || current.weekdays.length === 0,
    busy: m.isPending,
    reset: () => { setDraft(null); setError(undefined); },
    save,
  } : null);
  if (!canManage) return null;

  return (
    <section id="revenue-plan-settings" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="revenue-plan-settings-heading">
      <div>
      <h2 id="revenue-plan-settings-heading" className="text-group font-semibold tracking-[-0.01em]">{t('settings.title', 'Revenue plan')}</h2>
      <p className="mt-1 max-w-prose text-control text-muted-foreground">{t('settings.helper', 'Plan each work order\'s revenue by date and read it against validated daily revenue. Nothing already entered changes.')}</p>
      </div><div className="min-w-0">
      {q.isError && !q.data ? <ListState variant="error" title={t('settings.loadError', 'The setting could not be loaded.')} onRetry={() => void q.refetch()} />
        : !current ? <ListState variant="loading" rows={2} />
        : (
          <div className="mt-4 space-y-4">
            <fieldset className="space-y-2">
              <legend className="text-control font-medium">{t('settings.weekdays', 'Working days')}</legend>
              <p className="text-control text-muted-foreground">{t('settings.weekdaysHelp', 'A month amount is spread evenly over these weekdays.')}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {WEEKDAYS.map((d) => (
                  <Checkbox disabled={m.isPending || section?.saving} key={d} checked={current.weekdays.includes(d)} label={dayName(d)} className="min-h-11"
                    onChange={(v) => setDraft({ ...current, weekdays: v ? [...current.weekdays, d] : current.weekdays.filter((x) => x !== d) })}>
                    {dayName(d)}
                  </Checkbox>
                ))}
              </div>
            </fieldset>
            {error && <p role="alert" className="text-control text-destructive-text">{error}</p>}
            {section && changed && <p className="text-control text-muted-foreground">{t('administration:pageSave.changed', 'Changed')}</p>}
            {!section && <Button variant="primary" disabled={!draft || current.weekdays.length === 0} loading={m.isPending} onClick={() => void save()}>{t('settings.save', 'Save')}</Button>}
          </div>
        )}</div>
    </section>
  );
};
export default RevenuePlanSettings;
