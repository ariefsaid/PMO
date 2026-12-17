/**
 * #3486: how a user picker names an account. An invited account can have no name yet, so the picker
 * shows its email instead of a blank option, and a search matches the email as well as the name.
 */
export interface NamedAccount {
  full_name: string | null;
  email: string | null;
}

/** The account's name, or its email when it has no name. */
export const personLabel = (p: NamedAccount): string => p.full_name?.trim() || p.email?.trim() || '';

/** The extra search words for a picker option: the email, so either name or email finds the account. */
export const personSearchTerms = (p: NamedAccount): string[] | undefined => (p.email ? [p.email] : undefined);

/** A picker option for an account: its id, its label and its email as a search word. */
export const personOption = (p: NamedAccount & { id: string }) => ({ value: p.id, label: personLabel(p), searchTerms: personSearchTerms(p) });
