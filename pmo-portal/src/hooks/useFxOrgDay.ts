import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { pollEligibility } from '@/src/lib/activePolling';
import { formatCalendarDayInTimeZone } from '@/src/lib/format';
import { combinedRead, readState } from '@/src/lib/projectHealth';
import { useOrgFxContext } from './useOrgFxContext';

/** `passive`: use the organisation context only if the page already holds it, and never start its read. */
export function useFxOrgDay(enabled: boolean, skipUnusedContext = false, passive = false) {
  const context = useOrgFxContext(!passive && (enabled || !skipUnusedContext));
  const org = useAuth().currentUser?.org_id;
  const timezone = context.data?.timezone;
  const day = useQuery({
    queryKey: ['fx-org-day', org ?? '', timezone ?? null],
    queryFn: () => formatCalendarDayInTimeZone(new Date(), timezone as string),
    enabled: enabled && Boolean(org) && Boolean(timezone),
    staleTime: 30_000,
    // The day is re-read each minute to catch midnight; a hidden or idle tab stops and the next touch refreshes it.
    ...pollEligibility(),
  });
  return {
    day: day.data ?? null,
    isPending: Boolean(enabled && (context.isPending || (context.data && day.isPending))),
    isError: context.isError || day.isError,
    read: passive ? combinedRead(readState(context), day.data ? 'known' : context.data ? 'loading' : 'known') : undefined,
    retry: () => {
      void context.refetch();
      if (context.data) void day.refetch();
    },
  };
}
