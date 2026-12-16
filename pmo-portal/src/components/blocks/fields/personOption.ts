import type { ComboboxOption } from './Combobox';

/** What a picker may know about a person. Every field but `id` is optional: a profile can lack a name, a worker a code. */
export interface PersonIdentity {
  id: string;
  name?: string | null;
  /** Account email. A profile with no saved name (an invitation saved before #3486) is named by it, and it is searchable. */
  email?: string | null;
  /** Staff code, when the source already returns it. */
  code?: string | null;
  /** Permitted context already loaded with the row: crew, job title, role, email. Shown in this order. */
  context?: ReadonlyArray<string | null | undefined>;
}

const clean = (v: string | null | undefined) => (v ?? '').trim();

/** The detail line that tells two people with one name apart: staff code, then each context part, joined by a middle dot. */
export function personSub(p: PersonIdentity): string | undefined {
  // The email is the label when there is no name; with a name it is the first detail, so two people with one name stay apart.
  const parts = [clean(p.code), clean(p.name) ? clean(p.email) : '', ...(p.context ?? []).map(clean)].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * ONE combobox option for a person (#3560). A missing name falls back to the caller's translated `fallbackName`, never to the id
 * or an invented name. The same detail is searchable, so typing a code or a crew finds the person. The caller keeps the id as the value.
 */
export function personOption(p: PersonIdentity, fallbackName: string): ComboboxOption {
  const label = clean(p.name) || clean(p.email) || fallbackName;
  const sub = personSub(p);
  const terms = [...(sub ? sub.split(' · ') : []), clean(p.email)].filter(Boolean);
  return { value: p.id, label, sub, wrapLabel: true, searchTerms: terms.length ? [...new Set(terms)] : undefined };
}

/** The text for a saved view or a button name: "Name · detail", the same words the option showed. */
export function personText(p: PersonIdentity, fallbackName: string): string {
  const sub = personSub(p);
  const label = clean(p.name) || clean(p.email) || fallbackName;
  return sub ? `${label} · ${sub}` : label;
}
