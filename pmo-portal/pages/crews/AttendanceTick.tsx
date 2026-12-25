import React, { useMemo, useRef, useState } from 'react';
import { safeTrack, trackJobDone, trackJobStarted } from '@/src/lib/analytics';
import { useTranslation } from 'react-i18next';
import { settleLimited } from '@/src/lib/settleLimited';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { resolveReadState } from '@/src/lib/ui/readStateModel';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { ReadState } from '@/src/components/blocks/ReadState';
import { MobileActionBar } from '@/src/components/templates/MobileActionBar';
import { ConfirmDialog, ReasonDialog } from '@/src/components/blocks/dialogs';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { FieldError } from '@/src/components/blocks/form';
import { Combobox, DateField, SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { FileInput } from '@/src/components/blocks/FileInput';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useReleaseHolds } from '@/src/hooks/useMedicalRelease';
import type { ReleaseState } from '@/src/lib/repositories/medicalRelease';
import { useAuth } from '@/src/auth/useAuth';
import {
  useAttendanceDay, useAttendanceMutations, useAwaitingAttendance, useCrewPlacementsOn, useCrewWorkersByIds, useManagedPeople, useWorkOrderRoster,
} from '@/src/hooks/useCrews';
import type { AttendanceDayRow, RosterCrew, RosterMember } from '@/src/lib/repositories/crews';
import { hoursFieldText, addFollower, anyHoursNotSet, buildTickRows, initialTickState, isoWeekStart, type TickError, type TickState, type TickStatus } from '@/src/lib/attendanceTick';
import { formatDay, formatNumberMax2 } from '@/src/lib/format';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { CrewChoice } from '@/src/components/crews/CrewChoice';
import { WorkOrderPicker } from './CrewPickers';
import { useCrewErrorText } from './crewErrors';
import { HeadCountSection } from './HeadCountSection';

import { DataTable, type Column } from '@/src/components/templates/table';
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES: TickStatus[] = ['unmarked', 'present', 'absent', 'leave', 'off_rotation'];
const NO_HOLDS: ReadonlyMap<string, ReleaseState> = new Map();

