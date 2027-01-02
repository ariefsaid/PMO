import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { useFeature } from '@/src/auth/useFeature';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useClaimPurchases } from '@/src/hooks/useExpenseClaims';
import { usePagedPickerSearch } from '@/src/hooks/usePagedPickerSearch';
import type { ClaimPurchase } from '@/src/lib/db/expenseClaims';

const purchaseName = (p: ClaimPurchase): string => [p.number, p.title].filter(Boolean).join(' · ');
const toOption = (p: ClaimPurchase): ComboboxOption => ({ value: p.id, label: purchaseName(p), wrapLabel: true });

export interface ExpensePurchaseFieldProps {
  projectId: string;
  value: string;
  /** The label of the chosen purchase, when the form already holds it. */
  selectedLabel?: string;
  onChange: (id: string, label: string) => void;
  error?: string;
  id?: string;
  className?: string;
}

/** The optional purchase that an expense line paid (3280). It offers the purchases of the project that the person can read, without a price. */
export function ExpensePurchaseField({ projectId, value, selectedLabel, onChange, error, id, className }: ExpensePurchaseFieldProps) {
  const { t } = useTranslation();
  const orgId = useOrgId();
  const shown = useFeature('procurement');
  const { rows, ...search } = usePagedPickerSearch(['expense-claim-purchases', orgId, 'search', projectId], Boolean(orgId && projectId) && shown, async (term, offset) => {
    const { claimPurchaseReads } = await import('@/src/lib/repositories/expenseClaims');
    return claimPurchaseReads.search(projectId, term, offset);
  });
  const named = useClaimPurchases(value && !selectedLabel ? [value] : []);
  const [picked, setPicked] = useState<ComboboxOption | null>(null);
  if (!shown && !value) return null;
  const known = named.data?.get(value);
  const selected = !value ? null
    : picked?.value === value ? picked
    : { value, label: selectedLabel ?? (known ? purchaseName(known) : named.isPending ? '…' : t('expenseClaims:purchase.named', 'A purchase that you cannot open')) };
  return (
    <Combobox
      id={id}
      className={className}
      label={t('expenseClaims:purchase.label', 'Purchase')}
      helper={t('expenseClaims:purchase.help', 'Name the purchase that this line paid. The cost then counts once in daily profit.')}
      placeholder={t('expenseClaims:purchase.none', 'No purchase')}
      searchPlaceholder={t('expenseClaims:purchase.search', 'Search by number or title')}
      noun={t('expenseClaims:purchase.noun', 'purchase')}
      nounPlural={t('expenseClaims:purchase.nounPlural', 'purchases')}
      value={value || null}
      selectedOption={selected}
      error={error}
      clearable
      onClear={() => { setPicked(null); onChange('', ''); }}
      onChange={(next, option) => { setPicked(option); onChange(next, option.label); }}
      serverSearch={{ ...search, options: rows.map(toOption), moreLabel: t('expenseClaims:purchase.more', 'Show more purchases') }}
    />
  );
}

/** The purchase that a saved line names: a link for a person who can open it, and words without a name for any other person. */
export function LinePurchase({ id, ids, className }: { id: string; ids: readonly string[]; className?: string }) {
  const { t } = useTranslation();
  const enabled = useFeature('procurement');
  const purchases = useClaimPurchases(ids);
  const purchase = purchases.data?.get(id);
  if (purchases.isPending) return null;
  if (!purchase) return <span className={className}>{t('expenseClaims:purchase.named', 'A purchase that you cannot open')}</span>;
  const text = t('expenseClaims:purchase.shown', 'Purchase: {{purchase}}', { purchase: purchaseName(purchase) });
  return enabled
    ? <Link to={`/procurement/${id}`} className={`text-primary-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${className ?? ''}`}>{text}</Link>
    : <span className={className}>{text}</span>;
}
