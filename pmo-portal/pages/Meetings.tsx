import { useDebouncedUrlFilters } from '@/src/hooks/useDebouncedUrlFilters';
import React, { useMemo, useState } from 'react';
import { listCountText } from '@/src/lib/ui/listCount';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { PaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { useColumnVisibility } from '@/src/components/templates/table/useColumnVisibility';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useMeetingsPages, useMeetingMutations } from '@/src/hooks/useMeetings';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { trackFilterApplied } from '@/src/lib/analytics';
import { sortProjectOptions, projectDisplayName } from '@/src/lib/projectDisplayName';
import { ExportButton } from '@/src/components/export';
import { useListReturn } from '@/src/hooks/useListReturn';
import type { MeetingListItem } from '@/src/lib/db/meetings';
import { ListFilterChips } from './lists/ListFilterChips';
import { meetingColumns, meetingFilterDefs, meetingGroupOf, meetingGroupOptions, meetingViewOptions } from './meetings/list/meetingListConfig';

import { type RowMenuItem } from '@/src/components/templates/table';
import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
/**
 * Meetings — the reverse-chronological list (#526, FR-MTG-028..030) on the assembled list block
 * (#3278, #3284 phase B): the block draws the header, the search, the view pills, the chips, the Group
 * control, the Columns chooser and the Export & import menu; this module keeps the page's own reads, row
 * actions and states.
 *
 * Reads are RLS-scoped (attendance ∪ author ∪ grant ∪ Admin — FR-MTG-031): this list shows only
 * the meetings the caller may read, so an empty list is a normal state for a member who attends
 * few meetings, not an error. EVERY role may create a meeting (OD-MTG-1, Engineer included).
 * Search runs server-side over the `notes_search` projection (DD-MTG-5 — notes are the primary
 * find mechanism, so a client-side title filter would fail the ticket).
 */

