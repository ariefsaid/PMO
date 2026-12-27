import { vi } from 'vitest';

/** The row filters that a paged read added (`.eq(column, value)`). */
export const pageEq = vi.fn();

/** A stand-in database answer that also takes the page calls of a paged read (`.order(…).range(…)`), as the real client does. */
export function pageable<T>(answer: T): Promise<Awaited<T>> {
  const query = Object.assign(Promise.resolve(answer), {
    order: () => query, range: () => query, eq: (...args: unknown[]) => { pageEq(...args); return query; },
  }) as Promise<Awaited<T>>;
  return query;
}
