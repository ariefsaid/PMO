import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { useUrlSearchInput } from '@/src/hooks/useListWorkingSet';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { AuthContext } from '@/src/auth/AuthContext';
import { useAuth } from '@/src/auth/useAuth';
import { usePeople, usePeopleLeftOut } from '@/src/hooks/usePeople';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useOrgProfilesLoader } from '@/src/hooks/useOrgProfilesLoader';
import { ImportButton } from '@/src/components/import';
import { makePeopleImportDescriptor, type ManagerChoice } from '@/src/lib/import';
import { formatNumberWhole } from '@/src/lib/format';
import { personLabel } from '@/src/lib/personLabel';
import { repositories } from '@/src/lib/repositories';
import { PersonForm, type ManagerMode } from '@/pages/admin/People';
import { PersonDocumentImport } from '@/pages/admin/PersonDocumentImport';
import { MarkLeftDialog } from '@/pages/admin/MarkLeftDialog';
import { ListFilterChips, type ListFilterDef } from '@/pages/lists/ListFilterChips';
import type { PersonListRow, PeopleListStatus } from '@/src/lib/db/people';

import {
  DataTable,
  cycleSort,
  sortTableRows,
  useColumnVisibility,
  type Column,
  type RowMenuItem,
  type SortState,
} from '@/src/components/templates/table';
import { usePageSize } from '@/src/hooks/usePageSize';
const PAGE_SIZE = 50;

/**
 * HR › People (#3275): the people register, on the assembled list block (#3278).
 *
 * Header: title + count, Export & import (the people import and the document import), Add person.
 * Toolbar: search, the Active / Former staff / All view pills, Columns, "Showing n of N". Body: the
 * table with sortable columns, Edit / Mark as left, and the pager underneath.
 *
 * The paging slice (#3257) is not on this branch yet; the page reads the status list and pages it
 * here, so its server page drops into `usePeople`'s place without touching this composition.
 */
