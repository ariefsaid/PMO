export type FirstContentState = 'pending' | 'ready';

/**
 * The `data-first-content` value of a screen, from the read that fills it (#3541). An answered read is first content,
 * an empty one included. A loading one is not. A failed one carries no marker, so `AfterFirstData` opens on its settle
 * rule and the sections beside the failure still load; a retry goes back to pending.
 */
export const firstContentState = (read: { isPending: boolean; isError: boolean }): FirstContentState | undefined =>
  read.isPending ? 'pending' : read.isError ? undefined : 'ready';
