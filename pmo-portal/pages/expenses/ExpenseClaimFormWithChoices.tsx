import React from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { usePagedPickerSearch } from '@/src/hooks/usePagedPickerSearch';
import { useAuth } from '@/src/auth/useAuth';
import { formatCurrencyCents } from '@/src/lib/format';
import { ExpenseClaimFormModal } from './ExpenseClaimFormModal';
import { useOwnAdvanceOptions } from './useOwnAdvanceOptions';

type Props = Omit<React.ComponentProps<typeof ExpenseClaimFormModal>, 'advanceOptions' | 'advanceLoad' | 'advanceSearch'>;

/** Search over the caller's own unsettled advances by claim number, past the list's cap: narrowed to the caller on the
 *  server, paged, and each row carries its own float. `floatId` (when given) keeps only advances charged to that float
 *  (`''` = off-float). A failed float read fails the page, so Retry shows rather than a guessed list. */
// eslint-disable-next-line react-refresh/only-export-components -- the advance search hook is shared with the claim form
export function useOwnAdvanceSearch(floatId?: string, enabled = true) {
  const { currentUser } = useAuth();
  const userId = currentUser?.id;
  const orgId = currentUser?.org_id;
  const search = usePagedPickerSearch<{ id: string; label: string; floatId: string | null }>(
    ['expense-advance-aging', orgId, 'search', userId, floatId ?? 'any'], Boolean(orgId && userId && enabled),
    async (query, offset) => {
      const { ownAdvanceReads } = await import('@/src/lib/repositories/expenseClaims');
      const page = await ownAdvanceReads.search({ claimantId: userId as string, query, offset });
      return {
        hasMore: page.hasMore,
        rows: page.rows.filter((r) => floatId === undefined || (r.floatId ?? '') === floatId)
          .map((r) => ({ id: r.advanceId, floatId: r.floatId, label: `${r.claimNumber ?? '—'} · ${formatCurrencyCents(r.outstanding, r.currency)}` })),
      };
    },
  );
  const { rows, ...rest } = search;
  return { ...rest, options: rows.map((r) => ({ value: r.id, label: r.label })) };
}

/** The modal with the advance search wired in: mounted only when the list is cut off, so the search's reads (and the
 *  query client they need) start only then. */
const WithAdvanceSearch: React.FC<{ modalProps: React.ComponentProps<typeof ExpenseClaimFormModal> }> = ({ modalProps }) => {
  const search = useOwnAdvanceSearch(undefined, true);
  return <ExpenseClaimFormModal {...modalProps} advanceSearch={search} />;
};

/** The claim form with its advance choices, read when the form opens rather than with the page behind it. Past the
 *  list's cap the claimant's advances are searched, narrowed to them on the server, instead of read whole. */
export const ExpenseClaimFormWithChoices: React.FC<Props> = (props) => {
  const ownAdvances = useOwnAdvanceOptions(props.initial?.advanceId ?? null);
  const modalProps = { ...props, advanceOptions: ownAdvances.options, advanceLoad: ownAdvances };
  return ownAdvances.truncated ? <WithAdvanceSearch modalProps={modalProps} /> : <ExpenseClaimFormModal {...modalProps} />;
};

/** The claim page's advance search picker. Mounted only when the list is cut off (see `WithAdvanceSearch`). */
export const AdvanceSearchPicker: React.FC<{
  floatId: string; value: string; selected: ComboboxOption | null; onChange: (value: string, option: ComboboxOption | null) => void;
}> = ({ floatId, value, selected, onChange }) => {
  const { t } = useTranslation();
  const search = useOwnAdvanceSearch(floatId, true);
  return (
    <Combobox label={t('expenses.form.advance.label', 'Settle against advance')}
      value={value || null} selectedOption={value && selected?.value === value ? selected : null}
      placeholder={t('expenses.form.advance.none', 'No advance')} searchPlaceholder={t('expenseClaims:advances.search', 'Search by advance number')}
      noun={t('expenseClaims:advances.noun', 'advance')} nounPlural={t('expenseClaims:advances.nounPlural', 'advances')}
      clearable onClear={() => onChange('', null)} onChange={(v, option) => onChange(v, option)}
      serverSearch={{ ...search, moreLabel: t('expenseClaims:advances.more', 'Show more advances') }} />
  );
};
