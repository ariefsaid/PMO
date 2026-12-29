import { formatTileMoney } from './format';

/**
 * The two readings of one amount on a figure card (#3849): the short form drawn on the card and the exact form behind it.
 * Both come from the same number in one call, so a card can never show one amount and offer another.
 * `exactFormat` is the page's own exact formatter (whole units on a contract card, minor units on an age card).
 */
export function cardMoney(amount: number, currency: string, exactFormat: (amount: number) => string | null): { short: string; exact: string } {
  const exact = exactFormat(amount) ?? String(amount);
  return { short: formatTileMoney(amount, currency) ?? exact, exact };
}
