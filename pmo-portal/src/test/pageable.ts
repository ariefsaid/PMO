/** A stand-in database answer that also takes the page calls of a paged read (`.order(…).range(…)`), as the real client does. */
export function pageable<T>(answer: T): Promise<Awaited<T>> {
  const query = Object.assign(Promise.resolve(answer), { order: () => query, range: () => query }) as Promise<Awaited<T>>;
  return query;
}