/** The tick form for one crew on one day (FR-CRW-009/010). Keyed by crew, date and held records, so it starts fresh. */
export const TickForm: React.FC<{ crew: RosterCrew; workOrderId: string; date: string; held: AttendanceDayRow[]; canRecord: boolean; canMarkRow?: (workerId: string) => boolean; canManage?: boolean; releaseHolds?: ReadonlyMap<string, ReleaseState>}> = ({
  crew, workOrderId, date, held, canRecord, canMarkRow = () => false, canManage = false, releaseHolds = NO_HOLDS,
}) => {
  const { t } = useTranslation('crews');
  const writeError = useCrewErrorText();
  const { toast } = useToast();
  const { record, uploadPhoto, generateWeek, clearFollow, batch } = useAttendanceMutations();
  const [undoing, setUndoing] = useState<RosterMember | null>(null);
  // Only the placements in force that day, and only those people's names (not every person and every placement).
  // The two lists feed only the closed "add someone" picker, so they are read when it first opens.
  const [pickerOpened, setPickerOpened] = useState(false);
  const readPeople = canRecord && pickerOpened;
  const placements = useCrewPlacementsOn(date, readPeople);
  const placedIds = useMemo(() => [...new Set((placements.data ?? []).map((m) => m.worker_id))], [placements.data]);
  const workers = useCrewWorkersByIds(placedIds, readPeople);
  const peopleLoading = readPeople && (placements.isPending || (placedIds.length > 0 && workers.isPending));
  const failedLookup = placements.isError ? placements : placedIds.length > 0 && workers.isError ? workers : null;
  const peopleStatus = failedLookup ? 'error' : peopleLoading ? 'loading' : undefined;
  const [state, setState] = useState<TickState>(() => initialTickState(
    crew.members.map((m) => ({ worker_id: m.worker_id, off_rotation: Boolean(m.off_rotation), reported_absent: Boolean(m.reported_absent) })),
    held.filter((h) => crew.members.some((m) => m.worker_id === h.worker_id)),
  ));
  const [errors, setErrors] = useState<Record<string, TickError>>({});
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  // A clock-in whose hours are not set is something to save: the week cannot be sent until its hours exist (#3237).
  const [dirty, setDirty] = useState(() => crew.members.length === 0 || crew.members.some((m) => !held.some((day) => day.worker_id === m.worker_id)) || anyHoursNotSet(state));
  const [problem, setProblem] = useState<string | null>(null);
  const statusLabel = (s: TickStatus) => ({
    unmarked: t('crews:status.notYetPresent', 'Not yet present'),
    present: t('crews:status.present', 'Present'), absent: t('crews:status.absent', 'Absent'),
    leave: t('crews:status.leave', 'Leave'), off_rotation: t('crews:status.offRotation', 'Off rotation'),
  })[s];
  const errorText = (e: TickError) => ({
    hoursRequired: t('crews:tickErrors.hoursRequired', 'Enter hours'),
    hoursRange: t('crews:tickErrors.hoursRange', 'Hours run from 0 to 24'),
    overtimeRange: t('crews:tickErrors.overtimeRange', 'Overtime runs from 0 to 24'),
    reasonRequired: t('crews:tickErrors.reasonRequired', 'Off rotation: give a reason'),
  })[e];
  // CF-FC-2 starts once, at the first change of the roster.
  const jobStarted = useRef(false);
  const startJob = () => {
    if (jobStarted.current) return;
    jobStarted.current = true;
    safeTrack(() => trackJobStarted('CF-FC-2'));
  };
  const setPerson = (id: string, patch: Partial<TickState['people'][string]>) => {
    startJob();
    setDirty(true);
    setState((s) => ({ ...s, people: { ...s.people, [id]: { ...s.people[id], ...patch } } }));
  };

  const names = useMemo(() => new Map((workers.data ?? []).map((w) => [w.id, w.display_name])), [workers.data]);
  // The crew's own members, then the people added from another crew in this session (not yet saved).
  const rows = useMemo<RosterMember[]>(() => [
    ...crew.members,
    ...state.followers.map((id) => ({ worker_id: id, display_name: names.get(id) ?? '—', standard_role_id: null })),
  ], [crew.members, state.followers, names]);
  // Active people placed in a crew that day, other than this crew's own members and anyone already listed or recorded today.
  const showOvertime = rows.some((member) => state.people[member.worker_id]?.status === 'present');
  const addable = useMemo(() => {
    const recorded = new Set(held.map((h) => h.worker_id));
    return (workers.data ?? []).filter((w) => !state.people[w.id] && !recorded.has(w.id))
      .map((w) => ({ value: w.id, label: w.display_name }));
  }, [workers.data, held, state.people]);
  const follow = (id: string) => {
    if (!id) return;
    startJob();
    setDirty(true);
    setState((s) => addFollower(s, id));
  };

  const save = async () => {
    setProblem(null);
    // A person whose medical release is not approved cannot be recorded (the database refuses it): leave them out of the save.
    const built = buildTickRows({ ...state, order: state.order.filter((id) => !releaseHolds.has(id) && (canRecord || canMarkRow(id))) }, crew.crew_id);
    setErrors(built.errors);
    if (Object.keys(built.errors).length > 0) return;
    setBusy(true);
    try {
      let failed: string[] = [];
      try {
        await record.mutateAsync({ workOrderId, date, rows: built.rows });
      } catch (batchErr) {
        // One person's refusal (for example a lent worker) must not stop everyone else: retry one by one, name who failed.
        if (built.rows.length < 2) throw batchErr;
        for (const row of built.rows) {
          try {
            await record.mutateAsync({ workOrderId, date, rows: [row] });
          } catch (err) {
            const name = crew.members.find((m) => m.worker_id === row.worker_id)?.display_name ?? '';
            failed = [...failed, `${name}: ${writeError(err)}`];
          }
        }
        if (failed.length === built.rows.length) throw batchErr;
      }
      safeTrack(() => trackJobDone('CF-FC-2'));
      jobStarted.current = false;
      if (failed.length > 0) {
        setProblem(t('crews:savedExcept', 'Saved for everyone except: {{people}}', { people: failed.join(' · ') }));
      }
      if (photo) {
        await uploadPhoto.mutateAsync({ photoId: crypto.randomUUID(), workOrderId, crewId: crew.crew_id, workDate: date, file: photo });
        setPhoto(null);
      }
      setDirty(failed.length > 0);
      if (failed.length === 0) toast(t('crews:saved', 'Attendance saved'), undefined, 'success');
    } catch (err) {
      setProblem(writeError(err));
    } finally { setBusy(false); }
  };

  const undoFollow = async () => {
    const m = undoing;
    setUndoing(null);
    if (!m) return;
    setProblem(null);
    try {
      await clearFollow.mutateAsync({ workerId: m.worker_id, date });
      toast(t('crews:followUndone', 'Follow undone'), undefined, 'success');
    } catch (err) { setProblem(writeError(err)); }
  };

  const sendWeek = async () => {
    setProblem(null);
    setBusy(true);
    const weekStart = isoWeekStart(date);
    const refused: string[] = [];
    // Four people at a time, one refresh after the last; each refusal is still reported by name, in crew order.
    const results = await batch(() => settleLimited(crew.members, 4, (m) => generateWeek.mutateAsync({ workerId: m.worker_id, weekStart })));
    results.forEach((r, i) => {
      if (r.status !== 'rejected') return;
      // A person with no present day that week has nothing to send; that is not a refusal.
      if (!String((r.reason as { message?: string })?.message ?? '').startsWith('ATT_WEEK_EMPTY')) {
        refused.push(`${crew.members[i].display_name}: ${writeError(r.reason)}`);
      }
    });
    setBusy(false);
    if (refused.length > 0) setProblem(refused.join(' · '));
    else toast(t('crews:weekSent', 'Week sent for approval'), undefined, 'success');
  };

  const presentCount = rows.filter((m) => state.people[m.worker_id]?.status === 'present').length;
  const tickRows = rows.filter((m) => state.people[m.worker_id]);
  const mayRecordAny = canRecord || rows.some((m) => canMarkRow(m.worker_id));
  const columns: Column<RosterMember>[] = [
    { key: 'person', header: t('crews:person', 'Person'), kind: 'primary', rowHeader: true, size: 220, minSize: 180,
      cell: (m) => m.display_name,
      secondaryCell: (m) => {
        const err = errors[m.worker_id];
        const hold = releaseHolds.get(m.worker_id);
        return (
          <>
            {hold && (
              <span className="mt-1 flex flex-wrap items-center gap-2">
                <StatusPill variant="warn">{hold === 'deferred' ? t('crews:release.status.deferred', 'Release deferred') : t('crews:release.status.pending', 'Release pending')}</StatusPill>
                <span className="text-xs text-muted-foreground">{t('crews:release.heldReason', 'Cannot be recorded until their direct manager approves the medical release.')}</span>
              </span>
            )}
            {state.people[m.worker_id]?.hoursNotSet && (
              <span className="block text-sm text-muted-foreground" data-testid={`hours-not-set-${m.worker_id}`}>{t('crews:clockedInNoHours', 'Clocked in, hours not entered')}</span>
            )}
            {m.followed && <span className="block text-xs text-muted-foreground">{t('crews:followedFrom', 'Followed from {{crew}}', { crew: m.from_crew_name ?? '—' })}</span>}
            {m.followed && canManage && (
              <Button variant="outline" size="sm" onClick={() => setUndoing(m)} disabled={busy}
                aria-label={t('crews:undoFollowFor', 'Undo follow for {{name}}', { name: m.display_name })}>{t('crews:undoFollow', 'Undo follow')}</Button>
            )}
            {state.followers.includes(m.worker_id) && <span className="block text-xs text-muted-foreground">{t('crews:followedToday', 'Followed this crew today')}</span>}
            {m.reported_absent && (
              <span className="block text-sm text-muted-foreground" data-testid={`reported-absent-${m.worker_id}`}>
                {t('crews:reportedAbsent', 'Reported absent: {{reason}}', { reason: m.reported_absent.reason === 'sick' ? t('crews:absentSick', 'sick') : t('crews:absentOther', 'other reason') })}
                {m.reported_absent.note ? ` — ${m.reported_absent.note}` : ''}
              </span>
            )}
            {err && <FieldError id={`tick-err-${m.worker_id}`}>{errorText(err)}</FieldError>}
          </>
        );
      } },
    { key: 'status', header: t('crews:statusHeader', 'Status'), size: 176, minSize: 160,
      cell: (m) => {
        const p = state.people[m.worker_id]!;
        const hold = releaseHolds.get(m.worker_id);
        const rowMay = canRecord || canMarkRow(m.worker_id);
        const locked = !rowMay || busy || hold !== undefined;
        const phoneControl = 'max-sm:min-h-11 max-sm:h-11';
        return !rowMay && p.status === 'unmarked'
          ? <span className="text-control text-muted-foreground">{t('crews:status.notYetPresent', 'Not yet present')}</span>
          : <SelectField label={t('crews:statusFor', 'Status for {{name}}', { name: m.display_name })} hideLabel
            className={`${phoneControl} min-w-40`}
            value={p.status} onChange={(v) => setPerson(m.worker_id, { status: v as TickStatus })} disabled={locked}
            options={STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))} />;
      } },
    { key: 'hours', header: t('crews:hours', 'Hours'), size: 104, minSize: 88,
      cell: (m) => {
        const p = state.people[m.worker_id]!;
        const hold = releaseHolds.get(m.worker_id);
        const rowMay = canRecord || canMarkRow(m.worker_id);
        const locked = !rowMay || busy || hold !== undefined;
        return (
          <TextField label={t('crews:hoursFor', 'Hours for {{name}}', { name: m.display_name })} hideLabel inputMode="decimal"
            className="max-sm:min-h-11 max-sm:h-11"
            value={p.hours} placeholder={state.defaultHours} onChange={(v) => setPerson(m.worker_id, { hours: v })}
            onBlur={() => { if (hoursFieldText(p.hours) !== p.hours) setPerson(m.worker_id, { hours: hoursFieldText(p.hours) }); }}
            disabled={locked || p.status !== 'present'} />
        );
      } },
    ...(showOvertime ? [{
      key: 'overtime', header: t('crews:overtime', 'Overtime'), size: 104, minSize: 88,
      cell: (m: RosterMember) => {
        const p = state.people[m.worker_id]!;
        if (p.status !== 'present') return null;
        const hold = releaseHolds.get(m.worker_id);
        const rowMay = canRecord || canMarkRow(m.worker_id);
        const locked = !rowMay || busy || hold !== undefined;
        return (
          <TextField label={t('crews:overtimeFor', 'Overtime for {{name}}', { name: m.display_name })} hideLabel inputMode="decimal"
            className="max-sm:min-h-11 max-sm:h-11"
            value={p.overtime} placeholder={t('crews:overtime', 'Overtime')} onChange={(v) => setPerson(m.worker_id, { overtime: v })}
            onBlur={() => { if (hoursFieldText(p.overtime) !== p.overtime) setPerson(m.worker_id, { overtime: hoursFieldText(p.overtime) }); }}
            disabled={locked} />
        );
      },
    } satisfies Column<RosterMember>] : []),
    { key: 'reason', header: t('crews:reason', 'Reason'), size: 200, minSize: 160,
      cell: (m) => {
        const p = state.people[m.worker_id]!;
        const hold = releaseHolds.get(m.worker_id);
        const rowMay = canRecord || canMarkRow(m.worker_id);
        const locked = !rowMay || busy || hold !== undefined;
        return (
          <TextField label={t('crews:reasonFor', 'Reason for {{name}}', { name: m.display_name })} hideLabel
            className="max-sm:min-h-11 max-sm:h-11"
            placeholder={t('crews:reason', 'Reason')}
            value={p.reason} onChange={(v) => setPerson(m.worker_id, { reason: v })} disabled={locked} />
        );
      } },
  ];
  const actions = mayRecordAny ? (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {canRecord && dirty && <span id="attendance-send-why" className="text-sm text-muted-foreground max-sm:sr-only">{t('crews:saveBeforeSending', 'Save attendance before sending the week.')}</span>}
      {canRecord && <Button variant="outline" className="max-sm:min-h-11 max-sm:flex-1" onClick={() => void sendWeek()} disabled={busy || dirty}
        aria-describedby={dirty ? 'attendance-send-why' : undefined}>{t('crews:sendWeek', 'Send the week for approval')}</Button>}
      <Button variant="primary" className="max-sm:min-h-11 max-sm:flex-1" onClick={() => void save()} disabled={busy}>{t('crews:save', 'Save attendance')}</Button>
    </div>
  ) : null;
  return (
    <Card>
      <CardHead actions={<span className="text-sm text-muted-foreground" data-testid="attendance-present-count">
        {t('crews:presentOf', '{{present}} of {{total}} present', { present: presentCount, total: rows.length })}</span>}>
        {crew.crew_name} · {crew.crew_code}
      </CardHead>
      <CardPad>
        {problem && <p role="alert" className="mb-3 text-sm text-destructive-text">{problem}</p>}
        {!canRecord && <p className="mb-3 text-control text-foreground">{t('crews:tickReadOnly', "Only this crew's Foreman or a crew manager ticks this roster.")}</p>}
        <DataTable<RosterMember> embedded sortable={false} rows={tickRows} columns={columns}
          rowKey={(m) => m.worker_id} tableId="attendance-tick-table" />
        <div className="mt-4 grid gap-4 border-t border-border pt-4 sm:grid-cols-[160px_minmax(0,1fr)]">
          <TextField label={t('crews:crewHours', 'Hours for the crew')} value={state.defaultHours} inputMode="decimal"
            onChange={(v) => { setDirty(true); setState((s) => ({ ...s, defaultHours: v })); }}
            onBlur={() => setState((s) => (hoursFieldText(s.defaultHours) === s.defaultHours ? s : { ...s, defaultHours: hoursFieldText(s.defaultHours) }))} disabled={!canRecord || busy} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="attendance-photo" className="text-control font-semibold text-foreground">{t('crews:photo', 'Group photo')}</label>
            <FileInput id="attendance-photo" accept="image/png,image/jpeg,image/webp" disabled={!canRecord || busy}
              onChange={(e) => { setDirty(true); setPhoto(e.currentTarget.files?.[0] ?? null); }} />
          </div>
        </div>
        {(canRecord || actions) && (
          <div className="mt-4 flex flex-col gap-4 border-t border-border pt-4 sm:flex-row sm:items-end sm:justify-between">
            {canRecord ? (
              <div className="w-full sm:max-w-sm">
                <Combobox searchSurface="person-picker" module="crews" key={state.followers.length} id="attendance-add-follower" label={t('crews:addFollower', 'Add someone from another crew')} value={null}
                  loadOptions={async () => { setPickerOpened(true); return addable; }} onChange={(v) => follow(v)} disabled={busy}
                  statusOverride={peopleStatus} onRetry={() => void failedLookup?.refetch()}
                  placeholder={t('crews:addFollowerPlaceholder', 'Choose a person')}
                  helper={pickerOpened && !peopleStatus && addable.length === 0 ? t('crews:addFollowerNone', 'Nobody else is placed in a crew today.') : t('crews:addFollowerHint', 'For someone who joined this crew today without a loan. Their hours are recorded here.')}
                  noun={t('crews:personNoun', 'person')} nounPlural={t('crews:personNounPlural', 'people')} />
              </div>
            ) : <span />}
            {actions && (
              <MobileActionBar className="max-sm:fixed max-sm:inset-x-0 max-sm:bottom-[var(--phone-nav-height)] max-sm:z-20 max-sm:border-t max-sm:border-border max-sm:bg-background max-sm:px-4 max-sm:pb-[calc(0.75rem+env(safe-area-inset-bottom))] max-sm:pt-3">
                {actions}
              </MobileActionBar>
            )}
          </div>
        )}
      </CardPad>
      <ConfirmDialog open={undoing !== null} title={t('crews:undoFollowTitle', 'Undo this follow?')}
        description={t('crews:undoFollowBody', 'The hours recorded for {{name}} on this crew that day are withdrawn, so their own crew can record the day. Approved or submitted hours cannot be withdrawn.', { name: undoing?.display_name ?? '' })}
        confirmLabel={t('crews:undoFollow', 'Undo follow')} onCancel={() => setUndoing(null)} onConfirm={() => void undoFollow()} />
    </Card>
  );
};

