import { createHash } from 'node:crypto';

/** A page proof revision derived from the actual imported page component source. */
export function componentSourceRevision(source) {
  return `sha256:${createHash('sha256').update(source).digest('hex')}`;
}
