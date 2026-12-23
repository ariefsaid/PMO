import { useSettingsSaveBusy, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import React, { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { useErpnextBinding } from '@/src/hooks/useErpnextBinding';
import { useRemoteStringDraft } from '@/src/hooks/useRemoteStringDraft';
import { repositories } from '@/src/lib/repositories';
import { SESSION_QUERY_OPTIONS } from '@/src/lib/queryPolicies';
import { useAccountCatalogue } from '@/src/hooks/useAccountCatalogue';
import { accountOption } from '@/src/lib/accounting/accountOption';
import { taxSetupChoices } from '@/src/lib/accounting/taxSetupChoices';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { FieldError } from '@/src/components/blocks/form';
import { Combobox } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import type { ComboboxOption } from '@/src/components/blocks/fields';
import type { OrgWithholdingAccounts } from '@/src/lib/db/orgs';
import { useTranslation } from 'react-i18next';

const ACCOUNT_QUERY_KEY = 'org-withholding-account';

export default function OrgWithholdingAccount() {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const may = usePermission();
  const canManage = may('manage', 'orgAccounting');
  const binding = useErpnextBinding();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [error, setError] = useState<string>();
  const [saveConflict, setSaveConflict] = useState(false);
  const orgId = currentUser?.org_id;
  const queryKey = [ACCOUNT_QUERY_KEY, orgId];
  const query = useQuery({ queryKey, queryFn: () => repositories.orgSettings.getWithholdingAccounts(), enabled: !!currentUser, ...SESSION_QUERY_OPTIONS });
  const hasActiveBinding = binding.data?.status === 'active' && !binding.isError;
  // One remote-synced draft per account: the default, then one per tax article (#1275).
  const defaultDraft = useRemoteStringDraft({ remote: query.data?.defaultAccount, isSuccess: query.isSuccess });
  const pph23Draft = useRemoteStringDraft({ remote: query.data?.pph23Account, isSuccess: query.isSuccess });
  const pph42Draft = useRemoteStringDraft({ remote: query.data?.pph42Account, isSuccess: query.isSuccess });
  const fields = [
    { key: 'default', draft: defaultDraft, label: t('administration:admin.receiptWithholding.defaultLabel', 'Default account'), noun: t('administration:admin.receiptWithholding.defaultNoun', 'default account') },
    { key: 'pph23', draft: pph23Draft, label: t('administration:admin.receiptWithholding.pph23Label', 'PPh 23 prepaid account'), noun: t('administration:admin.receiptWithholding.pph23Noun', 'PPh 23 account') },
    { key: 'pph42', draft: pph42Draft, label: t('administration:admin.receiptWithholding.pph42Label', 'PPh 4(2) prepaid account'), noun: t('administration:admin.receiptWithholding.pph42Noun', 'PPh 4(2) account') },
  ] as const;
  const catalogue = useAccountCatalogue(canManage);
  const candidates = catalogue.data ? taxSetupChoices(catalogue.data.accounts, 'receipt-withholding') : [];
  const loadOptions = useCallback(async () =>
    taxSetupChoices(catalogue.data?.accounts ?? [], 'receipt-withholding').map((account) => accountOption(account)),
  [catalogue.data]);

  const mutation = useMutation({
    mutationFn: (value: OrgWithholdingAccounts) => {
      if (defaultDraft.baseline === undefined || pph23Draft.baseline === undefined || pph42Draft.baseline === undefined) {
        throw new Error('Missing observed accounts');
      }
      return repositories.orgSettings.setWithholdingAccounts(value, {
        defaultAccount: defaultDraft.baseline, pph23Account: pph23Draft.baseline, pph42Account: pph42Draft.baseline,
      });
    },
    onSuccess: (_result, value) => {
      defaultDraft.acceptSaved(value.defaultAccount);
      pph23Draft.acceptSaved(value.pph23Account);
      pph42Draft.acceptSaved(value.pph42Account);
      qc.setQueryData(queryKey, value);
      void qc.invalidateQueries({ queryKey });
      toast(t('uxs11.withholdingSaved', 'Receipt withholding account saved'), undefined, 'success');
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

  // A draft is savable when empty or still a candidate; a saved value gone from the chart stays until replaced.
  const choiceOk = (draft: string, dirty: boolean) => draft === '' || !dirty || candidates.some((account) => account.account === draft);
  const dirty = fields.some((f) => f.draft.dirty);
  const canSaveDraft = fields.every((f) => choiceOk(f.draft.draft, f.draft.dirty));
  const remoteChanged = fields.some((f) => f.draft.remoteChanged);
  const canBrowse = canManage && hasActiveBinding && catalogue.isSuccess;
  const notConfigured = t('uxs11.notConfigured', 'Not configured');
  const draftValues = (): OrgWithholdingAccounts => ({
    defaultAccount: defaultDraft.draft || null, pph23Account: pph23Draft.draft || null, pph42Account: pph42Draft.draft || null,
  });
  const readOnlyValues = [query.data?.defaultAccount, query.data?.pph23Account, query.data?.pph42Account];

  const baselineReady = defaultDraft.baseline !== undefined && pph23Draft.baseline !== undefined && pph42Draft.baseline !== undefined;
  const saving = useSettingsSaveBusy() || mutation.isPending;
  const invalid = !canManage || !query.isSuccess || query.isFetching || !baselineReady || remoteChanged || saveConflict || !canSaveDraft;
  const reset = () => {
    fields.forEach((f) => f.draft.reload());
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
      await mutation.mutateAsync(draftValues());
    },
  });

  return <section aria-labelledby="withholding-account-heading">
    <h2 id="withholding-account-heading" tabIndex={-1} className="scroll-mt-4 text-group font-semibold">
      {t('uxs11.withholdingHeading', 'Receipt withholding')}
    </h2>
    <div className="mt-3 max-w-md">
      {query.isError && !saveConflict ? <ListState variant="error" title={t('uxs11.withholdingLoadError', 'The tax-prepaid account could not be loaded.')} onRetry={() => void query.refetch()} />
        : query.isPending ? <ListState variant="loading" rows={3} />
        : canManage ? <form onSubmit={(event) => { event.preventDefault(); if (shared || invalid || saving || !dirty) return; setError(undefined); mutation.mutate(draftValues()); }} className="space-y-3">
          {remoteChanged ? (
            <div role="status" className="rounded-md bg-secondary px-3 py-2 text-control text-secondary-foreground">
              <p>{t('uxs11.withholdingRemoteChanged', 'The saved account changed. Your edit is kept; reload the saved value to discard it.')}</p>
              <Button type="button" variant="outline" size="sm" className="mt-2" disabled={saving} onClick={reset}>{t('uxs11.reloadSaved', 'Reload saved value')}</Button>
            </div>
          ) : saveConflict && (
            <div role="status" className="rounded-md bg-secondary px-3 py-2 text-control text-secondary-foreground">
              <p>{t('administration:accountSettingChangedRecovery', 'The setting or your access changed. Your edits are kept; reload the saved values to discard them.')}</p>
              <Button type="button" variant="outline" size="sm" className="mt-2" disabled={saving} onClick={reset}>{t('uxs11.reloadSaved', 'Reload saved value')}</Button>
            </div>
          )}
          {saveConflict && query.isError && (
            <ListState variant="error" title={t('uxs11.withholdingLoadError', 'The tax-prepaid account could not be loaded.')} onRetry={() => void query.refetch()} />
          )}
          {fields.map(({ key, draft: d, label, noun }) => {
            const candidate = candidates.find((account) => account.account === d.draft);
            const isStaleSavedChoice = Boolean(d.draft && !candidate && !d.dirty && catalogue.isSuccess);
            const isUnavailableDraftChoice = Boolean(d.draft && !candidate && d.dirty && catalogue.isSuccess);
            const selectedOption: ComboboxOption | null = !d.draft
              ? null
              : candidate
                ? accountOption(candidate)
                : {
                    value: d.draft,
                    label: d.draft,
                    sub: isStaleSavedChoice
                      ? t('uxs11.savedChoiceUnavailable', 'Saved value is not in the current chart')
                      : undefined,
                  };
            return <div key={key} className="space-y-1.5">
              <Combobox searchSurface="erp-account-picker" module="administration"
                label={label}
                value={d.draft || null}
                selectedOption={selectedOption}
                onChange={(value) => { d.setDraft(value); setError(undefined); }}
                onClear={() => { d.setDraft(''); setError(undefined); }}
                clearable={Boolean(d.draft && !saving)}
                error={isUnavailableDraftChoice ? t('v024Polish.accountDraftUnavailable', 'This unsaved choice is no longer available in the current chart. Choose another account or clear this field.') : undefined}
                loadOptions={loadOptions}
                noun={noun}
                placeholder={t('uxs11.withholdingPlaceholder', 'Choose…')}
                searchPlaceholder={t('uxs11.accountSearch', 'Search account name or number')}
                disabled={saving || !canBrowse}
                clearWhileDisabled
              />
              {isStaleSavedChoice && <p className="text-control text-muted-foreground">{t('uxs11.savedChoiceUnavailable', 'Saved value is not in the current chart')}</p>}
            </div>;
          })}
          {binding.isPending && <p role="status" className="text-control text-muted-foreground">{t('uxs11.checkingBinding', 'Checking ERPNext setup…')}</p>}
          {binding.isError && <div role="status" className="space-y-2 text-control text-muted-foreground"><p>{t('uxs11.bindingLoadError', "Couldn't check ERPNext setup. Retry before deciding whether a connection is needed.")}</p><Button type="button" variant="outline" size="sm" onClick={() => void binding.refetch()}>{t('uxs11.retryBinding', 'Check setup again')}</Button></div>}
          {!binding.isPending && !binding.isError && !hasActiveBinding && <p role="status" className="text-control text-muted-foreground">{t('uxs11.bindingRequired', 'An active ERPNext connection is needed to load these choices.')}</p>}
          {hasActiveBinding && catalogue.isPending && <p role="status" className="text-control text-muted-foreground">{t('uxs11.loadingAccounts', 'Loading chart accounts…')}</p>}
          {canBrowse && candidates.length === 0 && <p role="status" className="text-control text-muted-foreground">{t('uxs11.noAssetAccounts', 'No enabled Asset accounts in the ERP chart.')}</p>}
          {error && !(saveConflict && !remoteChanged) && <FieldError>{error}</FieldError>}
          {!shared && <Button type="submit" variant="primary" disabled={saving || !dirty || invalid}> {t('uxs11.saveWithholding', 'Save account')}</Button>}
        </form> : <>
          <dl className="space-y-1 text-control">
            {fields.map(({ key, label }, index) => <div key={key}><dt className="inline text-muted-foreground">{label}: </dt><dd className="inline">{readOnlyValues[index] ?? notConfigured}</dd></div>)}
          </dl>
        </>}
    </div>
  </section>;
}
