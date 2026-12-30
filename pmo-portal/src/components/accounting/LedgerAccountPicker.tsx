import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox } from '@/src/components/blocks/fields';
import { useAccountCatalogue } from '@/src/hooks/useAccountCatalogue';
import { useErpnextBinding } from '@/src/hooks/useErpnextBinding';
import { accountOption } from '@/src/lib/accounting/accountOption';

/**
 * A ledger account or account group, chosen from the chart the Accounting settings use (#3574). The value is the
 * ledger's own name, as stored. A stored value the list does not hold, or a list that cannot be read, still shows the value.
 * `acceptsNumber` is for a record whose ledger also reads an account number: a stored number that names one open account
 * is shown with that account and has no note.
 */
export const LedgerAccountPicker: React.FC<{
  module: 'administration' | 'equipment' | 'journals';
  kind: 'account' | 'group'; label: string; helper?: string; value: string; onChange: (value: string) => void;
  acceptsNumber?: boolean; id?: string; required?: boolean; error?: React.ReactNode;
}> = ({ module, kind, label, helper, value, onChange, acceptsNumber = false, id, required, error }) => {
  const { t } = useTranslation();
  const binding = useErpnextBinding();
  // Each form opens only for roles that may read the list, and the list endpoint checks the role again.
  const catalogue = useAccountCatalogue(true);
  const listed = catalogue.data?.accounts;
  const options = useMemo(
    () => (listed ?? []).filter((a) => !a.disabled && a.isGroup === (kind === 'group')).map((a) => ({ ...accountOption(a), searchTerms: [a.accountName] })),
    [listed, kind],
  );
  const loadOptions = useCallback(async () => options, [options]);
  const failed = binding.isError ? binding : catalogue.isError ? catalogue : null;
  const status = listed ? undefined : failed && !failed.isFetching ? 'error' : 'loading';
  const noConnection = !binding.isPending && !binding.isError && binding.data?.status !== 'active';
  const numbered = acceptsNumber && value ? (listed ?? []).filter((a) => a.accountNumber === value) : [];
  const byNumber = numbered.length === 1 ? options.find((o) => o.value === numbered[0].account) : undefined;
  const selected = options.find((o) => o.value === value)
    ?? (byNumber && { value, label: value, sub: byNumber.label, inlineSub: true });
  const note = noConnection
    ? t('ui:accountPicker.noConnection', 'An active ERPNext connection is needed to choose from the account list.')
    : value && listed && !selected
      ? t('ui:accountPicker.notListed', 'Not in the current account list. It is kept until you choose another.')
      : null;
  return (
    <Combobox searchSurface="erp-account-picker" module={module} id={id}
      label={label}
      required={required}
      error={error}
      value={value || null}
      selectedOption={value ? selected ?? { value, label: value } : null}
      onChange={onChange}
      onClear={() => onChange('')}
      clearable
      clearWhileDisabled
      loadOptions={loadOptions}
      statusOverride={status}
      onRetry={() => void failed?.refetch()}
      disabled={noConnection}
      helper={note || helper ? <>{note && <span className="block">{note}</span>}{helper}</> : undefined}
      noun={kind === 'group' ? t('ui:accountPicker.groupNoun', 'account group') : 'account'}
      searchPlaceholder={t('ui:accountPicker.search', 'Search account name or number')}
    />
  );
};
