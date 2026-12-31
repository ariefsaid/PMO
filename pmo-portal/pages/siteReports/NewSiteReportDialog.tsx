import { ProjectSearchField, type ProjectChoice } from '@/src/components/projects/ProjectSearchField';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { FormGrid } from '@/src/components/blocks/form/Frame';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { Combobox, DateField } from '@/src/components/blocks/fields';
import { CrewPicker, PersonPicker } from './CrewPersonPickers';
import { Button } from '@/src/components/blocks/ActionButton';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import type { DsrWorkOrderChoice } from '@/src/lib/db/dailySiteReports';
import { useSiteReportPickerPages, useSiteReportPickerSearch } from './useSiteReportPickerSearch';
import { useDailySiteReportMutations } from '@/src/hooks/useDailySiteReports';
import { useCrews } from '@/src/hooks/useCrews';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { safeTrack, trackFormOutcome, trackFormRetried, trackJobStarted } from '@/src/lib/analytics';
import { orgDayNow as todayIso } from '@/src/hooks/useOrgToday';
import { formatDay } from '@/src/lib/format';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { clearNewReportChoices, clearNewReportRequestId, loadNewReportChoices, newReportRequestId, saveNewReportChoices } from './siteReportDraftStore';

const orderOption = (order: DsrWorkOrderChoice) => ({
  value: order.id, label: [order.wo_number, order.title].filter(Boolean).join(' · '),
});

/**
 * Start a report: project, work order, work date (FR-DSR-001). The create carries one client request id for the
 * dialog's life, so a retried tap returns the same report (NFR-DSR-004); a second report for the same work order
 * and date is refused by the server and explained here.
 */
