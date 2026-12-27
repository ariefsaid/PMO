import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { queryClient } from '@/src/lib/queryClient';
import { Button } from '@/src/components/blocks/ActionButton';
import { useRefusalLine, useRefusalText } from '@/src/lib/refusals';
import { isStaleRefusal } from '@/src/lib/staleRefusal';
import type { SubmitError } from './types';

export { STALE_REFUSAL_CODES, isStaleRefusal } from '@/src/lib/staleRefusal';

/**
 * For a form's save error: `(err, fallback) => SubmitError`. An older-copy refusal reads in the person's language, with a Reload
 * button, and the form stays open with its values. Reload refreshes the cached data (the app's one query client, so a form without a provider still works) and calls `onReload` (usually the form's close),
 * so the person reopens the record as it is now. Any other failure keeps the caller's own `fallback`.
 */
export function useStaleSaveError(onReload: () => void): (err: unknown, fallback: SubmitError) => SubmitError {
  const { t } = useTranslation('refusals');
  const refusal = useRefusalText();
  return (err, fallback) => {
    if (!isStaleRefusal(err)) return fallback;
    const { headline, detail } = refusal(err);
    return {
      headline,
      detail,
      action: (
        <Button type="button" variant="outline" size="sm" onClick={() => { void queryClient.invalidateQueries(); onReload(); }}>
          {t('SAV_RELOAD', 'Reload')}
        </Button>
      ),
    };
  };
}

/**
 * For a settings editor that shows the saved list until the first edit (#3797): the copy the person started from. `begin()` at every
 * edit fixes it at the first one, `ids` is what to send with the save, and `clear()` after a save or a reset starts the next copy.
 * A background refresh of the saved list does not move it, so a colleague's save is seen by the database, not hidden here.
 */
export function useOpenedIds(saved: readonly string[] | undefined) {
  const [opened, setOpened] = useState<readonly string[] | null>(null);
  return { ids: opened ?? saved, begin: () => setOpened((cur) => cur ?? saved ?? null), clear: () => setOpened(null) };
}

/**
 * `useStaleSaveError` for an editor with one line of error text (a settings page). An older-copy refusal reads in the person's
 * language and refreshes the cached data, so a reset shows the colleague's list; any other failure keeps the caller's `fallback`.
 */
export function useStaleSaveLine(): (err: unknown, fallback: string) => string {
  const line = useRefusalLine();
  return (err, fallback) => {
    if (!isStaleRefusal(err)) return fallback;
    void queryClient.invalidateQueries();
    return line(err);
  };
}
