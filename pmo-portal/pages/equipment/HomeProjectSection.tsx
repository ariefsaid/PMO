import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { RecordEmptyState } from '@/src/components/blocks/RecordEmptyState';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useToast } from '@/src/components/blocks/Toast';
import { DateField } from '@/src/components/blocks/fields';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { ProjectSearchField, type ProjectChoice } from '@/src/components/projects/ProjectSearchField';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { DataTable, type Column } from '@/src/components/templates/table';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useAssetHomeProjects, useCancelAssetHomeProject, useSaveAssetHomeProject } from '@/src/hooks/useEquipment';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { HomeProjectRow } from '@/src/lib/dailyProfit/contract';
import { formatDay } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { parseRefusal } from '@/src/lib/refusals';
import { addDays } from '@/src/lib/reports/months';

type Asset = { id: string; name: string; code: string };

function useHomeProjectRefusal(): (err: unknown) => SubmitError {
  const { t } = useTranslation();
  return (err) => {
    switch (parseRefusal(err)?.code) {
      case 'DP_NOT_FOUND': return { headline: t('dailyProfit:home.closedProject', 'This project is closed or no longer exists. Choose another project.') };
      case 'DP_BAD_DATE': return { headline: t('dailyProfit:error.DP_BAD_DATE', 'Enter a date between 2000 and 2100.') };
      case 'DP_ROLE': return { headline: t('dailyProfit:error.DP_ROLE', 'Your role cannot do this. Ask your administrator.') };
      case 'DP_NOT_FUTURE': return { headline: t('dailyProfit:home.notFuture', 'This move has started, so it cannot be cancelled. Move to another project instead.') };
      default: { const c = classifyMutationError(err); return { headline: c.headline, detail: c.detail }; }
    }
  };
}

/** The home project of a machine: where the working days without a field record are charged. Every member reads it;
 *  who runs the machines moves it. The record has its own bottom bar on a phone, so the move stays in the section. */
export function HomeProjectSection({ asset }: { asset: Asset }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { realRole, effectiveRole } = useEffectiveRole();
  const mayMove = usePermission()('configure', 'equipmentAvailability', { record: { viewOnly: realRole !== effectiveRole } });
  const today = useOrgToday();
  const q = useAssetHomeProjects(asset.id);
  const cancel = useCancelAssetHomeProject();
  const refusal = useHomeProjectRefusal();
  const [moving, setMoving] = useState(false);
  const [problem, setProblem] = useState<SubmitError | null>(null);

  const rows = q.data ?? [];
  const planned = rows.filter((r) => r.startsOn > today);
  const started = rows.slice(planned.length);
  const current = started[0];
  const nameOf = (r: HomeProjectRow) => r.projectName ?? t('dailyProfit:home.none', 'No project yet');
  /** The last day of a row: the day before the next one starts. The current row has none. */
  const endOf = (r: HomeProjectRow) => { const next = started[started.indexOf(r) - 1]; return next ? addDays(next.startsOn, -1) : null; };
  const changed = (r: HomeProjectRow) => [r.changedBy, formatDay(r.changedAt)].filter(Boolean).join(', ');
  const moveLabel = rows.length ? t('dailyProfit:home.move', 'Move') : t('dailyProfit:home.set', 'Set project');

  const undo = async (id: string) => {
    setProblem(null);
    try {
      await cancel.mutateAsync(id);
      toast(t('dailyProfit:home.cancelled', 'Move cancelled'), undefined, 'success');
    } catch (err) { setProblem(refusal(err)); }
  };

  const columns: Column<HomeProjectRow>[] = [
    { key: 'project', header: t('dailyProfit:home.columnProject', 'Project'), kind: 'primary', rowHeader: true, cell: nameOf },
    { key: 'from', header: t('dailyProfit:home.columnFrom', 'Start'), cell: (r) => <span className="whitespace-nowrap">{formatDay(r.startsOn)}</span> },
    { key: 'until', header: t('dailyProfit:home.columnUntil', 'End'), cell: (r) => { const end = endOf(r); return <span className="whitespace-nowrap">{end ? formatDay(end) : t('dailyProfit:home.now', 'Now')}</span>; } },
    { key: 'by', header: t('dailyProfit:home.columnBy', 'Changed by'), cell: changed },
  ];

  return (
    <RecordSection title={t('dailyProfit:home.title', 'Home project')} data-testid="home-project-section"
      actions={rows.length > 0 && mayMove ? <Button variant="outline" size="sm" className="max-sm:min-h-11" onClick={() => setMoving(true)}>{moveLabel}</Button> : undefined}>
      {q.isPending && <ListState variant="loading" rows={2} />}
      {!q.isPending && q.isError && <ListState variant="error" title={t('dailyProfit:home.loadError', 'The home project could not be loaded.')}
        onRetry={() => void q.refetch()} retryLabel={t('dailyProfit:home.retry', 'Retry')} />}
      {!q.isPending && !q.isError && (rows.length === 0
        ? <RecordEmptyState icon="folder" title={t('dailyProfit:home.empty', 'No home project yet')}
            description={t('dailyProfit:home.emptyMachine', 'Without a field record and without a home project, the cost of a working day is charged to no project. This machine is on the list of what is not counted.')}
            action={!mayMove ? undefined : <Button variant="outline" className="max-sm:min-h-11" onClick={() => setMoving(true)}>{moveLabel}</Button>} />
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
                    <p className="font-medium">{t('dailyProfit:home.futureNote', 'Moves to {{project}} from {{date}}', { project: nameOf(r), date: formatDay(r.startsOn) })}</p>
                    {current && <p className="text-muted-foreground">{t('dailyProfit:home.futureNoteMachine', 'Until the day before, this machine stays charged to {{project}}.', { project: nameOf(current) })}</p>}
                  </div>
                  {mayMove && <Button variant="ghost" size="sm" className="max-sm:min-h-11" loading={cancel.isPending} onClick={() => void undo(r.id)}>{t('dailyProfit:home.undo', 'Cancel')}</Button>}
                </div>
              </StatusNotice>
            ))}
            {problem && <StatusNotice role="alert" tone="error" flow>{problem.headline} {problem.detail}</StatusNotice>}
            <p className="text-sm text-muted-foreground">{t('dailyProfit:home.helpMachine', 'On a working day without a field record, the monthly cost of this machine is charged to this project. With field records, the cost is split by hours.')}</p>
            {started.length > 0 && <div className="-mx-[var(--space-content-inset)] -mb-[var(--space-content-inset)]">
              <h3 className="px-[var(--space-content-inset)] pb-2 text-sm font-medium">{t('dailyProfit:home.history', 'History')}</h3>
              <DataTable<HomeProjectRow> embedded rows={started} columns={columns} rowKey={(r) => r.id} tableId="machine-home-projects"
                accessibleName={t('dailyProfit:home.history', 'History')}
                mobileCardTitle={nameOf}
                mobileCardDetails={(r) => { const end = endOf(r); return <div className="text-sm text-muted-foreground">
                  <p>{end ? t('dailyProfit:home.period', '{{from}} to {{until}}', { from: formatDay(r.startsOn), until: formatDay(end) })
                    : t('dailyProfit:home.periodNow', '{{from}} to now', { from: formatDay(r.startsOn) })}</p>
                  <p>{changed(r)}</p>
                </div>; }} />
            </div>}
          </div>)}
      {moving && <MoveDialog asset={asset} latest={rows[0]} today={today} onClose={() => setMoving(false)} />}
    </RecordSection>
  );
}

