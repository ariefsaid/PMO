import type { ComboboxOption } from './Combobox';

/** What a picker may know about a person. Every field but `id` is optional: a profile can lack a name, a worker a code. */
export interface PersonIdentity {
  id: string;
  name?: string | null;
  /** Staff code, when the source already returns it. */
  code?: string | null;
  /** Permitted context already loaded with the row: crew, job title, role, email. Shown in this order. */
  context?: ReadonlyArray<string | null | undefined>;
}

const clean = (v: string | null | undefined) => (v ?? '').trim();

/** The detail line that tells two people with one name apart: staff code, then each context part, joined by a middle dot. */
export function personSub(p: PersonIdentity): string | undefined {
  const parts = [clean(p.code), ...(p.context ?? []).map(clean)].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * ONE combobox option for a person (#3560). A missing name falls back to the caller's translated `fallbackName`, never to the id
 * or an invented name. The same detail is searchable, so typing a code or a crew finds the person. The caller keeps the id as the value.
 */
export function personOption(p: PersonIdentity, fallbackName: string): ComboboxOption {
  const label = clean(p.name) || fallbackName;
  const sub = personSub(p);
  return { value: p.id, label, sub, wrapLabel: true, searchTerms: sub ? sub.split(' · ') : undefined };
}

/** The text for a saved view or a button name: "Name · detail", the same words the option showed. */
export function personText(p: PersonIdentity, fallbackName: string): string {
  const sub = personSub(p);
  return sub ? `${clean(p.name) || fallbackName} · ${sub}` : clean(p.name) || fallbackName;
}
