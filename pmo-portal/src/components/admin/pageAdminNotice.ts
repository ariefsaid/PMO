import { createContext, useContext } from 'react';

/** True when the settings page already shows the shared read-only notice. */
export const PageHasAdminNotice = createContext(false);

export function usePageAdminNotice() {
  return useContext(PageHasAdminNotice);
}
