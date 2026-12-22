import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { resolveReadState } from '@/src/lib/ui/readStateModel';
import { ReadState } from '@/src/components/blocks/ReadState';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ReasonDialog } from '@/src/components/blocks/dialogs';
import { DisclosurePanel } from '@/src/components/blocks/DisclosurePanel';
import { Card, CardHead } from '@/src/components/blocks/Card';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { Combobox, DateField, TextArea, personOption, type ComboboxOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useCanEnterRelease, useMedicalReleaseMutations, useMedicalReleases, useReleasePeopleSearch } from '@/src/hooks/useMedicalRelease';
import type { MedicalReleaseRow } from '@/src/lib/repositories/medicalRelease';
import { formatDay } from '@/src/lib/format';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useReleaseErrorText } from '../crews/crewErrors';
import { useApprovalSearch } from './ApprovalSearchContext';
import { matchesApprovalSearch } from './approvalSearch';

const PILL: Record<MedicalReleaseRow['status'], 'warn' | 'won' | 'lost'> = { Pending: 'warn', Approved: 'won', Deferred: 'lost' };

/** The people team opens a release (a person and a date, a short note: never medical detail). */
const OpenReleaseForm: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useTranslation('crews');
  const writeError = useReleaseErrorText();
  const { toast } = useToast();
  const people = useReleasePeopleSearch();
  const { create } = useMedicalReleaseMutations();
  const today = useOrgToday();
  const [personId, setPersonId] = useState('');
  const [picked, setPicked] = useState<ComboboxOption | null>(null);
  const unnamed = t('crews:release.unnamed', 'Unnamed person');
  const options = useMemo(() => people.rows.map((p) => personOption({ id: p.id, name: p.name, code: p.code, context: [p.job_title] }, unnamed)), [people.rows, unnamed]);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [error, setError] = useState<SubmitError | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await create.mutateAsync({ personId, date, note: note || null });
      toast(t('crews:release.opened', 'Release opened'), undefined, 'success');
      onClose();
    } catch (err) {
      setError({ headline: t('crews:saveFailed', 'Not saved'), detail: writeError(err) });
    }
  };
  return (
    <EntityFormModal open title={t('crews:release.formTitle', 'Open a medical release')} submitLabel={t('crews:release.open', 'Open release')}
      onSubmit={(e) => void send(e)} onClose={onClose} loading={create.isPending} dirty={Boolean(personId || note)}
      submitDisabled={!personId || !date} submitError={error}>
      <FormGrid>
        <Combobox searchSurface="person-picker" module="approvals" label={t('crews:leave.person', 'Person')} required value={personId || null} selectedOption={picked}
          onChange={(v, o) => { setPersonId(v); setPicked(o); }}
          placeholder={t('crews:release.pickPerson', 'Choose a person')} searchPlaceholder={t('crews:release.searchPerson', 'Search by name or staff code')}
          noun={t('crews:release.personNoun', 'person')}
          serverSearch={{ options, status: people.status, onQueryChange: people.onQueryChange, onOpenChange: people.onOpenChange, onRetry: people.onRetry,
            hasMore: people.hasMore, onLoadMore: people.onLoadMore, moreLabel: t('crews:release.morePeople', 'Show more people'),
            announcement: people.status === 'ready' ? t('crews:release.peopleFound', { count: options.length, defaultValue_one: '{{count}} person found', defaultValue_other: '{{count}} people found' }) : undefined }} />
        <DateField label={t('crews:release.date', 'Return date')} required value={date} onChange={setDate} />
        <TextArea label={t('crews:release.note', 'Note (no medical detail)')} value={note} onChange={setNote} fullWidth />
      </FormGrid>
    </EntityFormModal>
  );
};

/**
 * "Medical releases" on /approvals: the direct manager approves or defers; the people team opens one. UX only: the
 * database refuses anyone else, and refuses to roster the person until the release is approved. Renders nothing while
 * there is no release and the viewer cannot open one.
 */