const PeoplePage: React.FC = () => {
  const { t } = useTranslation(['common', 'dailyProfit']);
  const { realRole, effectiveRole } = useEffectiveRole();
  const { currentUser } = useAuth();
  const may = usePermission();
  const ctx = useMemo(() => ({ record: { viewOnly: realRole !== effectiveRole } }), [realRole, effectiveRole]);
  const { values: filters, setFilters } = useUrlFilters(['staff', 'q', 'job', 'linked', 'group']);
  const staffView: PeopleListStatus = filters.staff === 'former' ? 'former' : filters.staff === 'all' ? 'all' : 'active';
  const [search, setSearch] = useUrlSearchInput(filters.q, (q) => setFilters({ q }, { replace: true }));
  type GroupMode = 'none' | 'staff' | 'job';
  const groupMode: GroupMode = filters.group === 'staff' || filters.group === 'job' ? filters.group : 'none';
  const q = usePeople(staffView);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize(PAGE_SIZE);
  const [sort, setSort] = useState<SortState | undefined>(undefined);
  const [editing, setEditing] = useState<PersonListRow | 'new' | null>(null);
  const [leaving, setLeaving] = useState<PersonListRow | null>(null);
  const loadProfiles = useOrgProfilesLoader();
  const [profileNames, setProfileNames] = useState<Map<string, string>>(new Map());
  const [managerChoices, setManagerChoices] = useState<ManagerChoice[]>([]);
  const me = useContext(AuthContext)?.currentUser?.id ?? currentUser?.id ?? null;
  const mayManager = may('setManager', 'person', ctx);
  const mayNameSelf = may('setSelfAsManager', 'person', ctx);
  const managerMode: ManagerMode = !mayManager ? { kind: 'none' } : mayNameSelf ? { kind: 'any' } : { kind: 'others', self: me };
  const canEdit = may('edit', 'person', ctx);
  const canLeave = may('archive', 'person', ctx);
  const mayHome = may('archive', 'person', ctx) || (realRole === effectiveRole && may('manage', 'labourCost'));
  const leftOutRead = usePeopleLeftOut(useOrgToday(), may('archive', 'person') || may('view', 'labourCost')).data;
  const leftOut = leftOutRead?.listed && leftOutRead.count > 0 ? leftOutRead : null;

  const importDescriptor = useMemo(
    () => makePeopleImportDescriptor({ people: () => repositories.people.list(), managers: managerChoices,
      managerRule: { may: mayManager, maySelf: mayNameSelf, self: me }, ...(mayHome ? { homeProject: { check: repositories.people.checkHomeProjects, apply: repositories.people.applyHomeProjects } } : {}) }, t),
    [t, managerChoices, mayManager, mayNameSelf, me, mayHome],
  );

  useEffect(() => {
    let live = true;
    void loadProfiles().then((profiles) => {
      if (!live) return;
      setProfileNames(new Map(profiles.map((profile) => [profile.id, personLabel(profile)])));
      setManagerChoices(profiles.filter((profile) => profile.status === 'active' && profile.email)
        .map((profile) => ({ id: profile.id, email: profile.email })));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [loadProfiles]);

  const rows = q.data ?? [];
  // A count, range or search total is a fact only after a successful answer; pending or failed reads withhold them.
  const answered = !q.isPending && !q.isError && q.data !== undefined;
  const needle = search.trim().toLowerCase();
  const jobNeedle = (filters.job ?? '').trim().toLowerCase();
  const linked = filters.linked;
  const filtered = rows.filter((p) => {
    if (needle && ![p.name, p.code, p.job_title].some((value) => (value ?? '').toLowerCase().includes(needle))) return false;
    if (jobNeedle && !(p.job_title ?? '').toLowerCase().includes(jobNeedle)) return false;
    if (linked === 'yes' && !p.profile_id) return false;
    if (linked === 'no' && p.profile_id) return false;
    return true;
  });
  // A narrowed search makes the old page meaningless.
  useEffect(() => { setPage(1); }, [needle, jobNeedle, linked, staffView]);

  const filterDefs = useMemo<ListFilterDef[]>(() => [
    { key: 'job', label: t('administration:people.jobTitle', 'Job title'), kind: 'text' },
    { key: 'linked', label: t('administration:people.user', 'App user (optional)'), kind: 'select', options: [
      { value: 'yes', label: t('administration:people.linkedYes', 'Linked to a person') },
      { value: 'no', label: t('administration:people.linkedNo', 'Not linked') },
    ] },
  ], [t]);

  const columns: Column<PersonListRow>[] = useMemo(() => [
    { key: 'name', header: t('administration:people.name', 'Name'), label: t('administration:people.name', 'Name'), kind: 'primary', rowHeader: true, sortKey: 'name',
      cell: (p) => <Link className="font-semibold text-foreground underline-offset-2 hover:underline" to={`/people/${p.id}`}>{p.name}</Link> },
    { key: 'code', header: t('administration:people.code', 'Person code'), label: t('administration:people.code', 'Person code'), sortKey: 'code', cell: (p) => <span className="record-id">{p.code}</span> },
    { key: 'title', header: t('administration:people.jobTitle', 'Job title'), label: t('administration:people.jobTitle', 'Job title'), cell: (p) => (p.job_title ? <span>{p.job_title}</span> : null) },
    ...(staffView === 'active' ? [] : [{
      key: 'status', header: t('administration:people.staffStatus', 'Staff status'), label: t('administration:people.staffStatus', 'Staff status'),
      cell: (p: PersonListRow) => (p.archived_at
        ? <StatusPill variant="neutral">{t('administration:people.former', 'Former staff')}</StatusPill>
        : <span className="text-sm text-muted-foreground">{t('administration:people.active', 'Active')}</span>),
    } as Column<PersonListRow>]),
    { key: 'user', header: t('administration:people.user', 'App user (optional)'), label: t('administration:people.user', 'App user (optional)'),
      cell: (p) => (p.profile_id ? <span>{profileNames.get(p.profile_id) ?? '…'}</span> : null) },
  ], [t, staffView, profileNames]);

  const columnVisibility = useColumnVisibility('people-register', columns, currentUser?.id);
  const groupByFn = useMemo<((p: PersonListRow) => string) | undefined>(() => {
    if (groupMode === 'staff') return (p) => (p.archived_at ? t('administration:people.former', 'Former staff') : t('administration:people.active', 'Active'));
    if (groupMode === 'job') return (p) => p.job_title?.trim() || t('administration:people.noJobTitle', 'No job title');
    return undefined;
  }, [groupMode, t]);
  const sorted = useMemo(() => (sort ? sortTableRows(filtered, columns, sort) : filtered), [filtered, columns, sort]);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(sorted.length / pageSize)));
  const pageRows = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const rowMenu = (p: PersonListRow): RowMenuItem[] => {
    if (p.archived_at) return [];
    const out: RowMenuItem[] = [];
    if (canEdit) out.push({ label: t('administration:people.edit', 'Edit'), onClick: () => setEditing(p) });
    if (canLeave) out.push({ label: t('administration:people.markLeft', 'Mark as left'), onClick: () => setLeaving(p) });
    return out;
  };

  const setStaffView = (next: PeopleListStatus) => setFilters({ staff: next === 'active' ? '' : next }, { replace: true });

  return (
    <ListPage
      title={t('shell.nav.people', 'People')}
      count={answered ? rows.length : undefined}
      headerSubtitle={leftOut ? <span data-testid="people-left-out">{t('dailyProfit:home.leftOutPeople', { count: leftOut.count, n: formatNumberWhole(leftOut.count), defaultValue_one: '{{n}} person not counted in daily profit this month', defaultValue_other: '{{n}} people not counted in daily profit this month' })} <Link className="font-medium text-primary-text underline-offset-2 hover:underline" to="/daily-profit?panel=leftOut">{t('dailyProfit:notice.leftOutLink', 'Show the list')}</Link></span> : undefined}
      primaryAction={(
        <CanWrite entity="person" action="create" ctx={ctx}>
          <Button variant="primary" onClick={() => setEditing('new')}><Icon name="plus" />{t('administration:people.add', 'Add person')}</Button>
        </CanWrite>
      )}
      headerSecondaryActions={(
        <Link to="/expiring-documents" className={buttonClasses('outline')} data-testid="people-expiring-link">{t('administration:people.expiring', 'Expiring documents')}</Link>
      )}
      exportImport={{
        label: t('administration:people.importPeople', 'Import people'),
        icon: 'upload',
        content: (
          <>
            <CanWrite entity="person" action="create" ctx={ctx}>
              <ImportButton entity="person" label={t('administration:people.importPeople', 'Import people')} descriptor={importDescriptor} onImported={() => void q.refetch()} />
            </CanWrite>
            <PersonDocumentImport onImported={() => void q.refetch()} />
          </>
        ),
      }}
      searchConfig={{
        value: search,
        onChange: setSearch,
        placeholder: t('administration:people.searchPlaceholder', 'Search people…'),
        ariaLabel: t('administration:people.searchLabel', 'Search people'),
        searchSurface: 'people-register',
        module: 'people',
        resultCount: answered ? filtered.length : undefined,
      }}
      viewsConfig={{
        options: [
          { value: 'active', label: t('administration:people.active', 'Active') },
          { value: 'former', label: t('administration:people.former', 'Former staff') },
          { value: 'all', label: t('administration:people.all', 'All') },
        ],
        value: staffView,
        onChange: (next) => setStaffView(next as PeopleListStatus),
        ariaLabel: t('administration:people.staffStatus', 'Staff status'),
        semantics: 'toggle',
      }}
      filterBuilder={(
        <ListFilterChips
          defs={filterDefs}
          values={{ job: filters.job ?? '', linked: filters.linked ?? '' }}
          onChange={(next) => setFilters({ job: next.job ?? '', linked: next.linked ?? '' }, { replace: true })}
          testId="people-filters"
        />
      )}
      groupConfig={{
        label: t('administration:people.groupBy', 'Group by'),
        value: groupMode,
        onChange: (next) => setFilters({ group: next === 'none' ? '' : next }, { replace: true }),
        options: [
          { value: 'none', label: t('administration:people.groupNone', 'Group: None') },
          { value: 'staff', label: t('administration:people.groupStaff', 'Group: Staff status') },
          { value: 'job', label: t('administration:people.groupJob', 'Group: Job title') },
        ],
      }}
      columnsConfig={columnVisibility.columnsConfig}
      showing={answered ? { shown: pageRows.length, total: sorted.length } : undefined}
    >
      {q.isPending && <ListState variant="loading" shape="table" rows={4} />}
      {!q.isPending && q.isError && <ListState variant="error" title={t('administration:people.error', 'People could not be loaded.')}
        sub={t('administration:people.errorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void q.refetch()} retryLabel={t('administration:people.retry', 'Retry')} />}
      {!q.isPending && !q.isError && (sorted.length === 0
        ? <ListState variant="empty"
            title={staffView === 'former'
              ? t('administration:people.formerEmpty', 'No former staff. People you mark as left appear here.')
              : (needle || jobNeedle || linked) ? t('administration:people.noMatch', 'No people match your search')
                : t('administration:people.empty', 'No people yet. Add the first person to record their documents.')}
            action={staffView === 'active' && !needle && !jobNeedle && !linked && canEdit ? { label: t('administration:people.add', 'Add person'), onClick: () => setEditing('new'), create: true } : undefined} />
        : <DataTable<PersonListRow>
            rows={pageRows}
            columns={columns}
            hiddenColumns={columnVisibility.hiddenColumns}
            sort={sort}
            onSort={(key) => setSort((current) => cycleSort(current, key))}
            rowKey={(p) => p.id}
            groupBy={groupByFn}
            rowMenu={canEdit || canLeave ? rowMenu : undefined}
            total={sorted.length}
            pagination={{ page: currentPage, pageSize, onPageChange: setPage, onPageSizeChange: (size: number) => { setPageSize(size); setPage(1); } }}
            tableId="people-list"
            cardBelow={760}
            // The phone card: the name with the code under it, then the other facts; no "Person code" row.
            mobileCardTitle={(p) => <span className="block min-w-0">
              <Link className="block font-semibold text-foreground underline-offset-2 hover:underline" to={`/people/${p.id}`}>{p.name}</Link>
              {p.code && <span className="record-id block text-label text-muted-foreground">{p.code}</span>}
            </span>}
            mobileCardDetails={(p) => <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-control">
              {columns.filter((column) => !['name', 'code'].includes(column.key) && !columnVisibility.hiddenColumns.has(column.key)).map((column) => {
                const value = column.cell(p);
                return value == null || value === false ? null : (
                  <div key={column.key} className="min-w-0"><dt className="text-label text-muted-foreground">{column.header}</dt><dd className="min-w-0">{value}</dd></div>
                );
              })}
            </dl>}
          />)}
      {editing && <PersonForm person={editing === 'new' ? undefined : editing} profileNames={profileNames} managerMode={managerMode} onClose={() => setEditing(null)} />}
      <MarkLeftDialog person={leaving} onClose={() => setLeaving(null)} />
    </ListPage>
  );
};

export default PeoplePage;
