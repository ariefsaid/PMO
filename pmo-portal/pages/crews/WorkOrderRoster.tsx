import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { safeTrack, trackJobStarted, trackJobDone } from '@/src/lib/analytics';
import React, { useState } from 'react';
import { CrewChoice } from '@/src/components/crews/CrewChoice';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { ReadState } from '@/src/components/blocks/ReadState';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { DateField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useCrewMutations, useCrewSchedule, useCrewWorkOrders, useCrews, useWorkOrderCrews, useWorkOrderRoster } from '@/src/hooks/useCrews';
import { useLeaveOnDate } from '@/src/hooks/useLeave';
import { useReleaseHolds } from '@/src/hooks/useMedicalRelease';
import type { ReleaseState } from '@/src/lib/repositories/medicalRelease';
import type { RosterCrew, RosterMember, RosterRole, WorkOrderCrewRow } from '@/src/lib/repositories/crews';
import { formatDay } from '@/src/lib/format';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { WorkOrderPicker } from './CrewPickers';
import { useCrewErrorText } from './crewErrors';

import { DataTable, type Column } from '@/src/components/templates/table';
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Roster a crew on the work order for a date range (FR-CRW-006). */
const RosterCrewModal: React.FC<{ workOrderId: string; from: string; onClose: () => void }> = ({ workOrderId, from, onClose }) => {
  const { t } = useTranslation('crews');
  React.useEffect(() => { safeTrack(() => trackJobStarted('CF-HR-3')); }, []);
  const writeError = useCrewErrorText();
  const { toast } = useToast();
  const crews = useCrews();
  const { rosterReplacing } = useCrewMutations();
  const [crewId, setCrewId] = useState('');
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState('');
  const [endOld, setEndOld] = useState(true);
  // #3101: an open-ended placement of this crew on another work order, started before the new one, blocks the roster.
  // Offer to end it the day before, in the same save. A later-starting one cannot be ended that way; the database refuses it.
  const schedule = useCrewSchedule(crewId || null);
  const workOrders = useCrewWorkOrders();
  const open = (schedule.data ?? []).find((p) => p.work_order_id !== workOrderId && p.valid_to === null && p.valid_from < start) ?? null;
  const openWo = open ? workOrders.data?.find((w) => w.id === open.work_order_id) : null;
  const openName = openWo ? (openWo.wo_number ?? openWo.title) : t('crews:anotherWorkOrder', 'another work order');
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (end && end < start) { focusFirstInvalid(); return; } // the date field says so; nothing is sent
    setBusy(true);
    setSubmitError(null);
    try {
      await rosterReplacing.mutateAsync({ input: { work_order_id: workOrderId, crew_id: crewId, valid_from: start, valid_to: end || null }, endOpen: open !== null && endOld });
      safeTrack(() => trackJobDone('CF-HR-3'));
      toast(t('crews:rostered', 'Crew rostered'), undefined, 'success');
      onClose();
    } catch (err) {
      setSubmitError({ headline: t('crews:saveFailed', 'Not saved'), detail: writeError(err) });
    } finally { setBusy(false); }
  };
  return (
    <EntityFormModal open title={t('crews:rosterTitle', 'Roster a crew')} submitLabel={t('crews:rosterCrew', 'Roster a crew')}
      onSubmit={(e) => void submit(e)} onClose={onClose} loading={busy} appValidates dirty={Boolean(crewId)} submitDisabled={!crewId || !start}
      submitError={submitError}>
      <FormGrid>
        <CrewChoice label={t('crews:crew', 'Crew')} required value={crewId} onChange={setCrewId} placeholder={t('crews:pickCrew', 'Choose a crew')}
          crews={crews.data ?? []} availableOn={{ from: start, to: end || null }} />
        <DateField label={t('crews:from', 'From')} required value={start} onChange={setStart} />
        <DateField label={t('crews:to', 'To')} value={end} onChange={setEnd} min={start} />
      </FormGrid>
      {open && (
        <div className="mt-3" data-testid="roster-end-old">
          <Checkbox checked={endOld} onChange={setEndOld} label={t('crews:endOldLabel', 'End the open placement on {{name}}', { name: openName })}>
            {t('crews:endOldLabel', 'End the open placement on {{name}}', { name: openName })}
          </Checkbox>
          <p className="mt-1 text-control text-muted-foreground">
            {t('crews:endOldHelp', 'This crew has no end date on {{name}}. It stops there the day before {{date}}.', { name: openName, date: formatDay(start) })}
          </p>
        </div>
      )}
    </EntityFormModal>
  );
};

