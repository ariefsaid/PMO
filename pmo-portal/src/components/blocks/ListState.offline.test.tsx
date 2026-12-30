import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { offlineFrame } from '@/src/auth/offlineFrame';
import { LoadingFallback } from '@/components/LoadingFallback';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import { ListState } from './ListState';

// #3201: while the frame shows the stored profile, each loading area says that it waits for a connection.
const locale = (code: 'en' | 'id') => setActiveLocale({ locale: code, numberLocale: code === 'id' ? 'id-ID' : 'en-US', timezone: 'UTC' });
afterEach(() => { act(() => offlineFrame.end()); locale('en'); });
const visible = (text: string) => screen.getAllByText(text).filter((el) => !el.classList.contains('sr-only'));

it.each([['en', 'Waiting for a connection…'], ['id', 'Menunggu koneksi…']] as const)('a loading section and a loading page say it at once (%s)', (code, copy) => {
  locale(code);
  render(<><ListState variant="loading" loadingLabel="Loading projects" /><LoadingFallback /></>);
  expect(screen.queryByText(copy)).toBeNull();
  act(() => offlineFrame.start());
  expect(visible(copy)).toHaveLength(2);
  expect(screen.queryByText('Loading projects')).toBeNull();
  act(() => offlineFrame.end());
  expect(screen.queryByText(copy)).toBeNull();
});

it('a section whose read has not started, and an empty one, do not say it', () => {
  act(() => offlineFrame.start());
  render(<><ListState variant="loading" waiting={false} /><ListState variant="empty" title="No projects" /></>);
  expect(screen.queryByText('Waiting for a connection…')).toBeNull();
});
