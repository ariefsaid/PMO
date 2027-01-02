import { getDateLocale } from '@/src/lib/locale/activeLocale';

/** Joins the people who may decide: "you or Tono", because the first decision counts. */
export function formatOptions(names: readonly string[]): string {
  return new Intl.ListFormat(getDateLocale(), { type: 'disjunction' }).format(names);
}
