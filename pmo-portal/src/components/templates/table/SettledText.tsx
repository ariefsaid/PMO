import type React from 'react';
import { useUrlSearchInput } from '@/src/hooks/useListWorkingSet';

/**
 * Holds the text of an address-owned search box, so a keystroke re-renders the box and not the page.
 * `onSettled` runs once, after typing pauses. Change `key` to drop text that has not settled yet
 * (a Clear button must win over a pending write).
 */
export function SettledText({ value, onSettled, delayMs, children }: {
  value: string;
  onSettled: (next: string) => void;
  delayMs?: number;
  children: (text: string, setText: (next: string) => void) => React.ReactNode;
}) {
  const [text, setText] = useUrlSearchInput(value, onSettled, delayMs);
  return children(text, setText);
}
