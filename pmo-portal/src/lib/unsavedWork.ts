import { useEffect, useRef } from 'react';

/**
 * Which forms hold edits that are not saved yet. The app update path (src/lib/pwa.ts) reads this so a new
 * release never replaces the page under someone who is mid-entry (#3027).
 */
const dirty = new Set<symbol>();
const listeners = new Set<() => void>();

const emit = (): void => listeners.forEach((l) => l());

export function hasUnsavedWork(): boolean {
  return dirty.size > 0;
}

/** Calls `listener` whenever unsaved work appears or clears. Returns the unsubscribe. */
export function onUnsavedWorkChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A form calls this with its dirty flag; the mark clears on save, reset or unmount. */
export function useRegisterUnsavedWork(isDirty: boolean): void {
  const token = useRef<symbol>(Symbol('unsaved-work'));
  useEffect(() => {
    const mark = token.current;
    if (!isDirty) return undefined;
    dirty.add(mark);
    emit();
    return () => {
      dirty.delete(mark);
      emit();
    };
  }, [isDirty]);
}
