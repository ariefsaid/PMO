import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
/** Existing Admin-owned vendor tax settings, now using reviewed company-chart choices. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { useErpnextBinding } from '@/src/hooks/useErpnextBinding';
import { repositories } from '@/src/lib/repositories';
import { useAccountCatalogue } from '@/src/hooks/useAccountCatalogue';
import { accountOption } from '@/src/lib/accounting/accountOption';
import { taxSetupChoices, type TaxSetupPurpose } from '@/src/lib/accounting/taxSetupChoices';
import type { BudgetPostingAccount } from '@/src/lib/budget/categoryAccountMap';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { FieldError } from '@/src/components/blocks/form';
import { Combobox } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import type { ComboboxOption } from '@/src/components/blocks/fields';
import type { OrgVendorTaxAccounts as Accounts } from '@/src/lib/db/orgs';
import { SESSION_QUERY_OPTIONS } from '@/src/lib/queryPolicies';

const QUERY_KEY = 'org-vendor-tax-accounts';
const NO_ACCOUNTS: BudgetPostingAccount[] = [];
type AccountField = 'inputVatAccount' | 'pph23PayableAccount' | 'pph42PayableAccount';
type VendorTaxPurpose = Exclude<TaxSetupPurpose, 'receipt-withholding'>;

const fields: { key: AccountField; purpose: VendorTaxPurpose; labelKey: string; label: string; emptyKey: string; empty: string }[] = [
  { key: 'inputVatAccount', purpose: 'input-vat', labelKey: 'uxs11.inputVatLabel', label: 'Input VAT account', emptyKey: 'uxs11.noAssetAccounts', empty: 'No enabled Asset accounts are available. Ask your accounting administrator to add a suitable account to the ERP chart.' },
  { key: 'pph23PayableAccount', purpose: 'pph23', labelKey: 'uxs11.pph23Label', label: 'PPh 23 payable account', emptyKey: 'uxs11.noLiabilityAccounts', empty: 'No enabled Liability accounts are available. Ask your accounting administrator to add a suitable account to the ERP chart.' },
  { key: 'pph42PayableAccount', purpose: 'pph42', labelKey: 'uxs11.pph42Label', label: 'PPh 4(2) payable account', emptyKey: 'uxs11.noLiabilityAccounts', empty: 'No enabled Liability accounts are available. Ask your accounting administrator to add a suitable account to the ERP chart.' },
];

function valueOption(value: string, choices: BudgetPostingAccount[], staleLabel?: string): ComboboxOption {
  const account = choices.find((candidate) => candidate.account === value);
  return account ? accountOption(account) : { value, label: value, sub: staleLabel };
}

export default function OrgVendorTaxAccounts() {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const may = usePermission();
  const canManage = may('manage', 'orgAccounting');
  const binding = useErpnextBinding();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [inputVat, setInputVat] = useState('');
  const [pph23, setPph23] = useState('');
  const [pph42, setPph42] = useState('');
  const [error, setError] = useState<string>();
  const [remoteChanged, setRemoteChanged] = useState(false);
  const [saveConflict, setSaveConflict] = useState(false);
  const hydrated = useRef(false);
  const savedBaseline = useRef<Accounts | null>(null);
  const draft = useCallback((): Accounts => ({ inputVatAccount: inputVat || null, pph23PayableAccount: pph23 || null, pph42PayableAccount: pph42 || null }), [inputVat, pph23, pph42]);
  const orgId = currentUser?.org_id;
  const queryKey = [QUERY_KEY, orgId];
  const query = useQuery({ queryKey, queryFn: () => repositories.orgSettings.getVendorTaxAccounts(), enabled: !!currentUser, ...SESSION_QUERY_OPTIONS });
  const hasActiveBinding = binding.data?.status === 'active' && !binding.isError;
  const catalogue = useAccountCatalogue(canManage);
  const allCandidates = catalogue.data?.accounts ?? NO_ACCOUNTS;
  const candidates = useMemo(() => ({
    inputVat: taxSetupChoices(allCandidates, 'input-vat'),
    pph23: taxSetupChoices(allCandidates, 'pph23'),
    pph42: taxSetupChoices(allCandidates, 'pph42'),
  }), [allCandidates]);
  const loadOptions = useMemo<Record<VendorTaxPurpose, () => Promise<ComboboxOption[]>>>(() => ({
    'input-vat': async () => candidates.inputVat.map((account) => accountOption(account)),
    pph23: async () => candidates.pph23.map((account) => accountOption(account)),
    pph42: async () => candidates.pph42.map((account) => accountOption(account)),
  }), [candidates]);

  useEffect(() => {
    if (!query.isSuccess) return;
    const remote: Accounts = {
      inputVatAccount: query.data.inputVatAccount ?? null,
      pph23PayableAccount: query.data.pph23PayableAccount ?? null,
      pph42PayableAccount: query.data.pph42PayableAccount ?? null,
    };
    if (!hydrated.current) {
      hydrated.current = true;
      savedBaseline.current = remote;
      setInputVat(remote.inputVatAccount ?? '');
      setPph23(remote.pph23PayableAccount ?? '');
      setPph42(remote.pph42PayableAccount ?? '');
      return;
    }
    const baseline = savedBaseline.current;
    const local = draft();
    const isDirty = !!baseline && JSON.stringify(local) !== JSON.stringify({
      inputVatAccount: baseline.inputVatAccount ?? null,
      pph23PayableAccount: baseline.pph23PayableAccount ?? null,
      pph42PayableAccount: baseline.pph42PayableAccount ?? null,
    });
    if (isDirty) {
      if (JSON.stringify(remote) !== JSON.stringify(baseline)) setRemoteChanged(true);
      return;
    }
    if (JSON.stringify(remote) === JSON.stringify(baseline)) return;
    savedBaseline.current = remote;
    setInputVat(remote.inputVatAccount ?? '');
    setPph23(remote.pph23PayableAccount ?? '');
    setPph42(remote.pph42PayableAccount ?? '');
    setRemoteChanged(false);
  }, [draft, query.data, query.isSuccess]);

  const baseline = savedBaseline.current;
  const context = React.useContext(SettingsSaveContext);
  const mutation = useMutation({
    mutationFn: (value: Accounts) => {
      if (!baseline) throw new Error('Missing observed accounts');
      return repositories.orgSettings.setVendorTaxAccounts(value, baseline);
    },
    onSuccess: (_result, value) => {
      savedBaseline.current = value;
      setRemoteChanged(false);
      qc.setQueryData(queryKey, value);
      void qc.invalidateQueries({ queryKey });
      if (!context) toast(t('uxs11.vendorTaxSaved', 'Supplier tax accounts saved'), undefined, 'success');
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

  const current = query.data;
  const dirty = !!baseline && (inputVat !== (baseline.inputVatAccount ?? '')
    || pph23 !== (baseline.pph23PayableAccount ?? '')
    || pph42 !== (baseline.pph42PayableAccount ?? ''));
  const notConfigured = t('uxs11.notConfigured', 'Not configured');
  const saved = {
    inputVatAccount: current?.inputVatAccount ?? null,
    pph23PayableAccount: current?.pph23PayableAccount ?? null,
    pph42PayableAccount: current?.pph42PayableAccount ?? null,
  };
  const values = { inputVatAccount: inputVat || null, pph23PayableAccount: pph23 || null, pph42PayableAccount: pph42 || null };
  const valueAllowed = (key: AccountField, choices: BudgetPostingAccount[]) => {
    const value = values[key];
    return value === saved[key] || value === null || choices.some((account) => account.account === value);
  };
  const canSave = valueAllowed('inputVatAccount', candidates.inputVat)
    && valueAllowed('pph23PayableAccount', candidates.pph23)
    && valueAllowed('pph42PayableAccount', candidates.pph42);
  const canBrowse = canManage && hasActiveBinding && catalogue.isSuccess;
  const busy = mutation.isPending || Boolean(context?.saving);
  const reset = () => {
    savedBaseline.current = saved;
    setInputVat(saved.inputVatAccount ?? '');
    setPph23(saved.pph23PayableAccount ?? '');
    setPph42(saved.pph42PayableAccount ?? '');
    setRemoteChanged(false);
    setSaveConflict(false);
    setError(undefined);
    mutation.reset();
  };
  const shared = useSettingsSaveEntry({
    dirty: hydrated.current && dirty,
    invalid: !canManage || query.isError || !current || !baseline || remoteChanged || saveConflict || !canSave || !canBrowse,
    busy: mutation.isPending,
    reset,
    save: async () => {
      setError(undefined);
      await mutation.mutateAsync(draft());
    },
  });
  const commonStatus = binding.isPending
    ? t('uxs11.checkingBinding', 'Checking ERPNext setup…')
    : binding.isError
      ? null
      : !hasActiveBinding
      ? t('uxs11.bindingRequired', 'An active ERPNext connection is needed to load these choices.')
      : catalogue.isPending
        ? t('uxs11.loadingAccounts', 'Loading chart accounts…')
        : null;

  return (
    <section aria-labelledby="vendor-tax-accounts-heading">
      <h2 id="vendor-tax-accounts-heading" tabIndex={-1} className="scroll-mt-4 text-group font-semibold">
        {t('uxs11.vendorTaxHeading', 'Supplier bill tax accounts')}
      </h2>
      <div className="mt-3 max-w-md">
        {query.isError && !saveConflict ? (
          <ListState variant="error" title={t('uxs11.vendorTaxLoadError', 'The tax accounts could not be loaded.')} onRetry={() => void query.refetch()} />
        ) : query.isPending ? (
          <ListState variant="loading" rows={3} />
        ) : canManage ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (shared || busy || !dirty || !canSave || remoteChanged || saveConflict || !baseline || query.isError) return;
              setError(undefined);
              mutation.mutate(draft());
            }}
            className="space-y-3"
          >
            {remoteChanged ? (
              <div role="status" className="rounded-md bg-secondary px-3 py-2 text-control text-secondary-foreground">
                <p>{t('uxs11.vendorTaxRemoteChanged', 'The saved accounts changed. Your edits are kept; reload the saved values to discard them.')}</p>
                <Button type="button" variant="outline" size="sm" className="mt-2" disabled={busy} onClick={reset}>{t('uxs11.reloadSaved', 'Reload saved values')}</Button>
              </div>
            ) : saveConflict && (
              <div role="status" className="rounded-md bg-secondary px-3 py-2 text-control text-secondary-foreground">
                <p>{t('administration:accountSettingChangedRecovery', 'The setting or your access changed. Your edits are kept; reload the saved values to discard them.')}</p>
                <Button type="button" variant="outline" size="sm" className="mt-2" disabled={busy} onClick={reset}>{t('uxs11.reloadSaved', 'Reload saved values')}</Button>
              </div>
            )}
            {saveConflict && query.isError && (
              <ListState variant="error" title={t('uxs11.vendorTaxLoadError', 'The tax accounts could not be loaded.')} onRetry={() => void query.refetch()} />
            )}
            {commonStatus && <p role="status" className="text-control text-muted-foreground">{commonStatus}</p>}
            {binding.isError && (
              <ListState
                variant="error"
                title={t('uxs11.bindingLoadError', "Couldn't check ERPNext setup. Retry before deciding whether a connection is needed.")}
                retryLabel={t('uxs11.retryBinding', 'Check setup again')}
                onRetry={() => void binding.refetch()}
              />
            )}
            {fields.map((field) => {
              const value = values[field.key];
              const fieldCandidates = candidates[field.key === 'inputVatAccount' ? 'inputVat' : field.key === 'pph23PayableAccount' ? 'pph23' : 'pph42'];
              const baseline = savedBaseline.current ?? saved;
              const isUnavailable = Boolean(value && catalogue.isSuccess && !fieldCandidates.some((account) => account.account === value));
              const isSavedChoiceUnavailable = isUnavailable && baseline[field.key] === value;
              const isUnavailableDraftChoice = isUnavailable && baseline[field.key] !== value;
              const savedUnavailableCopy = isSavedChoiceUnavailable
                ? t('uxs11.savedChoiceUnavailable', 'Saved value is not in the current chart; it remains saved until replaced.')
                : undefined;
              return (
                <div key={field.key} className="space-y-1.5">
                  <Combobox searchSurface="erp-account-picker" module="administration"
                    label={t(field.labelKey, field.label)}
                    value={value}
                    selectedOption={value ? valueOption(value, fieldCandidates, savedUnavailableCopy) : null}
                    onChange={(next) => {
                      if (field.key === 'inputVatAccount') setInputVat(next);
                      else if (field.key === 'pph23PayableAccount') setPph23(next);
                      else setPph42(next);
                      setError(undefined);
                    }}
                    onClear={() => {
                      if (field.key === 'inputVatAccount') setInputVat('');
                      else if (field.key === 'pph23PayableAccount') setPph23('');
                      else setPph42('');
                      setError(undefined);
                    }}
                    clearable={Boolean(value && !busy)}
                    loadOptions={loadOptions[field.purpose]}
                    noun={t('uxs11.accountNoun', 'account')}
                    placeholder={t('uxs11.accountPlaceholder', 'Choose…')}
                    searchPlaceholder={t('uxs11.accountSearch', 'Search account name or number')}
                    disabled={busy || !canBrowse}
                    error={isUnavailableDraftChoice ? t('v024Polish.accountDraftUnavailable', 'This unsaved choice is no longer available in the current chart. Choose another account or clear this field.') : undefined}
                  />
                  {savedUnavailableCopy && <p className="text-control text-muted-foreground">{savedUnavailableCopy}</p>}
                  {canBrowse && fieldCandidates.length === 0 && <p className="text-control text-muted-foreground">{t(field.emptyKey, field.empty)}</p>}
                </div>
              );
            })}
            {error && !(saveConflict && !remoteChanged) && <FieldError>{error}</FieldError>}
            {!shared && <Button type="submit" variant="primary" disabled={busy || !dirty || !canSave || remoteChanged || saveConflict || !baseline || query.isError}>
              {t('uxs11.saveVendorTax', 'Save accounts')}
            </Button>}
          </form>
        ) : (
          <>
            {hydrated.current && dirty && <div className="mb-3 text-control">
              <p role="alert">{t('administration:accountMappingVendorTaxAccessChanged', 'Your draft is kept. You need Admin access to continue, or use Reset to discard it.')}</p>
              {!shared && <Button type="button" variant="outline" size="sm" className="mt-2" disabled={busy} onClick={reset}>{t('administration:pageSave.reset', 'Reset')}</Button>}
            </div>}
            <dl className="space-y-1 text-control">
              <div><dt className="inline text-muted-foreground">{t('uxs11.inputVatLabel', 'Input VAT account')}: </dt><dd className="inline">{current?.inputVatAccount ?? notConfigured}</dd></div>
              <div><dt className="inline text-muted-foreground">{t('uxs11.pph23Label', 'PPh 23 payable account')}: </dt><dd className="inline">{current?.pph23PayableAccount ?? notConfigured}</dd></div>
              <div><dt className="inline text-muted-foreground">{t('uxs11.pph42Label', 'PPh 4(2) payable account')}: </dt><dd className="inline">{current?.pph42PayableAccount ?? notConfigured}</dd></div>
            </dl>
          </>
        )}
      </div>
    </section>
  );
}
