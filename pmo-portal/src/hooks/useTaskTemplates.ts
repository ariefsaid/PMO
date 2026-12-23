import { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import type { TaskTemplateDetail, TaskTemplateInput, TemplatePickerPage, TemplateRecordType } from '@/src/lib/db/taskTemplates';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';

/** #3194 the organisation's task templates; org-scoped keys. */
export function useTaskTemplates() {
  return useOrgQuery(['taskTemplates'], () => repositories.taskTemplate.list());
}

export function useTaskTemplate(id: string | null) {
  return useOrgQuery(['taskTemplate', id], () => repositories.taskTemplate.get(id!), { enabled: Boolean(id) });
}

export function useSaveTaskTemplate() {
  const orgId = useOrgId();
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['taskTemplates', orgId] });
    void qc.invalidateQueries({ queryKey: ['taskTemplate', orgId] });
  };
  const save = useMutation({ mutationFn: ({ id, input }: { id: string | null; input: TaskTemplateInput }) => repositories.taskTemplate.save(id, input), onSuccess: invalidate });
  const archive = useMutation({ mutationFn: (id: string) => repositories.taskTemplate.archive(id), onSuccess: invalidate });
  const saveIfUnchanged = useMutation({ mutationFn: ({ before, input }: { before: TaskTemplateDetail; input: TaskTemplateInput }) => repositories.taskTemplate.saveIfUnchanged(before, input), onSuccess: invalidate });
  const archiveIfUnchanged = useMutation({ mutationFn: (before: TaskTemplateDetail) => repositories.taskTemplate.archiveIfUnchanged(before), onSuccess: invalidate });
  return { save, archive, saveIfUnchanged, archiveIfUnchanged };
}

const DEBOUNCE_MS = 250;

function useTemplateSearch<T extends { id: string }>(
  key: readonly unknown[],
  enabled: boolean,
  read: (input: { query: string; offset: number }) => Promise<TemplatePickerPage<T>>,
) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const settled = typed.trim() === search;

  useEffect(() => {
    if (!open || settled) return;
    const timer = setTimeout(() => setSearch(typed.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [open, settled, typed]);

  const q = useInfiniteQuery({
    queryKey: [...key, search],
    queryFn: ({ pageParam }) => read({ query: search, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => last.hasMore ? pages.reduce((count, page) => count + page.rows.length, 0) : undefined,
    enabled: enabled && open && settled,
  });
  const rows = useMemo(() => {
    if (!open || !settled) return [];
    const seen = new Set<string>();
    return (q.data?.pages.flatMap((p) => p.rows) ?? []).filter((r) => !seen.has(r.id) && seen.add(r.id));
  }, [open, settled, q.data]);
  const status = !open || !settled || q.isPending || (q.isError && q.isFetching) ? 'loading' : q.isError ? 'error' : 'ready';
  return {
    rows,
    status,
    onQueryChange: setTyped,
    onOpenChange: (next: boolean) => {
      setOpen(next);
      if (!next) {
        setTyped('');
        setSearch('');
      }
    },
    onRetry: () => { if (open && settled && !q.isFetching) void q.refetch(); },
    hasMore: open && settled && Boolean(q.hasNextPage),
    onLoadMore: () => { if (open && settled && q.hasNextPage && !q.isFetching) void q.fetchNextPage(); },
  } as const;
}

/** Read active templates only while the picker is open. */
export function useTemplatePickerSearch() {
  const orgId = useOrgId();
  return useTemplateSearch(['taskTemplates', orgId, 'picker-search'], Boolean(orgId), (input) =>
    repositories.taskTemplate.searchOptions(input));
}

/** The picker mounts for one template, with a fresh search when the parent changes. */
export function useTemplateRecordSearch(projectId: string, recordType: Exclude<TemplateRecordType, 'project'>) {
  const orgId = useOrgId();
  return useTemplateSearch(['taskTemplateRecords', orgId, projectId, recordType, 'picker-search'], Boolean(orgId && projectId), (input) =>
    repositories.taskTemplate.searchRecords({ ...input, projectId, recordType }));
}

/** The project itself has no picker. Read just that record to preview its dates and owners. */
export function useTemplateProjectRecord(projectId: string, enabled: boolean) {
  return useOrgQuery(['taskTemplateRecords', projectId, 'project'], async () => {
    const page = await repositories.taskTemplate.searchRecords({ projectId, recordType: 'project', query: '', offset: 0 });
    return page.rows[0] ?? null;
  }, { enabled: Boolean(projectId && enabled) });
}

/** Apply a template on a record of this project; refreshes the project's tasks and task groups. */
export function useApplyTaskTemplate(projectId: string) {
  const orgId = useOrgId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ templateId, recordId }: { templateId: string; recordId: string }) => repositories.taskTemplate.apply(templateId, recordId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tasks', orgId, projectId] });
      void qc.invalidateQueries({ queryKey: ['task-groups', orgId, projectId] });
    },
  });
}
