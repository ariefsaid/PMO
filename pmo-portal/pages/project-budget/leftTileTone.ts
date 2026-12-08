import type { BudgetTone } from './BudgetBoard';

/** The "Left" tile: red when spent and ordered pass the budget, amber when under a tenth of the budget is left. */
export const leftTileTone = (negative: boolean, shareLeft: number | null): BudgetTone =>
  negative ? 'red' : shareLeft !== null && shareLeft < 10 ? 'amber' : 'green';
