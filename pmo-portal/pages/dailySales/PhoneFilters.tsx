import React, { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { SelectField } from '@/src/components/blocks/fields/SelectField';
import { ProjectSearchField } from '@/src/components/projects/ProjectSearchField';
import { Drawer } from '@/src/components/templates/Drawer';
import { DAILY_SALES_STATUSES } from '@/src/lib/dailySales/contract';
import type { ListFilterDef } from '../lists/ListFilterChips';
import { STATUS_KEY } from './dailySalesWords';
import { dailySalesFilterDefs } from './dailySalesFilters';

export interface PhoneFilterValues { project: string; wo: string; foreman: string; crew: string; status: string; no_rate: string; money_only: string }

const DEBOUNCE_MS = 250;

/**
 * One picker of the sheet. What the person types goes to the loader (the server or the people list narrows it), and a list
 * that has more pages offers "Show more". The choices are read when the list opens, never with the page.
 */
const Pick: React.FC<{ t: TFunction; def: ListFilterDef; scope: string; value: string; onChange: (value: string) => void; none: string; disabled?: boolean }> = ({ t, def, scope, value, onChange, none, disabled }) => {
  const [selected, setSelected] = useState<ComboboxOption | null>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  useEffect(() => {
    let live = true;
    if (!value) { setSelected(null); return; }
    void Promise.resolve(def.resolveValues?.([value]) ?? []).then((found) => { if (live) setSelected(found[0] ? { value: found[0].value, label: found[0].label } : null); });
    return () => { live = false; };
  }, [def, value]);
  const q = useInfiniteQuery({
    queryKey: ['daily-sales-pick', def.key, scope, search],
    queryFn: async ({ pageParam, signal }) => {
      const read = await def.loadOptions?.(search, { signal, cursor: pageParam });
      const items = (Array.isArray(read) ? read : read?.items ?? []).map((item) => ({ value: item.value, label: item.label }));
      return { items, next: Array.isArray(read) ? undefined : read?.nextCursor };
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next,
    enabled: open && !disabled,
  });
  const options = useMemo(() => {
    const seen = new Set<string>();
    return (q.data?.pages.flatMap((page) => page.items) ?? []).filter((o) => !seen.has(o.value) && seen.add(o.value));
  }, [q.data]);
  const settled = typed.trim() === search;
  const status: 'loading' | 'ready' | 'error' = q.isError && !q.isFetching ? 'error' : q.isPending || !settled ? 'loading' : 'ready';
  return (
    <Combobox
      label={def.label}
      value={value || null}
      selectedOption={selected}
      placeholder={none}
      onChange={(next, option) => { setSelected(option); onChange(next); }}
      clearable
      onClear={() => onChange('')}
      disabled={disabled}
      noun={def.label.toLocaleLowerCase()}
      inlineOnPhone
      serverSearch={{
        options,
        status,
        onQueryChange: setTyped,
        onOpenChange: setOpen,
        onRetry: () => { if (!q.isFetching) void q.refetch({ cancelRefetch: false }); },
        hasMore: Boolean(q.hasNextPage),
        onLoadMore: () => { if (!q.isFetchingNextPage) void q.fetchNextPage(); },
        moreLabel: t('filters.more'),
        announcement: status === 'ready' ? t('filters.found', { count: options.length }) : undefined,
      }}
    />
  );
};

/**
 * The phone filter (picture ds-phone, right frame): one button with the number of filters on, and a sheet with Project,
 * Work order, Foreman, Crew and Status, then "Clear filters" and "Show n rows". Every choice goes to the address at once.
 */
export const PhoneFilters: React.FC<{
  t: ReturnType<typeof useTranslation>['t'];
  values: PhoneFilterValues;
  activeCount: number;
  shownCount: number | undefined;
  /** Lines without a rate in the period, for the words of that chip. */
  noRateCount: number;
  onChange: (updates: Partial<PhoneFilterValues>) => void;
  onClear: () => void;
}> = ({ t, values, activeCount, shownCount, noRateCount, onChange, onClear }) => {
  const [open, setOpen] = useState(false);
  const defs = useMemo(() => dailySalesFilterDefs(t, values.project, true, values.wo), [t, values.project, values.wo]);
  const def = (key: string) => defs.find((d) => d.key === key);
  const statusOptions = [
    { value: '', label: t('filters.all') },
    ...DAILY_SALES_STATUSES.map((s) => ({ value: s, label: t(STATUS_KEY[s]) })),
    { value: 'in_process', label: t('views.inProcess') },
  ];
  const workOrder = def('wo');
  const foreman = def('foreman');
  const crew = def('crew');
  return (
    <>
      <Button type="button" variant="outline" className="min-h-11 shrink-0" data-testid="daily-sales-phone-filter" onClick={() => setOpen(true)}>
        {activeCount > 0 ? t('filters.buttonCount', { count: activeCount }) : t('filters.button')}
      </Button>
      {open && (
        <Drawer
          open
          sheetOnPhone
          onClose={() => setOpen(false)}
          title={t('filters.sheetTitle')}
          footer={(
            <div className="grid w-full grid-cols-2 gap-2">
              <Button type="button" variant="outline" className="min-h-11" onClick={onClear} disabled={activeCount === 0}>{t('filters.clear')}</Button>
              <Button type="button" className="min-h-11" onClick={() => setOpen(false)}>{shownCount === undefined ? t('filters.sheetTitle') : t('filters.show', { count: shownCount })}</Button>
            </div>
          )}
        >
          <div className="flex flex-col gap-4" data-testid="daily-sales-filter-sheet">
            {(values.no_rate || values.money_only) && (
              <div className="flex flex-wrap items-center gap-2" data-testid="daily-sales-sheet-chips">
                {values.money_only && <Button type="button" variant="outline" size="sm" onClick={() => onChange({ money_only: '' })}>{t('filters.mineOnly')}<Icon name="x" className="size-3" /><span className="sr-only">{t('filters.remove')}</span></Button>}
                {values.no_rate && <Button type="button" variant="outline" size="sm" onClick={() => onChange({ no_rate: '' })}>{t('findings.noRate', { count: noRateCount })}<Icon name="x" className="size-3" /><span className="sr-only">{t('filters.remove')}</span></Button>}
              </div>
            )}
            <ProjectSearchField
              label={t('filters.project')}
              value={values.project}
              noneLabel={t('filters.all')}
              anyStage
              inlineOnPhone
              onChange={(id) => onChange({ project: id, wo: '' })}
            />
            {workOrder && <Pick t={t} scope={values.project} def={workOrder} value={values.wo} none={t('filters.all')} onChange={(wo) => onChange({ wo })} />}
            {!workOrder && <Pick t={t} scope="" def={{ key: 'wo', label: t('filters.workOrder'), kind: 'select' }} value="" none={t('filters.all')} onChange={() => {}} disabled />}
            {foreman && <Pick t={t} scope="" def={foreman} value={values.foreman} none={t('filters.all')} onChange={(next) => onChange({ foreman: next })} />}
            {crew && <Pick t={t} scope="" def={crew} value={values.crew} none={t('filters.all')} onChange={(next) => onChange({ crew: next })} />}
            <SelectField label={t('filters.status')} value={values.status} options={statusOptions} onChange={(status) => onChange({ status })} />
          </div>
        </Drawer>
      )}
    </>
  );
};
