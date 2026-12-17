import type { UseQueryResult } from '@tanstack/react-query';

/** A retry with no cached rows moves from error back to pending. Keep the same
 * focusable action through that transition, without treating first load as a retry. */
export function lookupRecovery(query: Pick<UseQueryResult, 'isError' | 'isPending' | 'isFetched' | 'isFetching' | 'refetch'>) {
  const visible = query.isError || (query.isPending && query.isFetched);
  const retrying = visible && query.isFetching;
  return {
    visible,
    retrying,
    button: {
      'aria-disabled': retrying || undefined,
      'aria-busy': retrying || undefined,
      onClick: () => { if (!retrying) void query.refetch(); },
    },
  };
}
