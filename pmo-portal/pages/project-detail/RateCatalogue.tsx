import { createJobAttempt } from '@/src/lib/analytics/jobs';
import { safeTrack } from '@/src/lib/analytics';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { DataTable, type Column } from '@/src/components/templates/table';
import { ImportWizard } from '@/src/components/import';
import { makeRateCatalogueImportDescriptor } from '@/src/lib/import';
import { formatCurrency, formatDayYear } from '@/src/lib/format';
import { repositories } from '@/src/lib/repositories';
import type { CatalogueItem, CatalogueRate, CatalogueVariant } from '@/src/lib/db/rateCatalogue';

interface RateRow { key: string; item: CatalogueItem; rate: CatalogueRate | null }

export default function RateCatalogue({ projectId, currency, canWrite, onImportOpenChange }: { projectId: string; currency: string; canWrite: boolean; onImportOpenChange?: (open: boolean) => void }) {
  const { t } = useTranslation('project');
  const [items, setItems] = useState<CatalogueItem[]>([]);
  const [rates, setRates] = useState<CatalogueRate[]>([]);
  const [variants, setVariants] = useState<CatalogueVariant[]>([]);
  const [paging, setPaging] = useState({ projectId, items: 0, rates: 0 });
  const itemPage = paging.projectId === projectId ? paging.items : 0;
  const ratePage = paging.projectId === projectId ? paging.rates : 0;
  const [hasMoreItems, setHasMoreItems] = useState(false);
  const [hasMoreRates, setHasMoreRates] = useState(false);
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [name, setName] = useState('');
  const [importAttempt] = useState(() => createJobAttempt('CF-FIN-1'));
  useEffect(() => () => importAttempt.cancel(), [importAttempt, projectId]);
  const [importOpen, setImportOpen] = useState(false);
  const ratesByItem = useMemo(() => {
    const grouped = new Map<string, CatalogueRate[]>();
    for (const rate of rates) grouped.set(rate.item_id, [...(grouped.get(rate.item_id) ?? []), rate]);
    return grouped;
  }, [rates]);
  const variantsById = useMemo(() => new Map(variants.map((variant) => [variant.id, variant.name])), [variants]);
  const load = useCallback(async () => {
    setState('loading');
    try {
      const [nextPage, nextVariants] = await Promise.all([repositories.rateCatalogue.listPage(projectId, itemPage, ratePage), repositories.rateCatalogue.listVariants(projectId)]);
      setItems(nextPage.items); setRates(nextPage.rates); setHasMoreItems(nextPage.hasMoreItems); setHasMoreRates(nextPage.hasMoreRates); setVariants(nextVariants); setState('ready');
    } catch { setState('error'); }
  }, [projectId, itemPage, ratePage]);
  useEffect(() => { void load(); }, [load]);
  const write = async (action: () => Promise<unknown>) => {
    setSaving(true); setError(false);
    try { await action(); await load(); } catch { setError(true); } finally { setSaving(false); }
  };
  if (state === 'loading') return <p role="status">{t('rateCatalogue.loading', 'Loading rates…')}</p>;
  if (state === 'error') return <div role="alert"><p>{t('rateCatalogue.loadError', 'Rates could not be loaded.')}</p><Button variant="outline" onClick={() => void load()}>{t('rateCatalogue.retry', 'Retry')}</Button></div>;
  const importDescriptor = makeRateCatalogueImportDescriptor(projectId, variants.map((v) => v.name), t);
  const title = t('rateCatalogue.title', 'Rate catalogue');
  const locationLabel = t('rateCatalogue.location', 'Location');
  const rateLabel = t('rateCatalogue.rate', 'Rate');
  const dateLabel = t('rateCatalogue.effective', 'Effective from');
  const rows: RateRow[] = items.flatMap((item) => {
    const itemRates = ratesByItem.get(item.id) ?? [];
    return (itemRates.length ? itemRates : ratePage === 0 ? [null] : []).map((rate) => ({
      key: rate ? `${item.id}-${rate.variant_id}-${rate.effective_from}` : item.id,
      item,
      rate,
    }));
  });
  const columns: Column<RateRow>[] = [
    {
      key: 'item',
      header: t('rateCatalogue.item', 'Item'),
      cell: (row) => <span className="block min-w-0"><span className="block text-muted-foreground">{row.item.item_code}</span><span className="break-words">{row.item.description}</span></span>,
      rowHeader: true,
    },
    { key: 'location', header: locationLabel, cell: (row) => <span className="min-w-0 break-words">{row.rate ? variantsById.get(row.rate.variant_id) : '—'}</span> },
    { key: 'rate', header: rateLabel, kind: 'money', cell: (row) => (row.rate ? formatCurrency(row.rate.rate, currency, { precision: 'minor' }) : '—') },
    { key: 'effective', header: dateLabel, cell: (row) => <span className="whitespace-nowrap">{row.rate ? formatDayYear(row.rate.effective_from) : '—'}</span> },
  ];
  return <section className="min-w-0 space-y-4" aria-label={title}>
    {canWrite && <div className="flex justify-end"><Button variant="primary" onClick={() => { safeTrack(importAttempt.start); setImportOpen(true); onImportOpenChange?.(true); }} disabled={variants.length === 0}>{t('rateCatalogue.import', 'Import')}</Button></div>}
    {items.length === 0 ? (
      <p className="text-control text-muted-foreground">
        {variants.length === 0 && canWrite ? t('rateCatalogue.noLocations', 'No locations yet. Add a location.') : t('rateCatalogue.empty', 'No catalogue items')}
      </p>
    ) : (
      <DataTable<RateRow>
        sortable={false}
        rows={rows}
        columns={columns}
        rowKey={(row) => row.key}
        accessibleName={title}
        tableId="project-rate-catalogue"
      />
    )}
    {(itemPage > 0 || hasMoreItems) && <div className="flex gap-2">
      <Button variant="outline" size="sm" disabled={itemPage === 0} onClick={() => setPaging({ projectId, items: itemPage - 1, rates: 0 })}>{t('rateCatalogue.previousItems', 'Previous items')}</Button>
      <Button variant="outline" size="sm" disabled={!hasMoreItems} onClick={() => setPaging({ projectId, items: itemPage + 1, rates: 0 })}>{t('rateCatalogue.nextItems', 'Next items')}</Button>
    </div>}
    {(ratePage > 0 || hasMoreRates) && <div className="flex gap-2">
      <Button variant="outline" size="sm" disabled={ratePage === 0} onClick={() => setPaging({ projectId, items: itemPage, rates: ratePage - 1 })}>{t('rateCatalogue.previousRates', 'Previous rate history')}</Button>
      <Button variant="outline" size="sm" disabled={!hasMoreRates} onClick={() => setPaging({ projectId, items: itemPage, rates: ratePage + 1 })}>{t('rateCatalogue.nextRates', 'Next rate history')}</Button>
    </div>}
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
