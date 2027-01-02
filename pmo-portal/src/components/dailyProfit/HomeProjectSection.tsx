import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { ListState } from '@/src/components/blocks/ListState';
import { RecordEmptyState } from '@/src/components/blocks/RecordEmptyState';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useToast } from '@/src/components/blocks/Toast';
import { DateField } from '@/src/components/blocks/fields';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { focusAfterRow } from '@/src/components/blocks/form/inlineRow';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { ProjectSearchField, type ProjectChoice } from '@/src/components/projects/ProjectSearchField';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { MobileDecisionBar } from '@/src/components/templates/MobileDecisionBar';
import { DataTable, type Column, type DataTableProps } from '@/src/components/templates/table';
import { useHomeProjectMutations, useHomeProjects, type HomeProjectKind } from '@/src/hooks/useHomeProjects';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import type { HomeProjectRow } from '@/src/lib/dailyProfit/contract';
import { formatDay } from '@/src/lib/format';
import { ISO_DAY } from '@/src/lib/parseDayInput';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { parseRefusal, useRefusalText } from '@/src/lib/refusals';
import { addDays } from '@/src/lib/reports/months';

type Subject = { id: string; name: string; code: string };
/** The sentences that name the person or the machine. `planned` says where the days before a planned move stay. */
export interface HomeProjectTexts { empty: string; help: string; planned: (project: string) => string }

/** The first allowed ISO date carried by `DP_HOME_NOT_AFTER`'s `details` JSON, if present. */
function refusalFirstDate(err: unknown): string | null {
  if (parseRefusal(err)?.code !== 'DP_HOME_NOT_AFTER') return null;
  const raw = (err as { details?: unknown } | null)?.details;
  if (typeof raw !== 'string') return null;
  try {
    const d = (JSON.parse(raw) as { date?: unknown } | null)?.date;
    return typeof d === 'string' && ISO_DAY.test(d) ? d : null;
  } catch { return null; }
}

/** The refusal in words. `notFound` says what is missing: the project of a save, or the move of a cancel. */
function useHomeProjectRefusal(notFound: string): (err: unknown) => SubmitError {
  const words = useRefusalText();
  return (err) => {
    if (parseRefusal(err)?.code === 'DP_NOT_FOUND') return { headline: notFound };
    const { headline, detail } = words(err);
    return { headline, detail };
  };
}

/** The rows by start date under a section of a record: the home projects and the monthly costs. */
export function StartHistory<T extends { id: string }>({ title, ...table }: { title: string } & Pick<DataTableProps<T>, 'rows' | 'columns' | 'tableId' | 'mobileCardTitle' | 'mobileCardDetails'>) {
  return (
    <div className="-mx-[var(--space-content-inset)] -mb-[var(--space-content-inset)]">
      <h3 className="px-[var(--space-content-inset)] pb-2 text-sm font-medium">{title}</h3>
      <DataTable<T> tableId={table.tableId} embedded rowKey={(r) => r.id} accessibleName={title} {...table} />
    </div>
  );
}

/**
 * The home project of a person or a machine: where the working days without a field record are charged. Both records show the same
 * section. `mayMove` shows the move and its cancel. `bar` puts the move in the bottom bar of a phone, for a record that has no bar of its own.
 */
