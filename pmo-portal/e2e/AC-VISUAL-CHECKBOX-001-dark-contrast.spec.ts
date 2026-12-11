// @e2e-isolation: read-only — public /privacy nav + a computed-style read; no DB reads/writes.
import { test, expect } from '@playwright/test';

/**
 * AC-VISUAL-CHECKBOX-001 (Discover-pass IMPORTANT-5): the checkbox's rendered (computed-style,
 * real browser, real cascade) border color must clear WCAG 1.4.11's 3:1 non-text-contrast floor
 * against its actual page background, in DARK theme, while the control is genuinely INTERACTIVE
 * (not `disabled` — WCAG 1.4.11 explicitly exempts disabled controls, and a disabled Checkbox is
 * intentionally dimmed via `opacity-45`, which is a different, exempt case).
 *
 * This is the RENDERED companion to the static token-math unit test
 * (`src/components/ui/__tests__/checkboxBorderContrast.test.ts`, `AC-A11Y-CHECKBOX-001`), which
 * only re-derives the ratio from `index.css`'s source text — it cannot catch a drift between the
 * token FILE and what Tailwind/the browser actually paints (a broken `border-input` utility
 * mapping, a stale build, etc.). Per ADR-0010 this is a distinct AC (its own layer, e2e) rather
 * than a second owner of AC-A11Y-CHECKBOX-001.
 *
 * Runs on the 'consent' project (port 3100, analytics genuinely enabled) so the checkbox renders
 * in its INTERACTIVE 'active' state — the default chromium e2e lane has no valid PostHog key, so
 * the toggle would always render `disabled` (dimmed) there, which is the WRONG state to measure.
 */

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const srgb = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

function contrastRatio(rgb1: [number, number, number], rgb2: [number, number, number]): number {
  const l1 = relativeLuminance(rgb1);
  const l2 = relativeLuminance(rgb2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

test('AC-VISUAL-CHECKBOX-001: the dark-theme, interactive, unchecked checkbox border clears 3:1 against its real rendered background', async ({ page }) => {
  // Force dark BEFORE first paint (matches index.html's own no-flash bootstrap, which reads this
  // exact key) and ensure not-DNT / not-opted-out, so the toggle renders in its interactive
  // 'active' (undimmed) state.
  await page.addInitScript(() => {
    window.localStorage.setItem('theme', 'dark');
    window.localStorage.removeItem('pmo.analyticsOptOut');
  });
  await page.goto('/privacy');

  const box = page.getByRole('checkbox', { name: /usage analytics/i });
  await expect(box).not.toBeChecked(); // 'active' state renders unchecked — confirms we measured the right state
  await expect(box).not.toHaveAttribute('aria-disabled', 'true');

  // The browser paints colours as oklab or with transparency (the library checkbox has a 30% fill in dark
  // theme). A 1-pixel canvas turns each one into sRGB bytes; see-through layers are then laid over the first
  // solid background behind them, so the ratio is taken between what is actually painted.
  const { border, background, borderCss, backgroundCss } = await box.evaluate((el) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    const rgba = (css: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top: [number, number, number, number], under: [number, number, number]): [number, number, number] =>
      [0, 1, 2].map((i) => top[3] * top[i] + (1 - top[3]) * under[i]) as [number, number, number];
    const layers: [number, number, number, number][] = [];
    const css: string[] = [];
    for (let node: HTMLElement | null = el as HTMLElement; node; node = node.parentElement) {
      const c = getComputedStyle(node).backgroundColor;
      const v = rgba(c);
      if (v[3] === 0) continue;
      layers.push(v);
      css.push(c);
      if (v[3] === 1) break;
    }
    const base = layers.pop() ?? [255, 255, 255, 1];
    let bg: [number, number, number] = [base[0], base[1], base[2]];
    for (const layer of layers.reverse()) bg = over(layer, bg);
    const borderCss = getComputedStyle(el as HTMLElement).borderTopColor;
    return { border: over(rgba(borderCss), bg), background: bg, borderCss, backgroundCss: css.join(' over ') };
  });

  const ratio = contrastRatio(border, background);
  expect(ratio, `border ${borderCss} vs background ${backgroundCss} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3.0);
});
