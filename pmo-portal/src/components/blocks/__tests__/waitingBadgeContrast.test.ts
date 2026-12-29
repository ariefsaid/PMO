import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * #2552: the "Requested" label (the waiting tone) must stay readable while the pointer is on its row. The row changes
 * colour behind the badge, so a see-through badge loses contrast. Values are read from index.css.
 */
type Rgb = [number, number, number];
type Paint = { rgb: Rgb; alpha: number };

const css = readFileSync(join(__dirname, '..', '..', '..', '..', 'index.css'), 'utf8');
const blockOf = (selector: string) => {
  const start = css.indexOf(selector);
  return css.slice(start, css.indexOf('\n}', start));
};
const root = blockOf(':root {');
const themes = { light: [root], dark: [blockOf('.dark {'), root] };

const toRgb = (h: number, s: number, l: number): Rgb => {
  const k = (n: number) => (n + h / 30) % 12;
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => l / 100 - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)];
};
const paint = (blocks: string[], name: string): Paint => {
  const value = blocks.map((block) => new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'm').exec(block)?.[1]).find(Boolean);
  if (!value) throw new Error(`--${name} is not in index.css`);
  const alpha = /\/\s*([\d.]+)%/.exec(value);
  const link = /^var\(--([\w-]+)\)/.exec(value);
  const base = link ? paint(blocks, link[1]) : { rgb: toRgb(...(value.match(/[\d.]+/g)!.slice(0, 3).map(Number) as Rgb)), alpha: 1 };
  return { rgb: base.rgb, alpha: alpha ? Number(alpha[1]) / 100 : base.alpha };
};
const over = (top: Paint, under: Rgb): Rgb => top.rgb.map((v, i) => v * top.alpha + under[i] * (1 - top.alpha)) as Rgb;
const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

describe('waiting badge contrast', () => {
  it.each(['light', 'dark'] as const)('%s: stays at 4.5 to 1 or more at rest, on a hovered row and on a selected row', (theme) => {
    const blocks = themes[theme];
    const card = paint(blocks, 'card').rgb;
    const muted = paint(blocks, 'muted');
    const rows: Record<string, Rgb> = {
      rest: card,
      'table row hover (muted 50%)': over({ ...muted, alpha: 0.5 }, card),
      'solid muted': muted.rgb,
      'surface hover': paint(blocks, 'surface-hover').rgb,
      'surface selected': paint(blocks, 'surface-selected').rgb,
    };
    for (const [name, behind] of Object.entries(rows)) {
      const ratio = contrast(paint(blocks, 'hl-badge-warning-ink').rgb, over(paint(blocks, 'hl-badge-warning'), behind));
      expect(ratio, `${theme}, ${name}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