interface AwaitingWeek { workerId: string; weekStart: string; hours: number; days: number; orders: string[]; recordedByViewer: boolean }

/** Weeks of people with no login waiting for a supervisor (FR-CRW-016). */
const AwaitingApproval: React.FC = () => {
  const { t } = useTranslation('crews');
  const writeError = useCrewErrorText();
  const { toast } = useToast();
  const viewerId = useAuth().currentUser?.id ?? null;
  const awaiting = useAwaitingAttendance(true);
  const { decideWeek } = useAttendanceMutations();
  const [returning, setReturning] = useState<AwaitingWeek | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const phase = resolveReadState(awaiting);
  const weeks = useMemo(() => {
    const byKey = new Map<string, AwaitingWeek>();
    const source = phase.status === 'ready' ? phase.data : [];
    for (const r of source) {
      const weekStart = isoWeekStart(r.work_date);
      const key = `${r.worker_id}:${weekStart}`;
      const w = byKey.get(key) ?? { workerId: r.worker_id, weekStart, hours: 0, days: 0, orders: [], recordedByViewer: false };
      if (viewerId !== null && (r.recorded_by_ids ?? []).includes(viewerId)) w.recordedByViewer = true;
      w.hours += Number(r.hours ?? 0) + Number(r.overtime_hours ?? 0);
      w.days += 1;
      if (r.work_order_title && !w.orders.includes(r.work_order_title)) w.orders.push(r.work_order_title);
      byKey.set(key, w);
    }
    return [...byKey.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  }, [phase, viewerId]);
  const workers = useCrewWorkersByIds(useMemo(() => weeks.map((w) => w.workerId), [weeks]));
  const names = useMemo(() => new Map((workers.data ?? []).map((w) => [w.id, w.display_name])), [workers.data]);
  const nameOf = (id: string) => names.get(id) ?? '—';
  const decide = async (w: AwaitingWeek, decision: 'approve' | 'reject', reason: string | null) => {
    setProblem(null);
    try {
      await decideWeek.mutateAsync({ workerId: w.workerId, weekStart: w.weekStart, decision, reason });
      toast(decision === 'approve' ? t('crews:approved', 'Week approved') : t('crews:returned', 'Week returned'), undefined, 'success');
    } catch (err) { setProblem(writeError(err)); }
  };
  if (phase.status === 'empty') return null;
  const columns: Column<AwaitingWeek>[] = [
    { key: 'person', header: t('crews:person', 'Person'), kind: 'primary', rowHeader: true, cell: (w) => nameOf(w.workerId) },
    { key: 'orders', header: t('crews:workOrders', 'Work orders'), cell: (w) => w.orders.join(', ') },
    { key: 'week', header: t('crews:week', 'Week'), kind: 'date', cell: (w) => formatDay(w.weekStart) },
    { key: 'hours', header: t('crews:hours', 'Hours'), kind: 'number', cell: (w) => formatNumberMax2(w.hours) },
    { key: 'decide', header: <span className="sr-only">{t('crews:decision', 'Decision')}</span>, kind: 'actions', size: 188, minSize: 188, maxSize: 188, cell: (w) => (
      <span className="inline-flex gap-2">
        <Button variant="outline" size="sm" disabled={w.recordedByViewer} aria-describedby={w.recordedByViewer ? `sod-${w.workerId}-${w.weekStart}` : undefined}
          onClick={() => setReturning(w)}>{t('crews:return', 'Return')}</Button>
        <Button variant="primary" size="sm" disabled={w.recordedByViewer} aria-describedby={w.recordedByViewer ? `sod-${w.workerId}-${w.weekStart}` : undefined}
          onClick={() => void decide(w, 'approve', null)}>{t('crews:approve', 'Approve')}</Button>
        {w.recordedByViewer && <span id={`sod-${w.workerId}-${w.weekStart}`} className="sr-only">{t('crews:errors.sod', 'You recorded these hours, so someone else approves them.')}</span>}
      </span>
    ) },
  ];
  return (
    <Card seam className="bg-waiting-surface" role="region" aria-labelledby="attendance-awaiting-title">
      <CardHead id="attendance-awaiting-title">{t('crews:awaitingTitle', 'Weeks waiting for your approval')}</CardHead>
      {problem && <p role="alert" className="px-4 py-2 text-sm text-destructive-text">{problem}</p>}
      <ReadState
        query={awaiting}
        renderLoading={() => <CardPad><ListState variant="loading" rows={2} /></CardPad>}
        wrapError={(node) => <CardPad>{node}</CardPad>}
        errorTitle={t('crews:awaitingError', 'Weeks waiting for your approval could not be loaded.')}
        retryLabel={t('crews:retry', 'Retry')}
        empty={null}
      >
        {() => (
          <DataTable<AwaitingWeek> embedded rows={weeks} columns={columns} rowKey={(w) => `${w.workerId}:${w.weekStart}`} tableId="attendance-awaiting-table" />
        )}
      </ReadState>
      <ReasonDialog open={returning !== null} kind="return" subject={returning ? nameOf(returning.workerId) : undefined}
        onCancel={() => setReturning(null)}
        onConfirm={(reason: string) => { const w = returning; setReturning(null); if (w) void decide(w, 'reject', reason); }} />
    </Card>
  );
};

/** Crews → Attendance: tick a rostered crew's day on a work order; send the week; approve no-login weeks. */
export const AttendanceTick: React.FC = () => {
  const { t } = useTranslation('crews');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;
  const userId = useAuth().currentUser?.id ?? null;
  const { values, setFilter, setFilters } = useUrlFilters(['wo', 'date', 'crew']);
  const today = useOrgToday();
  const workOrderId = values.wo || null;
  const date = ISO.test(values.date) ? values.date : today;
  const roster = useWorkOrderRoster(workOrderId, date);
  const day = useAttendanceDay(workOrderId, date);
  const rosterRecovery = lookupRecovery(roster);
  const dayRecovery = lookupRecovery(day);
  const readFailed = workOrderId && (rosterRecovery.visible || dayRecovery.visible);
  const retryFailedReads = () => {
    if (roster.isError) void roster.refetch();
    if (day.isError) void day.refetch();
  };
  const crews = useMemo(() => roster.data ?? [], [roster.data]);
  const crewChoices = useMemo(() => crews.map((c) => ({ id: c.crew_id, code: c.crew_code, name: c.crew_name })), [crews]);
  const crew = crews.find((c) => c.crew_id === values.crew) ?? crews[0] ?? null;
  const canRecord = crew ? may('create', 'attendance', { currentUserId: userId, record: { field_controller_id: crew.field_controller_id, viewOnly } }) : false;
  const reports = useManagedPeople(userId);
  const canMarkRow = (workerId: string) => crew !== null && may('create', 'attendance', {
    currentUserId: userId, record: { manager_id: (reports.data ?? []).includes(workerId) ? userId : null, viewOnly },
  });
  const canManage = may('manage', 'crew', { record: { viewOnly } });
  const canApprove = may('approve', 'attendance', { currentUserId: userId, record: { viewOnly } });
  const holds = useReleaseHolds(workOrderId ? date : null);
  const heldKey = (day.data ?? []).map((d) => `${d.id}:${d.status}:${d.hours}`).join('|');
  return (
    <div className="space-y-6 max-sm:pb-24">
      {canApprove && <AwaitingApproval />}
      <div className={`grid grid-cols-[minmax(0,1fr)_9.5rem] gap-4 ${crews.length > 1 ? 'lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)]' : 'sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'}`}>
        <WorkOrderPicker id="attendance-work-order" remember value={workOrderId} onChange={(v) => setFilters({ wo: v ?? '', crew: '' })} />
        <DateField className="max-sm:[&_input]:h-11" label={t('crews:date', 'Date')} value={date} max={today} onChange={(v) => setFilter('date', v === today ? '' : v)} />
        {crews.length > 1 && (
          <CrewChoice className="max-lg:col-span-2" label={t('crews:crew', 'Crew')} value={crew?.crew_id ?? ''}
            onChange={(v) => setFilter('crew', v)} crews={crewChoices} />
        )}
      </div>
      {!workOrderId && <p className="text-sm text-muted-foreground">{t('crews:pickWorkOrderTick', 'Choose a work order to record its crew\'s day')}</p>}
      {workOrderId && !readFailed && (roster.isPending || day.isPending) && <ListState variant="loading" shape="table" rows={4} />}
      {readFailed && (
        <ListState variant="error" title={rosterRecovery.visible
          ? t('crews:rosterError', 'The roster could not be loaded.')
          : t('crews:attendanceDayError', 'Attendance for this day could not be loaded.')}
          retrying={rosterRecovery.retrying || dayRecovery.retrying}
          onRetry={retryFailedReads} retryLabel={t('crews:retry', 'Retry')} />
      )}
      {workOrderId && !readFailed && !roster.isPending && !day.isPending && !crew && (
        <p className="text-sm text-foreground">{t('crews:noCrewThatDay', 'No crew serves this work order that day')}</p>
      )}
      {workOrderId && crew && !day.isPending && !day.isError && (
        <TickForm key={`${crew.crew_id}:${date}:${heldKey}`} crew={crew} workOrderId={workOrderId} date={date} held={day.data ?? []} canRecord={canRecord} canMarkRow={canMarkRow}
          canManage={canManage} releaseHolds={holds.data} />
      )}
      {workOrderId && crew && !day.isPending && !day.isError && (
        <HeadCountSection key={`${crew.crew_id}:${date}`} crewId={crew.crew_id} fieldControllerId={crew.field_controller_id} workOrderId={workOrderId} date={date}
          namedPresent={(day.data ?? []).filter((d) => d.status === 'present' && crew.members.some((m) => m.worker_id === d.worker_id)).length} />
      )}
    </div>
  );
};
