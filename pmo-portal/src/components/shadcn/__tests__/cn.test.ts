import { describe, expect, it } from 'vitest';
import { cn } from '../cn';

describe('the library class joiner knows the app font sizes', () => {
  it('keeps a text colour beside an app font size (a small blue button keeps its white text)', () => {
    expect(cn('bg-primary text-primary-foreground', 'h-7 text-button')).toBe('bg-primary text-primary-foreground h-7 text-button');
  });
  it('still lets a later app font size replace an earlier one', () => {
    expect(cn('text-sm', 'text-control')).toBe('text-control');
  });
});