const Meetings: React.FC = () => {
  const { t } = useTranslation();
  const { t: tMeetings } = useTranslation('meetings');
  const may = usePermission();
  const { realRole } = useEffectiveRole();
  const { currentUser } = useAuth();
  const currentUserId = currentUser?.id ?? null;
  const { toast } = useToast();

  const { values, setFilter, clear, search: searchInput, setSearch } = useDebouncedUrlFilters(['q', 'project', 'archived']);
  const projectFilter = values.project;
  const showArchived = values.archived === '1';
  const search = values.q;

  const { data, total: exactTotal, isPartial, isPending, isError, isPlaceholderData, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, refetch } = useMeetingsPages({
    projectId: !projectFilter || projectFilter === 'All' ? undefined : projectFilter,
    search: search.trim() || undefined,
    includeArchived: showArchived,
  });
  // While a filter narrows the list, the denominator stays the UNFILTERED total: the reader sees
  // "0 of 12", not "0 of …", so a zero-match narrow reads as narrowing, not as an empty world.
  const unfiltered = useMeetingsPages({ includeArchived: showArchived });
  const rows = useMemo(() => data?.pages.flatMap((page) => page.rows) ?? [], [data]);
  // A search whose full-text leg failed loaded only the substring matches: an exact count would
  // promise rows this list cannot reach, so the pager uses "x loaded, more available" instead.
  const total = !isPlaceholderData && !isPartial ? exactTotal : undefined;
  const count = data && !isPending && !isError && !isPlaceholderData && !isPartial
    ? total ?? (!hasNextPage ? rows.length : undefined)
    : undefined;
  const countLine = count === 1
    ? tMeetings('list.oneMeeting', '1 meeting')
    : data && !isPartial && !isPlaceholderData && total === undefined && hasNextPage
      ? tMeetings('list.loadedCount', { count: rows.length, defaultValue: '{{count}} meetings loaded, more available' })
      : undefined;
  // A filter/search change keeps the PREVIOUS query's rows on screen (placeholderData in the
  // hook). A kept-previous EMPTY result says nothing about the new query — e.g. right after Clear
  // filters it would read as "No meetings yet" — so the body shows loading until it lands.
  const awaitingRows = Boolean(isPlaceholderData) && rows.length === 0;
  // A Back return restores scroll only onto THIS query's settled rows — never onto a placeholder.
  const { openRecord } = useListReturn({
    list: 'meetings',
    contentReady: !isPending && !isError && !isPlaceholderData,
  });
  const projectQuery = useProjectPickerOptions();
  const projects = projectQuery.data;
  const retryingProjects = projectQuery.isFetching && (projectQuery.isError || (projectQuery.isPending && projectQuery.isFetched));
  const projectReadFailed = projectQuery.isError || retryingProjects;
  const { archive, restore, remove } = useMeetingMutations();
  const [archiveTarget, setArchiveTarget] = useState<MeetingListItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MeetingListItem | null>(null);
  const [groupMode, setGroupMode] = useState('none');

  const canCreate = may('create', 'meeting');

  const projectOptions = useMemo(
    () => sortProjectOptions(projects ?? []).map((p) => ({ value: p.id, label: projectDisplayName(p) })),
    [projects],
  );
  const filterDefs = useMemo(() => {
    // The meeting already carries its project. Keep that name while the choices are unresolved.
    const known = projectFilter && (!projects || projectReadFailed)
      ? rows.find((row) => row.project?.id === projectFilter)?.project
      : null;
    const unresolved = known ? projectDisplayName(known) : projectQuery.isError
      ? tMeetings('filters.nameUnavailable', 'Name unavailable')
      : tMeetings('filters.loadingName', 'Loading name…');
    return meetingFilterDefs(t, projectOptions, projectFilter, Boolean(projects) && !projectReadFailed, unresolved);
  }, [t, tMeetings, projectOptions, projectFilter, projects, projectReadFailed, projectQuery.isError, rows]);

  // Filter/search state changes keep the previous rows on screen (placeholderData in the hook),
  // so 'loading' (which also hides the toolbar) is only the true first load; a kept-previous empty
  // result is `awaitingRows` — a body-only skeleton with the toolbar left mounted.
  const state: 'loading' | 'empty' | 'error' | undefined = isPending
    ? 'loading'
    : (isError && !isFetchNextPageError) || !data
      ? 'error'
      : awaitingRows
        ? undefined
          : rows.length === 0 && !search.trim() && (!projectFilter || projectFilter === 'All')
          ? 'empty'
          : undefined;

  // AC-LRC-012: the DataTable's `empty` branch (with `clearFilters`) only renders when
  // `state === undefined` (the collection-empty case is the `state === 'empty'` branch below), so
  // a zero-match result there is always a filtered zero-match.

  const columns: ReturnType<typeof meetingColumns> = useMemo(() => meetingColumns(t, tMeetings), [t, tMeetings]);
  const columnVisibility = useColumnVisibility('meetings', columns, currentUserId ?? undefined);

  const rowMenu = (m: MeetingListItem): RowMenuItem[] => {
    const items: RowMenuItem[] = [];
    // M13: Open is NAVIGATION, not a write — every viewer who can see the row may open it
    // (RLS already scoped the row set to what they can read). Never gate it on edit rights.
    items.push({
      label: t('meetings.actions.open', 'Open'),
      onClick: () => openRecord(`/meetings/${m.id}`),
    });
    const mayArchive = may('archive', 'meeting', {
      currentUserId,
      record: { created_by_id: m.created_by_id },
    });
    if (mayArchive && m.archived_at) {
      items.push({
        label: restore.isPending
          ? tMeetings('actions.restoring', 'Restoring…')
          : tMeetings('actions.restore', 'Restore'),
        disabled: restore.isPending,
        onClick: () => void onRestore(m),
      });
    } else if (mayArchive) {
      items.push({
        label: t('meetings.actions.archive', 'Archive'),
        onClick: () => setArchiveTarget(m),
      });
    } else {
      // C13 (DS meetings #6): the rule is known, so state it. A silently absent Archive leaves the
      // reader unable to tell "not allowed" from "not built" — the item explains itself instead.
      items.push({
        label: tMeetings('actions.archiveRestricted', 'Archive — author or Admin only'),
        disabled: true,
        onClick: () => undefined,
      });
    }
    if (may('delete', 'meeting'))
      items.push({
        label: t('meetings.actions.delete', 'Delete'),
        onClick: () => setDeleteTarget(m),
        danger: true,
      });
    return items;
  };

  const onRestore = async (meeting: MeetingListItem) => {
    try {
      await restore.mutateAsync(meeting.id);
      toast(tMeetings('toast.restored', 'Meeting restored'), meeting.title, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };

  const onArchiveConfirm = async () => {
    if (!archiveTarget) return;
    const target = archiveTarget;
    try {
      await archive.mutateAsync(target.id);
      toast(t('meetings.toast.archived', 'Meeting archived'), target.title, 'success');
      setArchiveTarget(null);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };

  const onDeleteConfirm = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    try {
      await remove.mutateAsync(target.id);
      toast(t('meetings.toast.deleted', 'Meeting deleted'), target.title, 'success');
      setDeleteTarget(null);
    } catch (err) {
      // 23503 (FR-MTG-016): tasks minuted out of this meeting FK-block the hard delete —
      // classifyMutationError surfaces it as "in use"; archiving is the recovery path.
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
      setDeleteTarget(null);
    }
  };

  return (
    <ListPage
      resultsPending={isPlaceholderData}
      title={t('meetings.title', 'Meetings')}
      count={count}
      countLine={countLine}
      total={(search || (projectFilter && projectFilter !== 'All')) ? unfiltered.total : total}
      toolbarCount={count !== undefined && !unfiltered.isPlaceholderData && !unfiltered.isPartial && !unfiltered.isError && unfiltered.total !== undefined
        ? listCountText(t, { shown: count, total: unfiltered.total, noun: tMeetings('countNoun', { count: unfiltered.total, defaultValue_one: 'meeting', defaultValue_other: 'meetings' }) })
        : undefined}
      primaryAction={
        state !== 'loading' && state !== 'empty' && canCreate && (
          <Button variant="primary" onClick={() => openRecord('/meetings/new')} data-list-return-focus="meetings:new">
            <Icon name="plus" />
            {t('meetings.actions.new', 'New meeting')}
          </Button>
        )
      }
      exportImport={
        state !== 'loading' && state !== 'empty'
          // The read is cursor-paged with an optional exact total, so Export covers the rows loaded.
          ? { content: <ExportButton rows={rows} columns={columns} entity={t('meetings.title', 'Meetings')} /> }
          : undefined
      }
      searchConfig={{
        value: searchInput,
        onChange: setSearch,
        placeholder: t('meetings.search.placeholder', 'Search notes and titles…'),
        ariaLabel: t('meetings.search.ariaLabel', 'Search meetings'),
        searchSurface: 'meetings-list',
        module: 'meetings',
        resultCount: rows.length,
      }}
      viewsConfig={{
        options: meetingViewOptions(t, tMeetings),
        value: showArchived ? 'archived' : '',
        onChange: (view) => setFilter('archived', view === 'archived' ? '1' : ''),
        ariaLabel: tMeetings('filters.showArchived', 'Show archived'),
        semantics: 'toggle',
      }}
      filterBuilderPending={!projectFilter && !projects && projectQuery.isPending && !retryingProjects}
      filterBuilder={(projectFilter || projects) && (
        <ListFilterChips
          defs={filterDefs}
          values={{ project: projectFilter }}
          onChange={(next) => {
            setFilter('project', next.project ?? '');
            if (next.project) trackFilterApplied('project', (projects ?? []).length + 1, 'meetings');
          }}
          testId="meetings-filter-chips"
        />
      )}
      groupConfig={{
        label: tMeetings('group.label', 'Group by'),
        value: groupMode,
        onChange: (next) => setGroupMode(next),
        options: meetingGroupOptions(tMeetings),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      mobileToolbarTestId="meetings-mobile-toolbar"
      desktopToolbarTestId="meetings-toolbar-row"
      mobileCountTestId="meetings-mobile-count"
    >
      {projectReadFailed && (
        <ListState quiet variant="error" title={tMeetings('filters.loadError', "Couldn't load the project filter")}
          retrying={retryingProjects} onRetry={() => void projectQuery.refetch()} />
      )}
      {(state === 'loading' || (state === undefined && awaitingRows)) && (
        <ListState variant="loading" shape="table" columns={6} rows={6} framed />
      )}

      {state === 'error' && (
        <ListState
          variant="error"
          title={t('meetings.states.errorTitle', "Couldn't load meetings")}
          sub={t('meetings.states.errorSub', 'The request failed. Check your connection and try again.')}
          onRetry={() => refetch()}
        />
      )}

      {state === 'empty' && (
        <>
        <ListState
          variant="empty"
          icon="cal"
          title={showArchived
            ? tMeetings('states.archivedEmptyTitle', 'No meetings to show')
            : t('meetings.states.emptyTitle', 'No meetings yet')}
          sub={tMeetings('states.emptySub', 'Meetings appear here when scheduled.')}
          stateId="meetings-empty"
          role={realRole ?? undefined}
          action={canCreate ? { label: t('meetings.actions.new', 'New meeting'), onClick: () => openRecord('/meetings/new') } : undefined}
          module="meetings"
        />
        <PaginationFooter total={total ?? 0} shown={0} pagination={{ page: 1, pageSize: 50, onPageChange: (next) => { if (next > 1 && hasNextPage) void fetchNextPage(); } }} />
        </>
      )}

      {state === undefined && !awaitingRows && (
        <DataTable<MeetingListItem>
          rows={rows}
          columns={columns}
          hiddenColumns={columnVisibility.hiddenColumns}
          groupBy={groupMode === 'none' ? undefined : (m) => meetingGroupOf(groupMode, m) ?? ''}
          rowKey={(m) => m.id}
          // list-working-set-return (#683, AC-LRC-008): capture the current filtered/searched
          // Meetings URL + scroll position as return context instead of a bare navigate.
          onActivate={(m) => openRecord(`/meetings/${m.id}`)}
          // M12: interpolated key — safe now that test/setup.ts initialises i18next, so the
          // options bag interpolates in unit tests exactly as it does at runtime.
          rowHref={(m) => `/meetings/${m.id}`}
          rowLabel={(m) => t('meetings.table.rowLabel', 'Open {{title}}', { title: m.title })}
          rowMenu={rowMenu}
          total={total}
          hasMore={Boolean(hasNextPage) && !isPlaceholderData}
          isLoadingMore={isFetchingNextPage}
          loadMoreError={isFetchNextPageError ? { title: tMeetings('list.loadMoreFailed', "Couldn't load more meetings") } : undefined}
          onLoadMore={() => void fetchNextPage()}
          state={rows.length === 0 ? 'empty' : undefined}
          emptyTitle={t('meetings.table.emptyTitle', 'No meetings match')}
          emptyActionVariant="outline"
            emptyAction={{ label: t('meetings.table.clearFilters', 'Clear filters'), onClick: clear }}
          tableId="meetings"
        />
      )}

      {/* C8 residual: the search's full-text leg failed, so the rows are a subset of the matches.
          On the last page there is no continuation footer to carry that caveat, so the list states
          it itself — the same ListState line the footer uses, with the retry named instead of an
          action (re-running the search IS the retry). */}
      {state === undefined && !awaitingRows && isPartial && !isPlaceholderData && (
        <ListState
          variant="partial"
          className="mt-2 px-1"
          title={tMeetings(
            'list.mayBeMissing',
            'Some matches may be missing. Search again to retry.',
          )}
        />
      )}

      <ConfirmDialog
        open={!!archiveTarget}
        tone="default"
        title={
          archiveTarget
            ? t('meetings.confirm.archiveTitleNamed', 'Archive {{title}}?', {
                title: archiveTarget.title,
              })
            : t('meetings.confirm.archiveTitle', 'Archive meeting?')
        }
        description={t(
          'meetings.confirm.archiveDescription',
          "It will be hidden from the default list. Its minutes, attendees and action items stay intact. You can restore it any time.",
        )}
        confirmLabel={t('meetings.confirm.archiveConfirm', 'Archive meeting')}
        loading={archive.isPending}
        onConfirm={onArchiveConfirm}
        onCancel={() => setArchiveTarget(null)}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        tone="destructive"
        title={
          deleteTarget
            ? t('meetings.confirm.deleteTitleNamed', 'Delete {{title}}?', {
                title: deleteTarget.title,
              })
            : t('meetings.confirm.deleteTitle', 'Delete meeting?')
        }
        description={t(
          'meetings.confirm.deleteDescription',
          'This permanently removes the meeting and its minutes. A meeting whose action items still exist as tasks cannot be deleted; archive it instead.',
        )}
        confirmLabel={t('meetings.confirm.deleteConfirm', 'Delete meeting')}
        loading={remove.isPending}
        onConfirm={onDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />
    </ListPage>
  );
};

export default Meetings;
