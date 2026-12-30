/**
 * A `t` that a helper takes as an argument: a key, the English text and, when the text has variables, their values.
 * Two call shapes, because i18next 26 types `t(key, text)` and `t(key, text, values)` apart and no longer takes values
 * that may be undefined.
 */
export type Translate = {
  (key: string, fallback: string): string;
  (key: string, fallback: string, values: Record<string, unknown>): string;
};
