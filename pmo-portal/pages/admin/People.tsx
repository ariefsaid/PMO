import React, { useContext, useMemo, useState } from 'react';
import { personLabel, personSearchTerms } from '@/src/lib/personLabel';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { Combobox, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';

import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { useEntityForm } from '@/src/components/blocks/form';
import { useUrlSearchInput } from '@/src/hooks/useListWorkingSet';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { AuthContext } from '@/src/auth/AuthContext';
import { locatePersonPage, usePeopleLeftOut, usePeopleMutations, usePeoplePage } from '@/src/hooks/usePeople';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useOrgProfilesLoader } from '@/src/hooks/useOrgProfilesLoader';
import { PersonDocumentImport } from './PersonDocumentImport';
import { ImportButton } from '@/src/components/import';
import { makePeopleImportDescriptor, type ManagerChoice } from '@/src/lib/import';
import { repositories } from '@/src/lib/repositories';
import { formatNumberWhole } from '@/src/lib/format';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useStaleSaveError } from '@/src/components/blocks/form/staleSave';
import { MarkLeftDialog } from './MarkLeftDialog';
import { PEOPLE_PAGE_SIZE, type PersonListRow, type PeopleListStatus } from '@/src/lib/db/people';

import { DataTable, SearchMini, type Column } from '@/src/components/templates/table';
import { usePageSize } from '@/src/hooks/usePageSize';
interface FormValues { name: string; code: string; job_title: string; profile_id: string; manager_id: string }

const initial = (p?: PersonListRow): FormValues => ({ name: p?.name ?? '', code: p?.code ?? '', job_title: p?.job_title ?? '', profile_id: p?.profile_id ?? '', manager_id: p?.manager_id ?? '' });

/** Add or edit one person. A blank code on add is assigned by the database (P-0001, …); on edit the code is required. */
/** Who may set the manager link (1930, the database decides): `any` (an Admin), `others` (the people team: never themselves), `none`. */
export type ManagerMode = { kind: 'any' } | { kind: 'others'; self: string | null } | { kind: 'none' };

