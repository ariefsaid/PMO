import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SearchMini } from '@/src/components/ui';

/** #3191: search the project's contract lines (the rate list) by item code or description, over the lines already loaded. */
interface Row { item_code: string; description: string }

function filterBoqRows<T extends Row>(rows: readonly T[], query: string): readonly T[] {
  const q = query.trim().toLowerCase();
  return q === '' ? rows : rows.filter((r) => r.item_code.toLowerCase().includes(q) || r.description.toLowerCase().includes(q));
}

interface Props<T extends Row> {
  rows: readonly T[];
  children: (shown: readonly T[], filteredEmpty: { message: string; clearFiltersLabel: string; onClearFilters: () => void } | undefined) => React.ReactNode;
}

export function BoqSearch<T extends Row>({ rows, children }: Props<T>) {
  const { t } = useTranslation('project');
  const [query, setQuery] = useState('');
  const shown = useMemo(() => filterBoqRows(rows, query), [rows, query]);
  const clear = () => setQuery('');
  const none = query.trim() !== '' && shown.length === 0;
  return (
    <>
      {rows.length > 0 && (
        <div className="border-b border-border px-[var(--space-content-inset)] py-2">
          <SearchMini value={query} onChange={(e) => setQuery(e.target.value)} containerClassName="w-full sm:max-w-sm"
            aria-label={t('projectDetail.billing.boq.search.label', 'Search lines by code or description')}
            placeholder={t('projectDetail.billing.boq.search.placeholder', 'Search code or description')}
            searchSurface="project-boq" module="projects" resultCount={shown.length} />
        </div>
      )}
      {children(shown, none ? {
        message: t('projectDetail.billing.boq.search.none', 'No lines match this search'),
        clearFiltersLabel: t('projectDetail.billing.boq.search.clear', 'Clear search'),
        onClearFilters: clear,
      } : undefined)}
    </>
  );
}
