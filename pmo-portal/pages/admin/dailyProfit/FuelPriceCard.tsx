import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { Button } from '@/src/components/blocks/ActionButton';
import { RemovableListItem } from '@/src/components/blocks/FramedList';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { useToast } from '@/src/components/blocks/Toast';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Combobox, DateField, NumberField, SelectField } from '@/src/components/blocks/fields';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { focusAfterRow } from '@/src/components/blocks/form/inlineRow';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { useDailyProfitSetup, useDailyProfitSetupMutations } from '@/src/hooks/useDailyProfitSetup';
import { effectiveCurrency, supportedCurrencies, useGoverningCurrency } from '@/src/hooks/useGoverningCurrency';
import { orgDayNow } from '@/src/hooks/useOrgToday';
import { useStockItems, useStockItemsByIds } from '@/src/hooks/useStock';
import { formatCurrencyDecimal4, formatDayYear, parseMoneyInputAtScale } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { useRefusalLine, useRefusalText } from '@/src/lib/refusals';
import { addDays } from '@/src/lib/reports/months';
import type { DailyProfitSetup } from '@/src/lib/dailyProfit/contract';

type FuelPrice = DailyProfitSetup['fuelPrices'][number];
const rowClass = 'px-0 py-4';

/** The start date, price and currency of one more price. It saves at once. */
function NewPriceForm({ prices, saving, onSave, onClose }: {
  prices: FuelPrice[]; saving: boolean; onSave: (price: { startsOn: string; pricePerLitre: number; currency: string }) => Promise<void>; onClose: () => void;
}) {
  const { t } = useTranslation('dailyProfit');
  const refusal = useRefusalText();
  const governing = useGoverningCurrency({});
  const [startsOn, setStartsOn] = useState('');
  const [price, setPrice] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const currency = effectiveCurrency(governing, chosen);
  const amount = parseMoneyInputAtScale(price, 4);
  const badPrice = amount === null || amount <= 0;
  // A second price from the same day would replace the first one and change what those days cost.
  const taken = prices.some((one) => one.startsOn === startsOn);
  const missing = !startsOn || price.trim() === '' || !currency;
  return (
    <EntityFormModal open title={t('fuel.newPrice')} submitLabel={t('fuel.savePrice')} loading={saving} submitDisabled={missing} appValidates
      dirty={startsOn !== '' || price !== ''} submitError={submitError} onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (missing) return;
        if (badPrice || taken) { focusFirstInvalid(); return; }
        setSubmitError(null);
        onSave({ startsOn, pricePerLitre: amount, currency }).catch((err: unknown) => { const { headline, detail } = refusal(err); setSubmitError({ headline, detail }); });
      }}>
      <FormGrid>
        <DateField id="fuel-price-starts-on" label={t('fuel.startsOn')} required value={startsOn} onChange={setStartsOn}
          error={taken ? t('fuel.sameDay', { date: formatDayYear(startsOn) }) : undefined} />
        <NumberField id="fuel-price-amount" label={t('fuel.price')} required localeAware value={price} onChange={setPrice} error={tried && price !== '' && badPrice ? t('fuel.badPrice') : undefined} />
        <SelectField id="fuel-price-currency" label={t('fuel.currency')} required value={currency ?? ''} onChange={setChosen}
          options={[...(currency ? [] : [{ value: '', label: '' }]), ...supportedCurrencies().map((code) => ({ value: code, label: code }))]} />
      </FormGrid>
    </EntityFormModal>
  );
}

/**
 * Administration › Project setup › Fuel price (REQ-24, REQ-22): how fuel cost is counted, the prices per litre, and the stock items that
 * are fuel. Each change is saved at once, apart from the save of the page. Admin and Finance (UX); the RPCs are the authority (ADR-0016).
 */
