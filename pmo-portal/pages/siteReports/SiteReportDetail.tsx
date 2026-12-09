import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import {
  Button, Icon, ListState, MobileDecisionBar, ReasonDialog, RecordHeader, RecordSection, RecordStack, SelectField, StatusPill,
  TextArea, TextField, useToast, type IconName, type MobileDecisionAction,
} from '@/src/components/ui';
import { BackBar } from '@/src/components/shell';
import { useIsNarrow } from '@/src/components/ui/useIsNarrow';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { can } from '@/src/auth/policy';
import { useWorkOrderSectionRollup } from '@/src/hooks/useWorkOrderSections';
import {
  useDailySiteReport, useDailySiteReportMutations, useDailySiteReportRevenue, useDsrLookups, useMySupervisedWorkOrders, useWorkOrderValidatedRevenue,
} from '@/src/hooks/useDailySiteReports';
import { useDailyReportValidateRoles } from '@/src/hooks/useDailyReportValidateRoles';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { formatCurrency, formatDay } from '@/src/lib/format';
import { dsrReportRevenue } from '@/src/lib/dsrRevenue';
import { waitingRoleLabel } from '@/src/lib/approvals/waitingFor';
import { dsrWaitingForText, useDsrValidationRoute } from '@/src/hooks/useDsrValidationRoute';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import type { UserRole } from '@/src/lib/db/adminUsers';
import type { DsrReportDetail } from '@/src/lib/db/dailySiteReports';
import {
  siteReportDraftInput, siteReportFormFromDetail, validateSiteReportForm, workingMinutes, type SiteReportForm,
} from './siteReportForm';
import { missingPartsFrom } from './emptyReport';
import { SiteReportPhotos } from './SiteReportPhotos';
import { SiteReportWho } from './SiteReportWho';
import { SiteCheckpoints } from './SiteCheckpoints';
import SiteReportPeopleHours from './SiteReportPeopleHours';
import { SiteReportStock } from './SiteReportStock';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useDsrStockSettings } from '@/src/hooks/useDsrStockIssue';

type Dialog = 'return' | 'correct' | null;

