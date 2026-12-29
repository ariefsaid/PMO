import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { ConfirmDialog, ReasonDialog } from '@/src/components/blocks/dialogs';
import { RecordStack } from '@/src/components/blocks/RecordSection';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { ListState } from '@/src/components/blocks/ListState';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { can } from '@/src/auth/policy';
import { useProject } from '@/src/hooks/useProjects';
import { useAttendanceDay } from '@/src/hooks/useCrews';
import { useWorkOrder } from '@/src/hooks/useWorkOrderRecord';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useSafetyDay, useSafetyList, useSafetyMutations, useSafetyRoster, useSafetyWorkOrderDays, useStartSafetyDay, type StartSafetyDay } from '@/src/hooks/useSafetyDays';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { formatDay } from '@/src/lib/format';
import { SAFETY_PART_LABEL } from '@/src/lib/safetyDay';
import { deriveSafetyDayStatus, lockReadiness } from '@/src/lib/safetyDay';
import { withTabSwitchNavState } from '@/src/lib/tabSwitchNav';
import type { SafetyDayDetail } from '@/src/lib/db/safetyDays';
import { FitnessPart } from './FitnessPart';
import { ToolboxPart } from './ToolboxPart';
import { ChecklistPart } from './ChecklistPart';
import { PermitsPart } from './PermitsPart';
import { OfficerPart } from './OfficerPart';
import { GoToRow } from './GoToRow';

/**
 * `/safety-days/:dayId` (#2596). Phone first: the five parts in the order the field runs them. While a draft the
 * enterer edits; Submit locks the day for good; a locked day offers Correct (a new version with a reason) and the
 * safety officer's report. `can()` mirrors safety_may_enter; the database refuses what the UI hides (ADR-0016).
 *
 * `/safety-days/new?workOrder=&date=` (#3858) is a day with no record: opening it saves nothing. The first entry creates
 * the day, and the address then points to it while the same form stays on screen, so nothing typed is lost.
 */
const SafetyDayForm: React.FC = () => {
  const { dayId } = useParams<{ dayId: string }>();
  const [params] = useSearchParams();
  const location = useLocation();
  const { t } = useTranslation('safety');
  const navigate = useNavigate();
  const today = useOrgToday();
  const isNew = dayId === 'new';
  const workOrderId = (isNew && params.get('workOrder')) || '';
  const workDate = (isNew && params.get('date')) || '';
  const asked = Boolean(workOrderId) && /^\d{4}-\d{2}-\d{2}$/.test(workDate) && workDate <= today;
  const query = useSafetyDay(isNew ? undefined : dayId);
  const workOrder = useWorkOrder(asked ? workOrderId : undefined);
  const questions = useSafetyList('checklist_item', false, asked);
  const days = useSafetyWorkOrderDays(asked ? workOrderId : undefined, workDate, workDate, asked);
  const existing = days.data?.find((d) => d.work_date === workDate)?.day_id ?? null;
  // The unsaved day stays on screen until the saved one is read.
  const [opened, setOpened] = useState<{ id: string; blank: SafetyDayDetail } | null>(null);
  const shown = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const blank: SafetyDayDetail | null = asked && workOrder.data && questions.data ? {
    day: {
      id: '', org_id: '', project_id: workOrder.data.project_id, work_order_id: workOrderId, work_date: workDate, status: 'draft',
      version: 1, supersedes_id: null, correction_reason: null, author_id: '', submitted_at: null,
    },
    fitness: [], talks: [], permits: [], officer: [],
    checklist: questions.data.map((q, i) => ({ id: '', item_id: q.id, label: q.label, position: i + 1, answer: null, note: null })),
  } : null;
  const openDay = (id: string) => {
    if (!mounted.current) return; // the person already left the page
    if (shown.current && blank) setOpened({ id, blank: { ...blank, day: { ...blank.day, id } } });
    navigate(`/safety-days/${id}`, { replace: true, state: shown.current ? withTabSwitchNavState(location.state) : location.state });
  };
  const start = useStartSafetyDay(workOrderId, workDate, openDay);
  const openExisting = useRef(openDay);
  openExisting.current = openDay;
  useEffect(() => { if (existing) openExisting.current(existing); }, [existing]);
  const ready = isNew && blank && days.data && (!existing || shown.current);
  useEffect(() => { if (ready) shown.current = true; }, [ready]);

  const back = <div className="mb-3.5 hidden max-[920px]:block"><Button variant="outline" onClick={() => navigate(-1)}>{t('form.back', 'Back')}</Button></div>;
  const kept = opened && opened.id === dayId ? opened.blank : null;
  const detail = isNew ? (ready ? blank : null) : query.data ?? kept;
  if (detail) {
    return <SafetyDayRecord detail={detail} start={start} loaded={isNew || Boolean(query.data)}
      onRetry={!isNew && query.isError && !query.data ? () => void query.refetch() : undefined} />;
  }
  const reads = isNew ? (asked ? [workOrder, questions, days] : []) : [query];
  const failed = reads.filter((r) => r.isError && !r.data);
  if (failed.length > 0) return (<>{back}<ListState variant="error" title={t('form.error', 'This safety day could not be loaded.')} onRetry={() => failed.forEach((r) => void r.refetch())} /></>);
  if (existing || reads.some((r) => r.isPending)) return (<>{back}<ListState variant="loading" rows={6} /></>);
  return <ListState variant="empty" framed icon="reports" title={t('form.notFound', 'Safety day not found')}
    action={{ label: t('common:shell.backBar.label', 'Back to {{label}}', { label: t('summary.title', 'Safety summary') }), onClick: () => navigate('/safety') }} />;
};

