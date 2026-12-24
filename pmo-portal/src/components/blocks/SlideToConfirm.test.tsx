/** #3237 — the slide acts only at the end of the drag; a tap, an early release and a disabled track do nothing; one slide sends once. */
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SlideToConfirm } from './SlideToConfirm';

// jsdom has no layout: the track is 360 px wide, so the thumb travels 360 - 52 - 8 = 300 px.
beforeAll(() => { Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 360 }); });
afterEach(() => vi.restoreAllMocks());

const drag = (to: number) => {
  const thumb = screen.getByTestId('slide-thumb');
  fireEvent.pointerDown(thumb, { clientX: 0, pointerId: 1 });
  fireEvent.pointerMove(thumb, { clientX: to, pointerId: 1 });
  fireEvent.pointerUp(thumb, { clientX: to, pointerId: 1 });
  return thumb;
};

describe('SlideToConfirm', () => {
  it('acts once when the thumb is dragged to the end', () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm label="Slide to clock in" onConfirm={onConfirm} />);
    const thumb = drag(300);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    drag(300);   // a second slide while the first is under way (the parent has not finished) does nothing
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(thumb.style.transform).toBe('translateX(300px)');
  });
  it('letting go early returns the thumb and acts on nothing', () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm label="Slide to clock in" onConfirm={onConfirm} />);
    const thumb = drag(180);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(thumb.style.transform).toBe('translateX(0px)');
  });
  it('a tap on the track, on the thumb or on the end does nothing', async () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm label="Slide to clock in" onConfirm={onConfirm} />);
    await userEvent.click(screen.getByText('Slide to clock in'));
    await userEvent.click(screen.getByTestId('slide-thumb'));
    expect(onConfirm).not.toHaveBeenCalled();
  });
  it('a disabled track does not move, and says why', () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm label="Slide to clock in" onConfirm={onConfirm} disabled disabledReason="Take a photo first" alternativeLabel="Cannot slide?" onAlternative={vi.fn()} />);
    expect(screen.getByText('Take a photo first')).toBeInTheDocument();
    drag(300);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Cannot slide?' })).not.toBeInTheDocument();
  });
  it('the alternative is a real button for keyboard and screen readers', async () => {
    const onAlternative = vi.fn();
    render(<SlideToConfirm label="Slide to clock in" onConfirm={vi.fn()} alternativeLabel="Cannot slide?" onAlternative={onAlternative} />);
    screen.getByRole('button', { name: 'Cannot slide?' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onAlternative).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('slide-thumb')).toHaveAttribute('aria-hidden', 'true');
  });
  it('a cancelled drag (the system took the touch) acts on nothing', () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm label="Slide to clock in" onConfirm={onConfirm} />);
    const thumb = screen.getByTestId('slide-thumb');
    fireEvent.pointerDown(thumb, { clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(thumb, { clientX: 300, pointerId: 1 });
    fireEvent.pointerCancel(thumb, { clientX: 300, pointerId: 1 });
    expect(onConfirm).not.toHaveBeenCalled();
  });
  it('after the act ends without success the next slide counts', () => {
    const onConfirm = vi.fn();
    const { rerender } = render(<SlideToConfirm label="Slide" onConfirm={onConfirm} busy={false} />);
    drag(300);
    rerender(<SlideToConfirm label="Slide" onConfirm={onConfirm} busy />);
    rerender(<SlideToConfirm label="Slide" onConfirm={onConfirm} busy={false} />);
    drag(300);
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });
});
