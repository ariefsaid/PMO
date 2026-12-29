import type { UseQueryResult } from '@tanstack/react-query';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import type { CrewAvailability, CrewAvailabilityRow } from '@/src/lib/repositories/crews';

const NOBODY: CrewAvailabilityRow = { people: 0, busy: null };
export const availabilityOf = (all: CrewAvailability, crewId: string): CrewAvailabilityRow => all[crewId] ?? NOBODY;

/** `failed` covers a retry in progress too, so a crew never reads as free while the answer is missing. */
export function availabilityState(q: UseQueryResult<CrewAvailability>) {
  const recovery = lookupRecovery(q);
  const failed = !q.data && (recovery.visible || q.failureCount > 0);
  return { failed, checking: !q.data && !failed && q.isFetching, retrying: recovery.retrying, retry: recovery.button.onClick };
}
