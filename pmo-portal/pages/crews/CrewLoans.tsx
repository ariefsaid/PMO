import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import React, { useContext, useCallback, useMemo, useRef, useState } from 'react';
import { CrewChoice } from '@/src/components/crews/CrewChoice';
import { AuthContext } from '@/src/auth/AuthContext';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { FormGrid, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { Combobox, DateField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ReadState } from '@/src/components/blocks/ReadState';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useCrewMembers, useCrewSchedule, useCrewWorkersByIds, useCrews } from '@/src/hooks/useCrews';
import { useCrewLoanMutations, useCrewLoans, useSupervisorLoanCrews } from '@/src/hooks/useCrewLoans';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import type { CrewLoanRow } from '@/src/lib/repositories/crews';
import { formatDay } from '@/src/lib/format';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { uncoveredLoanDays } from '@/src/lib/crewLoanCoverage';
import { useCrewErrorText } from './crewErrors';

import { DataTable, type Column } from '@/src/components/templates/table';
type Lookup = { isLoading?: boolean; isError?: boolean; isFetching?: boolean; refetch: () => Promise<unknown> };

/** Pending, failed or genuinely empty feedback for one lookup in the lend form. Retry repeats only that read, once at a
 *  time, and puts focus back on the field the read feeds. */
const LookupNote: React.FC<{ testId: string; tone: 'status' | 'alert'; text: string; retry?: Lookup; focusId: string }> = ({ testId, tone, text, retry, focusId }) => {
  const { t } = useTranslation('crews');
  const inFlight = useRef(false);
  const busy = !!retry?.isFetching;
  return (
    <p role={tone} data-testid={testId} className={`col-span-full text-sm ${tone === 'alert' ? 'text-destructive-text' : 'text-muted-foreground'}`}>
      {text}
      {retry && (
        <Button variant="outline" size="sm" className="ml-2" aria-disabled={busy || undefined}
          onClick={(event) => {
            const button = event.currentTarget;
            if (busy || inFlight.current) return;
            inFlight.current = true;
            void retry.refetch().finally(() => {
              inFlight.current = false;
              if (document.activeElement === button) document.getElementById(focusId)?.focus();
            });
          }}>
          {busy ? t('crews:loans.retrying', 'Retrying…') : t('crews:retry', 'Retry')}
        </Button>
      )}
    </p>
  );
};

