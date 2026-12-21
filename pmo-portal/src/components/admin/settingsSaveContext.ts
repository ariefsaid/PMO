import { createContext, useContext, useLayoutEffect, useId } from 'react';

export interface SaveEntry {
  dirty: boolean;
  count?: number;
  invalid?: boolean;
  busy?: boolean;
  reset?: () => void;
  save: () => Promise<unknown>;
}

export interface SettingsSaveContextValue {
  entries: Map<string, SaveEntry>;
  administration: boolean;
  guard: (leave: () => void) => void;
  register: (id: string, entry: SaveEntry | null) => void;
  saving: boolean;
  error: boolean;
  dismissError: () => void;
  saveAll: () => Promise<void>;
  resetAll: () => void;
}

export const SettingsSaveContext = createContext<SettingsSaveContextValue | null>(null);

/** Registers the existing mutation for the page Save; editing never writes. */
export function useSettingsSaveEntry(entry: SaveEntry | null): boolean {
  const context = useContext(SettingsSaveContext);
  const id = useId();
  const register = context?.register;
  useLayoutEffect(() => { register?.(id, entry); });
  useLayoutEffect(() => () => register?.(id, null), [register, id]);
  return context !== null;
}

export function useSettingsSaveDirty(): boolean {
  const context = useContext(SettingsSaveContext);
  return context ? [...context.entries.values()].some((entry) => entry.dirty) : false;
}

/** Prevent edits while a page save is processing its captured draft values. */
export function useSettingsSaveBusy(): boolean {
  return useContext(SettingsSaveContext)?.saving ?? false;
}
