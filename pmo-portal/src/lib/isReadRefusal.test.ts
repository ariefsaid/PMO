import { describe, expect, it } from 'vitest';
import { AppError } from './appError';
import { isReadRefusal } from './isReadRefusal';

describe('isReadRefusal (#3845)', () => {
  it.each([
    ['the database refusal', new AppError('permission denied', '42501')],
    ['an HTTP 403 status', { status: 403 }],
    ['an HTTP 403 code', new AppError('forbidden', '403')],
  ])('%s is a refusal', (_label, error) => expect(isReadRefusal(error)).toBe(true));

  it.each([
    ['a server fault', { status: 500 }],
    ['a statement timeout', new AppError('canceling statement', '57014')],
    ['a browser timeout', new DOMException('timed out', 'TimeoutError')],
    ['no error', null],
    ['nothing', undefined],
    ['a text', '42501'],
  ])('%s is not a refusal', (_label, error) => expect(isReadRefusal(error)).toBe(false));
});