export const MedicalReleaseSection: React.FC = () => {
  const { t } = useTranslation('crews');
  const writeError = useReleaseErrorText();
  const { toast } = useToast();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const search = useApprovalSearch();
  const record = { viewOnly: realRole !== effectiveRole };
  const canEnter = useCanEnterRelease() && may('create', 'medicalRelease', { record });
  const canDecide = may('decide', 'medicalRelease', { record });
  const releases = useMedicalReleases();
  const { decide, withdraw, reassign } = useMedicalReleaseMutations();
  const [deferring, setDeferring] = useState<MedicalReleaseRow | null>(null);
  const [withdrawing, setWithdrawing] = useState<MedicalReleaseRow | null>(null);
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isEmptyReleases = (all: MedicalReleaseRow[]) => all.filter((r) => r.status !== 'Approved').length === 0;
  const phase = resolveReadState(releases, { isEmpty: isEmptyReleases });
  if (phase.status === 'empty' && !canEnter) return null;
  const visibleReleases = (rows: MedicalReleaseRow[]) => rows.filter((row) => row.status !== 'Approved'
    && matchesApprovalSearch(search, row.person_name, row.release_date, row.note, row.decision_note, row.status));
  const count = phase.status === 'ready' ? visibleReleases(phase.data).length : 0;
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setProblem(null);
    try { await fn(); toast(done, undefined, 'success'); } catch (err) { setProblem(writeError(err)); }
  };
  const statusLabel: Record<MedicalReleaseRow['status'], string> = {
    Pending: t('crews:release.status.pending', 'Release pending'), Approved: t('crews:release.status.approved', 'Released'),
    Deferred: t('crews:release.status.deferred', 'Release deferred'),
  };
  return (
    <section aria-label={t('crews:release.sectionLabel', 'Medical releases')} className="mb-4">
      <DisclosurePanel endArrow label={t('crews:release.sectionLabel', 'Medical releases')} trailing={count > 0 ? <span data-testid="medical-release-count" className="text-control font-normal tabular-nums text-muted-foreground">{count}</span> : null}>
      <Card seam className="mt-2">
        <CardHead className="rounded-t-lg" actions={canEnter ? <Button variant="outline" size="sm" onClick={() => setOpening(true)}>{t('crews:release.openButton', 'Open a release')}</Button> : undefined}>
          {t('crews:release.heading', 'Medical releases ({{count}})', { count })}
        </CardHead>
        {problem && <p role="alert" className="px-4 py-2 text-sm text-destructive-text">{problem}</p>}
        <ReadState
          query={releases}
          isEmpty={isEmptyReleases}
          loading={{ rows: 2 }}
          errorTitle={t('crews:release.error', 'Medical releases could not be loaded.')}
          retryLabel={t('crews:retry', 'Retry')}
          empty={<p className="px-4 py-3 text-sm text-muted-foreground">{t('crews:release.none', 'No release is waiting. The people team opens one when a worker is ready to return.')}</p>}
        >
          {(all) => {
            const rows = visibleReleases(all);
            return (
              <ul className="divide-y divide-border">
                {rows.map((r) => (
                  <li key={r.id} aria-label={r.person_name} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm">
                    <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                      <div className="font-medium text-foreground">{r.person_name}</div>
                      <div className="text-muted-foreground">{t('crews:release.from', 'Return date {{date}}', { date: formatDay(r.release_date) })}</div>
                      {r.note && <div className="text-muted-foreground">{r.note}</div>}
                      {r.decision_note && <div className="text-muted-foreground">{t('crews:leave.note', 'Note: {{note}}', { note: r.decision_note })}</div>}
                      {!r.can_decide && <div className="text-muted-foreground">{t('crews:release.managerDecides', "Their direct manager decides. They cannot be rostered until it is approved.")}</div>}
                    </div>
                    <StatusPill variant={PILL[r.status]}>{statusLabel[r.status]}</StatusPill>
                    {r.can_decide && canDecide && (
                      <>
                        <Button variant="outline" size="sm" onClick={() => void run(() => decide.mutateAsync({ id: r.id, decision: 'Approved', note: null }), t('crews:release.approved', 'Release approved'))}>
                          {t('crews:leave.approve', 'Approve')}
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setDeferring(r)}>{t('crews:release.defer', 'Defer')}</Button>
                      </>
                    )}
                    {may('reassign', 'medicalRelease', { record: { ...record, status: r.status, decider_active: r.decider_active } }) && (
                      <Button variant="outline" size="sm" onClick={() => void run(() => reassign.mutateAsync(r.id), t('crews:release.reassigned', 'Release moved to their current manager'))}>
                        {t('crews:release.reassign', 'Move to current manager')}
                      </Button>
                    )}
                    {may('withdraw', 'medicalRelease', { record: { ...record, status: r.status, own: r.own } }) && (
                      <Button variant="ghost" size="sm" onClick={() => setWithdrawing(r)}>{t('crews:release.withdraw', 'Withdraw')}</Button>
                    )}
                  </li>
                ))}
              </ul>
            );
          }}
        </ReadState>
      </Card>
      </DisclosurePanel>
      {opening && <OpenReleaseForm onClose={() => setOpening(false)} />}
      <ReasonDialog open={deferring !== null} kind="return" subject={t('crews:release.subject', 'medical release')}
        title={t('crews:release.deferTitle', 'Defer the release')} label={t('crews:release.deferLabel', 'Reason for deferring')}
        helper={t('crews:release.deferHelp', 'The people team sees this. Do not write medical detail.')}
        confirmLabel={t('crews:release.defer', 'Defer')} loading={decide.isPending} onCancel={() => setDeferring(null)}
        onConfirm={(note) => {
          const r = deferring;
          setDeferring(null);
          if (r) void run(() => decide.mutateAsync({ id: r.id, decision: 'Deferred', note }), t('crews:release.deferred', 'Release deferred'));
        }} />
      <ReasonDialog open={withdrawing !== null} kind="reject" maxLength={500}
        title={t('crews:release.withdrawTitle', 'Withdraw the release')} label={t('crews:release.withdrawLabel', 'Reason for withdrawing')}
        helper={t('crews:release.withdrawHelp', 'Kept in the audit log. The person can be rostered again. Do not write medical detail.')}
        confirmLabel={t('crews:release.withdraw', 'Withdraw')} loading={withdraw.isPending} onCancel={() => setWithdrawing(null)}
        onConfirm={(reason) => {
          const r = withdrawing;
          setWithdrawing(null);
          if (r) void run(() => withdraw.mutateAsync({ id: r.id, reason }), t('crews:release.withdrawn', 'Release withdrawn'));
        }} />
    </section>
  );
};
