/**
 * Who a picker that assigns responsibility may offer (#3404).
 *
 * A disabled account is someone HR has marked as having left (#3291), so they are never offered
 * new work — but a person already named stays in the list, so an existing assignment never
 * disappears from the screen. The caller labels that one Inactive.
 */
export const hasLeft = (person: { status?: string | null }): boolean => person.status === 'disabled';

export function offerablePeople<T extends { id: string; status?: string | null }>(
  people: readonly T[],
  currentId?: string | null,
): T[] {
  return people.filter((person) => !hasLeft(person) || person.id === currentId);
}
