import { useRef, useState } from 'react';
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
  const [baseline, setBaseline] = useState<T>();
  const saving = useSettingsSaveBusy();
  const { value, editable, readFailed, busy, clearError, save } = options;
  const remoteChanged = draft !== undefined && baseline !== undefined && value !== undefined && value !== baseline;
  const dirty = draft !== undefined && (remoteChanged || draft !== value);
  const unavailable = !editable || readFailed || value === undefined || remoteChanged;
  const reset = () => {
    setDraft(undefined);
    setBaseline(undefined);
    clearError();
  };
  const latestRef = useRef({ dirty, editable, readFailed, value, remoteChanged, draft });
  latestRef.current = { dirty, editable, readFailed, value, remoteChanged, draft };
  const shared = useSettingsSaveEntry(editable || dirty ? {
    dirty,
    busy,
    invalid: unavailable,
    reset,
    save: async () => {
      const current = latestRef.current;
      if (!current.dirty || !current.editable || current.readFailed || current.value === undefined || current.remoteChanged || current.draft === undefined) return;
      await save(current.draft);
      setDraft(undefined);
      setBaseline(undefined);
    },
  } : null);
  return {
    shared,
    dirty,
    held: shared && dirty && !editable,
    remoteChanged,
    reset,
    disabled: unavailable || saving || busy,
    value: shared && editable && dirty ? draft : value,
    stage(next: T) {
      if (unavailable || saving || busy) return;
      clearError();
      const base = baseline ?? value;
      if (next === base) {
        setDraft(undefined);
        setBaseline(undefined);
        return;
      }
      setBaseline(base);
      setDraft(next);
    },
  };
}
