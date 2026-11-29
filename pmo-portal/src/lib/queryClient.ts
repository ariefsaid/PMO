import { QueryClient } from '@tanstack/react-query';
import { LIST_STALE_TIME } from './queryPolicies';

import { MAX_AGE_MS } from './queryPersistence';

// Shared singleton (ADR-0005, target-arch §9): lists are fresh 45s, retry once. Kept in memory as long as the device copy
// may live (24 h, ADR-0129), so a screen seen earlier in the day is still in the copy when the app reopens.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: LIST_STALE_TIME, gcTime: MAX_AGE_MS, retry: 1, refetchOnWindowFocus: false },
  },
});
