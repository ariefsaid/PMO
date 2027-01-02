import type { PaymentRequestSettings, PaymentRequestSettingsInput } from '@/src/lib/paymentRequests/contract';
import { TEXT_LIMITS } from '@/src/lib/paymentRequests/contract';

export const WIDTH_RANGE = { min: 1, max: 8 } as const;
/** What an Admin typed and has not saved. A missing key shows the stored value. */
export interface SettingsDraft { enabled?: boolean; prefix?: string; width?: string; next?: string }

const wholeNumber = (text: string): number | null => (/^\d{1,15}$/.test(text.trim()) ? Number(text) : null);

export type NumberProblem = 'prefix' | 'width' | 'next' | 'used';

/** The values on screen, what a save sends, and the first problem of the number. */
export function settingsOnScreen(stored: PaymentRequestSettings, draft: SettingsDraft): { enabled: boolean; prefix: string; width: string; next: string; example: string | null; changes: PaymentRequestSettingsInput; problem: NumberProblem | null } {
  const enabled = draft.enabled ?? stored.enabled;
  const prefix = draft.prefix ?? stored.number_prefix;
  const width = draft.width ?? String(stored.number_width);
  const next = draft.next ?? String(stored.next_number);
  const widthNumber = wholeNumber(width);
  const nextNumber = wholeNumber(next);
  const used = typeof stored.number_used === 'number' ? stored.number_used : null;
  const widthOk = widthNumber !== null && widthNumber >= WIDTH_RANGE.min && widthNumber <= WIDTH_RANGE.max;
  const problem: NumberProblem | null = prefix.length > TEXT_LIMITS.numberPrefix ? 'prefix' : !widthOk ? 'width' : nextNumber === null || nextNumber < 1 ? 'next'
    : used !== null && nextNumber <= used && nextNumber !== stored.next_number ? 'used' : null;
  const changes: PaymentRequestSettingsInput = {
    ...(enabled !== stored.enabled && { enabled }), ...(prefix !== stored.number_prefix && { numberPrefix: prefix }),
    ...(widthNumber !== null && widthNumber !== stored.number_width && { numberWidth: widthNumber }), ...(nextNumber !== null && nextNumber !== stored.next_number && { nextNumber }),
  };
  return { enabled, prefix, width, next, example: widthOk && nextNumber !== null ? numberText(prefix, widthNumber, nextNumber) : null, changes, problem };
}

/** A request number as the server writes it. */
export const numberText = (prefix: string, width: number, value: number): string => `${prefix}${String(value).padStart(width, '0')}`;
