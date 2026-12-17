import { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ComboboxOption } from '@/src/components/blocks/fields/Combobox';
import { useOrgId } from '@/src/hooks/useOrgId';
import { FLOAT_CHOICE_PAGE_SIZE, type BudgetCategory } from '@/src/lib/db/imprest';
import { floatChoiceOptions } from '@/src/lib/imprest/floatDisplay';
import { repositories } from '@/src/lib/repositories';

const ROOT = 'imprest-float-choices';

function useFloatPages(org: string | undefined, project: string, category: BudgetCategory | null, query: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: [ROOT, org, project, 'picker', category, query],
    queryFn: async ({ pageParam }) => {
      const result = await repositories.imprest.floatChoices(project, category, { query, offset: pageParam });
      return {
        rows: result.slice(0, FLOAT_CHOICE_PAGE_SIZE),
        nextOffset: result.length > FLOAT_CHOICE_PAGE_SIZE ? pageParam + FLOAT_CHOICE_PAGE_SIZE : undefined,
      };
    },
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset,
    enabled: Boolean(org && project) && enabled,
  });
}

export function useExpenseFloatSearch(project: string, category: BudgetCategory | null, value: string) {
  const org = useOrgId();
  const client = useQueryClient();
  const [input, setInput] = useState({ project, text: '' });
  const term = input.project === project ? input.text.trim() : '';
  const [debounced, setDebounced] = useState(term);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term), 250);
    return () => clearTimeout(timer);
  }, [term]);

  // Keep the browse read independent of typed text so an empty search does not hide the field.
  const browse = useFloatPages(org, project, category, '', true);
  const waiting = Boolean(term) && term !== debounced;
  const search = useFloatPages(org, project, category, term, Boolean(term) && !waiting);
  const page = term ? search : browse;
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return (page.data?.pages.flatMap((part) => part.rows) ?? [])
      .filter((row) => !seen.has(row.float_id) && seen.add(row.float_id));
  }, [page.data]);
  const options = useMemo(() => floatChoiceOptions(rows), [rows]);
  const loading = waiting || page.isPending || (page.isError && page.isFetching);

  const identityKey = [ROOT, org, project, 'selected', value, category] as const;
  const identity = useQuery({
    queryKey: identityKey,
    queryFn: async () => (await repositories.imprest.floatChoices(project, category, { floatId: value }))[0] ?? null,
    enabled: Boolean(org && project && value),
    // Category changes the remaining balance, but does not change which floats are eligible for a project.
    placeholderData: (previous, query) => query && query.queryKey[1] === org && query.queryKey[2] === project && query.queryKey[4] === value
      ? previous
      : undefined,
  });
  const [picked, setPicked] = useState<{ org: string | undefined; project: string; option: ComboboxOption }>();
  const row = identity.data;
  const selectedOption = value && picked?.org === org && picked?.project === project && picked.option.value === value
    ? picked.option
    : row ? floatChoiceOptions([row])[0] : null;
  // A retry without cached rows goes back to pending. Keep the open picker mounted during that read.
  const retryingBrowse = browse.isFetched && browse.isPending && browse.isFetching;

  return {
    show: Boolean(value || browse.data?.pages[0]?.rows.length || browse.isError || retryingBrowse),
    selectedOption,
    selectedFloat: identity.isPlaceholderData ? null : row ?? null,
    eligibleFloatId: row ? value : '',
    remember: (id: string, option: ComboboxOption) => {
      const choice = rows.find((item) => item.float_id === id);
      if (!choice) return;
      setPicked({ org, project, option });
      client.setQueryData([ROOT, org, project, 'selected', id, category], choice);
    },
    serverSearch: {
      options,
      status: loading ? 'loading' as const : page.isError ? 'error' as const : 'ready' as const,
      onQueryChange: (text: string) => setInput({ project, text }),
      onRetry: () => {
        if (!waiting && page.isError && !page.isFetching) void page.refetch({ cancelRefetch: false });
      },
      hasMore: page.hasNextPage,
      onLoadMore: () => { if (!page.isFetching) void page.fetchNextPage(); },
    },
  };
}