/** `latest`: the home project with the latest start, also one that is planned. A new start comes after it. */
function MoveDialog({ asset, latest, today, onClose }: { asset: Asset; latest: HomeProjectRow | undefined; today: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const save = useSaveAssetHomeProject();
  const refusal = useHomeProjectRefusal();
  const [project, setProject] = useState<ProjectChoice | null>(null);
  const [startsOn, setStartsOn] = useState('');
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);

  const first = latest ? addDays(latest.startsOn, 1) : undefined;
  const tooEarly = Boolean(first && startsOn && startsOn < first);
  const day = formatDay(startsOn);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!project || !startsOn) return;
    if (tooEarly) { focusFirstInvalid(); return; }
    try {
      await save.mutateAsync({ assetId: asset.id, projectId: project.id, startsOn });
      toast(t('dailyProfit:home.moved', 'Home project saved'), undefined, 'success');
      onClose();
    } catch (err) { setSubmitError(refusal(err)); }
  };

  return (
    <EntityFormModal open appValidates onClose={onClose} onSubmit={(e) => void submit(e)}
      title={latest ? t('dailyProfit:home.moveTitle', 'Move home project') : t('dailyProfit:home.setTitle', 'Set home project')}
      submitLabel={latest ? t('dailyProfit:home.save', 'Save move') : t('dailyProfit:home.saveFirst', 'Save home project')}
      submitDisabled={!project || !startsOn} loading={save.isPending} dirty={Boolean(project || startsOn)} submitError={submitError}>
      <p className="mb-[var(--space-group)] text-sm"><span className="font-medium">{asset.name}</span> <span className="text-muted-foreground">{asset.code}</span></p>
      <FormGrid>
        <ProjectSearchField required label={t('dailyProfit:home.formProject', 'New home project')} value={project?.id ?? ''} selected={project}
          onChange={(_id, choice) => setProject(choice)} noneLabel={t('dailyProfit:home.projectPlaceholder', 'Choose a project')} />
        <DateField required label={t('dailyProfit:home.formStart', 'Starts on')} value={startsOn} onChange={setStartsOn} min={first}
          error={tooEarly && latest && first ? (
            <span>{latest.startsOn > today ? t('dailyProfit:home.earliestPlanned', 'A move is planned for {{date}}. Earliest {{first}}.', { date: formatDay(latest.startsOn), first: formatDay(first) })
              : t('dailyProfit:home.earliest', 'The current home project started {{date}}. Earliest {{first}}.', { date: formatDay(latest.startsOn), first: formatDay(first) })}
              <Button type="button" size="sm" variant="outline" className="mt-2 flex text-foreground max-sm:min-h-11" onClick={() => setStartsOn(first)}>{t('dailyProfit:home.useDate', 'Use {{date}}', { date: formatDay(first) })}</Button></span>
          ) : undefined}
          helper={startsOn && !tooEarly && latest?.projectName ? t('dailyProfit:home.hintBefore', 'Days before {{date}} stay charged to {{project}}', { date: day, project: latest.projectName }) : undefined} />
      </FormGrid>
      {project && startsOn && startsOn < today && !tooEarly && (
        <StatusNotice role="status" tone="warning" flow className="mt-[var(--space-group)]">
          <p className="font-medium">{t('dailyProfit:home.pastTitle', 'Days already calculated change')}</p>
          <p>{t('dailyProfit:home.pastWarning', 'From {{date}}, working days without a field record move to {{project}}. The profit of working days since {{date}} is calculated again and noted.', { date: day, project: projectDisplayName(project) })}</p>
        </StatusNotice>
      )}
    </EntityFormModal>
  );
}