export const NewSiteReportDialog: React.FC<{ onClose: () => void; onCreated: (id: string) => void }> = ({ onClose, onCreated }) => {
  const { t } = useTranslation('siteReport');
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const crews = useCrews();
  const formScope = orgId && currentUser?.id ? { orgId, userId: currentUser.id } : null;
  useEffect(() => { safeTrack(() => trackJobStarted('CF-FC-1')); }, []);
  // The choices come back after an interruption (a reload, a closed tab). Only "Start over" or a confirmed create removes them.
  const [saved] = useState(() => (formScope ? loadNewReportChoices(formScope) : null));
  const [pickedProject, setPickedProject] = useState<ProjectChoice | null>(saved?.project ?? null);
  const [projectId, setProjectId] = useState(saved?.project ? saved.projectId : '');
  const [rawWorkOrderId, setWorkOrderId] = useState(saved?.project ? saved.workOrderId : '');
  const [workDate, setWorkDate] = useState(saved?.workDate && saved.workDate <= todayIso() ? saved.workDate : todayIso());
  const [pickedCrew, setPickedCrew] = useState<string | null>(saved?.crewId ?? null);
  const [rawPerson, setPickedPerson] = useState(saved?.personId ?? '');
  const [rawForeman, setForeman] = useState(saved?.foremanPersonId ?? '');
  const [error, setError] = useState<string | null>(null);
  // The report that already exists for the same foreman, work order and day (REQ-03): the refusal links to it.
  const [existing, setExisting] = useState<string | null>(null);
  // The refusal names this foreman's report: the foreman field takes the error border.
  const [duplicate, setDuplicate] = useState(false);
  const { save } = useDailySiteReportMutations(projectId);
  const queryClient = useQueryClient();
  const orderScope = ['daily-site-reports', orgId, currentUser?.id, 'new', 'work-orders', projectId] as const;
  const orderEnabled = Boolean(orgId && projectId);
  const loadOrders = (query: string, offset: number) => repositories.dailySiteReport.searchWorkOrders({ projectId, query, offset });
  const workOrders = useSiteReportPickerPages(orderScope, '', orderEnabled, loadOrders);
  const { rows: orderRows, ...orderSearch } = useSiteReportPickerSearch(orderScope, orderEnabled, loadOrders);
  const knownOrder = workOrders.data?.pages.flatMap((page) => page.rows).find((row) => row.id === rawWorkOrderId);
  const orderKey = [...orderScope, 'selected', rawWorkOrderId];
  const savedOrder = useQuery({
    queryKey: orderKey,
    queryFn: () => repositories.dailySiteReport.getWorkOrderChoice(projectId, rawWorkOrderId),
    enabled: orderEnabled && Boolean(rawWorkOrderId) && !workOrders.isPending && !knownOrder,
    staleTime: 30_000,
  });
  const chosenOrder = knownOrder ?? savedOrder.data;
  const workOrderId = chosenOrder && chosenOrder.status !== 'Cancelled' && chosenOrder.status !== 'Closed' ? chosenOrder.id : '';
  const people = useQuery({
    queryKey: ['daily-site-reports', orgId, 'new', 'link-people'],
    queryFn: () => repositories.dailySiteReport.listLinkPeople(),
    enabled: Boolean(orgId),
    staleTime: 300_000,
  });
  const pickedPerson = people.data && !people.data.some((p) => p.id === rawPerson) ? '' : rawPerson;
  // The foreman: any person of the organisation, with or without a login. The read gives the id and the name only.
  const foremen = useQuery({
    queryKey: ['daily-site-reports', orgId, 'new', 'foremen'],
    queryFn: () => repositories.dailySiteReport.listForemanChoices(),
    enabled: Boolean(orgId),
    staleTime: 300_000,
  });
  const foremanId = foremen.data && !foremen.data.some((p) => p.id === rawForeman) ? '' : rawForeman;
  const woFailed = Boolean(projectId) && workOrders.isError;
  const woPending = Boolean(projectId) && workOrders.isPending && !workOrders.isError;
  const noOrders = workOrders.isSuccess && workOrders.data.pages[0]?.rows.length === 0;
  const woLabel = woPending ? t('new.loadingWorkOrders', 'Loading work orders…')
    : woFailed && !workOrders.data ? t('new.unavailable', 'Unavailable')
    : noOrders ? t('new.noWorkOrders', 'No open work orders') : t('new.pickWorkOrder', 'Choose a work order');
  const selectedOrderOption = !rawWorkOrderId ? null : chosenOrder ? orderOption(chosenOrder) : {
    value: rawWorkOrderId,
    label: savedOrder.isPending ? t('new.loadingWorkOrder', 'Loading work order…') : t('new.workOrderUnavailable', 'Work order unavailable'),
  };
  const fieldId = React.useId();
  const retryTarget = useRef<{ id: string; button: HTMLButtonElement } | null>(null);
  const orderField = fieldId + '-order';
  const personField = fieldId + '-person';
  const foremanField = fieldId + '-foreman';
  const crewField = fieldId + '-crew';
  const feedback = (id: string, read: Parameters<typeof lookupRecovery>[0], message: string, loading: string) => {
    const status = lookupRecovery(read);
    if (!status.visible) return read.isPending ? <span role="status" className="sr-only">{loading}</span> : undefined;
    return (
      <span role={status.retrying ? 'status' : 'alert'} className="flex flex-wrap items-center gap-x-2">
        {status.retrying ? <span className="sr-only">{loading}</span> : message}
        <Button variant="ghost" size="sm" {...status.button}
          onFocus={(event) => { retryTarget.current = { id, button: event.currentTarget }; }}
          onBlur={(event) => { if (event.relatedTarget) retryTarget.current = null; }}>
          {t('new.retryPeople', 'Retry')}
        </Button>
      </span>
    );
  };
  // Only return focus when the user's Retry action disappears with the recovered choices.
  React.useLayoutEffect(() => {
    const target = retryTarget.current;
    if (!target || target.button.isConnected) return;
    // The Combobox trigger releases its disabled state after the parent has rendered.
    const frame = requestAnimationFrame(() => {
      retryTarget.current = null;
      const field = document.getElementById(target.id);
      if (document.activeElement === document.body && field instanceof HTMLButtonElement && !field.disabled) field.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [workOrders.isSuccess, savedOrder.isSuccess, people.isSuccess]);

  // A foreman's report defaults to the crew they lead; any crew can be chosen, or none.
  const ownCrew = useMemo(() => (crews.data ?? []).find((c) => c.field_controller_id === (currentUser?.id ?? null))?.id ?? '', [crews.data, currentUser?.id]);
  // A saved crew the person can no longer pick (archived, no longer led or visible) falls back to the default; "No crew" stays.
  const crewId = pickedCrew && crews.data && !crews.data.some((c) => c.id === pickedCrew) ? ownCrew : pickedCrew ?? ownCrew;

  const hasChoices = Boolean(projectId || rawWorkOrderId || pickedCrew !== null || rawPerson || rawForeman || workDate !== todayIso());
  useEffect(() => {
    if (!formScope || !hasChoices) return;
    saveNewReportChoices(formScope, {
      projectId, project: pickedProject && pickedProject.id === projectId ? { id: pickedProject.id, name: pickedProject.name, short_name: pickedProject.short_name ?? null, code: pickedProject.code ?? null } : null,
      workOrderId: rawWorkOrderId, workDate, crewId: pickedCrew, personId: rawPerson, foremanPersonId: rawForeman,
    });
  }, [formScope?.orgId, formScope?.userId, hasChoices, projectId, pickedProject, rawWorkOrderId, workDate, pickedCrew, rawPerson, rawForeman]); // eslint-disable-line react-hooks/exhaustive-deps -- formScope is rebuilt each render, so its org and user ids stand for it
  const startOver = () => {
    if (formScope) clearNewReportChoices(formScope);
    setPickedProject(null); setProjectId(''); setWorkOrderId(''); setWorkDate(todayIso()); setPickedCrew(null); setPickedPerson(''); setForeman(''); setError(null); setExisting(null); setDuplicate(false);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workOrderId || !workDate) return;
    if (workDate > todayIso()) { focusFirstInvalid(); return; } // the message is at the field; nothing is sent
    if (error) trackFormRetried('new-site-report', 'site-reports');
    setError(null); setExisting(null); setDuplicate(false);
    const scope = orgId && currentUser?.id ? { orgId, userId: currentUser.id, workOrderId, workDate, foremanPersonId: foremanId || null } : null;
    try {
      const id = await save.mutateAsync({ clientRequestId: scope ? newReportRequestId(scope) : crypto.randomUUID(), workOrderId, workDate, ...(foremanId ? { foremanPersonId: foremanId } : {}),
        ...(crewId ? { crewId } : {}), ...(!crewId && pickedPerson ? { personId: pickedPerson } : {}), progress: [], idle: [], consumables: [] });
      if (scope) clearNewReportRequestId(scope);
      if (formScope) clearNewReportChoices(formScope);
      trackFormOutcome('new-site-report', 'site-reports', 'completed');
      onCreated(id);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === '23505') {
        if (scope) clearNewReportRequestId(scope);
        const found = (err as { details?: unknown }).details;
        setExisting(typeof found === 'string' && /^[0-9a-f-]{36}$/i.test(found) ? found : null);
        setDuplicate(true);
        const who = foremen.data?.find((p) => p.id === foremanId)?.name;
        setError(who
          ? t('new.existsForeman', { defaultValue: '{{name}} already has a report for {{date}}.', name: who, date: formatDay(workDate) })
          : t('new.existsNoForeman', { defaultValue: 'A report without a foreman already exists for {{date}}.', date: formatDay(workDate) }));
      }
      else { const { headline, detail } = classifyMutationError(err); setError(detail ? joinSentences(headline, detail) : headline); }
    }
  };

  return (
    <EntityFormModal
      open
      title={t('newReport', 'New report')}
      submitLabel={t('new.create', 'Start report')}
      onSubmit={(e) => void submit(e)}
      onClose={onClose}
      formSurface="new-site-report"
      module="site-reports"
      appValidates
      submitDisabled={!workOrderId || !workDate}
      loading={save.isPending}
      submitError={error ? { headline: error, action: existing ? <Link to={`/site-reports/${existing}`} className="text-primary-text hover:underline" data-testid="dsr-new-existing-link" onClick={onClose}>{t('new.openExisting', 'Open report')}</Link> : undefined } : null}
    >
      <FormGrid className="sm:[grid-template-columns:minmax(0,1fr)]">
      <ProjectSearchField
        label={t('new.project', 'Project')}
        required
        value={projectId}
        selected={pickedProject}
        onChange={(v, picked) => { setPickedProject(picked); setProjectId(v); if (v !== projectId) setWorkOrderId(''); }}
        noneLabel={t('new.pickProject', 'Choose a project')}
      />
        <Combobox
          id={orderField}
          searchSurface="site-report-work-order-picker"
          module="site-reports"
          label={t('new.workOrder', 'Work order')}
          noun={t('new.workOrderNoun', 'work order')}
          required
          value={rawWorkOrderId || null}
          selectedOption={selectedOrderOption}
          onChange={(id) => {
            const row = orderRows.find((candidate) => candidate.id === id);
            if (!row) return;
            queryClient.setQueryData([...orderScope, 'selected', id], row);
            setWorkOrderId(id);
          }}
          clearable
          onClear={() => setWorkOrderId('')}
          disabled={!projectId || (!workOrders.data && (woPending || woFailed)) || noOrders}
          helper={projectId && (feedback(orderField, workOrders, t('new.workOrdersError', "Couldn't load work orders."), t('new.loadingWorkOrders', 'Loading work orders…'))
            ?? (rawWorkOrderId && !knownOrder ? feedback(orderField, savedOrder, t('new.workOrdersError', "Couldn't load work orders."), t('new.loadingWorkOrder', 'Loading work order…')) : undefined)
            ?? (rawWorkOrderId && !workOrderId ? t('new.workOrderUnavailable', 'Work order unavailable') : undefined))}
          placeholder={woLabel}
          searchPlaceholder={t('new.searchWorkOrders', 'Search work orders')}
          serverSearch={{
            ...orderSearch,
            options: orderRows.map(orderOption),
            moreLabel: t('new.moreWorkOrders', 'Show more work orders'),
          }}
        />
        <div className="grid gap-4 sm:grid-cols-2">
        <DateField label={t('new.date', 'Work date')} required value={workDate} onChange={setWorkDate} max={todayIso()}
          error={workDate > todayIso() ? t('new.dateFuture', 'The work date cannot be in the future.') : undefined} />
        <PersonPicker id={foremanField} label={t('new.foreman', 'Foreman')} value={foremanId} people={foremen.data ?? []}
          read={{ pending: foremen.isPending, error: foremen.isError, retry: () => { if (!foremen.isFetching) void foremen.refetch(); } }}
          helper={foremen.isError ? feedback(foremanField, foremen, t('new.foremenError', 'People could not be loaded.'), t('new.loadingPeople', 'Loading people…')) : undefined}
          invalid={duplicate}
          onChange={(v) => { setForeman(v); setError(null); setExisting(null); setDuplicate(false); }} />
        </div>
        <p className="text-sm text-muted-foreground" id={foremanField + '-help'}>{t('new.foremanHelp', 'Optional. Each foreman has one report for a work order and day.')}</p>
        {/* A loaded empty list hides the picker (no crews to choose); a pending or failed read keeps it, with its own loading or Retry. */}
        {(crews.isPending || crews.isError || (crews.data ?? []).length > 0) && (<>
          <CrewPicker id={crewField} value={crewId} crews={crews.data ?? []}
            read={{ pending: crews.isPending, error: crews.isError, retry: () => { if (!crews.isFetching) void crews.refetch(); } }}
            onChange={(v) => { setPickedCrew(v); if (v) setPickedPerson(''); }} />
          {crews.isError && feedback(crewField, crews, t('new.crewsError', 'Crews could not be loaded.'), t('new.loadingCrew', 'Loading crew…'))}
        </>)}
        <PersonPicker id={personField} value={pickedPerson} people={people.data ?? []}
          read={{ pending: people.isPending, error: false, retry: () => undefined }}
          helper={feedback(personField, people, t('new.peopleError', 'People could not be loaded.'), t('new.loadingPeople', 'Loading people…'))}
          disabled={Boolean(crewId) || people.isError}
          onChange={(v) => { setPickedPerson(v); if (v) setPickedCrew(''); }} />
      </FormGrid>
      {hasChoices && <Button variant="ghost" size="sm" onClick={startOver} data-testid="dsr-new-start-over">{t('new.startOver', 'Start over')}</Button>}
    </EntityFormModal>
  );
};
