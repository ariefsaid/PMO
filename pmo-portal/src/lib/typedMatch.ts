/** The row a person typed the name of: names that start with the text come first. Nothing for an empty text. */
export function typedMatch<T>(rows: readonly T[], query: string, textOf: (row: T) => (string | null | undefined)[]): T | undefined {
  const typed = query.trim().toLowerCase();
  if (!typed) return undefined;
  const matches = (test: (text: string) => boolean) => rows.find((row) => textOf(row).some((text) => Boolean(text) && test(text!.toLowerCase())));
  return matches((text) => text.startsWith(typed)) ?? matches((text) => text.includes(typed));
}
