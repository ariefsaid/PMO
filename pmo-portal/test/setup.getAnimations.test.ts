import { describe, expect, it } from 'vitest';

describe('jsdom getAnimations shim', () => {
  it('is available only on Base UI scroll-area viewports', () => {
    const viewport = document.createElement('div');
    viewport.setAttribute('data-id', 'scroll-area-viewport');
    const popup = document.createElement('div');

    expect(viewport.getAnimations()).toEqual([]);
    expect(popup.getAnimations).toBeUndefined();
  });
});