const hours = (minutes: number | null) => (minutes === null ? '—' : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`);

/**
 * #3270: decorative glyph for a header decision button. Keyed on `decisionActions[].key`,
 * the action's existing stable identity — never on the translated label. The label stays
 * the accessible name.
 */
const decisionIcon = (key: string): IconName => {
  switch (key) {
    case 'save': return 'check';
    case 'submit': return 'arrow-up';
    case 'withdraw': return 'back';
    case 'return': return 'back';
    case 'validate': return 'check';
    case 'correct': return 'pencil';
    default: return 'chev';
  }
};

/**
 * `/site-reports/:reportId` (#1522). Phone first: the day's sections in entry order, the decision bar in view.
 * Shows only what the server would allow (`can()` mirrors dsr_* RPCs; the RPCs decide). Money shows only to the
 * rate catalogue's readers; quantities show to everyone who can read the report.
 */
const SiteReportDetail: React.FC = () => {
  const { reportId } = useParams<{ reportId: string }>();
  const query = useDailySiteReport(reportId);
  const { t } = useTranslation('siteReport');
  const navigate = useNavigate();
  const back = <div className="hidden max-[920px]:block"><BackBar label={t('title', 'Site reports')} onBack={() => navigate('/site-reports')} /></div>;
  if (query.isPending) return (<>{back}<ListState variant="loading" rows={6} /></>);
  if (query.isError) return (<>{back}<ListState variant="error" title={t('detail.error', "Couldn't load this report")} onRetry={() => void query.refetch()} /></>);
  if (!query.data) return (<>{back}<ListState variant="empty" icon="reports" title={t('detail.notFound', 'Report not found')} /></>);
  return (<>{back}<SiteReportRecord detail={query.data} /></>);
};

const SiteReportRecord: React.FC<{ detail: DsrReportDetail }> = ({ detail }) => {
  const { t } = useTranslation(['siteReport', 'status', 'waitingList']);
  const navigate = useNavigate();
  const { toast } = useToast();
  const narrow = useIsNarrow();
  const currentUser = useAuth().currentUser;
  const userId = currentUser?.id ?? null;
  const builtInRoleKey = currentUser?.built_in_role ?? null;
  const dailyReportValidateRoles = useDailyReportValidateRoles().data;
  const { realRole } = useEffectiveRole();
  const roleLabels = useRoleLabels();
  const jobRoleLabel = useBuiltInRoleName();
  const { report } = detail;
  const project = detail.project ?? null;
  const qsReportRevenue = useOrgSwitch('qsReportRevenue').data === true;
  // 2886: a site supervisor validates by default only the reports of the work orders it supervises (unknown until read = no).
  const supervised = useMySupervisedWorkOrders(builtInRoleKey === 'site_supervisor');
  const supervisesWorkOrder = builtInRoleKey === 'site_supervisor' ? (supervised.data ?? []).includes(report.work_order_id) : undefined;
  const ctx = { realRole, builtInRoleKey, dailyReportValidateRoles, currentUserId: userId, record: { status: report.status, qs_report_revenue_enabled: qsReportRevenue, author_id: report.author_id, project_manager_id: project?.project_manager_id ?? null, supervisesWorkOrder } };
  const editable = (report.status === 'draft' || report.status === 'returned')
    && (report.author_id === userId || can('create', 'dailySiteReport', ctx));
  // The contract items and sections name the report's lines: a read-only report with no lines reads neither.
  const hasLines = editable || detail.progress.length > 0 || detail.consumables.length > 0;
  const showsSections = editable || detail.progress.length > 0;
  const sections = useWorkOrderSectionRollup(showsSections ? report.work_order_id : undefined, showsSections);
  const mayWithdraw = report.status === 'submitted' && report.author_id === userId;
  const mayValidate = report.status === 'submitted' && can('approve', 'dailySiteReport', ctx);
  const mayCorrect = report.status === 'validated' && !report.superseded_at && can('revise', 'dailySiteReport', ctx);
  const seeRevenue = can('view', 'dailySiteReportRevenue', ctx);
  const seeWorkOrderRevenue = can('view', 'dailySiteReportRevenue', { ...ctx, record: { ...ctx.record, qs_report_revenue_enabled: false } });

  // fix-waiting item 3: who the submitted report waits for, from the server's own route. The route is
  // SECURITY INVOKER over the existing report/project/profile policies and binds ONE visible Submitted
  // report; a draft/returned/validated report pays no read. While it loads, no name is claimed; a failed
  // read says so (with a retry); a proven empty route says nobody active can validate — a project with no
  // (eligible) PM never invents a project approver. The named person is spoken with the database's own
  // role word ("Project Manager") through the shared role-label seam.
  const route = useDsrValidationRoute(report.status === 'submitted' ? report.id : null);
  const waitingLabels = {
    role: (role: string) => roleLabels.label(role as UserRole),
    jobRole: jobRoleLabel,
    financeAdmin: waitingRoleLabel('roleFinanceAdmin', t),
    nobody: t('detail.nobodyCanValidate', 'Nobody active can validate this report right now.'),
    unavailable: t('common:uxs32.routeUnavailable', "Couldn't verify who can approve right now."),
  };
  // A known POSITIVE route (a named PM, or at least one eligible Admin/Finance) is still worth saying
  // while a background refresh fails. A known 'nobody' is NOT: it is a definitive statement that the
  // failed refresh may already have falsified, so the screen states the uncertainty instead.
  const knownRoute = route.data ?? null;
  const keepKnownRoute = knownRoute !== null
    && knownRoute.routeKind !== 'nobody'
    && knownRoute.routeKind !== 'unavailable';
  const waitingLine = report.status !== 'submitted'
    ? null
    : route.isError
      ? (keepKnownRoute && knownRoute ? dsrWaitingForText(knownRoute, t, waitingLabels) : waitingLabels.unavailable)
      : knownRoute
        ? dsrWaitingForText(knownRoute, t, waitingLabels)
        : null;

  const lookups = useDsrLookups(report.work_order_id, report.id, { idle: editable || detail.idle.length > 0, weather: editable || Boolean(report.weather_id), items: hasLines });
  const stock = useQuery({ queryKey: ['daily-site-reports', 'stock-items'], queryFn: () => repositories.stock.master.listItems(false), enabled: editable || detail.consumables.length > 0 });
  const revenue = useDailySiteReportRevenue(report.id, seeRevenue);
  const woRevenue = useWorkOrderValidatedRevenue(report.work_order_id, seeWorkOrderRevenue);
  const m = useDailySiteReportMutations(report.project_id);
  const stockOn = useDsrStockSettings().data?.enabled === true;

  const [form, setForm] = useState<SiteReportForm>(() => siteReportFormFromDetail(detail));
  const [dirty, setDirty] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  useEffect(() => { if (!dirty) setForm(siteReportFormFromDetail(detail)); }, [detail, dirty]);
  const errors = validateSiteReportForm(form);
  const update = (patch: Partial<SiteReportForm>) => { setForm((f) => ({ ...f, ...patch })); setDirty(true); };
  const errText = (key: string) => {
    if (!showErrors || !errors[key]) return undefined;
    return errors[key] === 'required' ? t('form.required', 'Required') : errors[key] === 'minutes' ? t('form.minutes', '1 to 1440 minutes') : t('form.positive', 'More than 0, up to 3 decimals');
  };

  const itemsData = lookups.items.data;
  const items = useMemo(() => itemsData ?? [], [itemsData]);
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const currency = detail.workOrder?.currency ?? 'XXX';
  const money = (v: string | number) => formatCurrency(Number(v), currency, { precision: 'minor' });
  const ratesReady = !revenue.isPending && !revenue.isError && revenue.data !== undefined;
  const rateByLine = new Map((revenue.data ?? []).map((r) => [r.line_id, r]));
  // Saved lines carry the server's rate (live for a draft, frozen once validated); the exact total is summed here.
  const lineRevenue = dsrReportRevenue(detail.progress.map((l) => ({ quantity: l.quantity, rate: rateByLine.get(l.id)?.rate ?? null })));

  const run = async (work: () => Promise<unknown>, success: string) => {
    try { await work(); toast(success, detail.workOrder?.label ?? '', 'success'); return true; } catch (err) {
      const missing = missingPartsFrom(err);
      if (missing) {
        const words = { progress: t('empty.progress', 'progress'), hours: t('empty.hours', 'start and end time'), photo: t('empty.photo', 'a photo') };
        const list = missing.map((part) => words[part]).join(', ');
        const headline = t('empty.headline', 'This report is empty');
        const d = t('empty.detail', { defaultValue: 'Add at least one of: {{list}}.', list });
        toast(headline, d, 'warning');
        setDialogError(joinSentences(headline, d));
        return false;
      }
      const { headline, detail: d } = classifyMutationError(err);
      toast(headline, d, 'warning');
      setDialogError(d ? joinSentences(headline, d) : headline);
      return false;
    }
  };
  const save = async () => {
    setShowErrors(true);
    if (Object.keys(errors).length > 0) return false;
    const ok = await run(() => m.save.mutateAsync(siteReportDraftInput(form, { id: report.id, workOrderId: report.work_order_id, workDate: report.work_date, variantId: report.variant_id })), t('toast.saved', 'Draft saved'));
    if (ok) setDirty(false);
    return ok;
  };
  const submit = async () => {
    // A sent report is locked, photos included, so a report without the paper-form photo is not sent: the author adds it first.
    if (!detail.photos.some((p) => p.kind === 'paper_form')) {
      toast(t('toast.needsPhotoFirst', 'Not sent: add a photo of the paper form first'), t('detail.needsPhotoAuthor', 'Add a photo of the paper form before you send. The validator cannot accept the report without it.'), 'warning');
      return;
    }
    if (!(await save())) return;
    await run(() => m.submit.mutateAsync(report.id), t('toast.submitted', 'Sent for validation'));
  };
  const withdraw = () => run(() => m.withdraw.mutateAsync(report.id), t('toast.withdrawn', 'Report taken back. You can edit it again.'));
  const validate = () => run(() => m.validate.mutateAsync(report.id), t('toast.validated', 'Report validated'));
  const hasPaperForm = detail.photos.some((p) => p.kind === 'paper_form');

  const decisionActions: MobileDecisionAction[] = [
    ...(editable ? [
      { key: 'save', label: t('actions.save', 'Save draft'), variant: 'outline' as const, onSelect: () => void save(), loading: m.save.isPending },
      { key: 'submit', label: t('actions.submit', 'Submit'), onSelect: () => void submit(), loading: m.submit.isPending },
    ] : []),
    ...(mayWithdraw ? [{ key: 'withdraw', label: t('actions.withdraw', 'Withdraw'), variant: 'outline' as const, onSelect: () => void withdraw(), loading: m.withdraw.isPending }] : []),
    ...(mayValidate ? [
      { key: 'return', label: t('actions.return', 'Return'), variant: 'outline' as const, onSelect: () => { setDialogError(null); setDialog('return'); } },
      { key: 'validate', label: t('actions.validate', 'Validate'), onSelect: () => void validate(), loading: m.validate.isPending, disabled: !hasPaperForm },
    ] : []),
    ...(mayCorrect ? [{ key: 'correct', label: t('actions.correct', 'Correct'), variant: 'outline' as const, onSelect: () => { setDialogError(null); setDialog('correct'); } }] : []),
  ];

  const total = workingMinutes(form.startTime, form.endTime);
  const peopleHours = lookups.hours.data?.peopleHours ?? '0';
  const equipmentHours = lookups.hours.data?.equipment ?? [];
  const lastReturn = [...detail.events].reverse().find((e) => e.action === 'returned');

  return (
    <div className="max-sm:pb-[var(--mobile-action-bar-height,0px)]">
      <RecordHeader
        panelInset
        actionsOnTitleRow
        clampNameOnMobile
        name={detail.workOrder?.label ?? t('detail.title', 'Site report')}
        status={<span data-testid="dsr-status" data-status={report.status}><StatusPill record="siteReport" state={report.status} /></span>}
        meta={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{formatDay(report.work_date)}</span>
            {project && <Link to={`/projects/${project.id}`} className="text-primary-text hover:underline">{project.name}</Link>}
            {report.version > 1 && <span>{t('detail.version', { defaultValue: 'Version {{n}}', n: report.version })}</span>}
          </span>
        }
        stats={seeRevenue ? [
          { label: t('revenue.day', 'Day revenue'), value: ratesReady ? <span data-testid="dsr-total">{money(lineRevenue.total)}</span> : revenue.isError ? t("common:ui.errorBoundary.title", "Something went wrong") : t("common:ui.listState.loading", "Loading…") },
          ...(seeWorkOrderRevenue && woRevenue.data !== undefined && detail.workOrder ? [{ label: t('revenue.toDate', 'Validated to date'), value: `${money(woRevenue.data)} / ${money(detail.workOrder.orderValue)}` }] : []),
        ] : undefined}
        actions={narrow ? undefined : (
          <div className="flex flex-wrap gap-2">
            {decisionActions.map((a) => (
              <Button key={a.key} variant={a.variant ?? 'primary'} onClick={a.onSelect} loading={a.loading} disabled={a.disabled}><Icon name={decisionIcon(a.key)} />{a.label}</Button>
            ))}
          </div>
        )}
      >
        {waitingLine && <p className="font-medium text-foreground" role="status" data-testid="dsr-waiting-for">{waitingLine}</p>}
        {report.status === 'submitted' && route.isError && (
          <Button variant="outline" size="sm" onClick={() => void route.refetch()}>{t('common:ui.listState.retry', 'Retry')}</Button>
        )}
        {editable && !hasPaperForm && <p className="text-foreground" role="status" data-testid="dsr-author-needs-photo">{t('detail.needsPhotoAuthor', 'Add a photo of the paper form before you send. The validator cannot accept the report without it.')}</p>}
        {mayValidate && !hasPaperForm && <p className="text-foreground">{t('detail.needsPhoto', 'A photo of the paper form is needed to validate')}</p>}
        {report.superseded_at && <p className="text-foreground">{t('detail.superseded', 'Replaced by a correction')}</p>}
        {report.correction_reason && <p className="text-foreground">{t('detail.correction', { defaultValue: 'Correction: {{reason}}', reason: report.correction_reason })}</p>}
      </RecordHeader>

      {seeRevenue && revenue.isError && <ListState variant="error" title={t("common:ui.errorBoundary.title", "Something went wrong")} onRetry={() => void revenue.refetch()} />}
      <RecordStack>
        {report.status === 'returned' && (
          <div role="status" className="rounded-lg border border-warning/30 bg-waiting-surface px-3.5 py-3" data-testid="dsr-returned">
            <div className="font-semibold text-warning-foreground">{t('status:siteReport.returned', 'Returned')}{lastReturn ? ` · ${formatDay(lastReturn.at)}` : ''}</div>
            <div className="text-foreground">{report.returned_reason}</div>
          </div>
        )}

        <RecordSection title={t('progress.title', 'Progress')} data-testid="dsr-progress">
          {seeRevenue && ratesReady && lineRevenue.unratedCount > 0 && (
            <p className="text-foreground">{t('progress.unrated', { defaultValue: '{{count}} lines without a rate', count: lineRevenue.unratedCount })}</p>
          )}
          {form.progress.length === 0 && !editable && <p className="text-muted-foreground">{t('progress.none', 'No progress recorded')}</p>}
          {editable && itemsData !== undefined && items.length === 0 && (
            <p className="text-foreground" data-testid="dsr-no-items">
              {project?.pm?.full_name
                ? t('progress.noItemsAsk', { defaultValue: 'This work order has no items yet. Ask {{name}}.', name: project.pm.full_name })
                : t('progress.noItems', 'This work order has no items yet. Ask the project manager.')}
            </p>
          )}
          {form.progress.length > 0 && <ul className="space-y-3">
            {form.progress.map((line, i) => {
              const saved = detail.progress[i];
              const rated = ratesReady && saved && saved.work_order_line_id === line.workOrderLineId ? lineRevenue.lines[i] : undefined;
              const item = itemById.get(line.workOrderLineId);
              const hasSection = (sections.data ?? []).some(s => s.sectionId) || Boolean(line.sectionId);
              return (
                <li key={i} className={`grid gap-2 sm:items-end ${hasSection ? 'sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]' : 'sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]'}`}>
                  {editable ? (
                    <>
                      <SelectField label={t('progress.item', 'Contract item')} value={line.workOrderLineId} error={errText(`progress.${i}.item`)}
                        onChange={(v) => update({ progress: form.progress.map((p, j) => (j === i ? { ...p, workOrderLineId: v } : p)) })}
                        options={[{ value: '', label: t('progress.pickItem', 'Choose an item') }, ...items.map((it) => ({ value: it.id, label: `${it.item_code} · ${it.description}` }))]} />
                      {hasSection && <SelectField label={t('progress.section', 'Section')} value={line.sectionId ?? ''}
                        onChange={(v) => update({ progress: form.progress.map((p, j) => j === i ? { ...p, sectionId: v } : p) })}
                        options={[{ value: '', label: t('progress.outsideSections', 'Outside sections') },
                          ...(sections.data ?? []).filter(s => s.sectionId && (!s.archivedAt || s.sectionId === line.sectionId))
                            .map(s => ({ value: s.sectionId as string, label: `${s.code} · ${s.name}` }))]} />}
                      {/* A hand-priced line has no stages: a sub-stage there removes its rate (dsr_line_rate). Kept when a draft already holds one. */}
                      {(item?.catalogue_item_id || line.subStage)
                        ? <TextField label={t('progress.stage', 'Sub-stage')} value={line.subStage}
                          onChange={(v) => update({ progress: form.progress.map((p, j) => (j === i ? { ...p, subStage: v } : p)) })} />
                        : <span aria-hidden />}
                      <TextField label={`${t('progress.quantity', 'Quantity')}${item ? ` (${item.unit})` : ''}`} inputMode="decimal" value={line.quantity} error={errText(`progress.${i}.quantity`)}
                        onChange={(v) => update({ progress: form.progress.map((p, j) => (j === i ? { ...p, quantity: v } : p)) })} />
                      <Button variant="ghost" onClick={() => update({ progress: form.progress.filter((_, j) => j !== i) })}>{t('form.remove', 'Remove')}</Button>
                    </>
                  ) : (
                    <>
                      <span className="text-foreground">{item ? `${item.item_code} · ${item.description}` : '—'}{line.subStage ? ` · ${line.subStage}` : ''}{line.sectionId ? ` · ${sections.data?.find(s => s.sectionId === line.sectionId)?.name ?? t('progress.section', 'Section')}` : ''}</span>
                      <span className="tabular-nums text-foreground">{line.quantity} {saved?.unit ?? item?.unit ?? ''}</span>
                    </>
                  )}
                  {seeRevenue && rated && (
                    <span className="tabular-nums text-foreground sm:text-right" data-testid="dsr-line-amount">
                      {rated.unrated ? <StatusPill variant="warn">{t('progress.noRate', 'No rate')}</StatusPill> : money(rated.amount as string)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>}
          {editable && (
            <Button variant="outline" className="mt-3" onClick={() => update({ progress: [...form.progress, { workOrderLineId: '', subStage: '', quantity: '' }] })}>
              {t('progress.add', 'Add progress')}
            </Button>
          )}
        </RecordSection>

        <SiteReportWho form={form} editable={editable} onChange={update} />

        <RecordSection title={t('hours.workTime', 'Work time')}>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label={t('hours.start', 'Start')} type="time" value={form.startTime} disabled={!editable} onChange={(v) => update({ startTime: v })} />
            <TextField label={t('hours.end', 'End')} type="time" value={form.endTime} disabled={!editable} onChange={(v) => update({ endTime: v })} />
            <p className="self-end text-foreground"><span className="text-muted-foreground">{t('hours.total', 'Total')}</span> <span className="tabular-nums">{hours(total)}</span></p>
          </div>
          {form.idle.length > 0 && <ul className="mt-3 space-y-3">
            {form.idle.map((idle, i) => (
              <li key={i} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end">
                <TextField label={t('hours.idleMinutes', 'Idle minutes')} inputMode="numeric" value={idle.minutes} disabled={!editable} error={errText(`idle.${i}.minutes`)}
                  onChange={(v) => update({ idle: form.idle.map((p, j) => (j === i ? { ...p, minutes: v } : p)) })} />
                <SelectField label={t('hours.idleReason', 'Reason')} value={idle.reasonId} disabled={!editable} error={errText(`idle.${i}.reason`)}
                  onChange={(v) => update({ idle: form.idle.map((p, j) => (j === i ? { ...p, reasonId: v } : p)) })}
                  options={[{ value: '', label: t('hours.pickReason', 'Choose a reason') }, ...(lookups.idle.data ?? []).map((o) => ({ value: o.id, label: o.label }))]} />
                {editable && <Button variant="ghost" onClick={() => update({ idle: form.idle.filter((_, j) => j !== i) })}>{t('form.remove', 'Remove')}</Button>}
              </li>
            ))}
          </ul>}
          {editable && (
            <Button variant="outline" className="mt-3" onClick={() => update({ idle: [...form.idle, { minutes: '', reasonId: '' }] })}>{t('hours.addIdle', 'Add idle time')}</Button>
          )}
        </RecordSection>

        <RecordSection title={t('hours.weather', 'Weather')}>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <SelectField label={t('hours.weather', 'Weather')} value={form.weatherId} disabled={!editable} onChange={(v) => update({ weatherId: v })}
              options={[{ value: '', label: t('hours.pickWeather', 'Not recorded') }, ...(lookups.weather.data ?? []).map((o) => ({ value: o.id, label: o.label }))]} />
            <TextField label={t('hours.weatherNote', 'Weather note')} value={form.weatherNote} disabled={!editable} onChange={(v) => update({ weatherNote: v })} />
          </div>
        </RecordSection>

        {(editable || form.consumables.length > 0) && <RecordSection title={t('consumables.title', 'Consumables used')}>
          {form.consumables.length > 0 && <ul className="space-y-3">
            {form.consumables.map((c, i) => (
              <li key={i} className={stockOn && items.length > 1 ? 'grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.5fr)_auto] sm:items-end' : 'grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end'}>
                <SelectField label={t('consumables.item', 'Stock item')} value={c.stockItemId} disabled={!editable} error={errText(`consumables.${i}.item`)}
                  onChange={(v) => update({ consumables: form.consumables.map((p, j) => (j === i ? { ...p, stockItemId: v } : p)) })}
                  options={[{ value: '', label: t('consumables.pickItem', 'Choose an item') }, ...(stock.data ?? []).map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }))]} />
                <TextField label={t('consumables.quantity', 'Quantity')} inputMode="decimal" value={c.quantity} disabled={!editable} error={errText(`consumables.${i}.quantity`)}
                  onChange={(v) => update({ consumables: form.consumables.map((p, j) => (j === i ? { ...p, quantity: v } : p)) })} />
                {stockOn && items.length > 1 && (
                  <SelectField label={t('consumables.workItem', 'Used on contract item')} value={c.workOrderLineId ?? ''} disabled={!editable}
                    onChange={(v) => update({ consumables: form.consumables.map((p, j) => (j === i ? { ...p, workOrderLineId: v || undefined } : p)) })}
                    options={[{ value: '', label: t('consumables.anyItem', 'Not named') }, ...items.map((it) => ({ value: it.id, label: `${it.item_code} · ${it.description}` }))]} />
                )}
                {editable && <Button variant="ghost" onClick={() => update({ consumables: form.consumables.filter((_, j) => j !== i) })}>{t('form.remove', 'Remove')}</Button>}
              </li>
            ))}
          </ul>}
          {editable && (
            <Button variant="outline" className="mt-3" onClick={() => update({ consumables: [...form.consumables, { stockItemId: '', quantity: '' }] })}>{t('consumables.add', 'Add consumable')}</Button>
          )}
        </RecordSection>}

        {report.status === 'validated' && <SiteReportStock reportId={report.id} workOrderId={report.work_order_id} enabled={stockOn} />}

        <RecordSection title={t('equipment.title', 'Equipment hours')} data-testid="dsr-equipment"
          actions={editable ? <Link to="/equipment" className="text-primary-text hover:underline">{t('equipment.add', 'Add usage')}</Link> : undefined}>
          {equipmentHours.length === 0 ? (
            <p className="text-muted-foreground">{t('equipment.none', 'No equipment usage on this work order and date')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {equipmentHours.map((e) => (
                <li key={e.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
                  <span className="text-foreground">{e.asset_name}</span>
                  <span className="tabular-nums text-foreground">{e.quantity} {t(`equipment.unit.${e.unit}`, e.unit)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-foreground"><span className="text-muted-foreground">{t('people.title', 'People hours')}</span> <span className="tabular-nums">{peopleHours}</span></p>
        </RecordSection>

        <SiteReportPeopleHours reportId={report.id} workOrderId={report.work_order_id} workDate={report.work_date} />

        <SiteCheckpoints workOrderId={report.work_order_id} workDate={report.work_date} projectManagerId={project?.project_manager_id ?? null} canRecordDay />

        <SiteReportPhotos report={report} photos={detail.photos} canWrite={report.author_id === userId || can('create', 'dailySiteReport', ctx)} currentUserId={userId} isAdmin={can('delete', 'dailySiteReport', ctx)} />

        <RecordSection title={t('note.title', 'Note')}>
          <TextArea label={t('note.title', 'Note')} hideLabel value={form.note} disabled={!editable} onChange={(v) => update({ note: v })} maxLength={2000} />
        </RecordSection>

        <RecordSection title={t('history.title', 'History')}>
          <ol className="space-y-1">
            {detail.events.map((e) => (
              <li key={e.id} className="text-foreground">
                <span className="tabular-nums text-muted-foreground">{formatDay(e.at)}</span> {t(`history.${e.action}`, e.action)}{e.actor?.full_name ? ` · ${e.actor.full_name}` : ''}{e.reason ? ` · ${e.reason}` : ''}
              </li>
            ))}
          </ol>
        </RecordSection>
      </RecordStack>

      {narrow && decisionActions.length > 0 && <MobileDecisionBar actions={decisionActions} label={t('actions.label', 'Report actions')} />}

      <ReasonDialog
        open={dialog === 'return'}
        kind="return"
        subject={t('detail.subject', 'site report')}
        maxLength={500}
        loading={m.returnReport.isPending}
        error={dialogError}
        onCancel={() => setDialog(null)}
        onConfirm={(reason) => void run(() => m.returnReport.mutateAsync({ id: report.id, reason }), t('toast.returned', 'Report returned')).then((ok) => ok && setDialog(null))}
      />
      <ReasonDialog
        open={dialog === 'correct'}
        kind="return"
        title={t('correct.title', 'Correct this report')}
        label={t('correct.label', 'Reason for the correction')}
        confirmLabel={t('correct.confirm', 'Start correction')}
        maxLength={500}
        loading={m.correct.isPending}
        error={dialogError}
        onCancel={() => setDialog(null)}
        onConfirm={(reason) => void (async () => {
          try {
            const id = await m.correct.mutateAsync({ id: report.id, reason });
            setDialog(null);
            navigate(`/site-reports/${id}`);
          } catch (err) {
            const { headline, detail: d } = classifyMutationError(err);
            setDialogError(d ? joinSentences(headline, d) : headline);
          }
        })()}
      />
    </div>
  );
};

export default SiteReportDetail;
