import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/src/components/blocks/Toast';
import type { StartSafetyDay } from '@/src/hooks/useSafetyDays';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';

/** Another person already filled in this part of a day that both people started at the same moment. */
export class EntryTakenError extends Error {}

/** The day an entry is written to. `joined`: another person had just started it, so it can already hold entries. */
export interface EntryDay { id: string; joined: boolean }

/**
 * Saves one entry of a safety day (#3858). A day that is not started is created first, then the entry is saved.
 * `save` says in a toast what happened and returns false when the entry was not saved, so the part keeps what was typed.
 */
export function useSaveEntry(dayId: string, start?: StartSafetyDay) {
  const { t } = useTranslation('safety');
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const save = async (savedText: string, write: (day: EntryDay) => Promise<unknown>): Promise<boolean> => {
    const starting = !dayId && start;
    setSaving(true);
    try {
      const day = starting ? await start() : { id: dayId, joined: false, first: false };
      await write(day);
      if (day.first) {
        toast(day.joined
          ? t('toast.joined', { defaultValue: 'Another person had already started this safety day · {{saved}}', saved: savedText })
          : t('toast.started', { defaultValue: 'Safety day started · {{saved}}', saved: savedText }), undefined, 'success');
      }
      return true;
    } catch (err) {
      const notSaved = t('toast.entryNotSaved', 'The entry was not saved');
      if (err instanceof EntryTakenError) { toast(notSaved, t('toast.entryTaken', 'Another person already recorded this. Check the day.'), 'warning'); return false; }
      const { headline, detail } = classifyMutationError(err);
      if (starting) toast(notSaved, detail ? joinSentences(headline, detail) : headline, 'warning');
      else toast(headline, detail, 'warning');
      return false;
    } finally { setSaving(false); }
  };
  return { save, saving };
}
