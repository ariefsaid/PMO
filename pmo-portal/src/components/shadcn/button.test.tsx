import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from './button';

const css = readFileSync('index.css', 'utf8');

function token(block: 'light' | 'dark', name: string): number[] {
  const start = block === 'light' ? css.indexOf(`--${name}:`) : css.indexOf(`--${name}:`, css.indexOf('--background: 240 10% 3.9%'));
  const m = css.slice(start).match(new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`));
  return [Number(m![1]), Number(m![2]), Number(m![3])];
}
const rgb = ([h, s, l]: number[]) => {
  s /= 100; l /= 100;
  const a = s * Math.min(l, 1 - l);
  const k = (n: number) => (n + h / 30) % 12;
  return [0, 8, 4].map((n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))));
};
const lum = (c: number[]) => {
  const [r, g, b] = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v * (1 - t) + b[i] * t);

describe('shadcn Button primary hover', () => {
  it('does not fade the fill into the page on hover', () => {
    render(<Button>Save</Button>);
    const cls = screen.getByRole('button', { name: 'Save' }).className;
    expect(cls).not.toContain('hover:bg-primary/80');
    expect(cls).toContain('hover:bg-[color-mix(in_oklch,var(--color-primary),var(--color-foreground)_10%)]');
  });

  it.each(['light', 'dark'] as const)('keeps 4.5:1 text contrast on hover in %s mode', (mode) => {
    const fill = rgb(token(mode, 'primary'));
    const text = rgb(token(mode, 'primary-foreground'));
    const hover = mix(fill, rgb(token(mode, 'foreground')), 0.1);
    expect(ratio(hover, text)).toBeGreaterThanOrEqual(4.5);
  });

  it('the old fade failed 4.5:1 in both modes', () => {
    for (const mode of ['light', 'dark'] as const) {
      const faded = mix(rgb(token(mode, 'background')), rgb(token(mode, 'primary')), 0.8);
      expect(ratio(faded, rgb(token(mode, 'primary-foreground')))).toBeLessThan(4.5);
    }
  });
});