export function HomeProjectSection({ kind, subject, texts, mayMove, bar = false }: {
  kind: HomeProjectKind; subject: Subject; texts: HomeProjectTexts; mayMove: boolean; bar?: boolean;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const inBar = useIsNarrow() && bar;
  const today = useOrgToday();
  const q = useHomeProjects(kind, subject.id);
  const { cancel } = useHomeProjectMutations(kind, subject.id);
  const refusal = useHomeProjectRefusal(t('dailyProfit:home.alreadyCancelled', 'This move is already cancelled.'));
  const moveRef = useRef<HTMLButtonElement>(null);
  const [moving, setMoving] = useState(false);
  const [problem, setProblem] = useState<SubmitError | null>(null);

  const rows = q.data ?? [];
  const planned = rows.filter((r) => r.startsOn > today);
  const started = rows.slice(planned.length);
  const current = started[0];
  const nameOf = (r: HomeProjectRow) => r.projectName ?? t('dailyProfit:home.none', 'No home project');
  /** The last day of a row: the day before the next one starts. The current row has none. */
  const endOf = (r: HomeProjectRow) => { const next = started[started.indexOf(r) - 1]; return next ? addDays(next.startsOn, -1) : null; };
  const before = (r: HomeProjectRow): HomeProjectRow | undefined => rows[rows.indexOf(r) + 1];
  const changed = (r: HomeProjectRow) => [r.changedBy, formatDay(r.changedAt)].filter(Boolean).join(', ');
  const moveLabel = rows.length ? t('dailyProfit:home.move', 'Move') : t('dailyProfit:home.set', 'Set project');

  /** The pressed button can leave with its row. Focus then goes to the move, also in the bar of a phone. */
  const [done, setDone] = useState(0);
  useEffect(() => { if (done) focusAfterRow(() => moveRef.current ?? document.querySelector<HTMLElement>('[data-testid="mobile-decision-bar"] button')); }, [done]);

  const undo = async (id: string) => {
    setProblem(null);
    try {
      await cancel.mutateAsync(id);
      toast(t('dailyProfit:home.cancelled', 'Move cancelled'), undefined, 'success');
    } catch (err) { setProblem(refusal(err)); }
    setDone((n) => n + 1);
  };

  const moveButton = (size?: 'sm') => mayMove && !inBar
    ? <Button ref={moveRef} variant="outline" size={size} className="max-sm:min-h-11" onClick={() => setMoving(true)}>{moveLabel}</Button> : undefined;

  const columns: Column<HomeProjectRow>[] = [
    { key: 'project', header: t('dailyProfit:home.columnProject', 'Project'), kind: 'primary', rowHeader: true, cell: nameOf },
    { key: 'from', header: t('dailyProfit:home.columnFrom', 'Start'), cell: (r) => <span className="whitespace-nowrap">{formatDay(r.startsOn)}</span> },
    { key: 'until', header: t('dailyProfit:home.columnUntil', 'End'), cell: (r) => { const end = endOf(r); return <span className="whitespace-nowrap">{end ? formatDay(end) : t('dailyProfit:home.now', 'Now')}</span>; } },
    { key: 'by', header: t('dailyProfit:home.columnBy', 'Changed by'), cell: changed },
  ];

  return (
    <RecordSection title={t('dailyProfit:home.title', 'Home project')} data-testid="home-project-section"
      actions={rows.length > 0 ? moveButton('sm') : undefined}>
      {q.isPending && <ListState variant="loading" rows={2} />}
      {!q.isPending && q.isError && <ListState variant="error" title={t('dailyProfit:home.loadError', 'The home project could not be loaded.')}
        onRetry={() => void q.refetch()} retryLabel={t('dailyProfit:home.retry', 'Retry')} />}
      {problem && <StatusNotice role="alert" tone="error" flow className="mb-[var(--space-group)]">{problem.headline} {problem.detail}</StatusNotice>}
      {!q.isPending && !q.isError && (rows.length === 0
        ? <RecordEmptyState icon="folder" title={t('dailyProfit:home.empty', 'No home project yet')}
            description={texts.empty} action={moveButton()} />
        : <div className="flex flex-col gap-[var(--space-group)]">
            <div>
              {current && <p className="text-sm text-muted-foreground">{t('dailyProfit:home.current', 'Current home project')}</p>}
              <p className="text-base font-semibold">{current ? nameOf(current) : t('dailyProfit:home.nowNone', 'No home project now')}</p>
              {current && <p className="text-sm text-muted-foreground">{t('dailyProfit:home.since', 'Since {{date}}', { date: formatDay(current.startsOn) })}</p>}
            </div>
            {planned.map((r) => (
              <StatusNotice key={r.id} role="status" tone="neutral" foreground flow>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">{r.projectId
                      ? t('dailyProfit:home.futureNote', 'Moves to {{project}} from {{date}}', { project: nameOf(r), date: formatDay(r.startsOn) })
                      : t('dailyProfit:home.futureNoteNone', 'No home project from {{date}}', { date: formatDay(r.startsOn) })}</p>
                    {before(r)?.projectName && <p className="text-muted-foreground">{texts.planned(before(r)!.projectName!)}</p>}
                  </div>
                  {mayMove && <Button variant="ghost" size="sm" className="max-sm:min-h-11" loading={cancel.isPending} onClick={() => void undo(r.id)}>{t('dailyProfit:home.undo', 'Cancel')}</Button>}
                </div>
              </StatusNotice>
            ))}
            <p className="text-sm text-muted-foreground">{current?.projectId ? texts.help : texts.empty}</p>
            {started.length > 0 && <StartHistory<HomeProjectRow> title={t('dailyProfit:home.history', 'History')} rows={started} columns={columns} tableId={`${kind}-home-projects`}
              mobileCardTitle={nameOf}
              mobileCardDetails={(r) => { const end = endOf(r); return <div className="text-sm text-muted-foreground">
                <p>{end ? t('dailyProfit:home.period', '{{from}} to {{until}}', { from: formatDay(r.startsOn), until: formatDay(end) })
                  : t('dailyProfit:home.periodNow', '{{from}} to now', { from: formatDay(r.startsOn) })}</p>
                <p>{changed(r)}</p>
              </div>; }} />}
          </div>)}
      {bar && mayMove && !q.isPending && !q.isError && <MobileDecisionBar label={t('dailyProfit:home.title', 'Home project')}
        actions={[{ key: 'move', label: moveLabel, variant: 'primary', onSelect: () => setMoving(true) }]} />}
      {moving && <MoveDialog kind={kind} subject={subject} rows={rows} today={today} onClose={() => { setMoving(false); setDone((n) => n + 1); }} />}
    </RecordSection>
  );
}

