import { afterEach, describe, expect, it } from 'vitest';
import { PointerTracker } from '../dropTarget';

describe('PointerTracker', () => {
  const pointer = new PointerTracker();
  afterEach(() => pointer.stop());

  it('#3707: gives the pointer on the screen, also when the page scrolls under a held task', () => {
    pointer.start(new MouseEvent('mousedown', { clientX: 10, clientY: 100 }));
    expect(pointer.point).toEqual({ x: 10, y: 100 });
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 12, clientY: 300 }));
    window.dispatchEvent(new Event('scroll'));
    expect(pointer.point).toEqual({ x: 12, y: 300 });
  });

  it('stops following the pointer when the task is let go', () => {
    pointer.start(new MouseEvent('mousedown', { clientX: 1, clientY: 1 }));
    pointer.stop();
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 50, clientY: 50 }));
    expect(pointer.point).toEqual({ x: 1, y: 1 });
  });
});
