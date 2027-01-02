import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ListFilterChips } from '../../lists/ListFilterChips';
import { Button } from '@/src/components/blocks/ActionButton';
import type { ActionSpec } from '@/src/components/blocks/ListState';
import type { ListPageProps } from '@/src/components/templates/ListPage';
import { useColumnVisibility, type Column } from '@/src/components/templates/table';
import { AutoPagedDataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import type { LabourClass, LabourRatePeople, LabourRatePerson } from '@/src/lib/db/labourCost';
import { formatDay } from '@/src/lib/format';
import { hasUnpriced, personKey, type RateText } from './rateText';

export type PeopleView = 'all' | 'unpriced' | 'own' | 'shared';
const inView: Record<PeopleView, (p: LabourRatePerson) => boolean> = {
  all: () => true, unpriced: hasUnpriced, own: (p) => p.rate?.source === 'own', shared: (p) => p.rate !== null && p.rate.source !== 'own',
};
export const isPeopleView = (v: string): v is PeopleView => v in inView;

/** Longest wait first, then everybody else by name. */
export const inOrder = (people: LabourRatePerson[]) => [...people].sort((a, b) => Number(b.unpricedHours) - Number(a.unpricedHours) || a.name.localeCompare(b.name));

/** The list of people with the rate of today: the list block's settings and its table. */
export function usePeopleRates({ query, classes, text, canManage, view, search, classId, onFilter, onOpen, onSetRate, emptyAction }: {
  query: { data?: LabourRatePeople; isError: boolean; refetch: () => unknown };
  classes: LabourClass[]; text: RateText; canManage: boolean; view: PeopleView; search: string; classId: string;
  onFilter: (next: { view?: string; q?: string; class?: string }) => void;
  onOpen: (p: LabourRatePerson) => void; onSetRate: (p: LabourRatePerson) => void; emptyAction?: ActionSpec;
}): { list: Partial<ListPageProps>; table: React.ReactNode } {
  const { t } = useTranslation('labourCost');
  const people = useMemo(() => inOrder(query.data?.people ?? []), [query.data]);
  const words = search.trim().toLowerCase();
  const found = people.filter((p) => (!words || `${p.name} ${p.code ?? ''}`.toLowerCase().includes(words)) && (!classId || p.classId === classId));
  const rows = found.filter(inView[view]);

  const columns = useMemo<Column<LabourRatePerson>[]>(() => [
    { key: 'person', header: t('administration:labourCost.person', 'Person'), kind: 'primary', rowHeader: true, size: 280, primaryTitle: (p) => p.name, cell: (p) => p.name, secondaryCell: (p) => text.code(p) },
    // A reader sees the rate first; the class is one press away in the column menu.
    { key: 'class', header: t('administration:labourCost.class', 'Class'), defaultHidden: !canManage, keepWhenBlank: true,
      cell: (p) => text.className(p.classId) || <span className="text-muted-foreground">{t('noClass', 'None yet')}</span> },
    { key: 'rate', header: t('administration:labourCost.rate', 'Rate'), size: 300, hideable: false, cell: (p) => <div className="flex flex-col items-start gap-1">
      {p.rate && <span>{text.money(p.rate.amount)} {text.basis(p.rate.basis)}</span>}
      {p.rate && p.rate.source !== 'own' && <span className="text-muted-foreground">{text.source(p.rate)}</span>}
      {(hasUnpriced(p) || !p.rate) && <span className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className={hasUnpriced(p) ? 'text-warning-foreground' : 'text-muted-foreground'}>{hasUnpriced(p)
          ? t('hoursWaiting', '{{hours}} hours not priced yet', { count: Number(p.unpricedHours), hours: text.number(p.unpricedHours) }) : t('noRate', 'No rate')}</span>
        {canManage && <Button variant="outline" size="sm" className="max-sm:min-h-11" data-set-rate={personKey(p)} aria-label={t('setRateFor', 'Set rate for {{name}}', { name: p.name })}
          onClick={(e) => { e.stopPropagation(); onSetRate(p); }}>{t('setRate', 'Set rate')}</Button>}
      </span>}
    </div> },
    { key: 'since', header: t('since', 'Applies since'), kind: 'date', cell: (p) => (p.rate ? formatDay(p.rate.effectiveFrom) : '—') },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the press handlers read the newest state through the page
  ], [t, text, canManage]);
  const visibility = useColumnVisibility('labour-people-rates', columns);

  const filtered = view !== 'all' || Boolean(words) || Boolean(classId);
  const count = (v: PeopleView) => found.filter(inView[v]).length;
  const option = (value: PeopleView, label: string) => ({ value, label, count: query.data ? count(value) : undefined });
  const everyRated = people.every((p) => p.rate || hasUnpriced(p));
  const groupName = (key: string) => (key === 'unpriced' ? t('group.unpriced', 'Hours without a rate') : everyRated ? t('group.rated', 'Has a rate') : t('group.others', 'Everybody else'));
  return {
    list: {
      searchConfig: { value: search, onChange: (q) => onFilter({ q }), settled: true, pending: !query.data, placeholder: t('search', 'Search name or code'), ariaLabel: t('search', 'Search name or code'), searchSurface: 'labour-rate-people', module: 'administration', resultCount: rows.length },
      viewsConfig: { value: view, onChange: (v) => onFilter({ view: v === 'all' ? '' : v }), ariaLabel: t('view.label', 'View'), semantics: 'menu', pending: !query.data, options: [
        option('all', t('view.all', 'All')), option('unpriced', t('view.unpriced', 'Hours without a rate')), option('own', t('view.own', 'Own rate')), option('shared', t('view.shared', 'Class or role rate')),
      ] },
      filterBuilder: <ListFilterChips defs={[{ key: 'class', label: t('administration:labourCost.class', 'Class'), kind: 'select', options: classes.map((c) => ({ value: c.id, label: c.name })) }]}
        values={classId ? { class: classId } : {}} onChange={(next) => onFilter({ class: next.class ?? '' })} />,
      columnsConfig: visibility.columnsConfig,
    },
    table: <AutoPagedDataTable tableId="labour-people-rates" rows={rows} columns={columns} hiddenColumns={visibility.hiddenColumns} rowKey={personKey} accessibleName={t('tabs.people', "People's rates")} sortable={false}
      state={query.isError ? 'error' : !query.data ? 'loading' : rows.length === 0 ? 'empty' : undefined} onRetry={() => void query.refetch()}
      errorTitle={t('ratesError', 'Rates could not be loaded')} errorSub={t('ratesErrorSub', 'The connection or the server has a problem.')}
      emptyTitle={t('noRates', 'No rates yet')} emptyAction={emptyAction}
      filteredEmpty={filtered && people.length > 0 ? { message: t('noMatch', 'No person matches these filters'), clearFiltersLabel: t('clearFilters', 'Clear filters'), onClearFilters: () => onFilter({ view: '', q: '', class: '' }) } : undefined}
      groupBy={(p) => (hasUnpriced(p) ? 'unpriced' : 'rest')}
      groupLabel={(key) => <>{groupName(key)}<span className="ml-2 font-normal text-muted-foreground">{rows.filter((p) => hasUnpriced(p) === (key === 'unpriced')).length}</span></>}
      onActivate={onOpen} rowLabel={(p) => t('openPerson', 'Open the rates of {{name}}', { name: p.name })}
      rowMenu={(p) => [{ label: t('seeRates', 'See rates'), onClick: () => onOpen(p) }, ...(canManage ? [{ label: t('newRate', 'New rate'), onClick: () => onSetRate(p) }] : [])]} />,
  };
}