type ExtraRead = Parameters<typeof lookupRecovery>[0] & { isEnabled: boolean; isLoading: boolean };
type Extras = { key: 'leave' | 'release'; failed: boolean; loading: boolean; retrying: boolean; refetch: () => void }[];
/** #3546: leave and release are additive markers. A read that is on its way or failed must not look like a clear day.
 *  A disabled or restricted read is neither loading nor failed, so it stays silent. */
const extraReads = (leave: ExtraRead, holds: ExtraRead): Extras => ([['leave', leave], ['release', holds]] as const)
  .filter(([, q]) => q.isEnabled !== false)
  .map(([key, q]) => {
    const recovery = lookupRecovery(q);
    return { key, failed: recovery.visible, loading: q.isLoading, retrying: recovery.retrying, refetch: recovery.button.onClick };
  })
  .filter((e) => e.failed || e.loading);

const ExtrasNotice: React.FC<{ extras: Extras }> = ({ extras }) => {
  const { t } = useTranslation('crews');
  if (extras.length === 0) return null;
  const failed = extras.filter((e) => e.failed);
  const what = (list: Extras) => list.length === 2 ? t('crews:rosterExtras.both', 'leave and medical release') : t(`crews:rosterExtras.${list[0].key}`, list[0].key === 'leave' ? 'leave' : 'medical release');
  const retrying = failed.length > 0 && failed.every((e) => e.retrying);
  const retry = () => { if (!retrying) failed.forEach((e) => e.refetch()); };
  return (
    <StatusNotice tone="warning" role="status" flow className="flex flex-wrap items-center gap-3" data-testid="roster-extras-notice">
      <span>
        {failed.length > 0
          ? t('crews:rosterExtras.failed', "Couldn't load {{what}}. Check availability before assigning work.", { what: what(failed) })
          : t('crews:rosterExtras.loading', 'Checking {{what}}…', { what: what(extras) })}
      </span>
      {failed.length > 0 && (
        <Button variant="outline" size="sm" aria-disabled={retrying || undefined} aria-busy={retrying || undefined} onClick={retry}>
          {t('crews:rosterExtras.retry', 'Retry {{what}}', { what: what(failed) })}
        </Button>
      )}
    </StatusNotice>
  );
};