const FuelPriceCard: React.FC = () => {
  const { t } = useTranslation('dailyProfit');
  const { toast } = useToast();
  const may = usePermission()('manage', 'equipmentCosting');
  const setup = useDailyProfitSetup(may);
  const m = useDailyProfitSetupMutations();
  const refusal = useRefusalLine();
  const newPriceRef = useRef<HTMLButtonElement>(null);
  const itemsRef = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<FuelPrice | null>(null);
  const [removeError, setRemoveError] = useState<string>();
  const [error, setError] = useState<string>();
  // The button of a removed item leaves with its row, so focus goes to the field that adds one.
  const [listSaves, setListSaves] = useState(0);
  useEffect(() => { if (listSaves) focusAfterRow(() => itemsRef.current?.querySelector<HTMLElement>('button, [role="combobox"]')); }, [listSaves]);
  const settings = setup.data?.settings;
  const itemIds = settings?.fuelItemIds ?? [];
  const items = useStockItemsByIds(itemIds);
  const catalogue = useStockItems(false, { enabled: may && settings?.canEdit === true });

  if (!may || (settings && !settings.canEdit)) return null;
  const busy = m.saveSettings.isPending;
  const save = async (patch: Parameters<typeof m.saveSettings.mutateAsync>[0]) => {
    if (busy) return;
    setError(undefined);
    try { await m.saveSettings.mutateAsync(patch); toast(t('fuel.saved'), undefined, 'success'); } catch (err) { setError(refusal(err)); }
    setListSaves((n) => n + 1);
  };
  const remove = async () => {
    if (!removing) return;
    setRemoveError(undefined);
    try { await m.archiveFuelPrice.mutateAsync(removing.id); setRemoving(null); toast(t('fuel.archived'), undefined, 'success'); } catch (err) { setRemoveError(refusal(err)); }
  };
  const prices = setup.data?.fuelPrices ?? [];
  const today = orgDayNow();
  // The method on its way is shown while it is saved. A refusal gives the saved one back.
  const method = (busy && m.saveSettings.variables?.fuelMethod) || settings?.fuelMethod;
  const itemName = (id: string) => items.data?.find((item) => item.id === id)?.name ?? t('fuel.items.unknown');

  return (
    <section id="daily-profit-fuel-cost" tabIndex={-1} className="scroll-mt-4 divide-y divide-border" aria-labelledby="daily-profit-fuel-cost-heading">
      <div className="pb-4">
        <h2 id="daily-profit-fuel-cost-heading" className="text-group font-semibold tracking-[-0.01em]">{t('fuel.title')}</h2>
        <p className="mt-1 max-w-prose text-control text-muted-foreground">{t('fuel.help')}</p>
      </div>
      {setup.isError && !settings ? <div className="pt-4"><ListState variant="error" title={t('fuel.loadError')} onRetry={() => void setup.refetch()} /></div>
        : !settings ? <div className="pt-4"><ListState variant="loading" rows={3} /></div> : <>
          <SettingRow className={rowClass} label={t('fuel.method')} help={t('fuel.methodHelp')}>
            <div role="radiogroup" aria-label={t('fuel.method')} className="grid">
              {(['stock', 'price'] as const).map((value) => (
                <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-control">
                  <input type="radio" className="accent-primary" name="fuel-method" value={value} checked={method === value} aria-disabled={busy || undefined} onChange={() => void save({ fuelMethod: value })} />
                  {t(value === 'stock' ? 'fuel.methodStock' : 'fuel.methodPrice')}
                </label>
              ))}
            </div>
            {error && <p role="alert" className="text-control text-destructive-text">{error}</p>}
          </SettingRow>
          {/* A price applies until the day before the next one. */}
          {settings.fuelMethod === 'price' && (
            <SettingRow className={rowClass} label={t('fuel.prices')}>
              {prices.length === 0 ? <p className="text-control text-muted-foreground">{t('fuel.pricesEmpty')}</p> : (
                <ul className="w-full divide-y divide-border text-control" aria-label={t('fuel.prices')}>
                  {prices.map((one, i) => (
                    <li key={one.id} data-testid={`fuel-price-${one.id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                      <span className="grid min-w-28"><span className="font-medium">{formatDayYear(one.startsOn)}</span>
                        <span className="text-muted-foreground">{i === 0 ? t(one.startsOn > today ? 'fuel.notStarted' : 'fuel.now') : t('fuel.until', { date: formatDayYear(addDays(prices[i - 1].startsOn, -1)) })}</span></span>
                      <span className="tabular-nums">{formatCurrencyDecimal4(String(one.pricePerLitre), one.currency, getNumberLocale())}</span>
                      <span className="text-muted-foreground">{t('fuel.daysUsed', { count: one.daysUsed })}</span>
                      <Button variant="outline" size="sm" className="max-sm:min-h-11" aria-label={t('fuel.archivePrice', { date: formatDayYear(one.startsOn) })} onClick={() => { setRemoveError(undefined); setRemoving(one); }}>{t('fuel.archive')}</Button>
                    </li>
                  ))}
                </ul>
              )}
              <Button variant="outline" className="max-sm:min-h-11" ref={newPriceRef} onClick={() => setAdding(true)}>{t('fuel.newPrice')}</Button>
            </SettingRow>
          )}
          <SettingRow className={`${rowClass} pb-0`} label={t('fuel.items.label')} help={t('fuel.items.help')}>
            {itemIds.length === 0 ? <p className="text-control text-muted-foreground">{t('fuel.items.empty')}</p>
              : items.isError && !items.data ? <ListState variant="error" title={t('fuel.loadError')} onRetry={() => void items.refetch()} />
              : items.isPending ? <ListState variant="loading" rows={1} /> : (
                <ul className="grid w-full gap-2" aria-label={t('fuel.items.label')}>
                  {itemIds.map((id) => (
                    <RemovableListItem key={id}>
                      <span className="min-w-0 flex-1 break-words">{itemName(id)}</span>
                      <Button variant="ghost" size="sm" className="max-sm:min-h-11" disabled={busy} aria-label={t('fuel.items.remove', { item: itemName(id) })} onClick={() => void save({ fuelItemIds: itemIds.filter((one) => one !== id), fuelItemIdsBefore: itemIds })}>{t('fuel.remove')}</Button>
                    </RemovableListItem>
                  ))}
                </ul>
              )}
            <div ref={itemsRef} className="w-full max-w-md">
              <Combobox searchSurface="stock-item-picker" module="administration" label={t('fuel.items.add')} value={null} onChange={(id) => void save({ fuelItemIds: [...itemIds, id], fuelItemIdsBefore: itemIds })}
                loadOptions={async () => (catalogue.data ?? []).filter((item) => !itemIds.includes(item.id)).map((item) => ({ value: item.id, label: item.name, sub: item.code }))}
                statusOverride={catalogue.isError ? 'error' : catalogue.data ? undefined : 'loading'} onRetry={() => void catalogue.refetch()}
                placeholder={t('fuel.items.placeholder')} searchPlaceholder={t('fuel.items.search')} noun={t('fuel.items.noun')} />
            </div>
          </SettingRow>
        </>}
      {adding && <NewPriceForm prices={prices} saving={m.saveFuelPrice.isPending} onClose={() => setAdding(false)}
        onSave={async (price) => { await m.saveFuelPrice.mutateAsync(price); setAdding(false); toast(t('fuel.priceSaved'), undefined, 'success'); }} />}
      <ConfirmDialog open={removing !== null} title={t('fuel.archiveTitle')} description={t('fuel.archiveBody')} confirmLabel={t('fuel.archive')}
        loading={m.archiveFuelPrice.isPending} error={removeError} restoreFocusFallback={() => newPriceRef.current} onConfirm={() => void remove()} onCancel={() => setRemoving(null)} />
    </section>
  );
};

export default FuelPriceCard;
