export type TimelineTone = 'neutral' | 'success' | 'warning' | 'info';

/** Colour the recorded status, never infer a status from a date or amount. */
export function timelineTone(status: string | null | undefined): TimelineTone {
  const value = status?.trim().toLowerCase() ?? '';
  if (['approved', 'paid', 'received', 'complete', 'completed'].includes(value)) return 'success';
  if (['submitted', 'requested', 'pending', 'waiting'].includes(value)) return 'warning';
  if (['note', 'raised', 'draft'].includes(value)) return 'info';
  return 'neutral';
}
