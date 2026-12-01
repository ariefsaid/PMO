import type { TFunction } from 'i18next';
import type { BoardRow } from '@/src/lib/billingBoard';
import { listBlockTextMatches, type ListBlockConfig } from '@/src/lib/listBlock/listBlockConfig';

export interface BillingBoardListBlockInput {
  t: TFunction;
  rows: BoardRow[];
  /** The project filter as the URL holds it ('' = every project). */
  projectId: string;
  projectOptions: readonly { value: string; label: string }[];
  /** The board's step headings, in the board's own order — the only grouping a board needs. */
  steps: readonly string[];
  search: string;
  /** The board's row cap: when the read reports it, the board says so instead of silently showing a subset. */
  truncated: boolean;
}

/**
 * The Billing board's half of the list block (#3286). A board is a layout, not a table: its grouping is the
 * claim's current step, and the project picker is its one filter. A board with no rows in a step still shows
 * that step's heading, so "nothing waiting here" is visible.
 */
export function billingBoardListBlockConfig(input: BillingBoardListBlockInput): ListBlockConfig<BoardRow> {
  const { t } = input;
  return {
    viewKey: 'billingBoard',
    title: t('billingBoard.title', 'Billing board'),
    search: {
      placeholder: t('billingBoard.search', 'Search claims…'),
      ariaLabel: t('billingBoard.searchAria', 'Search claims'),
      surface: 'billing-board',
      module: 'billingBoard',
      // The board read is capped and read whole; the search narrows the loaded claims.
      server: false,
      keys: ['projectName', 'woNumber'],
      matches: (claim, query) => listBlockTextMatches(claim.projectName, query) || listBlockTextMatches(claim.woNumber, query),
    },
    filters: [
      {
        key: 'project',
        label: t('billingBoard.filterProject', 'Project'),
        kind: 'reference',
        options: [{ value: 'All', label: t('billingBoard.allProjects', 'All projects') }, ...input.projectOptions],
        value: input.projectId || 'All',
        server: true,
      },
    ],
    sorts: [],
    groups: [
      {
        value: 'step',
        label: t('billingBoard.claimSteps', 'Claim steps'),
        active: true,
        groupBy: (claim) => (claim.currentName ?? (claim.allDone ? '' : t('billingBoard.notStarted', 'Not started'))),
        groupOrder: input.steps,
      },
    ],
    layouts: [{ value: 'board', label: t('billingBoard.layoutBoard', 'Board'), icon: 'cols' }],
    columns: [],
    exceptions: [
      { control: 'sort', reason: 'A board has no order to pick: cards sit under their step, oldest claim first, which is the decision the step column makes.' },
      { control: 'columns', reason: 'A board draws cards, not columns; the three facts a person acts on are printed on every card.' },
      { control: 'export', reason: 'The board\'s rows are claim steps with per-column currency totals; the shape of an export is a Finance decision (claim × step × currency), not a composition change.' },
      { control: 'import', reason: 'Claims are created from their project contract, where the steps, values and retention are recorded.' },
    ],
  };
}
