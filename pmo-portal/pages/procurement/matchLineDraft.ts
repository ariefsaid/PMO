import { useTranslation } from 'react-i18next';
import { formatMoneyInputValue, parseMoneyInputAtScale } from '@/src/lib/format';

/** What a person types for one ordered item: the quantity, and the rate of a bill. An empty quantity leaves the item off. */
export interface MatchLineDraft { qty: string; rate: string }
export type MatchLineDrafts = Record<string, MatchLineDraft>;
export interface MatchLine { itemId: string; quantity: number; rate: number }
/** The part of a line that cannot be read. */
export type MatchLineProblem = 'quantity' | 'rate';

/** The fields of every ordered item, from the recorded lines. `quantityOf` fills the quantity of an item that has no line. */
export function draftsOfLines(
  items: readonly { id: string; rate: string | number }[], recorded: readonly { itemId: string; quantity: string | number; rate?: string | number }[],
  quantityOf: (itemId: string) => string = () => '',
): MatchLineDrafts {
  return Object.fromEntries(items.map((item) => {
    const line = recorded.find((row) => row.itemId === item.id);
    return [item.id, { qty: line ? formatMoneyInputValue(Number(line.quantity)) : quantityOf(item.id), rate: formatMoneyInputValue(Number(line?.rate ?? item.rate)) }];
  }));
}

/** Reads the fields: the lines to send, and what is wrong with each of the others. A receipt has no rate (`rated` false). */
export function readMatchDrafts(items: readonly { id: string }[], drafts: MatchLineDrafts, rated = true): { lines: MatchLine[]; problems: Record<string, MatchLineProblem> } {
  const lines: MatchLine[] = [];
  const problems: Record<string, MatchLineProblem> = {};
  for (const { id } of items) {
    const draft = drafts[id];
    if (!draft || draft.qty.trim() === '') continue;
    const quantity = parseMoneyInputAtScale(draft.qty.trim(), 3);
    const rate = rated ? parseMoneyInputAtScale(draft.rate.trim(), 2) : 0;
    if (quantity === null || quantity <= 0) problems[id] = 'quantity';
    else if (rate === null || rate < 0) problems[id] = 'rate';
    else lines.push({ itemId: id, quantity, rate });
  }
  return { lines, problems };
}

/** The message of a problem, for the field that holds it. */
export function useMatchLineError(): (problem: MatchLineProblem | undefined, field: MatchLineProblem) => string | undefined {
  const { t } = useTranslation('procurement');
  return (problem, field) => {
    if (problem !== field) return undefined;
    return field === 'quantity'
      ? t('procurement:threeWayMatch.lines.quantityError', 'Enter a quantity above 0 with at most 3 decimal places.')
      : t('procurement:threeWayMatch.lines.rateError', 'Enter a rate of 0 or more with at most 2 decimal places.');
  };
}
