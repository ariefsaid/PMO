import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import React, { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { useErpnextBinding } from '@/src/hooks/useErpnextBinding';
import { useErpItemOptions } from '@/src/hooks/useErpItemOptions';
import { useRemoteStringDraft } from '@/src/hooks/useRemoteStringDraft';
import { repositories } from '@/src/lib/repositories';
import { SESSION_QUERY_OPTIONS } from '@/src/lib/queryPolicies';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { FieldError } from '@/src/components/blocks/form';
import { Combobox } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import type { ComboboxOption } from '@/src/components/blocks/fields';
import { useTranslation } from 'react-i18next';

const ITEM_QUERY_KEY = 'org-down-payment-item';

/** #766 / ADR-0077 — the item remains an existing ERP choice; its posting account is not visible here. */
export default function OrgDownPaymentItem() {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const may = usePermission();
  const canManage = may('manage', 'orgAccounting');
  const binding = useErpnextBinding();
  const { loadOptions: loadErpItems } = useErpItemOptions('sales');
  const qc = useQueryClient();
  const { toast } = useToast();
  const [error, setError] = useState<string>();
  const [saveConflict, setSaveConflict] = useState(false);
  const [loadedItems, setLoadedItems] = useState<ComboboxOption[] | null>(null);
  const [itemLoadError, setItemLoadError] = useState(false);
  const orgId = currentUser?.org_id;
  const queryKey = [ITEM_QUERY_KEY, orgId];
  const query = useQuery({ queryKey, queryFn: () => repositories.orgSettings.getDownPaymentItem(), enabled: !!currentUser, ...SESSION_QUERY_OPTIONS });
  const hasActiveBinding = binding.data?.status === 'active' && !binding.isError;
  const canBrowse = Boolean(canManage && orgId && hasActiveBinding);
  const { draft, baseline, setDraft, dirty, remoteChanged, acceptSaved, reload } = useRemoteStringDraft({ remote: query.data, isSuccess: query.isSuccess });

  const loadOptions = useCallback(async () => {
    setItemLoadError(false);
    try {
      const options = await loadErpItems();
      setLoadedItems(options);
      return options;
    } catch (loadError) {
      setItemLoadError(true);
      throw loadError;
    }
  }, [loadErpItems]);

  const mutation = useMutation({
    mutationFn: (value: string | null) => {
      if (baseline === undefined) throw new Error('Missing observed account');
      return repositories.orgSettings.setDownPaymentItem(value, baseline);
    },
    onSuccess: (_result, value) => {
      acceptSaved(value);
      qc.setQueryData(queryKey, value);
      void qc.invalidateQueries({ queryKey });
      toast(t('uxs11.downPaymentSaved', 'Down payment item saved'), undefined, 'success');
    },
    onError: async (err) => {
      if ((err as { code?: string })?.code === 'ACCOUNT_SETTING_CHANGED') {
        setSaveConflict(true);
        setError(t('administration:accountSettingChanged', 'The setting or your access changed. Check the latest value before saving again.'));
        await qc.invalidateQueries({ queryKey });
        return;
      }
      const classified = classifyMutationError(err);
      setError(classified.detail || classified.headline);
    },
  });

  const selected = !draft
    ? null
    : {
        value: draft,
        label: draft,
        sub: loadedItems && !loadedItems.some((item) => item.value === draft)
          ? t('uxs11.downPaymentItemUnavailable', 'Saved item is not in the current item list; it remains saved until replaced.')
          : loadedItems?.find((item) => item.value === draft)?.sub,
      };
  const canSaveDraft = !draft || !dirty || Boolean(loadedItems?.some((item) => item.value === draft));
  const savedValue = query.data ?? t('uxs11.notConfigured', 'Not configured');

  const saving = useSettingsSaveBusy() || mutation.isPending;
  const invalid = !canManage || !query.isSuccess || query.isFetching || baseline === undefined || remoteChanged || saveConflict || !canSaveDraft;
  const reset = () => {
    reload();
    setSaveConflict(false);
    setError(undefined);
  };
  const shared = useSettingsSaveEntry({
    dirty,
    busy: mutation.isPending,
    invalid,
    reset,
    save: async () => {
      setError(undefined);
      await mutation.mutateAsync(draft || null);
    },
  });

  return (
    <section aria-labelledby="down-payment-item-heading">
      <h2 id="down-payment-item-heading" tabIndex={-1} className="scroll-mt-4 text-group font-semibold">
        {t('uxs11.downPaymentHeading', 'Down payments')}
      </h2>
      <div className="mt-3 max-w-md">
        {query.isError && !saveConflict ? <ListState variant="error" title={t('uxs11.downPaymentLoadError', 'The down payment item could not be loaded.')} onRetry={() => void query.refetch()} />
          : query.isPending ? <ListState variant="loading" rows={1} />
          : canManage ? <form onSubmit={(event) => { event.preventDefault(); if (shared || invalid || saving || !dirty) return; setError(undefined); mutation.mutate(draft || null); }} className="space-y-3">
            {remoteChanged ? (
              <div role="status" className="rounded-md bg-secondary px-3 py-2 text-control text-secondary-foreground">
                <p>{t('uxs11.downPaymentRemoteChanged', 'The saved item changed. Your edit is kept; reload the saved value to discard it.')}</p>
                <Button type="button" variant="outline" size="sm" className="mt-2" disabled={saving} onClick={reset}>{t('uxs11.reloadSaved', 'Reload saved values')}</Button>
              </div>
            ) : saveConflict && (
              <div role="status" className="rounded-md bg-secondary px-3 py-2 text-control text-secondary-foreground">
                <p>{t('administration:accountSettingChangedRecovery', 'The setting or your access changed. Your edits are kept; reload the saved values to discard them.')}</p>
                <Button type="button" variant="outline" size="sm" className="mt-2" disabled={saving} onClick={reset}>{t('uxs11.reloadSaved', 'Reload saved values')}</Button>
              </div>
            )}
            {saveConflict && query.isError && (
              <ListState variant="error" title={t('uxs11.downPaymentLoadError', 'The down payment item could not be loaded.')} onRetry={() => void query.refetch()} />
            )}
            <Combobox searchSurface="erp-item-picker" module="administration"
              label={t('uxs11.downPaymentItemLabel', 'Down payment item')}
              value={draft || null}
              selectedOption={selected}
              onChange={(value) => { setDraft(value); setError(undefined); }}
              onClear={() => { setDraft(''); setError(undefined); }}
              clearable={Boolean(draft && !saving)}
              loadOptions={loadOptions}
              noun={t('uxs11.itemNoun', 'item')}
              placeholder={t('uxs11.downPaymentItemPlaceholder', 'Choose an ERPNext item')}
              searchPlaceholder={t('uxs11.itemSearch', 'Search ERPNext items')}
              disabled={saving || !canBrowse}
              clearWhileDisabled
            />
            <p className="text-control text-muted-foreground">{t('uxs11.downPaymentUnverified', 'Its account must post customer advances to a liability.')}</p>
            {binding.isPending && <p role="status" className="text-control text-muted-foreground">{t('uxs11.checkingBinding', 'Checking ERPNext setup…')}</p>}
            {binding.isError && <div role="status" className="space-y-2 text-control text-muted-foreground"><p>{t('uxs11.bindingLoadError', "Couldn't check ERPNext setup. Retry before deciding whether a connection is needed.")}</p><Button type="button" variant="outline" size="sm" onClick={() => void binding.refetch()}>{t('uxs11.retryBinding', 'Check setup again')}</Button></div>}
            {!binding.isPending && !binding.isError && !hasActiveBinding && <p role="status" className="text-control text-muted-foreground">{t('uxs11.bindingRequired', 'An active ERPNext connection is needed to load these choices.')}</p>}
            {itemLoadError && <p role="status" className="text-control text-destructive-text">{t('uxs11.downPaymentItemsError', 'Couldn\'t load ERPNext items. Retry.')}</p>}
            {loadedItems?.length === 0 && <p role="status" className="text-control text-muted-foreground">{t('uxs11.downPaymentNoItems', 'No ERPNext sales items were returned.')}</p>}
            {loadedItems && draft && !loadedItems.some((item) => item.value === draft) && <p role="status" className="text-control text-muted-foreground">{t('uxs11.downPaymentItemUnavailable', 'Saved item is not in the current item list; it remains saved until replaced.')}</p>}
            {error && !(saveConflict && !remoteChanged) && <FieldError>{error}</FieldError>}
            {!shared && <Button type="submit" variant="primary" disabled={saving || !dirty || invalid}>{t('uxs11.saveDownPaymentItem', 'Save item')}</Button>}
          </form> : <p className="text-control">{savedValue}</p>}
      </div>
    </section>
  );
}
