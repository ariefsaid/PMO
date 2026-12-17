import { useTranslation } from 'react-i18next';
import { Combobox } from '@/src/components/blocks/fields/Combobox';
import type { BudgetCategory } from '@/src/lib/db/expenseClaims';
import { useExpenseFloatSearch } from './useExpenseFloatSearch';

interface FloatFieldProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  disabled?: boolean;
  className?: string;
}

export function ExpenseFloatCombobox({ value, onChange, id, disabled, className, search }: FloatFieldProps & {
  search: ReturnType<typeof useExpenseFloatSearch>;
}) {
  const { t } = useTranslation();
  if (!search.show) return null;
  return (
    <Combobox
      id={id}
      className={className}
      label={t('imprest:form.chargeToFloat', 'Charge to site cash')}
      placeholder={t('imprest:form.noFloat', 'Not charged to site cash')}
      helper={t('imprest:form.helper', 'Cash paid out of site cash held by the custodian.')}
      value={value || null}
      selectedOption={search.selectedOption ?? (value ? { value, label: t('imprest:form.currentFloat', 'The site cash it is charged to') } : null)}
      onChange={(next, option) => {
        search.remember(next, option);
        onChange(next);
      }}
      clearable
      onClear={() => onChange('')}
      disabled={disabled}
      noun={t('expenseClaims:floatSearch.noun', 'site cash')}
      nounPlural={t('expenseClaims:floatSearch.noun', 'site cash')}
      searchPlaceholder={t('expenseClaims:floatSearch.placeholder', 'Search by project or custodian')}
      searchSurface="expense-float-picker"
      module="expenses"
      serverSearch={{ ...search.serverSearch, moreLabel: t('expenseClaims:floatSearch.more', 'Show more site cash accounts') }}
    />
  );
}

export function ExpenseFloatField({ project, category, ...props }: FloatFieldProps & {
  project: string;
  category: BudgetCategory | null;
}) {
  const search = useExpenseFloatSearch(project, category, props.value);
  return <ExpenseFloatCombobox {...props} search={search} />;
}
