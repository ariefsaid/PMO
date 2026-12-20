import { useState } from 'react';
import { useSettingsSaveBusy, useSettingsSaveEntry } from './settingsSaveContext';

/** Stage a scalar setting in Administration. Standalone controls keep their own write path. */
export function useSettingDraft<T extends boolean | string>(options: {
  value: T | undefined;
  editable: boolean;
  readFailed: boolean;
  busy: boolean;
  clearError: () => void;
  save: (value: T) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<T>();
  const saving = useSettingsSaveBusy();
  const { value, editable, readFailed, busy, clearError, save } = options;
  const dirty = draft !== undefined && draft !== value;
  const shared = useSettingsSaveEntry(editable || dirty ? {
    dirty,
    busy,
    invalid: !editable || readFailed || value === undefined,
    reset: () => { setDraft(undefined); clearError(); },
    save: async () => {
      if (!dirty) return;
      await save(draft);
      setDraft(undefined);
    },
  } : null);
  return {
    shared,
    disabled: !editable || saving || busy || readFailed || value === undefined,
    value: shared && dirty ? draft : value,
    stage(next: T) {
      clearError();
      setDraft(next === value ? undefined : next);
    },
  };
}
