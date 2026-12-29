const MAX = 80;

/** One line, cut at 80 characters, so a long note does not turn into a long button name. */
const short = (fact: string): string => {
  const chars = [...fact.replace(/\s+/g, ' ').trim()];
  return chars.length > MAX ? `${chars.slice(0, MAX).join('')}…` : chars.join('');
};

/**
 * The accessible name of a button that repeats on every row: "Delete: Kickoff call, 15 May" (#2085).
 * The visible action comes first, so a voice-control user can still say what they see.
 */
export const rowActionName = (action: string, ...facts: Array<string | null | undefined>): string => {
  const named = facts.map((fact) => short(fact ?? '')).filter(Boolean);
  return named.length > 0 ? `${action}: ${named.join(', ')}` : action;
};
