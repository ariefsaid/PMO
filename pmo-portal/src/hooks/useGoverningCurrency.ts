import { useOrgFxContext } from './useOrgFxContext';

/**
 * Which currency a NEW amount is entered in (#3561 #3562 #3563). First hit wins: the record's own currency when it is being
 * edited, then its governing document or project, then the organisation's once that read has resolved. There is no placeholder:
 * `loading` and `error` carry no currency, so a caller blocks the save until it is `ready`. Never inferred from the locale.
 */
export type GoverningCurrency =
  | { status: 'ready'; currency: string; source: 'existing' | 'document' | 'org' }
  | { status: 'loading' }
  | { status: 'error'; retry: () => void };

const CODE = /^[A-Z]{3}$/;
let iso: Set<string> | null = null;
export function isSupportedCurrency(code: string): boolean {
  if (!CODE.test(code)) return false;
  iso ??= new Set((Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('currency') ?? []);
  return iso.size === 0 || iso.has(code);
}
export const supportedCurrencies = (): string[] => { isSupportedCurrency('IDR'); return [...(iso ?? [])].sort(); };

export function useGoverningCurrency({ existing, document, enabled = true }: { existing?: string | null; document?: string | null; enabled?: boolean }): GoverningCurrency {
  const own = existing ?? document ?? null;
  const org = useOrgFxContext(enabled && own === null); // the organisation read starts only when nothing nearer governs
  if (!enabled) return { status: 'loading' };
  if (own !== null) return CODE.test(own) ? { status: 'ready', currency: own, source: existing != null ? 'existing' : 'document' } : { status: 'error', retry: () => undefined };
  const code = org.data?.currency;
  if (code && !org.isPlaceholderData) return CODE.test(code) ? { status: 'ready', currency: code, source: 'org' } : { status: 'error', retry: () => void org.refetch() };
  if (org.isError) return { status: 'error', retry: () => void org.refetch() };
  return { status: 'loading' };
}

/** The currency a save uses: a deliberate choice, else the governing one. Null means the save must wait. */
export const effectiveCurrency = (g: GoverningCurrency, chosen?: string | null): string | null =>
  chosen != null ? (chosen && isSupportedCurrency(chosen) ? chosen : null) : g.status === 'ready' ? g.currency : null;