export const PersonForm: React.FC<{ person?: PersonListRow; profileNames: Map<string, string>; profileStatus?: 'loading' | 'ready' | 'error'; onRetryProfiles?: () => void; managerMode: ManagerMode; onCreated?: (person: PersonListRow) => void; onClose: () => void }> = ({ person, profileNames, profileStatus = 'ready', onRetryProfiles, managerMode, onCreated, onClose }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { create, update } = usePeopleMutations();
  const loadProfiles = useOrgProfilesLoader();
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  // The person as the form opened it: the save writes only what changed since, and refuses an older copy (#3797).
  const [opened] = useState(() => person);
  const staleSaveError = useStaleSaveError(onClose);
  const form = useEntityForm<FormValues>({
    initialValues: initial(person), idPrefix: 'person', requiredFields: person ? ['name', 'code'] : ['name'], module: 'people',
    validate: (v) => {
      const e: Partial<Record<keyof FormValues, string>> = {};
      if (!v.name.trim()) e.name = t('administration:people.errName', 'Enter the name');
      if (person && !v.code.trim()) e.code = t('administration:people.errCode', 'Enter a person code');
      return e;
    },
  });
  const loadOptions = useMemo(() => async () => (await loadProfiles()).map((p) => ({ value: p.id, label: personLabel(p), searchTerms: personSearchTerms(p) })), [loadProfiles]);
  // The manager is chosen from active members only: a manager who has left would be warned into nothing.
  const self = managerMode.kind === 'others' ? managerMode.self : null;
  const loadManagers = useMemo(() => async () => (await loadProfiles()).filter((p) => p.status === 'active' && p.id !== self).map((p) => ({ value: p.id, label: personLabel(p), searchTerms: personSearchTerms(p) })), [loadProfiles, self]);

  // A saved link keeps its id while the names are not known: say whether they are loading or failed, never show the raw id.
  const statusOverride = profileStatus === 'ready' ? undefined : profileStatus;
  const savedLabel = (id: string, unavailable: string) =>
    profileNames.get(id) ?? (profileStatus === 'loading' ? t('administration:people.nameLoading', 'Loading name…') : unavailable);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    void form.handleSubmit(async (v) => {
      const base = { name: v.name.trim(), job_title: v.job_title.trim() || null, profile_id: v.profile_id || null, manager_id: v.manager_id || null };
      try {
        if (person) await update.mutateAsync({ id: person.id, input: { ...base, code: v.code.trim() }, opened: opened ?? undefined });
        else {
          const created = await create.mutateAsync({ ...base, code: v.code.trim() || null });
          // #3257: a new person's code sorts last, so they land thousands of rows past page one. Hand the
          // created row back so the register can show them rather than look like nothing happened.
          if (created?.id && created?.code) onCreated?.(created);
        }
        toast(t('administration:people.saved', 'Person saved'), undefined, 'success');
        onClose();
      } catch (err) {
        const message = err instanceof Error ? err.message : '';
        if (message.includes('people_code_live')) setSubmitError({ headline: t('administration:people.dupCode', 'That person code is already in use'), detail: t('administration:people.dupCodeSub', 'Choose another code, or leave it blank to have one assigned.') });
        else if (message.includes('people_profile_live')) setSubmitError({ headline: t('administration:people.dupProfile', 'That user is already linked to another person'), detail: t('administration:people.dupProfileSub', 'Choose a different user, or clear the link.') });
        else { const c = classifyMutationError(err); setSubmitError(staleSaveError(err, { headline: c.headline, detail: c.detail })); }
      }
    });
  };

  const linked = form.values.profile_id;
  return (
    <EntityFormModal open title={person ? t('administration:people.editTitle', 'Edit person') : t('administration:people.addTitle', 'Add person')}
      submitLabel={t('administration:people.save', 'Save person')} onSubmit={submit} onClose={onClose}
      loading={form.isSubmitting} dirty={form.isDirty} submitError={submitError}
      errorSummary={form.hasAttemptedSubmit ? Object.entries(form.errors).map(([k, m]) => ({ fieldId: form.fieldProps(k as keyof FormValues).id, message: String(m) })) : undefined}>
      <FormGrid>
        <TextField label={t('administration:people.name', 'Name')} required {...form.fieldProps('name')} />
        <TextField label={t('administration:people.code', 'Person code')} required={Boolean(person)} spellCheck={false}
          placeholder={person ? undefined : t('administration:people.codeAuto', 'Assigned if left blank')} {...form.fieldProps('code')} />
        <TextField label={t('administration:people.jobTitle', 'Job title')} {...form.fieldProps('job_title')} />
        <Combobox searchSurface="app-user-picker" module="people" label={t('administration:people.user', 'App user (optional)')} value={linked || null} clearable
          selectedOption={linked ? { value: linked, label: savedLabel(linked, t('administration:people.userUnavailable', 'User name unavailable')) } : null}
          statusOverride={statusOverride} onRetry={onRetryProfiles}
          loadOptions={loadOptions} placeholder={t('administration:people.userPlaceholder', 'Not an app user')}
          searchPlaceholder={t('administration:people.userSearch', 'Search users')}
          onClear={() => form.setValue('profile_id', '')}
          onChange={(value) => form.setValue('profile_id', value)} />
        <Combobox searchSurface="person-picker" module="people" label={t('administration:people.manager', 'Direct manager (optional)')} value={form.values.manager_id || null} clearable
          selectedOption={form.values.manager_id ? { value: form.values.manager_id, label: savedLabel(form.values.manager_id, t('administration:admin.users.managerUnavailable', 'Manager name unavailable')) } : null}
          statusOverride={statusOverride} onRetry={onRetryProfiles}
          loadOptions={loadManagers} placeholder={t('administration:people.managerPlaceholder', 'No manager set')}
          searchPlaceholder={t('administration:people.managerSearch', 'Search users')}
          disabled={managerMode.kind === 'none'}
          helper={managerMode.kind === 'none' ? t('administration:people.managerReadOnly', 'Only an Admin or the people team (HR) can change the direct manager.') : undefined}
          onClear={() => form.setValue('manager_id', '')}
          onChange={(value) => form.setValue('manager_id', value)} />
        <p className="col-span-full text-control text-muted-foreground">{t('administration:people.managerHelp', "The manager is warned first when this person's documents are about to expire, and records the renewal.")}</p>
      </FormGrid>
    </EntityFormModal>
  );
};

