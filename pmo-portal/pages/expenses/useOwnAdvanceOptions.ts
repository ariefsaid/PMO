import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useOwnExpenseAdvances } from '@/src/hooks/useExpenseClaims';
import { formatCurrencyCents } from '@/src/lib/format';

/** The caller's own paid advances that still hold money (DD-EXP-6) — the claim form's "settle against" choices.
 *  Keeps an already-linked advance selectable even after it is fully settled. The read is narrowed to the caller on the
 *  server, so a long org-wide list cannot crowd their advances out. `isPending`/`isError` let the form tell "none" from
 *  "not loaded". With `withFloat` each option also carries the float its advance is charged to, read from the advance
 *  record: `null` is off-float and `undefined` is unknown (never treated as off-float). The state covers that read too. */
export interface OwnAdvanceOption { value: string; label: string; floatId?: string | null }
export interface OwnAdvanceOptions {
  options: OwnAdvanceOption[];
  /** The list holds the first AGING_LIMIT advances only: choices beyond it come from `useOwnAdvanceSearch`. */
  truncated: boolean;
  isPending: boolean;
  isError: boolean;
  refetch: () => void;
}
export function useOwnAdvanceOptions(currentAdvanceId: string | null = null, opts: { withFloat?: boolean } = {}): OwnAdvanceOptions {
  const { t } = useTranslation();
  const withFloat = Boolean(opts.withFloat);
  const { data, isPending, isError, refetch } = useOwnExpenseAdvances({ withFloat });
  const options = useMemo(() => {
    const own: OwnAdvanceOption[] = (data?.rows ?? [])
      // The exact outstanding is what a claim settles against — minor units (owner ruling D4).
      .map((r) => ({
        value: r.advanceId, label: `${r.claimNumber ?? '—'} · ${formatCurrencyCents(r.outstanding, r.currency)}`,
        ...(withFloat && 'floatId' in r && r.floatId !== undefined ? { floatId: r.floatId as string | null } : {}),
      }));
    if (currentAdvanceId && !own.some((o) => o.value === currentAdvanceId)) {
      own.unshift({ value: currentAdvanceId, label: t('expenses.form.advance.current', 'The advance already linked') });
    }
    return own;
  }, [data, currentAdvanceId, t, withFloat]);
  return { options, truncated: Boolean(data?.truncated), isPending, isError, refetch: () => void refetch() };
}
