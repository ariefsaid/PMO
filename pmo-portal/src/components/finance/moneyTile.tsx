import React from 'react';
import { formatCurrency, formatMoneyLines } from '@/src/lib/format';

/** Integer cents keyed by ISO currency code (the finance position's shape). */
export type CentsByCurrency = Record<string, number | null>;

/**
 * Figure-tile value for a multi-currency total: the home currency is the figure ("IDR 7.7B"), any other
 * currency sits on its own second line ("USD 5.3K"). Never "A · B" in one figure.
 */
export function moneyTileProps(cents: CentsByCurrency, home: string, kind: 'tile' | 'band' = 'tile'): { value: React.ReactNode; exactValue?: string; primaryValue: string | null; primaryExact?: string; footerFacts: Array<{ label: string; value: React.ReactNode }>; unknown: boolean } {
  const entries = Object.entries(cents).map(([currency, amount]) => ({ currency, amount: amount === null ? null : amount / 100 }));
  const hasHome = entries.some((entry) => entry.currency === home && entry.amount !== null);
  const shownEntries = entries.filter((entry) => !hasHome || entry.currency === home || entry.amount !== 0);
  const { lines: [lead, ...others], unknown } = formatMoneyLines(shownEntries, home, kind, { prefixOtherCurrencies: false });
  const exactLines = kind === 'band'
    ? [...shownEntries].sort((a, b) => Number(b.currency === home) - Number(a.currency === home)).flatMap(({ currency, amount }) => amount === null ? [] : [formatCurrency(amount, currency, { precision: 'minor' })])
    : formatMoneyLines(shownEntries, home, 'table', { prefixOtherCurrencies: false }).lines;
  return {
    unknown,
    primaryValue: lead ?? null,
    primaryExact: exactLines[0],
    footerFacts: others.map((line, index) => ({ label: '', value: <><span aria-hidden="true" title={exactLines[index + 1]}>{line}</span><span className="sr-only">{exactLines[index + 1]}</span></> })),
    value: lead === undefined ? null : (
      <>
        {lead}
        {others.map((line) => <span key={line} className="mt-1 block text-control font-medium text-muted-foreground">{line}</span>)}
      </>
    ),
    exactValue: exactLines.join('; ') || undefined,
  };
}

/** Grid columns for a tile row that is as wide as its visible tiles: a hidden tile leaves no empty cell. */
export function figureCols(visible: number): string {
  if (visible <= 1) return 'grid-cols-1';
  if (visible === 2) return 'grid-cols-2';
  if (visible === 3) return 'grid-cols-2 sm:grid-cols-3';
  return 'grid-cols-2 xl:grid-cols-4';
}