interface SafetyDayRecordProps {
  detail: SafetyDayDetail;
  start: StartSafetyDay;
  /** False while a day that was just started is not read back yet. */
  loaded: boolean;
  /** Present when reading that day back failed. */
  onRetry?: () => void;
}

const SafetyDayRecord: React.FC<SafetyDayRecordProps> = ({ detail, start, loaded, onRetry }) => {
  const { t } = useTranslation('safety');
  const { toast } = useToast();
  const navigate = useNavigate();
  const { day } = detail;
  const userId = useAuth().currentUser?.id ?? null;
  const { realRole } = useEffectiveRole();
  const project = useProject(day.project_id).data ?? null;
  const workOrder = useWorkOrder(day.work_order_id).data;
  const ctx = { realRole, currentUserId: userId, record: { project_manager_id: project?.project_manager_id ?? null } };
  const notStarted = !day.id;
  // The database starts a day only on an issued work order.
  const mayEnter = can('create', 'safetyDay', ctx) && (!notStarted || workOrder?.status === 'Issued');
  const seePeople = can('viewPeople', 'safetyDay', ctx);
  const editable = day.status === 'draft' && mayEnter;
  const roster = useSafetyRoster(day.work_order_id, day.work_date);
  const attendance = useAttendanceDay(day.work_order_id, day.work_date);
  const serverDay = useSafetyWorkOrderDays(day.work_order_id, day.work_date, day.work_date, true);
  const m = useSafetyMutations();
  const [correcting, setCorrecting] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);
  const rosterReady = !roster.isPending && !roster.isError;
  const serverReady = !serverDay.isPending;
  // The database's own missing-rule (safety_day_missing, migration 1412) is the authority on whether a fitness check
  // is still owed; any member can read its answer through safety_work_order_days. Attendance rows are readable only
  // to crew roles, so they merely narrow WHO is named: when they come back empty (an Engineer's row rules) or the
  // server could not answer, the unchecked roster is named instead. Header and lock dialog share this set (#2998).
  const serverParts = serverDay.data?.find((r) => r.work_date === day.work_date)?.missing ?? null;
  const serverMissing = serverParts?.includes('safety_record') ? null : serverParts; // read before the day was started
  const fitnessOwed = serverMissing === null || serverMissing.includes('fitness_check');
  const checked = (id: string) => detail.fitness.some((f) => f.worker_id === id && f.result !== 'not_checked');
  const presentIds = new Set((attendance.data ?? []).filter((r) => r.status === 'present').map((r) => r.worker_id));
  const narrowed = (roster.data ?? []).filter((w) => presentIds.has(w.worker_id));
  const present = !fitnessOwed ? [] : narrowed.some((w) => !checked(w.worker_id)) ? narrowed : (roster.data ?? []);
  const readiness = lockReadiness(detail.checklist, detail.fitness, present);

  const status = deriveSafetyDayStatus({
    status: day.status,
    presentWorkerIds: present.map((w) => w.worker_id),
    fitness: detail.fitness.map((f) => ({ workerId: f.worker_id, result: f.result })),
    talks: detail.talks.map((x) => ({ photoCount: x.photos.length })),
    checklist: detail.checklist.map((c) => ({ answer: c.answer })),
  });
  // The database's refusals, in the reader's language (never the raw sentence).
  const lockRefusal = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : '';
    if (/needs a note/.test(msg)) return t('lock.errNote', 'A checklist item answered No needs a note. Write the note, then lock again.');
    if (/already locked/.test(msg)) return t('lock.errLocked', 'This day is already locked. Reload the page.');
    const { headline, detail: d } = classifyMutationError(err);
    return d ? joinSentences(headline, d) : headline;
  };
  const submit = async () => {
    setLockError(null);
    try {
      await m.submitDay.mutateAsync(day.id);
      setLocking(false);
      toast(t('toast.submitted', 'Safety day submitted and locked'), undefined, 'success');
    } catch (err) { setLockError(lockRefusal(err)); }
  };
  const correct = async (reason: string) => {
    setDialogError(null);
    try {
      const id = await m.correctDay.mutateAsync({ id: day.id, reason });
      setCorrecting(false);
      toast(t('toast.corrected', 'Correction started'), undefined, 'success');
      navigate(`/safety-days/${id}`);
    } catch (err) { const { headline, detail: d } = classifyMutationError(err); setDialogError(d ? joinSentences(headline, d) : headline); }
  };

  return (
    <RecordShell
      trail={[{ label: t('summary.title', 'Safety summary'), href: '/safety' }, { label: t('form.title', 'Safety day') }]}
      back={{ label: workOrder?.wo_number ? t('form.workOrderNumber', { defaultValue: 'Work order {{number}}', number: workOrder.wo_number }) : t('form.workOrder', 'Work order'), onBack: () => navigate(`/work-orders/${day.work_order_id}`), className: 'hidden max-[920px]:block', phoneOnly: false }}
      items={[]} value="" onChange={() => undefined}
      ariaLabel={t('form.sections', 'Safety day sections')} idBase="safety-day"
      header={<RecordHeader
        panelInset
        actionsOnTitleRow
        mobileActionsPersistent
        clampNameOnMobile
        name={t('form.title', 'Safety day')}
        status={<span data-testid="safety-day-status" data-status={notStarted ? 'not_started' : day.status}>
          <StatusPill variant={day.status === 'locked' ? 'won' : 'open'}>{notStarted ? t('today.none', 'Not started') : day.status === 'locked' ? t('day.locked', 'Locked') : t('day.draft', 'Draft')}</StatusPill>
        </span>}
        meta={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{formatDay(day.work_date)}</span>
            <Link to={`/work-orders/${day.work_order_id}`} className="text-primary-text hover:underline">{workOrder?.wo_number || workOrder?.title || t('form.workOrder', 'Work order')}</Link>
            {day.version > 1 && <span>{t('form.version', { defaultValue: 'Version {{n}}', n: day.version })}</span>}
          </span>
        }
        actions={(
          <div className="flex flex-wrap gap-2">
            {editable && <Button disabled={notStarted || !loaded || !rosterReady || !serverReady} variant="primary" onClick={() => { setLockError(null); setLocking(true); }} data-testid="safety-submit"><Icon name="check" />{t('actions.submit', 'Submit and lock')}</Button>}
            {day.status === 'locked' && mayEnter && <Button variant="outline" onClick={() => { setDialogError(null); setCorrecting(true); }} data-testid="safety-correct"><Icon name="pencil" />{t('actions.correct', 'Correct')}</Button>}
          </div>
        )}
      >
        {day.correction_reason && <p className="text-foreground">{t('form.correction', { defaultValue: 'Correction: {{reason}}', reason: day.correction_reason })}</p>}
        {!notStarted && loaded && day.status === 'draft' && status.missing.length > 0 && (
          <p className="text-muted-foreground" data-testid="safety-missing">{t('form.stillNeeded', { defaultValue: 'Still needed: {{parts}}', parts: status.missing.map((p) => t(`parts.${p}`, SAFETY_PART_LABEL[p as keyof typeof SAFETY_PART_LABEL] ?? p)).join(', ') })}</p>
        )}
      </RecordHeader>}>
      <RecordStack>
        {notStarted && mayEnter && <StatusNotice tone="neutral">{t('form.notSavedYet', 'Nothing is saved yet. Your first entry saves this day as a draft.')}</StatusNotice>}
        <GoToRow hasPermit={detail.permits.length > 0} />
        {onRetry && <ListState variant="error" title={t('form.error', 'This safety day could not be loaded.')} onRetry={onRetry} />}
        {roster.isError && <ListState variant="error" title={t("common:ui.errorBoundary.title", "Something went wrong")} onRetry={() => void roster.refetch()} />}
        {roster.isPending && <ListState variant="loading" />}
        {/* A roster that was read stays: a later failed refresh must not take away what was typed. */}
        {roster.data && <FitnessPart detail={detail} roster={roster.data} editable={editable} seePeople={seePeople} start={start} />}
        {roster.data && <ToolboxPart detail={detail} roster={roster.data} editable={editable} seePeople={seePeople} start={start} />}
        <ChecklistPart detail={detail} editable={editable} start={start} />
        <PermitsPart detail={detail} editable={editable} start={start} />
        <OfficerPart detail={detail} mayEnter={mayEnter} start={start} />
      </RecordStack>
      <ConfirmDialog open={locking} tone="default" title={t('lock.title', 'Lock this safety day?')}
        description={(
          <div className="space-y-2" data-testid="safety-lock-body">
            <p>{t('lock.body', 'After locking, this record cannot be edited. Only a correction with a reason changes it.')}</p>
            {readiness.uncheckedWorkers.length > 0 && (
              <p data-testid="safety-lock-unchecked">{t('lock.unchecked', { defaultValue: 'Not yet checked: {{names}}', names: readiness.uncheckedWorkers.join(', ') })}</p>
            )}
            {readiness.noWithoutNote.length > 0 && (
              <p className="text-destructive-text" data-testid="safety-lock-note">{t('lock.needNote', { defaultValue: 'Write a note for the No answers first: {{items}}', items: readiness.noWithoutNote.join(', ') })}</p>
            )}
          </div>
        )}
        confirmLabel={t('actions.submit', 'Submit and lock')} confirmDisabled={!rosterReady || readiness.noWithoutNote.length > 0} loading={m.submitDay.isPending}
        error={lockError} onCancel={() => setLocking(false)} onConfirm={() => void submit()} />
      <ReasonDialog open={correcting} kind="return" title={t('correct.title', 'Correct this safety day')} label={t('correct.label', 'Reason for the correction')}
        confirmLabel={t('correct.confirm', 'Start correction')} loading={m.correctDay.isPending} error={dialogError}
        onConfirm={(r) => void correct(r)} onCancel={() => setCorrecting(false)} />
    </RecordShell>
  );
};
export default SafetyDayForm;
