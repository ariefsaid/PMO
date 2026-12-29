import { createJobAttempt } from '@/src/lib/analytics/jobs';
import { safeTrack } from '@/src/lib/analytics';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { DataTable, PaginationFooter, SearchMini, type Column } from '@/src/components/templates/table';
import { ImportWizard } from '@/src/components/import';
import { makeRateCatalogueImportDescriptor } from '@/src/lib/import';
import { formatCurrency, formatDayYear, formatNumberWhole } from '@/src/lib/format';
import { repositories } from '@/src/lib/repositories';
import { WithheldPrice } from '@/src/components/blocks/figures';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useLatestRead } from '@/src/hooks/useLatestRead';
import { useLocalSearch } from '@/src/hooks/useLocalSearch';
import { Marked } from '@/src/components/blocks/Marked';
import type { CatalogueItem, CatalogueRate, CatalogueVariant } from '@/src/lib/db/rateCatalogue';

const PAGE_SIZE = 20;
const NO_ITEMS: CatalogueItem[] = [];
const SEARCH_FIELDS = { code: (item: CatalogueItem) => item.item_code, text: (item: CatalogueItem) => item.description };

/**
 * A rate is old when a newer rate for the same location already applies today, the same "in force on a date" rule
 * as `rateAt`. A rate that starts later is neither current nor old. Only the loaded rows are compared: on the page of
 * older rates a location whose newer rates are not loaded gets no label, because it may still be the valid one.
 */
function oldRates(rates: CatalogueRate[], today: string): Set<CatalogueRate> {
  const current = new Map<string, string>();
  for (const r of rates) {
    if (r.effective_from <= today && r.effective_from > (current.get(r.variant_id) ?? '')) current.set(r.variant_id, r.effective_from);
  }
  return new Set(rates.filter((r) => r.effective_from <= today && r.effective_from < (current.get(r.variant_id) ?? '')));
}

interface Paging { projectId: string; epoch: number; items: number; rates: number }