/** One rostered crew on the date: its people and standard-role headcount against placed (FR-CRW-007). */
const RosterCrewCard: React.FC<{ crew: RosterCrew; onLeave: ReadonlySet<string>; releaseHolds?: ReadonlyMap<string, ReleaseState> }> = ({ crew, onLeave, releaseHolds }) => {
  const { t } = useTranslation('crews');
  const headingId = `roster-crew-${crew.crew_id}`;
  const roleName = (id: string | null) => crew.roles.find((r) => r.standard_role_id === id)?.name ?? null;
  const noRole = crew.members.filter((m) => !m.standard_role_id).length;
  const roleColumns: Column<RosterRole>[] = [
    { key: 'role', header: t('crews:roleName', 'Crew role'), rowHeader: true, cell: (r) => r.name },
    { key: 'placed', header: t('crews:placedOf', 'Placed'), kind: 'number', size: 96, minSize: 80,
      cell: (r) => t('crews:placedCount', '{{placed}} of {{headcount}}', { placed: r.placed, headcount: r.headcount }) },
    { key: 'shortfall', header: t('crews:shortfall', 'Shortfall'), kind: 'number', size: 96, minSize: 80, keepWhenBlank: true,
      cell: (r) => (r.shortfall > 0 ? <span className="text-warning-foreground">{t('crews:short', '{{count}} short', { count: r.shortfall })}</span> : null) },
  ];
  const memberColumns: Column<RosterMember>[] = [
    { key: 'person', header: t('crews:person', 'Person'), rowHeader: true,
      cell: (m) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          {m.display_name}
          {onLeave.has(m.worker_id) && <StatusPill variant="neutral">{t('crews:leave.onLeave', 'On leave')}</StatusPill>}
          {releaseHolds?.has(m.worker_id) && <StatusPill variant="warn">{releaseHolds.get(m.worker_id) === 'deferred' ? t('crews:release.status.deferred', 'Release deferred') : t('crews:release.status.pending', 'Release pending')}</StatusPill>}
        </span>
      ) },
    { key: 'role', header: t('crews:roleName', 'Crew role'), cell: (m) => <span className="text-muted-foreground">{roleName(m.standard_role_id) ?? t('crews:roleNotSet', 'Crew role not set')}</span> },
  ];
  return (
    <Card role="region" aria-labelledby={headingId}>
      <CardHead id={headingId} actions={crew.shortfall > 0
        ? <StatusPill variant="warn">{t('crews:shortTotal', '{{count}} short in total', { count: crew.shortfall })}</StatusPill> : undefined}>
        {crew.crew_name} · {crew.crew_code}
      </CardHead>
      <CardPad>
        {crew.roles.length > 0 && (
          <div className="mb-4">
            <DataTable<RosterRole> embedded sortable={false} rows={crew.roles} columns={roleColumns}
              rowKey={(r) => r.standard_role_id} tableId={`roster-roles-${crew.crew_id}`} />
          </div>
        )}
        {noRole > 0 && crew.roles.length > 0 && (
          <p className="mb-3 text-sm text-warning-foreground" data-testid="roster-no-role-note">
            {t('crews:noRoleNote', { defaultValue: 'Not counted above: {{count}} with no crew role set.', count: noRole })}
            {' '}<Link to="/crews" className="underline underline-offset-2">{t('crews:noRoleFix', 'Set their crew role under Crews')}</Link>
          </p>
        )}
        {crew.members.length === 0 ? <p className="text-sm text-muted-foreground">{t('crews:noMembersDay', 'Nobody is placed in this crew that day')}</p> : (
          <DataTable<RosterMember> embedded sortable={false} rows={crew.members} columns={memberColumns}
            rowKey={(m) => m.worker_id} tableId={`roster-members-${crew.crew_id}`} />
        )}
      </CardPad>
    </Card>
  );
};

