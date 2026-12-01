import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  Button, DataTable, Icon, ListPage, ListState, StatusPill, buttonClasses, cycleSort, sortTableRows, useColumnVisibility,
  type Column, type RowMenuItem, type SortState,
} from '@/src/components/ui';
import { useUrlFilters } from '@/src/components/ui/useUrlFilters';
import { useUrlSearchInput } from '@/src/hooks/useListWorkingSet';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { AuthContext } from '@/src/auth/AuthContext';
import { useAuth } from '@/src/auth/useAuth';
import { usePeople } from '@/src/hooks/usePeople';
import { useOrgProfilesLoader } from '@/src/hooks/useOrgProfilesLoader';
import { ImportButton } from '@/src/components/import';
import { makePeopleImportDescriptor, type ManagerChoice } from '@/src/lib/import';
import { repositories } from '@/src/lib/repositories';
import { PersonForm, type ManagerMode } from '@/pages/admin/People';
import { PersonDocumentImport } from '@/pages/admin/PersonDocumentImport';
import { MarkLeftDialog } from '@/pages/admin/MarkLeftDialog';
import type { PersonListRow, PeopleListStatus } from '@/src/lib/db/people';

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
  const { t } = useTranslation();
  const { realRole, effectiveRole } = useEffectiveRole();
  const { currentUser } = useAuth();
  const may = usePermission();
  const ctx = useMemo(() => ({ record: { viewOnly: realRole !== effectiveRole } }), [realRole, effectiveRole]);
  const { values: filters, setFilters } = useUrlFilters(['staff', 'q']);
  const staffView: PeopleListStatus = filters.staff === 'former' ? 'former' : filters.staff === 'all' ? 'all' : 'active';
  const [search, setSearch] = useUrlSearchInput(filters.q, (q) => setFilters({ q }, { replace: true }));
  const q = usePeople(staffView);
  const [page, setPage] = useState(1);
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

  const importDescriptor = useMemo(
    () => makePeopleImportDescriptor({ people: () => repositories.people.list(), managers: managerChoices,
      managerRule: { may: mayManager, maySelf: mayNameSelf, self: me } }, t),
    [t, managerChoices, mayManager, mayNameSelf, me],
  );

  useEffect(() => {
    let live = true;
    void loadProfiles().then((ps) => { if (live) { setProfileNames(new Map(ps.map((p) => [p.id, p.full_name]))); setManagerChoices(ps.filter((p) => p.status === 'active' && p.email).map((p) => ({ id: p.id, email: p.email }))); } }).catch(() => undefined);
    return () => { live = false; };
  }, [loadProfiles]);

  const rows = q.data ?? [];
  const needle = search.trim().toLowerCase();
  const filtered = needle
    ? rows.filter((p) => [p.name, p.code, p.job_title].some((value) => (value ?? '').toLowerCase().includes(needle)))
    : rows;
  // A narrowed search makes the old page meaningless.
  useEffect(() => { setPage(1); }, [needle, staffView]);

  const columns: Column<PersonListRow>[] = useMemo(() => [
    { key: 'name', header: t('administration:people.name', 'Name'), label: t('administration:people.name', 'Name'), kind: 'primary', rowHeader: true, sortKey: 'name',
      cell: (p) => <Link className="font-semibold text-foreground underline-offset-2 hover:underline" to={`/equipment/people/${p.id}`}>{p.name}</Link> },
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
  const sorted = useMemo(() => (sort ? sortTableRows(filtered, columns, sort) : filtered), [filtered, columns, sort]);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(sorted.length / PAGE_SIZE)));
  const pageRows = sorted.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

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
      title={t('administration:people.navLabel', 'People')}
      count={q.data ? rows.length : undefined}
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
        resultCount: filtered.length,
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
      columnsConfig={columnVisibility.columnsConfig}
      showing={{ shown: pageRows.length, total: sorted.length }}
    >
      {q.isPending && <ListState variant="loading" shape="table" rows={4} />}
      {!q.isPending && q.isError && <ListState variant="error" title={t('administration:people.error', "Couldn't load people")}
        sub={t('administration:people.errorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void q.refetch()} retryLabel={t('administration:people.retry', 'Retry')} />}
      {!q.isPending && !q.isError && (sorted.length === 0
        ? <ListState variant="empty" quiet className="mt-3"
            title={staffView === 'former'
              ? t('administration:people.formerEmpty', 'No former staff. People you mark as left appear here.')
              : needle ? t('administration:people.noMatch', 'No people match your search')
                : t('administration:people.empty', 'No people yet. Add the first person to record their documents.')}
            action={staffView === 'active' && !needle && canEdit ? { label: t('administration:people.add', 'Add person'), onClick: () => setEditing('new') } : undefined} />
        : <DataTable<PersonListRow>
            rows={pageRows}
            columns={columns}
            hiddenColumns={columnVisibility.hiddenColumns}
            sort={sort}
            onSort={(key) => setSort((current) => cycleSort(current, key))}
            rowKey={(p) => p.id}
            rowMenu={canEdit || canLeave ? rowMenu : undefined}
            total={sorted.length}
            pagination={{ page: currentPage, pageSize: PAGE_SIZE, onPageChange: setPage }}
            tableId="people-register"
            cardBelow={760}
          />)}
      {editing && <PersonForm person={editing === 'new' ? undefined : editing} profileNames={profileNames} managerMode={managerMode} onClose={() => setEditing(null)} />}
      <MarkLeftDialog person={leaving} onClose={() => setLeaving(null)} />
    </ListPage>
  );
};

export default PeoplePage;
