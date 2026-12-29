import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Switch } from '@/src/components/blocks/Switch';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { AuthContext } from '@/src/auth/AuthContext';
import { isLightRoleKey } from '@/src/auth/lightAccount';
import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { OrgSwitchSetting } from '@/src/components/admin/OrgSwitchSetting';
import { useScheduledReportsAccess } from '@/src/hooks/useScheduledReportsAccess';
import { scheduledReportsRepository } from '@/src/lib/repositories/scheduledReports';
import { formatWallTime } from '@/src/lib/format';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { validScheduleTiming, type ReportKind, type ScheduledReport, type ScheduledReportInput } from '@/src/lib/db/scheduledReports';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { ScheduledReportFields } from './ScheduledReportFields';

// Register rows independently so a successful write is never repeated on retry.
function PendingSchedule({ reset, write, invalid }: { invalid: boolean; reset: () => void; write: () => Promise<void> }) {
  useSettingsSaveEntry({ dirty: true, invalid, reset, save: write });
  return null;
}

const KEY = ['scheduledReports'] as const;
const OPTIONS_KEY = ['scheduledReportRecipients'] as const;
const BLANK: ScheduledReportInput = {
  id: null, name: '', kind: 'daily_progress', frequency: 'daily', weekday: null, sendTime: '08:00',
  recipientUserIds: [], recipientRoles: [], enabled: true,
};

/**
 * Scheduled reports (#2714, TC-PC-19). Admin always manages; an active Project Control Manager manages the kinds that role reads
 * when `pcm_scheduled_reports_enabled` is on, and only the schedules that role created. UX only: the RPCs (2580) re-check the role,
 * the schedule's managing role and the recipient read rules.
 */