/** The People register (#2542 follow-up): everyone who holds expiring documents, app user or not. Writes are gated by
 *  `can()` (UX only; RLS and the column grants decide). A row opens the person record, where documents are added.
 *  A staff-status filter (#2703) keeps former staff out of the way while leaving them on record: Active is the
 *  default and the pre-#2703 read; Former staff and All are opt-in views, held in the URL.
 *
 *  #3257: the register is READ ONE SERVER PAGE AT A TIME — 3,220 people on a large organisation, where
 *  drawing every row took 53 s on CI and over two minutes on a laptop. The staff view, the search and the page are
 *  all held in the URL, so a shared link and Back return to the same slice of the register. */
const People: React.FC = () => {
  const { t } = useTranslation(['common', 'dailyProfit']);
  const { realRole, effectiveRole } = useEffectiveRole();
  const may = usePermission();
  const ctx = useMemo(() => ({ record: { viewOnly: realRole !== effectiveRole } }), [realRole, effectiveRole]);
  const { values: filters, setFilters } = useUrlFilters(['staff', 'q', 'page']);
  const staffView: PeopleListStatus = filters.staff === 'former' ? 'former' : filters.staff === 'all' ? 'all' : 'active';
  const page = Math.max(1, Number.parseInt(filters.page || '1', 10) || 1);
  const [pageSize, setPageSize] = usePageSize(PEOPLE_PAGE_SIZE);
  const search = filters.q;
  const q = usePeoplePage({ status: staffView, page, pageSize, search });
  const [editing, setEditing] = useState<PersonListRow | 'new' | null>(null);
  const [leaving, setLeaving] = useState<PersonListRow | null>(null);
  const loadProfiles = useOrgProfilesLoader();
  const [profileNames, setProfileNames] = useState<Map<string, string>>(new Map());
  const [profileStatus, setProfileStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [profileTry, setProfileTry] = useState(0);
  const rows = q.data?.rows ?? [];
  const total = q.data?.total ?? 0;
  const awaitingRows = q.isPlaceholderData && rows.length === 0;
  const filtering = search.trim() !== '';
  const [managerChoices, setManagerChoices] = useState<ManagerChoice[]>([]);
  const me = useContext(AuthContext)?.currentUser?.id ?? null;
  const mayManager = may('setManager', 'person', ctx);
  const mayNameSelf = may('setSelfAsManager', 'person', ctx);
  const managerMode: ManagerMode = !mayManager ? { kind: 'none' } : mayNameSelf ? { kind: 'any' } : { kind: 'others', self: me };
  const mayHome = may('archive', 'person', ctx) || (realRole === effectiveRole && may('manage', 'labourCost'));
  const leftOutRead = usePeopleLeftOut(useOrgToday(), may('archive', 'person') || may('view', 'labourCost')).data;
  const leftOut = leftOutRead?.listed && leftOutRead.count > 0 ? leftOutRead : null;
  const importDescriptor = useMemo(
    () => makePeopleImportDescriptor({ people: () => repositories.people.list(), managers: managerChoices,
      managerRule: { may: mayManager, maySelf: mayNameSelf, self: me }, ...(mayHome ? { homeProject: { check: repositories.people.checkHomeProjects, apply: repositories.people.applyHomeProjects } } : {}) }, t),
    [t, managerChoices, mayManager, mayNameSelf, me, mayHome],
  );
  const canEdit = may('edit', 'person', ctx);
  const canLeave = may('archive', 'person', ctx);
  // A committed filter or search change makes the old page number meaningless: always land on page 1.
  const setStaffView = (next: typeof staffView) => setFilters({ staff: next === 'active' ? '' : next, page: '' });
  const goToPage = (next: number) => setFilters({ page: next <= 1 ? '' : String(next) });
  // The box stays local and responsive; the SERVER search is issued once the typing pauses, so one keystroke
  // never becomes one whole-register read.
  const [typed, setTyped] = useUrlSearchInput(search, (next) => setFilters({ q: next, page: '' }));

  React.useEffect(() => {
    let live = true;
    setProfileStatus('loading');
    void loadProfiles().then((ps) => { if (live) { setProfileNames(new Map(ps.map((p) => [p.id, personLabel(p)]))); setManagerChoices(ps.filter((p) => p.status === 'active' && p.email).map((p) => ({ id: p.id, email: p.email }))); setProfileStatus('ready'); } }).catch(() => { if (live) setProfileStatus('error'); });
    return () => { live = false; };
  }, [loadProfiles, profileTry]);

  // Out-of-range correction (the AdminUsers ruling): a narrowing filter, a deletion or an old link can leave the
  // page past the last one — an empty page-N is corrected down instead of shown as an empty register.
  React.useEffect(() => {
    if (!q.data || q.isPlaceholderData || page <= 1) return;
    const last = Math.max(1, Math.ceil(q.data.total / pageSize));
    if (page > last) goToPage(last);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- goToPage is re-created each render, so only the page data that decides the outcome is listed
  }, [q.data, q.isPlaceholderData, page]);

  /**
   * #3257: a just-added person's code sorts LAST, so on a large organisation they land thousands of rows past page
   * one and the register would look as if nothing happened. Read their page (one bounded count) and show it. If that
   * count cannot be read the person is still saved — the register simply stays where the Admin was.
   */
  const showPerson = (person: PersonListRow) => {
    void (async () => {
      let target: number;
      try { target = await locatePersonPage({ id: person.id, code: person.code, pageSize }); }
      catch { return; }
      setFilters({ staff: '', q: '', page: target > 1 ? String(target) : '' });
    })();
  };

  const columns: Column<PersonListRow>[] = [
    { key: 'name', header: t('administration:people.name', 'Name'), kind: 'primary', rowHeader: true,
      cell: (p) => <Link className="font-semibold text-foreground underline-offset-2 hover:underline" to={`/people/${p.id}`}>{p.name}</Link> },
    { key: 'code', header: t('administration:people.code', 'Person code'), cell: (p) => <span className="record-id">{p.code}</span> },
    { key: 'title', header: t('administration:people.jobTitle', 'Job title'), cell: (p) => (p.job_title ? <span>{p.job_title}</span> : null) },
    ...(staffView === 'active' ? [] : [{
      key: 'status', header: t('administration:people.staffStatus', 'Staff status'),
      cell: (p: PersonListRow) => (p.archived_at
        ? <StatusPill variant="neutral">{t('administration:people.former', 'Former staff')}</StatusPill>
        : <span className="text-sm text-muted-foreground">{t('administration:people.active', 'Active')}</span>),
    } as Column<PersonListRow>]),
    { key: 'user', header: t('administration:people.user', 'App user (optional)'),
      cell: (p) => (p.profile_id ? <span>{profileNames.get(p.profile_id) ?? '…'}</span> : null) },
    { key: 'actions', header: <span className="sr-only">{t('administration:people.actions', 'Actions')}</span>,
      cell: (p) => (!p.archived_at && (canEdit || canLeave)) ? (
        <span className="flex gap-1">
          {canEdit && <Button variant="ghost" size="sm" aria-label={t('administration:people.editLabel', 'Edit {{name}}', { name: p.name })} onClick={() => setEditing(p)}>{t('administration:people.edit', 'Edit')}</Button>}
          {canLeave && <Button variant="ghost" size="sm" aria-label={t('administration:people.markLeftLabel', 'Mark {{name}} as left', { name: p.name })} onClick={() => setLeaving(p)}>{t('administration:people.markLeft', 'Mark as left')}</Button>}
        </span>) : null },
  ];

  return (
    <div>
      <div className={`flex flex-wrap items-center justify-between gap-[var(--space-group)] ${rows.length ? 'mb-[var(--space-group)]' : ''}`}>
        <div className="w-full min-w-0 md:w-auto">
          <ViewToggle<PeopleListStatus> semantics="toggle" ariaLabel={t('administration:people.staffStatus', 'Staff status')}
            value={staffView} onChange={setStaffView} className="w-full flex-wrap md:w-auto"
            options={[
              { value: 'active', label: t('administration:people.active', 'Active') },
              { value: 'former', label: t('administration:people.former', 'Former staff') },
              { value: 'all', label: t('administration:people.all', 'All') },
            ]} />
        </div>
        <div className="flex flex-wrap items-center gap-[var(--space-group)]">
          {/* Walk F13-1: the expiring-documents list (people and equipment) sat under Equipment only. */}
          <Link to="/equipment/expiring" className={buttonClasses('outline')} data-testid="people-expiring-link">{t('administration:people.expiring', 'Expiring documents')}</Link>
          <PersonDocumentImport onImported={() => void q.refetch()} />
          <CanWrite entity="person" action="create" ctx={ctx}>
            <ImportButton entity="person" label={t('administration:people.importPeople', 'Import people')} descriptor={importDescriptor} onImported={() => void q.refetch()} />
            <Button variant="primary" onClick={() => setEditing('new')}><Icon name="plus" />{t('administration:people.add', 'Add person')}</Button>
          </CanWrite>
        </div>
      </div>
      {leftOut && <p data-testid="people-left-out" className="mb-[var(--space-group)] text-sm text-muted-foreground">{t('dailyProfit:home.leftOutPeople', { count: leftOut.count, n: formatNumberWhole(leftOut.count), defaultValue_one: '{{n}} person not counted in daily profit this month', defaultValue_other: '{{n}} people not counted in daily profit this month' })} <Link className="font-medium text-primary-text underline-offset-2 hover:underline" to="/daily-profit?panel=leftOut">{t('dailyProfit:notice.leftOutLink', 'Show the list')}</Link></p>}
      {!q.isPending && !q.isError && (
        <div className="mb-[var(--space-group)]">
          {/* #3257: the search reads the SERVER, across every person — not just the visible page. */}
          <SearchMini
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={t('administration:people.searchPlaceholder', 'Search by name or code…')}
            aria-label={t('administration:people.searchLabel', 'Search people')}
            containerClassName="w-full sm:w-80"
          />
        </div>
      )}
      {q.isPlaceholderData && !awaitingRows && (
        <p role="status" className="mb-2 text-sm text-muted-foreground">{t('ui:listPage.updatingResults', 'Updating results…')}</p>
      )}
      {(q.isPending || awaitingRows) && <ListState variant="loading" shape="table" rows={4} />}
      {!q.isPending && q.isError && <ListState variant="error" title={t('administration:people.error', 'People could not be loaded.')}
        sub={t('administration:people.errorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void q.refetch()} retryLabel={t('administration:people.retry', 'Retry')} />}
      {!q.isPending && !q.isError && !awaitingRows && (rows.length === 0
        ? <ListState variant="empty"
            title={filtering
              ? t('administration:people.noMatch', 'No people match your search')
              : staffView === 'former'
                ? t('administration:people.formerEmpty', 'No former staff. People you mark as left appear here.')
                : t('administration:people.empty', 'No people yet. Add the first person to record their documents.')}
            sub={filtering ? t('administration:people.noMatchSub', 'Try a different name or person code.') : undefined}
            action={!filtering && staffView === 'active' && canEdit ? { label: t('administration:people.add', 'Add person'), onClick: () => setEditing('new') } : undefined} />
        : <DataTable<PersonListRow> rows={rows} columns={columns} rowKey={(p) => p.id} tableId="people-register" cardBelow={760}
            total={q.isPlaceholderData ? undefined : total} pagination={{ page, pageSize, onPageChange: goToPage, onPageSizeChange: setPageSize }} />)}
      {editing && <PersonForm person={editing === 'new' ? undefined : editing} profileNames={profileNames} profileStatus={profileStatus} onRetryProfiles={() => setProfileTry((n) => n + 1)} managerMode={managerMode} onCreated={showPerson} onClose={() => setEditing(null)} />}
      <MarkLeftDialog person={leaving} onClose={() => setLeaving(null)} />
    </div>
  );
};
export default People;
