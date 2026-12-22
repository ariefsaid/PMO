import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
/**
 * My Views list page — /views (I4, FR-VB-010..016).
 * Lists the current user's non-archived views; open / edit / archive affordances.
 * Follows Companies.tsx CRUD/RBAC pattern (ADR-0016/0017/0018).
 * I5: "Compose with AI" entry point (FR-AS-014, AC-AS-011/012).
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatRelativeTime } from '@/src/lib/relativeTime';
import { useNavigate, Link } from 'react-router';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { ListPage } from '@/src/components/templates/ListPage';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportButton } from '@/src/components/export';
import { useUserViews, useUserViewMutations } from '@/src/hooks/useUserViews';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { UserViewListRow } from '@/src/lib/db/userViews';
import { isFeatureEnabled } from '@/src/lib/features';
import AIComposerModal from '@/src/components/builder/AIComposerModal';
import type { CompositionSpec } from '@/src/lib/viewspec/types';
import { MY_VIEWS_LIST_ID, myViewOwnerLabel, myViewSearchMatches } from './my-work/myViewsList';
import { ListFilterChips } from './lists/ListFilterChips';

import { useColumnVisibility, type Column, type RowMenuItem } from '@/src/components/templates/table';
const MyViewsPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const may = usePermission();
  const { currentUser } = useAuth();
  const { toast } = useToast();
  const { data, isPending, isError, refetch } = useUserViews();
  const { archive } = useUserViewMutations();
  const rows = React.useMemo(() => data ?? [], [data]);
  // A count or total is a fact only after a successful answer; pending or failed reads withhold them.
  const answered = !isPending && !isError && data !== undefined;
  const { values, setFilters } = useUrlFilters(['q', 'view', 'scope']);
  const search = values.q ?? '';
  const view = values.view === 'mine' || values.view === 'shared' ? values.view : 'all';
  const scope = values.scope === 'private' || values.scope === 'shared_org' ? values.scope : '';
  const setSearch = (next: string) => setFilters({ q: next });
  const [groupBy, setGroupBy] = useState<'none' | 'owner' | 'scope'>('none');

  const [archiveTarget, setArchiveTarget] = useState<UserViewListRow | null>(null);
  const [aiComposerOpen, setAIComposerOpen] = useState(false);

  const showAIComposer =
    isFeatureEnabled('userViews') && isFeatureEnabled('aiComposer');

  const canChange = (row: UserViewListRow, action: 'edit' | 'archive') =>
    may(action, 'userView', { currentUserId: currentUser?.id, record: { user_id: row.user_id } });

  const columns = React.useMemo<Column<UserViewListRow>[]>(() => [
    {
      key: 'name',
      header: t('financeCopy.name', "Name"),
      kind: 'primary',
      cell: (row) => (
        <Link to={`/views/${row.id}`} className="font-medium text-foreground hover:underline">
          {row.name}
        </Link>
      ),
      sortValue: (row) => row.name,
      exportValue: (row) => row.name,
    },
    {
      key: 'description',
      header: t('financeCopy.description', "Description"),
      cell: (row) => (
        <span className="text-muted-foreground">{row.description ?? '—'}</span>
      ),
      sortValue: (row) => row.description,
      exportValue: (row) => row.description ?? '',
    },
    {
      key: 'updated_at',
      header: t('financeCopy.updated', "Updated"),
      cell: (row) => (
          <span className="text-muted-foreground">{formatRelativeTime(row.updated_at)}</span>
      ),
      sortValue: (row) => row.updated_at,
      exportValue: (row) => row.updated_at,
      exportType: 'date',
    },
    {
      // C13 (GLM my-views #3): a shared view must say whose it is, so a teammate knows whom to ask
      // for a change. Both facts come from the row the list already reads (user_id + scope).
      key: 'owner',
      header: t('financeCopy.owner', 'Owner'),
      cell: (row) => (
        <span className="text-muted-foreground">
          {myViewOwnerLabel(row, currentUser?.id, t)}
          {row.scope === 'shared_org' && (
            <span> · {t('financeCopy.sharedWithOrg', 'shared with the organisation')}</span>
          )}
        </span>
      ),
      sortValue: (row) => myViewOwnerLabel(row, currentUser?.id, t),
      exportValue: (row) => `${myViewOwnerLabel(row, currentUser?.id, t)}${row.scope === 'shared_org' ? ` · ${t('financeCopy.sharedWithOrg', 'shared with the organisation')}` : ''}`,
    },
  ], [t, currentUser?.id]);

  const filteredRows = React.useMemo(() => rows.filter((row) => {
    if (view === 'mine' && row.user_id !== currentUser?.id) return false;
    if (view === 'shared' && row.scope !== 'shared_org') return false;
    if (scope && row.scope !== scope) return false;
    return myViewSearchMatches(row, search, currentUser?.id, t);
  }), [rows, view, scope, search, currentUser?.id, t]);
  const columnVisibility = useColumnVisibility(MY_VIEWS_LIST_ID, columns);
  const groupOptions = [
    { value: 'none', label: t('ui:listPage.noGrouping', 'No grouping') },
    { value: 'owner', label: t('financeCopy.owner', 'Owner') },
    { value: 'scope', label: t('viewBuilder:list.filters.scope', 'Sharing') },
  ];

  const rowMenu = (row: UserViewListRow): RowMenuItem[] => [
    ...(canChange(row, 'edit') ? [{
      label: t('financeCopy.edit', "Edit"),
      onClick: () => navigate(`/views/${row.id}/edit`),
    }] : []),
    ...(canChange(row, 'archive')
      ? [{ label: t('financeCopy.archive', "Archive"), onClick: () => setArchiveTarget(row) }]
      : []),
  ];

  const handleArchiveConfirm = async () => {
    if (!archiveTarget || !canChange(archiveTarget, 'archive')) return;
    try {
      await archive.mutateAsync(archiveTarget.id);
      toast(t('financeCopy.viewArchived', 'View archived'), archiveTarget.name, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    } finally {
      setArchiveTarget(null);
    }
  };

  // AI Composer: navigate to /views/new with the composed spec in router state (FR-AS-014)
  const handleComposed = (spec: CompositionSpec) => {
    setAIComposerOpen(false);
    navigate('/views/new', { state: { composedSpec: spec } });
  };

  return (
    <ListPage
      title={t('financeCopy.myViews', "My Views")}
      count={answered ? filteredRows.length : undefined}
      primaryAction={<Button variant="primary" onClick={() => navigate('/views/new')}>
        <Icon name="plus" />{t('financeCopy.newView', "New View")}</Button>}
      headerSecondaryActions={showAIComposer && <Button variant="outline" onClick={() => setAIComposerOpen(true)} aria-label={t('financeCopy.composeViewWithAI', "Compose view with AI")}>
        <Icon name="views" />{t('financeCopy.composeWithAI', "Compose with AI")}</Button>}
      searchConfig={{ value: search, onChange: setSearch, placeholder: t('viewBuilder:list.search.placeholder', 'Search views…'),
        ariaLabel: t('viewBuilder:list.search.label', 'Search views'), searchSurface: 'my-views-list', module: 'views', resultCount: answered ? filteredRows.length : undefined }}
      viewsConfig={{
        options: [
          { value: 'all', label: t('viewBuilder:list.views.all', 'All views') },
          { value: 'mine', label: t('viewBuilder:list.views.mine', 'Mine') },
          { value: 'shared', label: t('viewBuilder:list.views.shared', 'Shared') },
        ], value: view, onChange: (next) => setFilters({ view: next === 'all' ? '' : next }),
        ariaLabel: t('viewBuilder:list.views.label', 'View scope'), semantics: 'tabs',
      }}
      filterBuilder={<ListFilterChips
        defs={[{ key: 'scope', label: t('viewBuilder:list.filters.scope', 'Sharing'), kind: 'select', options: [
          { value: 'private', label: t('viewBuilder:list.filters.private', 'Private') },
          { value: 'shared_org', label: t('financeCopy.sharedWithOrg', 'shared with the organisation') },
        ] }]}
        values={scope ? { scope } : {}}
        onChange={(next) => setFilters({ scope: next.scope ?? '' })}
      />}
      groupConfig={{ label: t('ui:listPage.groupBy', 'Group by'), value: groupBy,
        onChange: (next) => setGroupBy(next as typeof groupBy), options: groupOptions }}
      columnsConfig={columnVisibility.columnsConfig}
      showing={answered ? { shown: filteredRows.length, total: rows.length } : undefined}
      exportImport={{ label: t('ui:table.export', 'Export'), content: <ExportButton rows={filteredRows} columns={columns} entity={t('financeCopy.myViews', 'My Views')} /> }}
    >
      {isError ? (
        <ListState
          variant="error"
          title={t('financeCopy.couldNotLoadViews', 'Views could not be loaded.')}
          sub={t('financeCopy.aNetworkOrServerErrorOccurred', "A network or server error occurred.")}
          onRetry={refetch}
        />
      ) : isPending ? (
        <DataTable
          columns={columns}
          rows={[]}
          rowKey={(r) => r.id}
          state="loading"
          onRetry={refetch}
        tableId="myviewspage-1-table" />
      ) : rows.length === 0 ? (
        <ListState
          variant="empty"
          title={t('financeCopy.noViewsYet', "No views yet.")}
          sub={
            <Link to="/views/new" className="font-medium text-primary-text hover:underline">
              {t('financeCopy.createYourFirstView', "Create your first view")}</Link>
          }
        />
      ) : filteredRows.length === 0 ? (
        <ListState variant="empty" title={t('viewBuilder:list.noViewsMatch', 'No views match these filters.')}
          action={{ label: t('viewBuilder:list.clearFilters', 'Clear all filters'), onClick: () => setFilters({ q: '', view: '', scope: '' }) }} actionVariant="outline" />
      ) : (
        <DataTable
          columns={columns}
          rows={filteredRows}
          rowKey={(r) => r.id}
          rowMenu={rowMenu}
          hiddenColumns={columnVisibility.hiddenColumns}
          defaultSort={{ key: 'updated_at', dir: 'desc' }}
          groupBy={groupBy === 'none' ? undefined : (row) => groupBy === 'scope'
            ? row.scope === 'shared_org' ? t('financeCopy.sharedWithOrg', 'shared with the organisation') : t('viewBuilder:list.filters.private', 'Private')
            : myViewOwnerLabel(row, currentUser?.id, t)}
        tableId="myviewspage-2-table" />
      )}

      <ConfirmDialog
        open={archiveTarget !== null}
        tone="destructive"
        title={t('financeCopy.archiveThisView', "Archive this view?")}
        description={t('financeCopy.archiveViewDescription', '"{{name}}" will be archived and removed from your list.', { name: archiveTarget?.name ?? '' })}
        confirmLabel={t('financeCopy.archive', "Archive")}
        cancelLabel={t('financeCopy.keep', "Keep")}
        onConfirm={handleArchiveConfirm}
        onCancel={() => setArchiveTarget(null)}
        loading={archive.isPending}
      />

      {/* AI Composer modal — navigates to builder with composed spec on success (FR-AS-014) */}
      {showAIComposer && (
        <AIComposerModal
          open={aiComposerOpen}
          onClose={() => setAIComposerOpen(false)}
          onComposed={handleComposed}
        />
      )}
    </ListPage>
  );
};

export default MyViewsPage;
