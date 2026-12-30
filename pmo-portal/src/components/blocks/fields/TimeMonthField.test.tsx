/** TimeField and MonthField: the same rules as DateField. Typed entry is read, the neutral value goes out, the app language decides the format, a phone keeps the system picker. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';
import { MonthField } from './MonthField';
import { TimeField } from './TimeField';
import { BahasaProvider } from '@/test/bahasa';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { formatInstantTime, formatWallTime, instantToZonedDatetimeLocal } from '@/src/lib/format';

const Time = ({ initial = '', onValue }: { initial?: string; onValue?: (v: string) => void }) => {
  const [value, setValue] = useState(initial);
  return <TimeField label="At" value={value} onChange={(v) => { setValue(v); onValue?.(v); }} />;
};
const Month = ({ initial = '', onValue, min, max }: { initial?: string; onValue?: (v: string) => void; min?: string; max?: string }) => {
  const [value, setValue] = useState(initial);
  return <MonthField label="Period" value={value} min={min} max={max} onChange={(v) => { setValue(v); onValue?.(v); }} />;
};
const bahasa = () => setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' });
const stubPhone = () => {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  return () => { window.matchMedia = original; };
};

afterEach(() => { resetActiveLocale(); vi.restoreAllMocks(); });

describe('TimeField', () => {
  // One formatter cache serves every format, so a time shown in a field must never change how an instant is read.
  it('does not disturb the formatter that turns an instant into a wall time', () => {
    expect(formatWallTime('21:15')).toBe('21:15');
    expect(instantToZonedDatetimeLocal(new Date('2026-06-14T14:15:00Z'), 'Asia/Jakarta')).toBe('2026-06-14T21:15');
    expect(instantToZonedDatetimeLocal(new Date('2026-06-14T14:15:00Z'), 'UTC')).toBe('2026-06-14T14:15');
    expect(formatWallTime('21:15')).toBe('21:15');
  });

  const field = () => screen.getByLabelText('At') as HTMLInputElement;

  it('writes the time as a saved time is written, in English and Indonesian', () => {
    const { unmount } = render(<Time initial="07:00" />);
    expect(field()).toHaveValue('07:00');
    expect(formatWallTime('00:05')).toBe(formatInstantTime('2026-01-01T00:05:00Z'));
    unmount();
    bahasa();
    render(<BahasaProvider namespaces={['ui']}><Time initial="07:00" /></BahasaProvider>);
    expect(field()).toHaveValue('07.00');
    expect(formatWallTime('07:00')).toBe(formatInstantTime('2026-01-01T07:00:00Z'));
    expect(screen.getByRole('button', { name: 'Buka jam' })).toBeInTheDocument();
  });

  it.each([['7:05', '07:05'], ['07.05', '07:05'], ['0705', '07:05'], ['07:05 AM', '07:05'], ['7:05 pm', '19:05'], ['12 am', '00:00'], ['12:30 PM', '12:30']])('reads %s and sends %s', async (typed, sent) => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    render(<Time onValue={onValue} />);
    await user.type(field(), typed);
    await user.tab();
    expect(onValue).toHaveBeenLastCalledWith(sent);
  });

  it.each(['7', '24:00', '07:60', '13 pm', 'noon', '7 m'])('refuses %s, says so, and sends nothing', async (typed) => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    render(<Time onValue={onValue} />);
    await user.type(field(), typed);
    await user.tab();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a time like 07:30');
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(onValue).not.toHaveBeenCalled();
  });

  it('sends a complete neutral value at once, and an empty one when cleared', () => {
    const onValue = vi.fn();
    render(<Time onValue={onValue} />);
    fireEvent.change(field(), { target: { value: '16:30' } });
    expect(onValue).toHaveBeenLastCalledWith('16:30');
    fireEvent.change(field(), { target: { value: '' } });
    expect(onValue).toHaveBeenLastCalledWith('');
  });

  it('picks the hour, then the minute, from the keyboard', async () => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    render(<Time initial="07:00" onValue={onValue} />);
    await user.click(screen.getByRole('button', { name: 'Open clock' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '07' })).toHaveFocus());
    await user.keyboard('{ArrowRight}{Enter}');
    expect(onValue).toHaveBeenLastCalledWith('08:00');
    await user.click(screen.getByRole('button', { name: '45' }));
    expect(onValue).toHaveBeenLastCalledWith('08:45');
    await waitFor(() => expect(field()).toHaveFocus());
    expect(field()).toHaveValue('08:45');
  });

  it('keeps the system picker on a phone, in the app language so the browser names its parts in it', () => {
    const restore = stubPhone();
    bahasa();
    try {
      render(<Time initial="07:00" />);
      expect(field()).toHaveAttribute('lang', 'id-ID');
      expect(field()).toHaveAttribute('type', 'time');
      expect(field()).toHaveValue('07:00');
      expect(screen.queryByRole('button')).toBeNull();
    } finally { restore(); }
  });
});

describe('MonthField', () => {
  const field = () => screen.getByLabelText('Period') as HTMLInputElement;

  it('writes the month in the app language', () => {
    const { unmount } = render(<Month initial="2026-01" />);
    expect(field()).toHaveValue('January 2026');
    unmount();
    bahasa();
    render(<Month initial="2026-01" />);
    expect(field()).toHaveValue('Januari 2026');
  });

  it.each(['Aug 2026', 'Agustus 2026', '8/2026', '08-2026', '2026-08'])('reads %s', async (typed) => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    render(<Month onValue={onValue} />);
    await user.type(field(), typed);
    await user.tab();
    expect(onValue).toHaveBeenLastCalledWith('2026-08');
  });

  it('refuses a month that does not exist', async () => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    render(<Month onValue={onValue} />);
    await user.type(field(), '2026-13');
    await user.tab();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a month like November 2026');
    expect(onValue).not.toHaveBeenCalled();
  });

  it('holds the limits in the popover and says so for a typed month', async () => {
    const onValue = vi.fn();
    const user = userEvent.setup();
    render(<Month initial="2026-05" min="2025-11" max="2026-06" onValue={onValue} />);
    await user.click(screen.getByRole('button', { name: 'Open calendar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'May' })).toHaveFocus());
    expect(screen.getByRole('button', { name: 'Jul' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next year' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Previous year' }));
    expect(screen.getByRole('button', { name: 'Oct' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Nov' }));
    expect(onValue).toHaveBeenLastCalledWith('2025-11');
    fireEvent.change(field(), { target: { value: '2026-07' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Choose June 2026 or an earlier month');
  });

  it('keeps the system picker, with its limits, on a phone', () => {
    const restore = stubPhone();
    try {
      render(<Month initial="2026-05" max="2026-06" />);
      expect(field()).toHaveAttribute('type', 'month');
      expect(field()).toHaveAttribute('max', '2026-06');
      expect(field()).toHaveValue('2026-05');
    } finally { restore(); }
  });
});
