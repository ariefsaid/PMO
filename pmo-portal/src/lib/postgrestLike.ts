/** A LIKE contains pattern quoted for one value inside a PostgREST OR filter. */
export function likeAny(value: string): string {
  // PostgREST removes one escape layer when decoding the quoted value.
  return '"' + likeContains(value).replace(/[\\"]/g, '\\$&') + '"';
}

/** Contains pattern for direct `.ilike(column, pattern)`, without OR grammar quotes. */
export function likeContains(value: string): string {
  return `%${value.replace(/[\\%_]/g, '\\$&')}%`;
}
