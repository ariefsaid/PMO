import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox } from '@/src/components/blocks/fields';
import { useAccountCatalogue } from '@/src/hooks/useAccountCatalogue';
import { useErpnextBinding } from '@/src/hooks/useErpnextBinding';
import { accountOption } from '@/src/lib/accounting/accountOption';

/**
 * The costing's ledger account or account group, chosen from the chart the Accounting settings use (#3574). The value is the
 * ledger's own name, as stored. A stored value the list does not hold, or a list that cannot be read, still shows the value.
 */
export const CostingAccountPicker: React.FC<{
  kind: 'account' | 'group'; label: string; helper?: string; value: string; onChange: (value: string) => void;
}> = ({ kind, label, helper, value, onChange }) => {
  const { t } = useTranslation();
  const binding = useErpnextBinding();
  // The form opens only for the roles that may change a costing, and the list endpoint checks the role again.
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
  const selected = options.find((o) => o.value === value);
  const note = noConnection
    ? t('equipment:costing.accountNoConnection', 'An active ERPNext connection is needed to choose from the account list.')
    : value && listed && !selected
      ? t('equipment:costing.accountNotListed', 'Not in the current account list. It is kept until you choose another.')
      : null;
  return (
    <Combobox searchSurface="erp-account-picker" module="equipment"
      label={label}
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
      noun={kind === 'group' ? t('equipment:costing.accountGroupNoun', 'account group') : 'account'}
      searchPlaceholder={t('equipment:costing.accountSearch', 'Search account name or number')}
    />
  );
};