/** Lend a worker from their home crew to another crew for a period (FR-LOAN-001/002). */
const LendWorkerModal: React.FC<{ onClose: () => void; allowedCrewIds?: string[] }> = ({ onClose, allowedCrewIds }) => {
  const { t } = useTranslation('crews');
  const writeError = useCrewErrorText('loan');
  const { toast } = useToast();
  const { lend } = useCrewLoanMutations();
  const crews = useCrews();
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const today = useOrgToday();
  const form = useEntityForm({
    initialValues: { home: '', worker: '', host: '', from: today, to: today },
    idPrefix: 'crew-loan',
    requiredFields: ['home', 'worker', 'host', 'from', 'to'],
    validate: (v) => (v.to && v.from && v.to < v.from ? { to: t('crews:loans.toBeforeFrom', 'The end cannot be before the start') } : {}),
  });
  const members = useCrewMembers(form.values.home || null);
  // Names for the home crew's people only, not the whole directory.
  const workers = useCrewWorkersByIds((members.data ?? []).map((m) => m.worker_id));
  const hostSchedule = useCrewSchedule(form.values.host || null);
  // A lent person shows on a roster only on days the host crew is on a work order: say so before lending.
  const uncovered = form.values.host && hostSchedule.data
    ? uncoveredLoanDays(form.values.from, form.values.to, hostSchedule.data) : [];
  const hostName = crews.data?.find((c) => c.id === form.values.host)?.name ?? '';
  // The database keeps a lent person on the home crew on a day the host is not scheduled (1630): name that roster.
  const homeName = crews.data?.find((c) => c.id === form.values.home)?.name ?? '';
  const spanDays = form.values.from && form.values.to && form.values.to >= form.values.from
    ? Math.round((Date.parse(form.values.to) - Date.parse(form.values.from)) / 86_400_000) + 1 : 0;
  const hostNeverScheduled = uncovered.length > 0 && uncovered.length === spanDays;
  const live = (crews.data ?? []).filter((c) => !c.archived_at && (!allowedCrewIds || allowedCrewIds.includes(c.id)));
  const people = useMemo(() => {
    const seen = new Set<string>();
    return (members.data ?? []).filter((m) => (!m.valid_to || m.valid_to >= today) && !seen.has(m.worker_id) && seen.add(m.worker_id))
      .map((m) => ({ value: m.worker_id, label: workers.data?.find((w) => w.id === m.worker_id)?.display_name
        ?? (workers.isLoading ? t('crews:loans.nameLoading', 'Loading name…') : t('crews:loans.nameUnavailable', 'Name unavailable')) }));
  }, [members.data, workers.data, workers.isLoading, today, t]);
  const loadPeople = useCallback(() => Promise.resolve(people), [people]);
  const peopleStatus = !form.values.home ? undefined : members.isLoading ? 'loading' : members.isError ? 'error' : undefined;
  const retryable = (q: Lookup) => (q.isError ? q : undefined);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (form.values.to && form.values.from && form.values.to < form.values.from) { focusFirstInvalid(); return; } // the date field says so; nothing is sent
    setSubmitError(null);
    void form.handleSubmit(async (v) => {
      try {
        await lend.mutateAsync({ worker_id: v.worker, home_crew_id: v.home, host_crew_id: v.host, valid_from: v.from, valid_to: v.to });
        toast(t('crews:loans.lent', 'Worker lent'), undefined, 'success');
        onClose();
      } catch (err) {
        setSubmitError({ headline: t('crews:saveFailed', 'Not saved'), detail: writeError(err) });
      }
    });
  };
  return (
    <EntityFormModal open title={t('crews:loans.lendTitle', 'Lend a worker to another crew')} submitLabel={t('crews:loans.lend', 'Lend worker')}
      onSubmit={submit} onClose={onClose} loading={form.isSubmitting} appValidates dirty={form.isDirty} submitDisabled={!form.isComplete || hostNeverScheduled}
      submitError={submitError}>
      <FormGrid>
        <CrewChoice label={t('crews:loans.homeCrew', 'Home crew')} required value={form.values.home}
          onChange={(v) => { form.setValue('home', v); form.setValue('worker', ''); if (form.values.host === v) form.setValue('host', ''); }}
          crews={live} availableOn={{ from: form.values.from, to: form.values.to || null }} placeholder={t('crews:loans.chooseCrew', 'Choose a crew')} id="crew-loan-home-crew" />
        {crews.isLoading && <LookupNote testId="loan-crews-status" tone="status" text={t('crews:loans.crewsLoading', 'Loading crews…')} focusId="crew-loan-home-crew" />}
        {crews.isError && <LookupNote testId="loan-crews-status" tone="alert" text={t('crews:loans.crewsError', 'Crews could not be loaded.')} retry={crews} focusId="crew-loan-home-crew" />}
        {!crews.isLoading && !crews.isError && crews.data && live.length === 0 && (
          <LookupNote testId="loan-crews-status" tone="status" text={t('crews:loans.crewsNone', 'No crews to choose from')} focusId="crew-loan-home-crew" />)}
        <Combobox searchSurface="person-picker" module="crews" label={t('crews:person', 'Person')} required
          value={form.values.worker || null} selectedOption={people.find((p) => p.value === form.values.worker) ?? null}
          onChange={(v) => form.setValue('worker', v)} loadOptions={loadPeople}
          statusOverride={peopleStatus} onRetry={() => void members.refetch()}
          disabled={!form.values.home} id="crew-loan-person"
          placeholder={t('crews:loans.choosePerson', 'Choose a person')}
          noun={t('crews:personNoun', 'person')} nounPlural={t('crews:personNounPlural', 'people')} />
        {form.values.home && members.isLoading && <LookupNote testId="loan-people-status" tone="status" text={t('crews:loans.membersLoading', 'Loading people…')} focusId="crew-loan-person" />}
        {form.values.home && members.isError && <LookupNote testId="loan-people-status" tone="alert" text={t('crews:loans.membersError', 'People in this crew could not be loaded.')} retry={members} focusId="crew-loan-person" />}
        {form.values.home && !members.isError && workers.isError && <LookupNote testId="loan-people-status" tone="alert" text={t('crews:loans.namesError', 'Names could not be loaded.')} retry={retryable(workers)} focusId="crew-loan-person" />}
        {form.values.home && !members.isLoading && !members.isError && members.data && people.length === 0 && (
          <LookupNote testId="loan-people-status" tone="status" text={t('crews:loans.membersNone', 'No one is on this crew right now')} focusId="crew-loan-person" />)}
        <CrewChoice label={t('crews:loans.hostCrew', 'Host crew')} required value={form.values.host} onChange={(v) => form.setValue('host', v)}
          crews={live.filter((c) => c.id !== form.values.home)} availableOn={{ from: form.values.from, to: form.values.to || null }} placeholder={t('crews:loans.chooseCrew', 'Choose a crew')} id="crew-loan-host-crew" />
        {form.values.host && hostSchedule.isLoading && <LookupNote testId="loan-schedule-status" tone="status" text={t('crews:loans.scheduleLoading', 'Checking the host crew’s work orders…')} focusId="crew-loan-host-crew" />}
        {form.values.host && hostSchedule.isError && <LookupNote testId="loan-schedule-status" tone="alert" text={t('crews:loans.scheduleError', "The host crew's work orders couldn't be checked, so days without cover can't be shown.")} retry={hostSchedule} focusId="crew-loan-host-crew" />}
        {uncovered.length > 0 && (
          <p role={hostNeverScheduled ? 'alert' : 'status'} data-testid="loan-host-coverage"
            className={`col-span-full text-sm ${hostNeverScheduled ? 'text-destructive-text' : 'text-warning-foreground'}`}>
            {hostNeverScheduled
              ? t('crews:loans.hostNotScheduled', '{{crew}} is not on any work order on these days, so this person would show on no roster and no hours would count. Schedule {{crew}} on a work order first, or choose another crew.', { crew: hostName })
              : t('crews:loans.hostPartlyScheduled', '{{crew}} is not on any work order on {{days}}. On those days this person stays on the {{home}} roster.', { crew: hostName, days: uncovered.map((d) => formatDay(d)).join(', '), home: homeName })}
          </p>
        )}
        <DateField label={t('crews:from', 'From')} required value={form.values.from} onChange={(v) => form.setValue('from', v)} />
        <DateField label={t('crews:to', 'To')} required value={form.values.to} onChange={(v) => form.setValue('to', v)} min={form.values.from}
          error={form.errors.to} />
      </FormGrid>
    </EntityFormModal>
  );
};

