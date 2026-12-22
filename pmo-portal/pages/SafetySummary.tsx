import { ToolbarRow } from '@/src/components/templates/ToolbarRow';
import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { Table } from '@/src/components/shadcn/table';
import { Card } from '@/src/components/blocks/Card';
import { DateField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { ProjectSearchField, type ProjectChoice } from '@/src/components/projects/ProjectSearchField';
import { useSafetySummary, useSafetySummaryDetail } from '@/src/hooks/useSafetyDays';
import { useSafetyTargets } from '@/src/hooks/useSafetyTargets';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { deriveSafetySummaryView, formatSafetyMinutes, toClientExport, type SafetyFigure, type SafetyFigureKey } from '@/src/lib/safetyDay';
import { formatDay, formatMonthYearShort } from '@/src/lib/format';
import type { SafetyDetailKind } from '@/src/lib/db/safetyDays';
import { orgDayNow } from '@/src/hooks/useOrgToday';
import { useOpenIncidentCount } from '@/src/hooks/useIncidents';
import { useOrgFeatures } from '@/src/hooks/useOrgFeatures';
import { useFeature } from '@/src/auth/useFeature';
import { WaitsOnYou } from '@/src/components/dashboard/DashParts';
import { FigureHiddenLine, KPIRow, KPITile } from '@/src/components/blocks/figures';

const DETAIL_KIND: Partial<Record<SafetyFigureKey, SafetyDetailKind>> = {
  lostTimeIncidents: 'lost_time_incidents',
  recordableIncidents: 'recordable_incidents',
  nearMisses: 'near_misses',
  toolboxTalks: 'toolbox_talks',
  completeDays: 'complete_days',
  daysWithoutRecord: 'days_without_record',
};

const FIGURE_LABEL: Record<SafetyFigureKey, string> = {
  workedMinutes: 'Worked hours', safeMinutes: 'Safe hours', lostTimeIncidents: 'Lost-time incidents', recordableIncidents: 'Recordable incidents',
  nearMisses: 'Near misses', toolboxTalks: 'Toolbox talks held', completeDays: 'Complete days', daysWithoutRecord: 'Days worked without a safety record',
};

const thisMonth = () => orgDayNow().slice(0, 7);

/**
 * `/safety` (#2596, FR-DSF-011..014): the monthly safety summary, per project or for the organisation. One database read;
 * every count opens the rows behind it; a figure that cannot be computed is hidden with its reason, never shown as 0.
 * `?view=client` is the read-only page for the client: figures only, no names, no photos, no project.
 */
const SafetySummary: React.FC = () => {
  const { t } = useTranslation('safety');
  const enabled = useOrgSwitch('safetyRecords');
  const [params, setParams] = useSearchParams();
  const client = params.get('view') === 'client';
  const [month, setMonth] = useState(thisMonth());
  const [project, setProject] = useState('');
  const [open, setOpen] = useState<SafetyFigureKey | null>(null);
  const [pickedProject, setPickedProject] = useState<ProjectChoice | null>(null);
  const monthDate = /^\d{4}-\d{2}$/.test(month) ? `${month}-01` : null;
  const summary = useSafetySummary(project || null, monthDate);
  const targets = useSafetyTargets();
  const features = useOrgFeatures();
  const incidentsEnabled = useFeature('incidents');
  const count = useOpenIncidentCount(!client && enabled.data === true && Boolean(features.data) && incidentsEnabled);
  const detail = useSafetySummaryDetail(open ? DETAIL_KIND[open] ?? null : null, project || null, monthDate);

  if (enabled.isPending) return <ListState variant="loading" rows={4} />;
  if (enabled.isError) return <ListState variant="error" title={t('summary.error')} onRetry={() => void enabled.refetch()} />;
  if (!enabled.data) return <ListState variant="empty" icon="reports" title={t('summary.off', 'Safety records are turned off for this organisation. An Admin can turn them on under Modules.')} />;

  const figures = summary.data ? deriveSafetySummaryView(summary.data) : [];
  const incidentKeys: SafetyFigureKey[] = ['lostTimeIncidents', 'recordableIncidents', 'nearMisses'];
  const orderedFigures = (items: SafetyFigure[]) => {
    const isActiveIncident = (f: SafetyFigure) => incidentKeys.includes(f.key) && f.value !== null && f.value > 0;
    return [...items.filter(isActiveIncident), ...items.filter((f) => !isActiveIncident(f))];
  };
  const label = (f: SafetyFigure) => t(`summary.figure.${f.key}`, FIGURE_LABEL[f.key]);
  const value = (f: SafetyFigure) => (f.value === null ? '—' : f.unit === 'minutes' ? formatSafetyMinutes(f.value) : String(f.value));
  const hidden = figures.filter((f) => f.hidden);
  const tiles = !summary.isPending && !summary.isError && <div data-testid="safety-figures"><KPIRow dashboardCount={figures.length} className="min-[900px]:grid-flow-row min-[900px]:grid-cols-6 min-[900px]:auto-cols-auto min-[900px]:[&>*]:col-span-2 min-[900px]:[&>*:nth-child(n+7)]:col-span-3">
    {orderedFigures(client ? deriveSafetySummaryView({ ...summary.data, ...toClientExport(summary.data), timezone: '', projectId: null, hidden: summary.data.hidden }) : figures).map((f) => {
      const kind = DETAIL_KIND[f.key];
      const drill = !client && kind && f.value !== null && f.value > 0;
      return <KPITile key={f.key} icon="reports" tone="blue" label={label(f)} value={<span data-testid={`safety-figure-${f.key}`}>{value(f)}</span>} footerContent={(targets.data?.[f.key] != null || drill) ? <>
        {targets.data?.[f.key] != null && <div className="text-control text-muted-foreground" data-testid={`safety-target-${f.key}`}>
          {t('summary.target', { defaultValue: 'Organisation target: {{value}}', value: f.unit === 'minutes' ? formatSafetyMinutes(targets.data[f.key]!) : String(targets.data[f.key]) })}
        </div>}
        {drill && <button type="button" className="min-h-11 text-control text-primary-text hover:underline" aria-expanded={open === f.key} data-testid={`safety-drill-${f.key}`}
          onClick={() => setOpen(open === f.key ? null : f.key)}>{t('summary.showRows', 'Show the rows')}</button>}
      </> : undefined} />;
    })}
  </KPIRow></div>;

  return (
    <ListPage
      dashboard
      title={t('summary.title', 'Safety summary')}
      summary={<div className="space-y-[var(--space-panel-gap)]">
        <ToolbarRow variant="filters">
          <DateField label={t('summary.month', 'Month')} value={month ? `${month}-01` : ''} onChange={(v) => { setMonth(v.slice(0, 7)); setOpen(null); }} />
          {!client && <ProjectSearchField label={t('summary.project', 'Project')} value={project} selected={pickedProject}
            onChange={(v, picked) => { setPickedProject(picked); setProject(v); setOpen(null); }} noneLabel={t('summary.allProjects', 'All projects')} />}
          {client && <Button variant="ghost" onClick={() => setParams({})}>{t('summary.backToFull', 'Back to the full summary')}</Button>}
        </ToolbarRow>
        {!client && (features.data ? incidentsEnabled && <WaitsOnYou band testId="safety-open-incidents" pending={count.isPending} error={count.isError} onRetry={() => void count.refetch()}
          rows={count.data === undefined ? [] : [{ id: 'open-incidents', count: count.data, label: t('summary.openIncidents', 'Open incidents'), href: '/incidents', tone: 'neutral' }]} />
          : features.isError ? <ListState variant="error" title={t('summary.incidentsUnavailable', 'Open incidents could not be loaded.')} onRetry={() => void features.refetch()} />
          : <ListState variant="loading" rows={1} />)}
        {tiles}
      </div>}
      primaryAction={client
        ? <Button variant="outline" onClick={() => window.print()}><Icon name="doc" />{t('summary.print', 'Print')}</Button>
        : <Button variant="outline" onClick={() => setParams({ view: 'client' })} data-testid="safety-client-view"><Icon name="eye" />{t('summary.clientView', 'Client view')}</Button>}
      headerSubtitle={<>{monthDate && <span>{formatMonthYearShort(monthDate)}</span>}<span>{client ? t('summary.clientSubtitle', 'Figures for the month') : t('summary.subtitle', 'Hours, incidents and safety records for a month.')}</span>{hidden.length > 0 && <div data-testid="safety-hidden"><FigureHiddenLine compact countFigures figures={hidden.map((f) => ({ label: label(f), reason: `${label(f)}: ${(f.reason === 'no locked or approved attendance in this month' ? t('summary.noAttendanceHours', 'no locked or approved attendance in this month') : f.reason === 'no locked or approved attendance to count from' ? t('summary.noAttendanceSafe', 'no locked or approved attendance to count from') : f.reason) ?? t('summary.hiddenDefault', 'cannot be computed for this period')}` }))} /></div>}</>}
    >
    <div className="space-y-6 p-3">
      {summary.isPending ? <ListState variant="loading" rows={4} />
        : summary.isError ? <ListState variant="error" title={t('summary.error', 'The summary could not be loaded.')} onRetry={() => void summary.refetch()} />
        : (
          <>
            {targets.isError && <ListState variant="error" title={t('summary.targetError', 'Safety targets could not be loaded.')} onRetry={() => void targets.refetch()} />}
            {open && (
              <Card>
                <div className="p-4" data-testid="safety-detail">
                  <h2 className="text-group font-semibold">{t(`summary.figure.${open}`, FIGURE_LABEL[open])}</h2>
                  {detail.isPending ? <ListState variant="loading" rows={2} />
                    : detail.isError ? <ListState variant="error" title={t('summary.detailError', 'The rows could not be loaded.')} onRetry={() => void detail.refetch()} />
                    : (
                      <div className="relative mt-4 overflow-x-auto" role="region" aria-label={t(`summary.figure.${open}`, FIGURE_LABEL[open])} tabIndex={0}>
                        <Table containerClassName="contents" className="w-full text-control">
                          <thead className="text-left text-muted-foreground">
                            <tr>
                              <th scope="col" className="py-2 pr-4 font-medium">{t('day.date', 'Date')}</th>
                              <th scope="col" className="py-2 pr-4 font-medium">{t('summary.record', 'Record')}</th>
                              <th scope="col" className="py-2 font-medium">{t('summary.workOrder', 'Work order')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {detail.data.map((r, i) => (
                              <tr key={`${r.ref_id ?? r.date}-${i}`} data-testid="safety-detail-row">
                                <td className="py-2 pr-4 tabular-nums">{formatDay(r.date)}</td>
                                <td className="py-2 pr-4">{r.label}</td>
                                <td className="py-2">{r.work_order_id && <Link to={`/work-orders/${r.work_order_id}`} className="text-primary-text hover:underline">{t('summary.workOrder', 'Work order')}</Link>}</td>
                              </tr>
                            ))}
                          </tbody>
                        </Table>
                      </div>
                    )}
                </div>
              </Card>
            )}
          </>
        )}
    </div>
    </ListPage>
  );
};
export default SafetySummary;
