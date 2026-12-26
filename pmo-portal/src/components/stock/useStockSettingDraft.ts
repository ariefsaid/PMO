import { useState } from 'react';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';

/**
 * One independently saved row, so a failed write can be retried without repeating successful rows. The screen passes
 * `errorText` (`useStockErrorText`) once: a list of hundreds of rows must not prepare it per row (#3757).
 */
export function useStockSettingDraft<T>(stored: T | undefined, enabled: boolean, write: (value: T) => Promise<unknown>, refresh: () => Promise<unknown>, errorText: (err: unknown) => string) {
  const [draft, setDraft] = useState<{ value: T } | null>(null);
  const [error, setError] = useState('');
  const dirty = enabled && draft !== null && draft.value !== stored;
  useSettingsSaveEntry(enabled ? {
    dirty,
    reset: () => { setDraft(null); setError(''); },
    save: async () => {
      if (!dirty || !draft) return;
      try { await write(draft.value); await refresh(); setDraft(null); setError(''); }
      catch (e) { setError(errorText(e)); throw e; }
    },
  } : null);
  return { value: draft?.value ?? stored, dirty, error, set: (value: T) => { setDraft({ value }); setError(''); } };
}