export const ScheduledReportsSetting: React.FC<{ standalone?: boolean }> = ({ standalone = false }) => {
  const { t } = useTranslation('emailNotifications');
  const roleName = useBuiltInRoleName();
  const { toast } = useToast();
  const qc = useQueryClient();
  const auth = React.useContext(AuthContext);
  const { canManage, isAdmin, canEditRow } = useScheduledReportsAccess();
  const [draft, setDraft] = React.useState<ScheduledReportInput | null>(null);
  const [archiving, setArchiving] = React.useState<ScheduledReport | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const kindLabel: Record<ReportKind, string> = {
    daily_progress: t('scheduled.kinds.daily_progress', 'Daily progress summary'),
    overdue_tasks: t('scheduled.kinds.overdue_tasks', 'Overdue tasks'),
  };
  const dayLabel: Record<number, string> = {
    1: t('scheduled.days.1', 'Monday'), 2: t('scheduled.days.2', 'Tuesday'), 3: t('scheduled.days.3', 'Wednesday'),
    4: t('scheduled.days.4', 'Thursday'), 5: t('scheduled.days.5', 'Friday'), 6: t('scheduled.days.6', 'Saturday'), 7: t('scheduled.days.7', 'Sunday'),
  };

  const query = useQuery({ queryKey: KEY, queryFn: () => scheduledReportsRepository.list(), enabled: canManage });
  // The names are also on the rows (#3854), so they are read as soon as a listed report goes to a person.
  const people = useQuery({ queryKey: OPTIONS_KEY, queryFn: () => scheduledReportsRepository.recipientOptions(), enabled: canManage && (draft !== null || Boolean(query.data?.some((r) => r.recipientUserIds.length > 0))) });
  const onError = (err: unknown) => {
    const { detail } = classifyMutationError(err, {});
    toast(t('saveError', 'The change was not saved'), detail, 'warning');
  };
  const refresh = () => qc.invalidateQueries({ queryKey: KEY });
  const save = useMutation({
    mutationFn: (v: ScheduledReportInput) => scheduledReportsRepository.save(v),
    onSuccess: () => { setDraft(null); setError(null); return refresh(); },
    onError: (err) => setError(classifyMutationError(err, {}).detail ?? t('saveError', 'The change was not saved')),
  });
  const toggle = useMutation({
    mutationFn: (v: { id: string; enabled: boolean }) => scheduledReportsRepository.setEnabled(v.id, v.enabled),
    onSuccess: refresh, onError,
  });
  const archive = useMutation({
    mutationFn: (id: string) => scheduledReportsRepository.archive(id),
    onSuccess: () => { setArchiving(null); return refresh(); }, onError,
  });

  const context = React.useContext(SettingsSaveContext);
  const shared = context !== null && (standalone || context.administration);
  const busy = shared && context.saving;
  const [changes, setChanges] = React.useState<Record<string, boolean | 'archive'>>({});
  const [failed, setFailed] = React.useState<Record<string, boolean>>({});
  const stage = (id: string, value?: boolean | 'archive') => {
    setFailed((prev) => ({ ...prev, [id]: false }));
    setChanges((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[id];
      else next[id] = value;
      return next;
    });
  };
  const reports = query.data ?? [];
  // A Project Control Manager may name only people who can read the report (no field account). One a schedule already carries
  // (an Admin added them) is neither shown nor sent back, so the manager never holds a recipient they cannot keep.
  const recipientOptions = isAdmin ? (people.data ?? []) : (people.data ?? []).filter((p) => !isLightRoleKey(p.builtInRole));
  const shown = draft !== null && !isAdmin
    ? { ...draft, recipientUserIds: draft.recipientUserIds.filter((id) => recipientOptions.some((p) => p.id === id)) }
    : draft;

  const valid = shown !== null && shown.name.trim() !== '' && shown.recipientUserIds.length + shown.recipientRoles.length > 0
    && validScheduleTiming(shown);

  const editableDraft = !shown?.id || reports.some((report) => report.id === shown.id && canEditRow(report));
  useSettingsSaveEntry(shared && canManage && shown ? {
    dirty: true,
    invalid: !valid || !editableDraft || query.isError || people.isError || people.isPending,
    busy: save.isPending,
    reset: () => { setDraft(null); setError(null); },
    save: async () => { await save.mutateAsync(shown); },
  } : null);

  if (!canManage) return null;

  const scheduleLine = (r: ScheduledReport) => r.frequency === 'hourly' ? (r.intervalHours === 1
                      ? t('scheduled.hourlyOnce', 'Every hour, {{from}}–{{until}}', { from: formatWallTime(r.sendTime), until: r.endTime && formatWallTime(r.endTime) })
                      : t('scheduled.hourlyAt', 'Every {{hours}} hours, {{from}}–{{until}}', { hours: r.intervalHours, from: formatWallTime(r.sendTime), until: r.endTime && formatWallTime(r.endTime) }))
                      : r.frequency === 'weekly' && r.weekday ? t('scheduled.weeklyAt', '{{day}} at {{time}}', { day: dayLabel[r.weekday], time: formatWallTime(r.sendTime) }) : t('scheduled.dailyAt', 'Every day at {{time}}', { time: formatWallTime(r.sendTime) });

  // Who gets the report: roles, then people by name. A person this viewer has no name for (left, or not offered to them) is counted.
  const readersLine = (r: ScheduledReport) => {
    const names = recipientOptions.filter((p) => r.recipientUserIds.includes(p.id)).map((p) => p.name);
    const unnamed = r.recipientUserIds.length - names.length;
    return t('scheduled.readers', 'Sent to: {{readers}}', { readers: [...r.recipientRoles, ...names,
      ...(unnamed > 0 ? [t('scheduled.readersUnnamed', { count: unnamed, defaultValue_one: '{{count}} person', defaultValue_other: '{{count}} people' })] : [])].join(', ') });
  };

  const confirmArchive = () => {
    if (!archiving || busy) return;
    if (!shared) archive.mutate(archiving.id);
    else { stage(archiving.id, 'archive'); setArchiving(null); }
  };
  const pendingRows = shared && Object.entries(changes).map(([id, pending]) => {
    const report = reports.find((row) => row.id === id);
    const editable = report && canEditRow(report);
    return <React.Fragment key={id}>
      <PendingSchedule invalid={query.isError || !editable} reset={() => stage(id)} write={async () => {
        try {
          if (pending === 'archive') await archive.mutateAsync(id);
          else await toggle.mutateAsync({ id, enabled: pending });
          stage(id);
        } catch (cause) {
          setFailed((prev) => ({ ...prev, [id]: true }));
          throw cause;
        }
      }} />
      {!query.isError && !editable && <p role="alert">{t('scheduled.unavailableDraft', 'This report can no longer be changed. Reset the draft to continue.')}</p>}
    </React.Fragment>;
  });

  if (standalone) {
    return (
      <>
        {pendingRows}
        <SettingsSection
          title={t('scheduled.title', 'Scheduled reports')}
          description={t('scheduled.intro', 'Email a report to people or roles on a schedule. Times are in the organisation timezone. Each person sees only the figures their role allows.')}
          notice={query.isError ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-control">
              <span>{t('scheduled.loadError', 'Scheduled reports could not be loaded.')}</span>
              <Button variant="outline" onClick={() => void query.refetch()}>{t('retry', 'Try again')}</Button>
            </div>
          ) : reports.length === 0 && draft === null && !query.isPending ? (
            <p className="text-control text-muted-foreground">{t('scheduled.empty', 'No scheduled reports yet.')}</p>
          ) : null}
        >
          {(!query.isError || shared) && reports.length > 0 && <ul className="divide-y divide-border">{reports.map((r) => {
            const titleId = `scheduled-report-${r.id}`;
            const editable = canEditRow(r);
            const pending = changes[r.id];
            const enabled = typeof pending === 'boolean' ? pending : r.enabled;
            const locked = busy || query.isError || draft?.id === r.id || pending === 'archive';
            return (
              <li key={r.id}><SettingRow label={<span id={titleId}>{r.name}</span>} help={<>{kindLabel[r.kind]}{' · '}{scheduleLine(r)}<span className="block">{readersLine(r)}</span></>}>
                <div className="flex items-center gap-2">
                  <StatusPill variant={enabled ? 'won' : 'neutral'}>{enabled ? t('on', 'On') : t('off', 'Off')}</StatusPill>
                  {editable ? (
                    <>
                      <Switch checked={enabled} labelledBy={titleId} disabled={locked || toggle.isPending} onChange={(next) => shared ? stage(r.id, next === r.enabled ? undefined : next) : toggle.mutate({ id: r.id, enabled: next })} />
                      <Button variant="outline" disabled={busy || query.isError || (shared && (draft !== null || pending !== undefined))} onClick={() => { setError(null); setDraft({ ...r }); }}>{t('scheduled.edit', 'Edit')}</Button>
                      <Button variant="outline" disabled={locked} onClick={() => setArchiving(r)}>{t('scheduled.archive', 'Archive')}</Button>
                    </>
                  ) : null}
                </div>
              </SettingRow>
              {shared && editable && pending !== undefined && <>
                <SettingsChangedMark changed={typeof pending === 'boolean'} />
                {pending === 'archive' && <p>{t('scheduled.archivePending', 'Will be archived when you save.')}</p>}
                {failed[r.id] && <p role="alert" className="text-control text-destructive-text">{t('saveError', 'The change was not saved')}</p>}
              </>}
              </li>
            );
          })}</ul>}
          {draft === null ? (
            <SettingRow label={t('scheduled.add', 'Add a scheduled report')}>
              <Button variant="outline" disabled={busy || query.isError} onClick={() => { setError(null); setDraft(BLANK); }}>{t('scheduled.add', 'Add a scheduled report')}</Button>
            </SettingRow>
          ) : (
            <div className="px-4 py-4">
              <form
                className="grid max-w-xl gap-3"
                onSubmit={(e) => { e.preventDefault(); if (!shared && valid && shown) save.mutate(shown); }}
                aria-label={t('scheduled.formLabel', 'Scheduled report')}
              >
                <fieldset disabled={busy} className="grid min-w-0 gap-3">
                  <ScheduledReportFields draft={shown ?? draft} setDraft={setDraft} people={recipientOptions} />
                  {error ? <p role="alert" className="text-control text-destructive-text">{error}</p> : null}
                  <div className="flex gap-2">
                    {!shared && <Button type="submit" variant="primary" disabled={!valid} loading={save.isPending}>{t('scheduled.save', 'Save report')}</Button>}
                    <Button type="button" variant="outline" onClick={() => { setDraft(null); setError(null); }}>{t('scheduled.cancel', 'Cancel')}</Button>
                  </div>
                </fieldset>
              </form>
            </div>
          )}
        </SettingsSection>
      <ConfirmDialog
        open={archiving !== null}
        title={t('scheduled.archiveTitle', 'Archive this scheduled report')}
        description={t('scheduled.archiveBody', 'It stops sending. Emails already sent are not affected.')}
        confirmLabel={t('scheduled.archive', 'Archive')}
        tone="destructive"
        loading={archive.isPending}
        onConfirm={confirmArchive}
        onCancel={() => setArchiving(null)}
      />
      </>
    );
  }

  return (
    <section className={standalone ? '' : 'mt-6 border-t border-border pt-4'} aria-labelledby="scheduled-reports-title">
      {pendingRows}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 id="scheduled-reports-title" className="text-control font-medium">{t('scheduled.title', 'Scheduled reports')}</h4>
        {draft === null ? (
          <Button variant="outline" disabled={busy || (shared && query.isError)} onClick={() => { setError(null); setDraft(BLANK); }}>{t('scheduled.add', 'Add a scheduled report')}</Button>
        ) : null}
      </div>
      <p className="mt-1 text-control text-muted-foreground">
        {t('scheduled.intro', 'Email a report to people or roles on a schedule. Times are in the organisation timezone. Each person sees only the figures their role allows.')}
      </p>
      {!standalone && isAdmin && auth?.currentUser?.org_id ? (
        <div className="mt-3">
          <OrgSwitchSetting
            setting="pcmScheduledReports" deferSave controlPosition="end"
            label={t('scheduled.pcmSwitchLabel', '{{role}} can schedule reports', { role: roleName('project_control_manager') })}
            helper={t('scheduled.pcmSwitchHelper', 'Lets {{role}} create and manage scheduled reports they can read, for recipients who can also read them.', { role: roleName('project_control_manager') })}
          />
        </div>
      ) : null}
      {query.isError ? (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-control">
          <span>{t('scheduled.loadError', 'Scheduled reports could not be loaded.')}</span>
          <Button variant="outline" onClick={() => void query.refetch()}>{t('retry', 'Try again')}</Button>
        </div>
      ) : reports.length === 0 && draft === null && !query.isPending ? (
        <p className="mt-3 text-control text-muted-foreground">{t('scheduled.empty', 'No scheduled reports yet.')}</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {reports.map((r) => {
            const titleId = `scheduled-report-${r.id}`;
            const editable = canEditRow(r);
            const pending = changes[r.id];
            const enabled = typeof pending === 'boolean' ? pending : r.enabled;
            const locked = busy || (shared && (draft?.id === r.id || pending === 'archive'));
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <span id={titleId} className="text-control font-medium">{r.name}</span>
                  <p className="text-control text-muted-foreground">
                    {kindLabel[r.kind]}
                    {' · '}
                    {scheduleLine(r)}
                  </p>
                  <p className="text-control text-muted-foreground">{readersLine(r)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill variant={enabled ? 'won' : 'neutral'}>{enabled ? t('on', 'On') : t('off', 'Off')}</StatusPill>
                  {editable ? (
                    <>
                      <Switch checked={enabled} labelledBy={titleId} disabled={locked || toggle.isPending} onChange={(next) => shared ? stage(r.id, next === r.enabled ? undefined : next) : toggle.mutate({ id: r.id, enabled: next })} />
                      <Button variant="outline" disabled={busy || query.isError || (shared && (draft !== null || pending !== undefined))} onClick={() => { setError(null); setDraft({ ...r }); }}>{t('scheduled.edit', 'Edit')}</Button>
                      <Button variant="outline" disabled={locked} onClick={() => setArchiving(r)}>{t('scheduled.archive', 'Archive')}</Button>
                    </>
                  ) : null}
                </div>
                <SettingsChangedMark changed={shared && editable && typeof pending === 'boolean'} />
                {shared && editable && pending === 'archive' && <p>{t('scheduled.archivePending', 'Will be archived when you save.')}</p>}
                {shared && editable && failed[r.id] && <p role="alert">{t('saveError', 'The change was not saved')}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {draft !== null ? (
        <form
          className="mt-3 grid max-w-xl gap-3 rounded-lg border border-border px-4 py-3"
          onSubmit={(e) => { e.preventDefault(); if (!shared && valid && shown) save.mutate(shown); }}
          aria-label={t('scheduled.formLabel', 'Scheduled report')}
        >
          <fieldset disabled={busy} className="grid min-w-0 gap-3">
            <ScheduledReportFields draft={shown ?? draft} setDraft={setDraft} people={recipientOptions} />
            {error ? <p role="alert" className="text-control text-destructive-text">{error}</p> : null}
            <div className="flex gap-2">
              {!shared && <Button type="submit" variant="primary" disabled={!valid} loading={save.isPending}>{t('scheduled.save', 'Save report')}</Button>}
              <Button type="button" variant="outline" onClick={() => { setDraft(null); setError(null); }}>{t('scheduled.cancel', 'Cancel')}</Button>
            </div>
          </fieldset>
        </form>
      ) : null}
      <ConfirmDialog
        open={archiving !== null}
        title={t('scheduled.archiveTitle', 'Archive this scheduled report')}
        description={t('scheduled.archiveBody', 'It stops sending. Emails already sent are not affected.')}
        confirmLabel={t('scheduled.archive', 'Archive')}
        tone="destructive"
        loading={archive.isPending}
        onConfirm={confirmArchive}
        onCancel={() => setArchiving(null)}
      />
    </section>
  );
};
