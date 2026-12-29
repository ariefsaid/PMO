import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { useProjectIssueLineSearch, useProjectIssueLinesByIds } from '@/src/hooks/useStock';
import type { IssueLineRow } from '@/src/lib/db/stockDocuments';

/** The material leads, the issue number and the remaining context tell two similar lines apart. The stored value is the issue LINE id, never the item id. */
// eslint-disable-next-line react-refresh/only-export-components -- the option shape is shared with its test
export const issueLineOption = (l: IssueLineRow, t: Parameters<typeof stockUnitCode>[1]): ComboboxOption => ({
  value: l.id,
  label: l.item?.name ?? l.item?.code ?? '',
  sub: [l.document.number, l.item?.code, `${l.quantity}${l.item?.unit?.code ? ` ${stockUnitCode(l.item.unit.code, t)}` : ''}`, l.document.occurred_on, l.boq ? `${l.boq.item_code} ${l.boq.description}` : null].filter(Boolean).join(' · '),
  wrapLabel: true,
});

interface Props {
  label: React.ReactNode;
  projectId: string;
  value: string;
  /** The chosen source line, whole, so the form can take its item, warehouse and work order from it. */
  onChange: (lineId: string, line: IssueLineRow) => void;
  error?: React.ReactNode;
  disabled?: boolean;
  /** The server no longer lists the saved line as eligible (read by the form from the id lookup). */
  stale?: boolean;
}

const DEBOUNCE_MS = 250;

/**
 * Find the issue line to return by material, issue number or code. The server searches and pages (20 a time, more on demand), only
 * while the list is open, and only ever lists the posted issue lines of this project. A late answer to an earlier search lands under
 * its own query key. The chosen line keeps its label while the search text changes.
 */
export const StockReturnSourcePicker: React.FC<Props> = ({ label, projectId, value, onChange, error, disabled, stale }) => {
  const { t } = useTranslation('stock');
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const found = useProjectIssueLineSearch({ projectId, search }, open);
  const rows = useMemo(() => found.data?.pages.flatMap((p) => p.rows) ?? [], [found.data]);
  const options = useMemo(() => rows.map((r) => issueLineOption(r, t)), [rows, t]);
  const [picked, setPicked] = useState<IssueLineRow | null>(null);
  const chosen = useProjectIssueLinesByIds(projectId, value && picked?.id !== value ? [value] : []);
  const row = picked?.id === value ? picked : chosen.data?.find((r) => r.id === value) ?? null;
  const missing = Boolean(value) && !row && !chosen.isError && !chosen.isPending && !chosen.isFetching;
  const selectedOption = !value ? null : row ? issueLineOption(row, t)
    : { value, label: chosen.isError ? t('form.sourceLoadFailed', 'This issue line could not be loaded.')
      : missing ? t('form.sourceMissing', 'This issue line is no longer available') : t('form.sourceLoading', 'Loading issue line…') };
  const noneAtAll = !search && found.isSuccess && rows.length === 0 && !found.hasNextPage;

  return (
    <div>
      <Combobox searchSurface="issue-line-picker" module="stock" label={label} required value={value || null} disabled={disabled} selectedOption={selectedOption}
        error={error ?? (stale || missing ? t('form.sourceStale', 'This issue line is no longer available to return. Choose another.') : undefined)}
        placeholder={!projectId ? t('form.pickProjectFirst') : t('form.citePlaceholder')} searchPlaceholder={t('form.citeSearch', 'Search by material, issue number or code')} noun={t('form.citeNoun', 'issue line')}
        onChange={(v) => { const r = rows.find((x) => x.id === v); if (r) { setPicked(r); onChange(v, r); } }}
        serverSearch={{
          options,
          status: found.isError ? 'error' : found.isPending || search !== typed.trim() ? 'loading' : 'ready',
          onQueryChange: setTyped,
          onOpenChange: setOpen,
          onRetry: () => void found.refetch(),
          hasMore: found.hasNextPage,
          onLoadMore: () => { if (!found.isFetchingNextPage) void found.fetchNextPage(); },
          moreLabel: t('form.sourceMore', 'Show more'),
        }}
        emptyMessage={(query) => (noneAtAll && !query ? t('form.sourceNone', 'This project has no posted issue to return from.') : undefined)} />
      {value && picked?.id !== value && chosen.isError && (
        <p role="alert" className="mt-1 text-control text-muted-foreground" data-testid="return-source-retry">
          {t('form.sourceKept', 'The chosen line is kept. ')}
          <button type="button" className="font-semibold text-primary-text underline" disabled={chosen.isFetching} onClick={() => { if (!chosen.isFetching) void chosen.refetch(); }}>
            {t('form.sourceRetry', 'Try again')}
          </button>
        </p>
      )}
    </div>
  );
};
