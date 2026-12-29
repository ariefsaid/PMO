import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { DateField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError, isNoReplyError } from '@/src/lib/classifyMutationError';
import { formatDate } from '@/src/lib/format';
import { useRevenuePlanSettings } from '@/src/hooks/useWorkOrderRevenuePlan';
import { useNonWorkingDateMutations, useNonWorkingDates } from '@/src/hooks/useWorkOrderDailyTarget';

/**
 * Administration › Projects › Non-working dates (#2672, FR-WDT-001..003, migration 1280): dates the organisation does not
 * work (holidays, shutdowns) on top of its working weekdays. A month amount is spread over the remaining working days;
 * editing the list never moves a target already entered. Admin only (`can('manage', 'revenuePlanSettings')`, UX); the
 * non_working_date_add/remove RPCs are the authority (ADR-0016). Shown only while the revenue plan is switched on.
 */
const NonWorkingDatesCard: React.FC = () => {
  const { t } = useTranslation('workOrderRevenuePlan');
  const { toast } = useToast();
  const may = usePermission();
  const settings = useRevenuePlanSettings();
  const on = may('manage', 'revenuePlanSettings') && settings.data?.enabled === true;
  const q = useNonWorkingDates(on);
  const m = useNonWorkingDateMutations();
  const [date, setDate] = useState('');
  const [label, setLabel] = useState('');
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string>();
  const [removing, setRemoving] = useState<string | null>(null);
  const [additions, setAdditions] = useState<{ date: string; label: string }[]>([]);
  const [removals, setRemovals] = useState<{ date: string; label: string | null; createdAt: string }[]>([]);
  const saving = useSettingsSaveBusy();
  const editing = Boolean(date || label);
  const count = additions.length + removals.length + Number(editing);
  const clearInput = () => { setDate(''); setLabel(''); setTried(false); setError(undefined); };
  const removeDate = async (day: { date: string; label: string | null; createdAt: string }) => {
    try {
      await m.remove.mutateAsync({ date: day.date, oldLabel: day.label, createdAt: day.createdAt });
    } catch (err) {
      if (!isNoReplyError(err)) throw err;
      const latest = await q.refetch();
      if (latest.isError || !latest.data) throw err;
      const row = latest.data.find(value => value.date === day.date);
      if (!row) return;
      if (row.label !== day.label || row.createdAt !== day.createdAt) {
        throw new Error(t('nonWorking.changed', 'The non-working date changed; reload and try again.'), { cause: err });
      }
      throw err;
    }
  };
  const shared = useSettingsSaveEntry(on || count > 0 ? {
    dirty: count > 0, count, invalid: !on || editing || q.isError || q.isPending,
    busy: m.add.isPending || m.remove.isPending || m.replace.isPending,
    reset: () => { clearInput(); setAdditions([]); setRemovals([]); setRemoving(null); },
    save: async () => {
      if (!on) return;
      setError(undefined);
      try {
        for (const item of additions) {
          // An explicit replacement keeps the original date present throughout the write.
          const original = removals.find(row => row.date === item.date);
          if (original) {
            try {
              await m.replace.mutateAsync({ date: item.date, oldLabel: original.label, createdAt: original.createdAt, label: item.label });
            } catch (err) {
              if (!isNoReplyError(err)) throw err;
              const latest = await q.refetch();
              const row = latest.data?.find(value => value.date === item.date);
              if (latest.isError || !row || row.createdAt !== original.createdAt || row.label !== (item.label.trim() || null)) throw err;
            }
            setRemovals(days => days.filter(day => day.date !== item.date));
          } else {
            await m.add.mutateAsync(item);
          }
          setAdditions(rows => rows.filter(row => row.date !== item.date));
        }
        for (const day of removals) {
          if (additions.some(item => item.date === day.date)) continue;
          await removeDate(day);
          setRemovals(days => days.filter(value => value.date !== day.date));
        }
      } catch (err) { fail(err); throw err; }
    },
  } : null);
  if (!on) return shared && count > 0
    ? <p role="alert">{t('nonWorking.unavailable', 'Non-working dates are unavailable. Reset to discard your changes or wait for access to return.')}</p>
    : null;
  const rows = new Map<string, { date: string; label: string | null }>((q.data ?? []).map(row => [row.date, row]));
  for (const day of removals) rows.delete(day.date);
  for (const item of additions) rows.set(item.date, item);
  const visible = [...rows.values()].sort((a, b) => a.date.localeCompare(b.date));

  const dateMissing = !/^\d{4}-\d{2}-\d{2}$/.test(date);
  const fail = (err: unknown) => { const { headline, detail } = classifyMutationError(err); setError(detail || headline); };
  const add = async () => {
    setTried(true);
    setError(undefined);
    if (dateMissing || saving) return;
    if (shared) {
      if (rows.has(date)) {
        setError(t('nonWorking.duplicate', 'This date is already on the list.'));
        return;
      }
      if (removals.some(row => row.date === date && (row.label ?? '') === label)) setRemovals(days => days.filter(day => day.date !== date));
      else setAdditions(items => [...items, { date, label }]);
      clearInput();
      return;
    }
    try {
      await m.add.mutateAsync({ date, label });
      setDate(''); setLabel(''); setTried(false);
      toast(t('nonWorking.added', 'Non-working date added'), undefined, 'success');
    } catch (err) { fail(err); }
  };
  const remove = async () => {
    if (!removing || saving) return;
    if (shared) {
      if (additions.some(item => item.date === removing)) setAdditions(items => items.filter(item => item.date !== removing));
      else {
        const original = q.data?.find(row => row.date === removing);
        if (!original) {
          setError(t('nonWorking.changed', 'The non-working date changed; reload and try again.'));
          setRemoving(null);
          return;
        }
        setRemovals(days => [...days, original]);
      }
      setRemoving(null);
      setError(undefined);
      return;
    }
    try {
      const original = q.data?.find(row => row.date === removing);
      if (!original) throw new Error(t('nonWorking.changed', 'The non-working date changed; reload and try again.'));
      await removeDate(original);
      setRemoving(null);
      toast(t('nonWorking.removed', 'Non-working date removed'), undefined, 'success');
    } catch (err) { fail(err); setRemoving(null); }
  };

  return (
    <section id="non-working-dates" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="non-working-dates-heading">
      <div>
      <h2 id="non-working-dates-heading" className="text-group font-semibold tracking-[-0.01em]">{t('nonWorking.title', 'Non-working dates')}</h2>
      <p className="mt-1 max-w-prose text-control text-muted-foreground">{t('nonWorking.helper', 'Dates your organisation does not work, on top of the working days above. A month amount is spread over the other days. Dates you add now do not change targets already entered.')}</p>
      </div><div className="min-w-0"><div className="grid max-w-xl gap-3 sm:grid-cols-[12rem_1fr_auto] sm:items-end">
        <div className="flex min-w-0 flex-col gap-1"><DateField disabled={saving} id="nwd-date" label={t('nonWorking.date', 'Date')} value={date} onChange={setDate} fullWidth
          error={tried && dateMissing ? t('nonWorking.dateRequired', 'Enter a date.') : undefined} /><SettingsChangedMark changed={shared && date !== ''} /></div>
        <div className="flex min-w-0 flex-col gap-1"><TextField disabled={saving} id="nwd-label" label={t('nonWorking.label', 'Label (optional)')} value={label} onChange={setLabel} maxLength={80} /><SettingsChangedMark changed={shared && label !== ''} /></div>
        <Button disabled={saving || (shared && (q.isError || q.isPending))} variant="primary" loading={m.add.isPending} onClick={() => void add()}>{t('nonWorking.add', 'Add date')}</Button>
      </div>
      {shared && editing && !error && <p className="mt-2 text-control text-muted-foreground">{t('nonWorking.stage', 'Add the date to the list or clear both fields before saving.')}</p>}
      {error && <p role="alert" className="mt-2 text-control text-destructive-text">{error}</p>}
      <div className="mt-4">
        {q.isError ? <ListState variant="error" title={t('nonWorking.loadError', 'The non-working dates could not be loaded.')} onRetry={() => void q.refetch()} />
          : q.isPending ? <ListState variant="loading" rows={2} />
          : visible.length === 0 ? <p className="text-control text-muted-foreground" data-testid="nwd-empty">{t('nonWorking.empty', 'No non-working dates. Every working day counts.')}</p>
          : (
            <ul className="max-w-xl divide-y divide-border text-control" data-testid="nwd-list">
              {visible.map((d) => (
                <li key={d.date} className="flex items-center justify-between gap-3 py-2" data-testid={`nwd-${d.date}`}>
                  <span>{formatDate(d.date)}{d.label ? <span className="text-muted-foreground"> · {d.label}</span> : null}</span>
                  <Button disabled={saving} variant="outline" size="sm" onClick={() => setRemoving(d.date)}>{t('nonWorking.remove', 'Remove')}</Button>
                </li>
              ))}
            </ul>
          )}
      </div>
      <ConfirmDialog open={removing !== null} title={t('nonWorking.removeTitle', 'Remove non-working date')}
        description={t('nonWorking.removeBody', 'This date counts as a working day again. Targets already entered do not change.')}
        confirmLabel={t('nonWorking.remove', 'Remove')} loading={m.remove.isPending} onConfirm={() => void remove()} onCancel={() => setRemoving(null)} />
      </div>
    </section>
  );
};
export default NonWorkingDatesCard;
