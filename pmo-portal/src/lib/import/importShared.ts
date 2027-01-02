import type { TFunction } from 'i18next';
import type { ImportField } from './types';

type Cells = Record<string, string>;

export const labelOf = (t: TFunction | undefined) => (key: string, fallback: string) => (t ? String(t(key, fallback)) : fallback);
export const fillOf = (t: TFunction | undefined) => (key: string, fallback: string, values: Record<string, string | number>) => (t ? String(t(key, fallback, values)) : fallback);
export const orNull = (raw: string | undefined) => (raw ?? '').trim() || null;

/** Small calls retain progress when a payment import is interrupted. */
export const PAYMENT_IMPORT_ROWS_PER_CALL = 200;

/** Field with a validator that only checks one cell; its aliases carry the other language's label. */
export function makeField<Input>(
  key: string, label: string, required: boolean, validate: (raw: string) => string | null, extra: Partial<ImportField<Input>> = {},
): ImportField<Input> {
  return { key, label, required, validate, ...extra } as unknown as ImportField<Input>;
}

export const requiredText = (message: string, max: number, tooLong: string) => (raw: string): string | null => {
  const v = raw.trim();
  if (v === '') return message;
  return v.length > max ? tooLong : null;
};

const NOTHING_NEW = 'Every row is already there.';
const UNAVAILABLE = 'Could not check which records already exist.';

/** `existingKeys` for a descriptor that has no `t`: the keys are read when the preview opens, the sentences are plain English. */
export function existingBy<Input>(
  load: () => Promise<Iterable<string>>, keyOf: (cells: Cells) => string, alreadyThere: string,
): NonNullable<import('./types').ImportDescriptor<Input>['existingKeys']> {
  return { load, keyOf, alreadyThere, unavailable: UNAVAILABLE, nothingNew: NOTHING_NEW };
}

/** The shared key text: trimmed, lower case. */
export const keyText = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/** Existing-key check shared by every new descriptor: re-importing the same file reports every row as already there. */
export function keyedAlready<Input>(
  load: () => Promise<Iterable<string>>, field: string,
  words: { alreadyThere: string; unavailable: string; nothingNew: string },
): NonNullable<import('./types').ImportDescriptor<Input>['existingKeys']> {
  return {
    load: async () => [...(await load())].map((k) => k.trim().toLowerCase()),
    keyOf: (c: Cells) => (c[field] ?? '').trim().toLowerCase(),
    ...words,
  };
}
