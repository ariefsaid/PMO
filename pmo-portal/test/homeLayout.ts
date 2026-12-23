import { beforeEach } from 'vitest';
import type { HomeLayout } from '@/src/hooks/useHomeLayout';

/** Pin the per-device home layout for every test in the calling file (a home test describes one arrangement). */
export function pinHomeLayout(layout: HomeLayout) {
  beforeEach(() => localStorage.setItem('home-layout', layout));
}

/** The page's hidden-figures line now names each figure, its reason and the fix link in the line itself: nothing to open. Kept so callers read the same. */
export async function openHiddenReasons() {
  const { screen } = await import('@testing-library/react');
  screen.getByTestId('figures-hidden');
}