export default function RateCatalogue({ projectId, currency, canWrite, onImportOpenChange }: { projectId: string; currency: string; canWrite: boolean; onImportOpenChange?: (open: boolean) => void }) {
  const { t } = useTranslation('project');
  const today = useOrgToday();
  const maySeePrices = useMaySeePrices();
  const [items, setItems] = useState<CatalogueItem[]>(NO_ITEMS);
  const [rates, setRates] = useState<CatalogueRate[]>([]);
  const [variants, setVariants] = useState<CatalogueVariant[]>([]);
  const [total, setTotal] = useState(0);
  // The count of all items is known only from an answer that had no search: no extra read for it.
  const [allItems, setAllItems] = useState<number | undefined>(undefined);
  const [moreRatesFor, setMoreRatesFor] = useState<string[]>([]);
  const search = useLocalSearch<CatalogueItem>(NO_ITEMS, SEARCH_FIELDS);
  const applied = search.applied;
  // Every change of the search text, clearing included, starts a new epoch that never repeats, so the page the person
  // was on before typing is not found again when the text returns to what it was.
  const [epoch, setEpoch] = useState({ applied, n: 0 });
  if (epoch.applied !== applied) setEpoch({ applied, n: epoch.n + 1 });
  const [paging, setPagingState] = useState<Paging>({ projectId, epoch: 0, items: 0, rates: 0 });
  const epochNow = useRef(epoch.n);
  epochNow.current = epoch.n;
  const setPaging = useCallback((next: { items: number; rates: number }) => setPagingState({ projectId, epoch: epochNow.current, ...next }), [projectId]);
  const fresh = paging.projectId === projectId && paging.epoch === epoch.n;
  const itemPage = fresh ? paging.items : 0;
  const ratePage = fresh ? paging.rates : 0;
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [name, setName] = useState('');
  const [importAttempt] = useState(() => createJobAttempt('CF-FIN-1'));
  useEffect(() => () => importAttempt.cancel(), [importAttempt, projectId]);
  const [importOpen, setImportOpen] = useState(false);
  const ratesByItem = useMemo(() => {
    const grouped = new Map<string, CatalogueRate[]>();
    for (const rate of rates) grouped.set(rate.item_id, [...(grouped.get(rate.item_id) ?? []), rate]);
    for (const list of grouped.values()) list.sort((a, b) => b.effective_from.localeCompare(a.effective_from) || a.variant_id.localeCompare(b.variant_id));
    return grouped;
  }, [rates]);
  const variantsById = useMemo(() => new Map(variants.map((variant) => [variant.id, variant.name])), [variants]);
  const read = useCallback(() => Promise.all([repositories.rateCatalogue.listPage(projectId, itemPage, ratePage, applied), repositories.rateCatalogue.listVariants(projectId)]), [projectId, itemPage, ratePage, applied]);
  const load = useLatestRead(read, (answer) => {
    setRefreshing(answer.status === 'loading');
    if (answer.status === 'loading') return;
    if (answer.status === 'error') { setState('error'); return; }
    const [nextPage, nextVariants] = answer.data;
    setItems(nextPage.items); setRates(nextPage.rates); setTotal(nextPage.total); setMoreRatesFor(nextPage.itemsWithMoreRates ?? []); setVariants(nextVariants);
    if (!applied) setAllItems(nextPage.total);
    // A page past the last one comes back empty over the real total: go to the last page that exists.
    if (nextPage.items.length === 0 && nextPage.total > 0 && itemPage > 0) setPaging({ items: Math.max(0, Math.ceil(nextPage.total / PAGE_SIZE) - 1), rates: 0 });
    setState('ready'); setLoaded(true);
  });
  const write = async (action: () => Promise<unknown>) => {
    setSaving(true); setError(false);
    try { await action(); await load(); } catch { setError(true); } finally { setSaving(false); }
  };
  if (!loaded && state === 'loading') return <p role="status">{t('rateCatalogue.loading', 'Loading rates…')}</p>;
  if (!loaded && state === 'error') return <div role="alert"><p>{t('rateCatalogue.loadError', 'Rates could not be loaded.')}</p><Button variant="outline" onClick={() => void load()}>{t('rateCatalogue.retry', 'Retry')}</Button></div>;
  const importDescriptor = makeRateCatalogueImportDescriptor(projectId, variants.map((v) => v.name), t);
  const title = t('rateCatalogue.title', 'Rate catalogue');
  const searchLabel = t('rateCatalogue.searchLabel', 'Search by item code or name');
  const olderPage = ratePage > 0;
  const showSearch = Boolean(search.query) || (allItems ?? 0) > 0;
  const searching = Boolean(applied);
  const shownItems = olderPage ? items.filter((item) => (ratesByItem.get(item.id) ?? []).length > 0) : items;
  const from = total === 0 ? 0 : itemPage * PAGE_SIZE + 1;
  const to = itemPage * PAGE_SIZE + items.length;
  const rateLines = (item: CatalogueItem) => {
    const own = ratesByItem.get(item.id) ?? [];
    if (own.length === 0 && !maySeePrices) return <WithheldPrice />;
    if (own.length === 0) return <span className="text-muted-foreground">{t('rateCatalogue.noRate', 'No rate yet')}</span>;
    const old = oldRates(own, today);
    return (
      <span className="block min-w-0 space-y-1.5 text-control">
        {own.map((rate) => (
          // The panel is narrow at every width, so the date sits under the location and the rate keeps the right edge.
          <span key={`${rate.variant_id}-${rate.effective_from}`} data-testid="rate-line" className={`grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 ${old.has(rate) ? 'text-muted-foreground' : ''}`}>
            <span className="min-w-0 break-words">{variantsById.get(rate.variant_id) ?? '—'}</span>
            <span className={`whitespace-nowrap text-right tabular-nums ${old.has(rate) ? '' : 'font-semibold'}`}>{formatCurrency(rate.rate, currency, { precision: 'minor' })}</span>
            <span className="col-span-2 flex flex-wrap items-baseline gap-1 text-xs text-muted-foreground">
              {t('rateCatalogue.since', 'since {{date}}', { date: formatDayYear(rate.effective_from) })}
              {old.has(rate) && <span className="rounded-sm bg-muted px-1">{t('rateCatalogue.old', 'Old')}</span>}
            </span>
          </span>
        ))}
        {moreRatesFor.includes(item.id) && !olderPage && (
          <Button variant="ghost" size="sm" className="px-0 underline" onClick={() => setPaging({ items: itemPage, rates: 1 })}>{t('rateCatalogue.olderRates', 'Older rates')}</Button>
        )}
      </span>
    );
  };
  const columns: Column<CatalogueItem>[] = [
    {
      key: 'item',
      header: t('rateCatalogue.item', 'Item'),
      cell: (item) => <span className="block min-w-0"><span className="block font-semibold"><Marked parts={search.highlightCode(item.item_code)} /></span><span className="block break-words font-normal"><Marked parts={search.highlightText(item.description)} /></span></span>,
      rowHeader: true,
      size: 220,
      maxSize: 280,
    },
    {
      key: 'rates',
      header: t('rateCatalogue.ratesPerLocation', 'Rate per location'),
      size: 420,
      minSize: 320,
      cell: rateLines,
    },
  ];
  const countText = () => (searching
    ? (allItems !== undefined && allItems >= total
      ? t('rateCatalogue.matchOf', { defaultValue_one: '{{n}} of {{total}} items match · showing {{from}}–{{to}}', defaultValue_other: '{{n}} of {{total}} items match · showing {{from}}–{{to}}', count: total, n: formatNumberWhole(total), total: formatNumberWhole(allItems), from: formatNumberWhole(from), to: formatNumberWhole(to) })
      : t('rateCatalogue.match', { defaultValue_one: '{{n}} item matches · showing {{from}}–{{to}}', defaultValue_other: '{{n}} items match · showing {{from}}–{{to}}', count: total, n: formatNumberWhole(total), from: formatNumberWhole(from), to: formatNumberWhole(to) }))
    : t('rateCatalogue.countAll', { defaultValue_one: '{{n}} item · showing {{from}}–{{to}}', defaultValue_other: '{{n}} items · showing {{from}}–{{to}}', count: total, n: formatNumberWhole(total), from: formatNumberWhole(from), to: formatNumberWhole(to) }));
  return <section className="min-w-0 space-y-4" aria-label={title}>
    {canWrite && <div className="flex justify-end"><Button variant="primary" onClick={() => { safeTrack(importAttempt.start); setImportOpen(true); onImportOpenChange?.(true); }} disabled={variants.length === 0}>{t('rateCatalogue.import', 'Import')}</Button></div>}
    {showSearch && (
      <SearchMini
        value={search.query}
        onChange={(e) => search.setQuery(e.target.value)}
        aria-label={searchLabel}
        placeholder={searchLabel}
        containerClassName="w-full"
        // Enter in the search field never submits anything.
        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
      />
    )}
    {showSearch && state !== 'error' && items.length > 0 && (
      <p role="status" className="text-control text-muted-foreground">
        {refreshing && (searching || Boolean(search.query)) ? t('rateCatalogue.searching', 'Searching…') : countText()}
      </p>
    )}
    {state === 'error' ? (
      <div role="alert"><p>{t('rateCatalogue.loadError', 'Rates could not be loaded.')}</p><Button variant="outline" onClick={() => void load()}>{t('rateCatalogue.retry', 'Retry')}</Button></div>
    ) : total === 0 && searching ? (
      <div role="status" className="flex flex-col items-start gap-1 py-2 text-sm">
        <p className="font-medium">{t('rateCatalogue.noMatch', 'No item for “{{q}}”', { q: applied })}</p>
        <p className="text-muted-foreground">{t('rateCatalogue.noMatchHint', 'Check the spelling, or search by part of the code, for example “A.2.1”.')}</p>
        <Button type="button" variant="outline" size="sm" onClick={search.clear}>{t('rateCatalogue.clearSearch', 'Clear search')}</Button>
      </div>
    ) : items.length === 0 ? (
      <p className="text-control text-muted-foreground">
        {variants.length === 0 && canWrite ? t('rateCatalogue.noLocations', 'No locations yet. Add a location.') : t('rateCatalogue.empty', 'No catalogue items')}
      </p>
    ) : (
      <div aria-busy={refreshing || undefined} className={`min-w-0 space-y-2 ${refreshing ? 'opacity-60' : ''}`}>
        <DataTable<CatalogueItem>
          sortable={false}
          rows={shownItems}
          columns={columns}
          rowKey={(item) => item.id}
          accessibleName={title}
          tableId="project-rate-catalogue"
          // On a phone the rates take the whole card, so each rate ends at its right edge.
          mobileCardDetails={rateLines}
        />
        {olderPage && <Button variant="outline" size="sm" onClick={() => setPaging({ items: itemPage, rates: 0 })}>{t('rateCatalogue.newestRates', 'Newest rates')}</Button>}
        <PaginationFooter
          total={total}
          shown={items.length}
          pagination={{ page: itemPage + 1, pageSize: PAGE_SIZE, fixedSize: true, disabled: refreshing, onPageChange: (next) => setPaging({ items: next - 1, rates: 0 }),
            rangeLabel: () => t('rateCatalogue.pageOf', 'Page {{page}} of {{pages}}', { page: formatNumberWhole(itemPage + 1), pages: formatNumberWhole(Math.max(1, Math.ceil(total / PAGE_SIZE))) }) }}
        />
      </div>
    )}
    {canWrite && <div className="space-y-4 border-t border-border pt-4">
      <div className="grid min-w-0 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <TextField id="catalogue-variant" label={t('rateCatalogue.newVariant', 'New location')} value={name} onChange={setName} />
        <Button variant="outline" disabled={saving || !name.trim()} onClick={() => void write(async () => { await repositories.rateCatalogue.addVariants(projectId, [name.trim()]); setName(''); })}>{t('rateCatalogue.addVariant', 'Add location')}</Button>
      </div>
      <div className="grid min-w-0 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <SelectField id="catalogue-default" label={t('rateCatalogue.defaultVariant', 'Default location')} value={variants.find((v) => v.is_default)?.id ?? ''} placeholder={t('rateCatalogue.none', 'None')} options={variants.map((v) => ({ value: v.id, label: v.name }))} onChange={(v) => void write(() => repositories.rateCatalogue.setDefaultVariant(projectId, v || null))} disabled={saving} />

      </div>
    </div>}
    {error && <p role="alert">{t('rateCatalogue.saveError', 'Could not save. Try again.')}</p>}
    {importOpen && <ImportWizard descriptor={importDescriptor} onImportComplete={() => safeTrack(importAttempt.done)} onClose={(didImport) => { importAttempt.cancel(); setImportOpen(false); onImportOpenChange?.(false); if (didImport) void load(); }} />}
  </section>;
}