/** Crews → Roster: who serves a work order on a date, with shortfall, and the work order's roster placements. */
export const WorkOrderRoster: React.FC = () => {
  const { t } = useTranslation('crews');
  const writeError = useCrewErrorText();
  const { toast } = useToast();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const canManage = may('manage', 'workOrderRoster', { record: { viewOnly: realRole !== effectiveRole } });
  const { values, setFilter } = useUrlFilters(['wo', 'date']);
  const today = useOrgToday();
  const workOrderId = values.wo || null;
  const date = ISO.test(values.date) ? values.date : today;
  const roster = useWorkOrderRoster(workOrderId, date);
  const placements = useWorkOrderCrews(workOrderId);
  // #2708: an additive marker. Empty while leave requests are off or nobody is on approved leave, so the roster is unchanged.
  const leaveQuery = useLeaveOnDate(workOrderId ? date : null);
  const onLeave = new Set(leaveQuery.data ?? []);
  // A person whose medical release is not approved is shown as such; the database refuses to roster them on those days.
  const holdsQuery = useReleaseHolds(workOrderId ? date : null);
  const releaseHolds = holdsQuery.data;
  const extras = extraReads(leaveQuery, holdsQuery);
  const crews = useCrews();
  const { endRoster } = useCrewMutations();
  const [rostering, setRostering] = useState(false);
  const [ending, setEnding] = useState<WorkOrderCrewRow | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const crewName = (id: string) => crews.data?.find((c) => c.id === id)?.name ?? '—';
  const end = async () => {
    const p = ending;
    if (!p) return;
    setEnding(null);
    setProblem(null);
    try {
      await endRoster.mutateAsync({ id: p.id, version: p.version, valid_from: p.valid_from, valid_to: today < p.valid_from ? p.valid_from : today });
      toast(t('crews:rosterEnded', 'Roster placement ended'), undefined, 'success');
    } catch (err) { setProblem(writeError(err)); }
  };
  const columns: Column<WorkOrderCrewRow>[] = [
    { key: 'crew', header: t('crews:crew', 'Crew'), kind: 'primary', rowHeader: true, cell: (p) => crewName(p.crew_id) },
    { key: 'from', header: t('crews:from', 'From'), cell: (p) => formatDay(p.valid_from) },
    { key: 'to', header: t('crews:to', 'To'), cell: (p) => (p.valid_to ? formatDay(p.valid_to) : t('crews:open', 'Open')) },
  ];
  const rosterAction = canManage && workOrderId
    ? <Button variant="outline" size="sm" onClick={() => setRostering(true)}><Icon name="plus" />{t('crews:rosterCrew', 'Roster a crew')}</Button>
    : undefined;
  // #2956: with nothing rostered at all, the empty state carries the one button. An empty day of a rostered work order leaves it in the card's header.
  const neverRostered = placements.data?.length === 0 && !placements.isError && roster.data?.length === 0 && !roster.isError;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <WorkOrderPicker id="roster-work-order" remember value={workOrderId} onChange={(v) => setFilter('wo', v ?? '')} />
        <DateField label={t('crews:date', 'Date')} value={date} onChange={(v) => setFilter('date', v === today ? '' : v)} />
      </div>
      {problem && <p role="alert" className="text-sm text-destructive-text">{problem}</p>}
      {!workOrderId && <p className="text-sm text-muted-foreground">{t('crews:pickWorkOrderFirst', 'Choose a work order to see who serves it')}</p>}
      {workOrderId && (
        <ReadState
          query={roster}
          loading={{ shape: 'table', rows: 3 }}
          errorTitle={t('crews:rosterError', 'The roster could not be loaded.')}
          retryLabel={t('crews:retry', 'Retry')}
          empty={(
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-foreground">{t('crews:noCrewThatDay', 'No crew serves this work order that day')}</p>
              {neverRostered && rosterAction}
            </div>
          )}
        >
          {(rows) => (
            <div className="space-y-4">
              <ExtrasNotice extras={extras} />
              <div className="grid gap-6 xl:grid-cols-2">
                {rows.map((c) => <RosterCrewCard key={c.crew_id} crew={c} onLeave={onLeave} releaseHolds={releaseHolds} />)}
              </div>
            </div>
          )}
        </ReadState>
      )}
      {workOrderId && (
        <Card seam>
          <CardHead actions={neverRostered ? undefined : rosterAction}>{t('crews:placements', 'Roster placements')}</CardHead>
          <ReadState
            query={placements}
            renderLoading={() => <CardPad><ListState variant="loading" shape="table" rows={2} /></CardPad>}
            wrapError={(node) => <CardPad>{node}</CardPad>}
            errorTitle={t('crews:placementsError', 'Roster placements could not be loaded.')}
            retryLabel={t('crews:retry', 'Retry')}
            empty={(
              <DataTable<WorkOrderCrewRow> embedded rows={[]} columns={columns} rowKey={(p) => p.id} tableId="work-order-crews-empty-table"
                state="empty" emptyTitle={t('crews:noPlacements', 'No crew has been rostered here')} />
            )}
          >
            {(rows) => (
              <DataTable<WorkOrderCrewRow> embedded rows={rows} columns={columns} rowKey={(p) => p.id} tableId="work-order-crews-table"
                rowMenu={(p) => (canManage && (!p.valid_to || p.valid_to >= today) ? [{ label: t('crews:endRoster', 'End roster placement'), onClick: () => setEnding(p) }] : [])} />
            )}
          </ReadState>
        </Card>
      )}
      {rostering && workOrderId && <RosterCrewModal workOrderId={workOrderId} from={date} onClose={() => setRostering(false)} />}
      <ConfirmDialog open={ending !== null} title={t('crews:endRosterTitle', 'End this roster placement?')}
        description={t('crews:endRosterBody', '{{name}} stops serving this work order after today.', { name: ending ? crewName(ending.crew_id) : '' })}
        confirmLabel={t('crews:endRoster', 'End roster placement')} onCancel={() => setEnding(null)} onConfirm={() => void end()} />
    </div>
  );
};