/** `rows`: saved home projects, newest start first. A new start comes after the latest, unless the project and start match a saved row. */
function MoveDialog({ kind, subject, rows, today, onClose }: { kind: HomeProjectKind; subject: Subject; rows: HomeProjectRow[]; today: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { save } = useHomeProjectMutations(kind, subject.id);
  const refusal = useHomeProjectRefusal(t('dailyProfit:home.closedProject', 'This project is closed or no longer exists. Choose another project.'));
  const [project, setProject] = useState<ProjectChoice | null>(null);
  const [noProject, setNoProject] = useState(false);
  const [startsOn, setStartsOn] = useState('');
  const [serverFirst, setServerFirst] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);

  const latest = rows[0];
  const latestFirst = latest ? addDays(latest.startsOn, 1) : undefined;
  const first = serverFirst && (!latestFirst || serverFirst > latestFirst) ? serverFirst : latestFirst;
  const chosen = Boolean(project || noProject);
  const chosenProjectId = noProject ? null : project?.id;
  const sameAsSaved = Boolean(chosen && startsOn && rows.some((r) => r.startsOn === startsOn && r.projectId === chosenProjectId));
  const tooEarly = Boolean(!sameAsSaved && first && startsOn && startsOn < first);
  const day = formatDay(startsOn);
  const noProjectLabel = t('dailyProfit:home.none', 'No home project');
  const pickDate = (d: string) => { setStartsOn(d); setServerFirst(null); setSubmitError(null); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!chosen || !startsOn) return;
    if (tooEarly) { focusFirstInvalid(); return; }
    try {
      await save.mutateAsync({ projectId: noProject ? null : project!.id, startsOn });
      toast(t('dailyProfit:home.moved', 'Home project saved'), undefined, 'success');
      onClose();
    } catch (err) {
      const next = refusalFirstDate(err);
      if (next) setServerFirst(next);
      setSubmitError(refusal(err));
    }
  };

  return (
    <EntityFormModal open appValidates onClose={onClose} onSubmit={(e) => void submit(e)}
      title={latest ? t('dailyProfit:home.moveTitle', 'Move home project') : t('dailyProfit:home.setTitle', 'Set home project')}
      submitLabel={latest ? t('dailyProfit:home.save', 'Save move') : t('dailyProfit:home.saveFirst', 'Save home project')}
      submitDisabled={!chosen || !startsOn} loading={save.isPending} dirty={Boolean(chosen || startsOn)} submitError={submitError}>
      <p className="mb-[var(--space-group)] text-sm"><span className="font-medium">{subject.name}</span> <span className="text-muted-foreground">{subject.code}</span></p>
      <FormGrid>
        <div className="flex flex-col gap-2">
          <ProjectSearchField required={!noProject} disabled={noProject} label={t('dailyProfit:home.formProject', 'New home project')} value={project?.id ?? ''} selected={project}
            onChange={(_id, choice) => { setProject(choice); if (choice) setNoProject(false); }} noneLabel={t('dailyProfit:home.projectPlaceholder', 'Choose a project')} />
          <Checkbox checked={noProject} label={noProjectLabel} onChange={(checked) => { setNoProject(checked); if (checked) setProject(null); }}>
            {noProjectLabel}
          </Checkbox>
        </div>
        <DateField required label={t('dailyProfit:home.formStart', 'Starts on')} value={startsOn}
          onChange={(v) => { setStartsOn(v); if (serverFirst && v >= serverFirst) setServerFirst(null); }} min={first}
          error={tooEarly && first ? (
            <span>{latest && latestFirst === first
              ? (latest.startsOn > today
                ? (latest.projectName
                  ? t('dailyProfit:home.earliestPlanned', 'A move to {{project}} is planned from {{date}}. Earliest {{first}}. For an earlier date, cancel that move first.', { project: latest.projectName, date: formatDay(latest.startsOn), first: formatDay(first) })
                  : t('dailyProfit:home.earliestPlannedNone', 'No home project is planned from {{date}}. Earliest {{first}}. For an earlier date, cancel that move first.', { date: formatDay(latest.startsOn), first: formatDay(first) }))
                : t('dailyProfit:home.earliest', 'The current home project started {{date}}. Earliest {{first}}.', { date: formatDay(latest.startsOn), first: formatDay(first) }))
              : null}
              <Button type="button" size="sm" variant="outline" className="mt-2 flex text-foreground max-sm:min-h-11" onClick={() => pickDate(first)}>{t('dailyProfit:home.useDate', 'Use {{date}}', { date: formatDay(first) })}</Button></span>
          ) : undefined}
          helper={startsOn && !tooEarly && latest?.projectName ? t('dailyProfit:home.hintBefore', 'Days before {{date}} stay charged to {{project}}', { date: day, project: latest.projectName }) : undefined} />
      </FormGrid>
      {chosen && startsOn && startsOn < today && !tooEarly && (
        <StatusNotice role="status" tone="warning" flow className="mt-[var(--space-group)]">
          <p className="font-medium">{t('dailyProfit:home.pastTitle', 'Days already calculated change')}</p>
          <p>{noProject
            ? t('dailyProfit:home.pastWarningNone', 'From {{date}}, working days without a field record are charged to no project. The profit of working days since {{date}} is calculated again and noted.', { date: day })
            : t('dailyProfit:home.pastWarning', 'From {{date}}, working days without a field record move to {{project}}. The profit of working days since {{date}} is calculated again and noted.', { date: day, project: projectDisplayName(project!) })}</p>
        </StatusNotice>
      )}
    </EntityFormModal>
  );
}
