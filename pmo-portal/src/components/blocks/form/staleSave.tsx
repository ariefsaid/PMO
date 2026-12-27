import React from 'react';
import { useTranslation } from 'react-i18next';
import { queryClient } from '@/src/lib/queryClient';
import { Button } from '@/src/components/blocks/ActionButton';
import { parseRefusal, useRefusalText } from '@/src/lib/refusals';
import type { SubmitError } from './types';

/**
 * The refusal codes that mean "the record changed after you opened it" (#3797). A form that saves a record or a list from a
 * copy it opened shows these as a recoverable error: the typed values stay, and the person may reload. A new function that
 * refuses an older copy adds its code here and its sentence to `refusals.json` (en and id).
 */
export const STALE_REFUSAL_CODES: readonly string[] = ['SAV_CHANGED', 'PRG_STALE'];

export function isStaleRefusal(err: unknown): boolean {
  const code = parseRefusal(err)?.code;
  return code !== undefined && STALE_REFUSAL_CODES.includes(code);
}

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