/**
 * Crew loans (#2704): who is lent to which crew, and when. Shown only where the organisation turned crew loans on
 * (Administration); otherwise the Crews page is exactly as it was. Lending is for those who manage crews (UX gate;
 * RLS is the authority, ADR-0016).
 */
export const CrewLoans: React.FC = () => {
  const { t } = useTranslation('crews');
  const writeError = useCrewErrorText('loan');
  const { toast } = useToast();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const enabled = useOrgSwitch('crewLoans');
  const on = enabled.data === true;
  const loans = useCrewLoans(on);
  const crews = useCrews();
  const userId = useContext(AuthContext)?.currentUser?.id ?? null;
  const leadsACrew = !!userId && (crews.data ?? []).some((c) => c.field_controller_id === userId && !c.archived_at);
  const scope = useSupervisorLoanCrews(on);
  const canManage = may('manage', 'crewLoan', { record: { viewOnly: realRole !== effectiveRole, leadsACrew, supervisesACrew: (scope.data?.length ?? 0) > 0 } });
  // Names for the people on the listed loans only, not the whole directory.
  const workers = useCrewWorkersByIds((loans.data ?? []).map((l) => l.worker_id), on);
  const { endLoan } = useCrewLoanMutations();
  const [lending, setLending] = useState(false);
  const [ending, setEnding] = useState<CrewLoanRow | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const today = useOrgToday();
  // Unknown is not off: the card keeps its place while the setting has no answer (#3546).
  if (enabled.data === undefined) return (
    <Card seam className="mt-6" data-testid="crew-loans">
      <CardHead>{t('crews:loans.title', 'Crew loans')}</CardHead>
      <CardPad><ReadState query={enabled} errorTitle={t('crews:loans.settingError', 'The crew loans setting could not be loaded.')}
        retryLabel={t('crews:retry', 'Retry')} loading={{ shape: 'table', rows: 3 }}>{() => null}</ReadState></CardPad>
    </Card>
  );
  if (!on) return null;
  const crewName = (id: string) => crews.data?.find((c) => c.id === id)?.name ?? '—';
  const workerName = (id: string) => workers.data?.find((w) => w.id === id)?.display_name ?? '—';
  const end = async () => {
    const l = ending;
    if (!l) return;
    setEnding(null);
    setProblem(null);
    try {
      await endLoan.mutateAsync({ id: l.id, version: l.version, valid_from: l.valid_from, valid_to: today < l.valid_from ? l.valid_from : today });
      toast(t('crews:loans.ended', 'Loan ended'), undefined, 'success');
    } catch (err) { setProblem(writeError(err)); }
  };
  // #2956: the empty state carries the one Lend worker button.
  const noLoans = !loans.isPending && !loans.isError && (loans.data ?? []).length === 0;
  const columns: Column<CrewLoanRow>[] = [
    { key: 'person', header: t('crews:person', 'Person'), kind: 'primary', rowHeader: true, cell: (l) => workerName(l.worker_id) },
    { key: 'home', header: t('crews:loans.homeCrew', 'Home crew'), cell: (l) => crewName(l.home_crew_id) },
    { key: 'host', header: t('crews:loans.hostCrew', 'Host crew'), cell: (l) => crewName(l.host_crew_id) },
    { key: 'from', header: t('crews:from', 'From'), cell: (l) => formatDay(l.valid_from) },
    { key: 'to', header: t('crews:to', 'To'), cell: (l) => formatDay(l.valid_to) },
  ];
  return (
    <Card seam className="mt-6" data-testid="crew-loans">
      <CardHead actions={canManage && !noLoans ? <Button variant="outline" size="sm" onClick={() => setLending(true)}><Icon name="plus" />{t('crews:loans.lend', 'Lend worker')}</Button> : undefined}>
        {t('crews:loans.title', 'Crew loans')}
      </CardHead>
        {!canManage && (
          <p className="px-4 pb-3 text-sm text-muted-foreground" data-testid="crew-loans-who">
            {t('crews:loans.whoLends', 'Only people who manage crews (administrator, executive, project manager) can lend a worker. Ask one of them.')}
          </p>
        )}
        {problem && <p role="alert" className="px-4 pb-3 text-sm text-destructive-text">{problem}</p>}
        {loans.isPending ? <CardPad><ListState variant="loading" shape="table" rows={3} /></CardPad> : loans.isError ? (
          <CardPad><ListState variant="error" title={t('crews:loans.error', 'Crew loans could not be loaded.')} onRetry={() => void loans.refetch()}
            retryLabel={t('crews:retry', 'Retry')} /></CardPad>
        ) : (
          <DataTable<CrewLoanRow> embedded rows={loans.data ?? []} columns={columns} rowKey={(l) => l.id} tableId="crew-loans-table"
            rowMenu={(l) => (canManage && l.valid_to >= today ? [{ label: t('crews:loans.end', 'End loan'), onClick: () => setEnding(l) }] : [])}
            state={(loans.data ?? []).length === 0 ? 'empty' : undefined}
            emptyTitle={t('crews:loans.empty', 'No crew loans yet')}
            emptyAction={canManage ? { label: t('crews:loans.lend', 'Lend worker'), onClick: () => setLending(true) } : undefined}
            emptyActionVariant="outline" />
        )}
      {lending && <LendWorkerModal allowedCrewIds={['Admin', 'Executive', 'Project Manager'].includes(realRole ?? '') ? undefined : scope.data ?? []} onClose={() => setLending(false)} />}
      <ConfirmDialog open={ending !== null} title={t('crews:loans.endTitle', 'End this loan?')}
        description={t('crews:loans.endBody', '{{name}} returns to the home crew after today. Recorded attendance stays.', { name: ending ? workerName(ending.worker_id) : '' })}
        confirmLabel={t('crews:loans.end', 'End loan')} onCancel={() => setEnding(null)} onConfirm={() => void end()} />
    </Card>
  );
};
