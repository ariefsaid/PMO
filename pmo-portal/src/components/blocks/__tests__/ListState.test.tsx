import { describe, it, expect, expectTypeOf, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { act } from 'react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

const analytics = vi.hoisted(() => ({ trackEmptyStateSeen: vi.fn() }));
vi.mock('@/src/lib/analytics', () => ({ trackEmptyStateSeen: analytics.trackEmptyStateSeen }));

import { InlineEmptyState, ListState, type ListStateProps } from '../ListState';
import enCommon from '../../../../public/locales/en/common.json';
import idCommon from '../../../../public/locales/id/common.json';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  resetActiveLocale();
});

describe('ListState', () => {
  it('renders an inline empty message without losing its content', () => {
    render(<InlineEmptyState>No activity logged yet.</InlineEmptyState>);
    expect(screen.getByText('No activity logged yet.')).toHaveClass('border-border', 'text-center');
  });
  it('partial: announces an incomplete result and keeps its recovery action available', async () => {
    const onLoadMore = vi.fn();
    render(
      <ListState
        variant="partial"
        title="50 loaded, more available"
        sub="Load more to see the rest."
        action={{ label: 'Load more', onClick: onLoadMore }}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('50 loaded, more available');
    expect(screen.getByText('Load more to see the rest.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(onLoadMore).toHaveBeenCalledOnce();
  });

  it('requires retry handlers for failed states and excludes them from loading and empty states', () => {
    expectTypeOf<Extract<ListStateProps, { variant: 'loading' }>['onRetry']>()
      .toBeNever();
    expectTypeOf<Extract<ListStateProps, { variant: 'empty' }>['onRetry']>()
      .toBeNever();
    expectTypeOf<Extract<ListStateProps, { variant: 'error' }>['onRetry']>()
      .toEqualTypeOf<() => void>();
    // @ts-expect-error a failed state must identify the read this retry recovers
    const failedReadWithoutRetry: ListStateProps = { variant: 'error', title: 'Could not load' };
    void failedReadWithoutRetry;
  });

  it('loading: renders skeleton rows + aria-busy', () => {
    render(<ListState variant="loading" />);
    const region = screen.getByTestId('liststate-loading');
    expect(region).toHaveAttribute('aria-busy', 'true');
    expect(region).toHaveAttribute('data-loading-feedback', 'section');
    expect(region.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
  });

  it.each([
    ['en', 'en-US', 'This section is taking longer than usual…'],
    ['id', 'id-ID', 'Bagian ini memerlukan waktu lebih lama dari biasanya…'],
  ] as const)('%s: tells the person when a section is still loading after five seconds', async (lng, numberLocale, expected) => {
    vi.useFakeTimers();
    setActiveLocale({ locale: lng, numberLocale, timezone: 'UTC' });
    const i18n = createInstance();
    await i18n.init({ lng, fallbackLng: false, resources: { [lng]: { translation: enCommon } } });
    render(<I18nextProvider i18n={i18n}><ListState variant="loading" shape="table" loadingRole="status" /></I18nextProvider>);
    expect(screen.queryByText(expected)).not.toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(4_999); });
    expect(screen.queryByText(expected)).not.toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(screen.getAllByText(expected)).toHaveLength(2);
    expect(screen.getAllByText(expected)[1]).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  describe('sustained wait (#3546 review)', () => {
    const slow = 'This section is taking longer than usual…';
    /** Stands in for the browser's size reports: a placeholder that is not rendered measures 0 by 0. */
    function stubSize() {
      let report: (width: number, height: number) => void = () => undefined;
      vi.stubGlobal('ResizeObserver', class {
        constructor(cb: (entries: Array<{ contentRect: { width: number; height: number } }>) => void) {
          report = (width, height) => cb([{ contentRect: { width, height } }]);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      });
      return (width: number, height: number) => act(async () => { report(width, height); });
    }
    const tick = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
    afterEach(() => vi.unstubAllGlobals());

    it('counts five seconds from the moment a hidden placeholder is shown, and announces once', async () => {
      vi.useFakeTimers();
      const size = stubSize();
      render(<ListState variant="loading" loadingRole="status" />);
      await size(0, 0);
      await tick(6_000);
      expect(screen.queryAllByText(slow)).toHaveLength(0);
      await size(320, 80);
      await tick(4_999);
      expect(screen.queryAllByText(slow)).toHaveLength(0);
      await tick(1);
      await size(320, 96);
      expect(screen.getAllByText(slow)).toHaveLength(2);
      expect(screen.getAllByText(slow)[1]).toHaveAttribute('aria-hidden', 'true');
      expect(screen.getAllByRole('status')).toHaveLength(1);
    });

    it('a placeholder hidden after the slow copy showed starts a new wait when shown again', async () => {
      vi.useFakeTimers();
      const size = stubSize();
      render(<ListState variant="loading" />);
      await tick(5_000);
      expect(screen.getAllByText(slow)).toHaveLength(2);
      await size(0, 0);
      await size(320, 80);
      expect(screen.queryAllByText(slow)).toHaveLength(0);
      await tick(5_000);
      expect(screen.getAllByText(slow)).toHaveLength(2);
    });

    it('starts no timer for a section whose read has not started', async () => {
      vi.useFakeTimers();
      render(<ListState variant="loading" waiting={false} />);
      expect(vi.getTimerCount()).toBe(0);
      await tick(10_000);
      expect(screen.queryAllByText(slow)).toHaveLength(0);
      expect(screen.getByTestId('liststate-loading')).toHaveAttribute('aria-busy', 'false');
    });

    it('keeps a hidden disabled placeholder out of the live status and busy state', async () => {
      vi.useFakeTimers();
      const size = stubSize();
      render(<ListState variant="loading" waiting={false} loadingRole="status" loadingAriaLabel="Loading comments" />);
      await size(0, 0);
      const region = screen.getByTestId('liststate-loading');
      expect(region).toHaveAttribute('aria-busy', 'false');
      expect(region).toHaveAttribute('aria-live', 'off');
      expect(region).not.toHaveAttribute('role');
      expect(vi.getTimerCount()).toBe(0);
      await tick(10_000);
      expect(screen.queryAllByText(slow)).toHaveLength(0);
    });

    it('drops the slow copy at once and counts again when the pending read changes', async () => {
      vi.useFakeTimers();
      const { rerender } = render(<ListState variant="loading" readKey="project-a" />);
      await tick(5_000);
      expect(screen.getAllByText(slow)).toHaveLength(2);
      rerender(<ListState variant="loading" readKey="project-b" />);
      expect(screen.queryAllByText(slow)).toHaveLength(0);
      await tick(4_999);
      expect(screen.queryAllByText(slow)).toHaveLength(0);
      await tick(1);
      expect(screen.getAllByText(slow)).toHaveLength(2);
    });
  });

  it('loading renders while the locale provider is not initialized yet', () => {
    const uninitializedI18n = createInstance();
    render(
      <I18nextProvider i18n={uninitializedI18n}>
        <React.Suspense fallback={<div data-testid="i18n-suspended">Waiting for locale</div>}>
          <ListState
            variant="loading"
            loadingRole="status"
            loadingAriaLabel="Authenticating…"
            loadingLabel="Authenticating…"
          />
        </React.Suspense>
      </I18nextProvider>,
    );

    expect(screen.queryByTestId('i18n-suspended')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Authenticating…' })).toHaveAttribute('aria-busy', 'true');
  });

  it('loading: keeps a named frame around the busy announcement', () => {
    render(<ListState variant="loading" framed frameTestId="stock-header-region" />);
    const frame = screen.getByTestId('stock-header-region');
    expect(frame).toContainElement(screen.getByTestId('liststate-loading'));
    expect(screen.getByTestId('liststate-loading')).toHaveAttribute('aria-busy', 'true');
  });

  it('loading: keeps a compact queue frame around its busy state', () => {
    render(<ListState variant="loading" rows={2} framed="compact" frameTestId="queue" />);
    expect(screen.getByTestId('queue')).toHaveClass('rounded-card', 'border-border/70');
    expect(screen.getByTestId('liststate-loading')).toHaveClass('p-0');
  });

  it('loading: distinguishes the frame identifier from the skeleton identifier', () => {
    render(<ListState variant="loading" framed frameTestId="outer" testId="inner" />);
    expect(screen.getByTestId('outer')).toContainElement(screen.getByTestId('inner'));
    expect(screen.getByTestId('inner')).toHaveAttribute('aria-busy', 'true');
  });

  it('loading: testId prop overrides the default liststate-loading testid', () => {
    render(<ListState variant="loading" testId="milestone-strip-skeleton" />);
    expect(screen.getByTestId('milestone-strip-skeleton')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByTestId('liststate-loading')).toBeNull();
  });

  it.each(['lines', 'table', 'cards', 'detail', 'chart'] as const)(
    'loading shape=%s keeps its busy announcement',
    (shape) => {
      render(<ListState variant="loading" shape={shape} />);
      const region = screen.getByTestId('liststate-loading');
      expect(region).toHaveAttribute('aria-busy', 'true');
      expect(region).toHaveAttribute('aria-live', 'polite');
      expect(screen.getByText('Loading…')).toBeInTheDocument();
    },
  );

  it('loadingRole=status keeps one busy status region that announces its loading copy', () => {
    render(
      <ListState
        variant="loading"
        shape="cards"
        loadingLabel="Loading files…"
        loadingRole="status"
      />,
    );
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(status).toHaveTextContent('Loading files…');
    expect(status).toHaveAttribute('aria-live', 'polite');
  });

  it('loadingAriaLabel preserves an explicit status name while retaining the loading copy', () => {
    render(
      <ListState
        variant="loading"
        loadingLabel="Loading…"
        loadingRole="status"
        loadingAriaLabel="Authenticating…"
      />,
    );
    expect(screen.getByRole('status', { name: 'Authenticating…' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('loading: loadingLabel replaces the announced copy for page/section loads', () => {
    render(<ListState variant="loading" loadingLabel="Loading project finances…" />);
    expect(screen.getByText('Loading project finances…')).toBeInTheDocument();
  });

  it('empty: renders icon tile, title, sub, and a LIVE (never disabled) populating action', async () => {
    const onAction = vi.fn();
    render(
      <ListState
        variant="empty"
        title="No projects yet"
        sub="Create your first project to get started."
        action={{ label: 'Clear filters', onClick: onAction }}
      />
    );
    expect(screen.getByText('No projects yet')).toBeInTheDocument();
    expect(screen.getByText('Create your first project to get started.')).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: 'Clear filters' });
    // E5: the empty-state action is always a live button — the disabled-CTA
    // anti-pattern can no longer be expressed (disabled/disabledTitle removed).
    expect(btn).not.toBeDisabled();
    await userEvent.click(btn);
    expect(onAction).toHaveBeenCalled();
  });

  it('empty: renders no action button when no action is supplied (teaching-only empty)', () => {
    render(<ListState variant="empty" title="No projects yet" sub="They will appear here." />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('error: role=alert, destructive title, and a Retry that calls onRetry', async () => {
    const onRetry = vi.fn();
    render(
      <ListState
        variant="error"
        title="Could not load projects"
        sub="Check your connection and try again."
        onRetry={onRetry}
      />
    );
    const alert = screen.getByRole('alert');
    expect(alert).toBeInTheDocument();
    expect(screen.getByText('Could not load projects')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('quiet error: the one line names what failed and its Retry re-runs the read', async () => {
    const onRetry = vi.fn();
    render(<ListState variant="error" title="Projects could not be loaded." onRetry={onRetry} quiet />);
    expect(screen.getByRole('alert')).toHaveTextContent('Projects could not be loaded.');
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('C1: an error object is not rendered in the error body', () => {
    const rawError = new Error('database response detail must stay internal');
    render(
      <ListState
        variant="error"
        title="Could not load projects"
        sub={rawError as unknown as React.ReactNode}
        onRetry={() => undefined}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load projects');
    expect(screen.queryByText(rawError.message)).not.toBeInTheDocument();
  });
});

describe('ListState: empty_state_seen analytics (2026-07-13 wiring plan)', () => {
  beforeEach(() => {
    analytics.trackEmptyStateSeen.mockClear();
  });

  it('fires empty_state_seen via the lazy facade on mount when stateId+role+module are all given', async () => {
    render(
      <ListState
        variant="empty"
        title="No companies yet"
        stateId="companies-empty"
        role="Admin"
        module="companies"
      />
    );
    await waitFor(() => {
      expect(analytics.trackEmptyStateSeen).toHaveBeenCalledWith('companies-empty', 'Admin', 'companies');
      expect(analytics.trackEmptyStateSeen).toHaveBeenCalledTimes(1);
    });
  });

  it('does NOT fire empty_state_seen when stateId/role/module are omitted (opt-in tracking)', () => {
    render(<ListState variant="empty" title="No companies yet" />);
    expect(analytics.trackEmptyStateSeen).not.toHaveBeenCalled();
  });

  it('does NOT fire empty_state_seen for the loading or error variants', () => {
    render(<ListState variant="loading" />);
    render(
      <ListState
        variant="error"
        title="Couldn't load"
        onRetry={() => undefined}
        stateId="companies-error"
        role="Admin"
        module="companies"
      />
    );
    expect(analytics.trackEmptyStateSeen).not.toHaveBeenCalled();
  });

  it('O18: an error that is the whole page can carry the level-one heading', () => {
    render(<ListState variant="error" titleAsPageHeading title="This project could not be loaded." onRetry={() => undefined} />);
    expect(screen.getByRole('heading', { level: 1, name: 'This project could not be loaded.' })).toBeInTheDocument();
  });
});

describe('ListState: an error with its Retry says "try again" once', () => {
  async function renderIn(lng: 'en' | 'id', sub: string) {
    const i18n = createInstance();
    await i18n.init({ lng, fallbackLng: false, resources: { en: { translation: enCommon }, id: { translation: idCommon } } });
    render(<I18nextProvider i18n={i18n}><ListState variant="error" title="x" sub={sub} onRetry={() => undefined} /></I18nextProvider>);
    return screen.getByRole('alert').textContent ?? '';
  }

  it.each([
    ['en', 'The list below is unaffected. Try again.', /retry|try again/gi, 'The list below is unaffected.'],
    ['en', 'The request failed. Check your connection and try again.', /retry|try again/gi, 'Check your connection.'],
    ['id', 'Daftar di bawah tidak terpengaruh. Coba lagi.', /coba lagi/gi, 'Daftar di bawah tidak terpengaruh.'],
    ['id', 'Permintaan gagal. Periksa koneksi Anda dan coba lagi.', /coba lagi/gi, 'Periksa koneksi Anda.'],
  ] as const)('%s: "%s" reads the retry word once, on the Retry action', async (lng, sub, word, kept) => {
    const text = await renderIn(lng, sub);
    expect(text.match(word)).toHaveLength(1);
    expect(text).toContain(kept);
    expect(screen.getByRole('button', { name: lng === 'en' ? 'Retry' : 'Coba lagi' })).toBeInTheDocument();
  });
});
