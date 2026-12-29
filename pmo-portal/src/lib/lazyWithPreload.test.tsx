import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import { lazyWithPreload } from './lazyWithPreload';

afterEach(cleanup);

describe('lazyWithPreload', () => {
  const factory = vi.fn(() =>
    Promise.resolve({ default: () => <div>lazy content</div> }),
  );

  it('starts the import exactly once across repeated preload() calls (#1834)', () => {
    const Lazy = lazyWithPreload(factory);
    const first = Lazy.preload();
    const second = Lazy.preload();

    expect(factory).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    void first;
  });

  it('says when the module is here (#2148)', async () => {
    const Lazy = lazyWithPreload(factory);
    expect(Lazy.isLoaded()).toBe(false);
    const loading = Lazy.preload();
    expect(Lazy.isLoaded()).toBe(false);
    await loading;
    expect(Lazy.isLoaded()).toBe(true);
  });

  it('rendering after preload() reuses the in-flight import — no second import', async () => {
    const Lazy = lazyWithPreload(factory);
    void Lazy.preload();

    render(
      <React.Suspense fallback={<div>loading</div>}>
        <Lazy />
      </React.Suspense>,
    );

    await waitFor(() => expect(screen.getByText('lazy content')).toBeTruthy());
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('rendering without preload() still loads, through the same memoized import', async () => {
    const Lazy = lazyWithPreload(factory);
    render(
      <React.Suspense fallback={<div>loading</div>}>
        <Lazy />
      </React.Suspense>,
    );
    expect(screen.getByText('loading')).toBeTruthy();

    await waitFor(() => expect(screen.getByText('lazy content')).toBeTruthy());
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('preload() resolves with the module default', async () => {
    const Lazy = lazyWithPreload(factory);
    const loaded = await Lazy.preload();
    expect(typeof loaded.default).toBe('function');
  });

  it('a rejected import is not cached — the next preload() retries and resolves (#1834 follow-up)', async () => {
    const flaky = vi.fn()
      .mockImplementationOnce(() => Promise.reject(new Error('offline')))
      .mockImplementation(() => Promise.resolve({ default: () => <div>retried content</div> }));
    const Lazy = lazyWithPreload(flaky);

    await expect(Lazy.preload()).rejects.toThrow('offline');
    expect(flaky).toHaveBeenCalledTimes(1);

    // The memo was reset on rejection: the next preload() starts a FRESH import...
    const retried = Lazy.preload();
    await expect(retried).resolves.toHaveProperty('default');
    expect(flaky).toHaveBeenCalledTimes(2);

    // ...and once the retry resolves, memoization holds again — no third import.
    await Lazy.preload();
    expect(flaky).toHaveBeenCalledTimes(2);
  });
});

it('draws a part whose code is already loaded at once, with no placeholder pass (#3757)', async () => {
  const fallback = vi.fn();
  const Fallback = () => { fallback(); return <p>waiting</p>; };
  const Part = lazyWithPreload(async () => ({ default: () => <p>the part</p> }));
  await Part.preload();
  render(<React.Suspense fallback={<Fallback />}><Part /></React.Suspense>);
  expect(screen.getByText('the part')).toBeInTheDocument();
  expect(fallback).not.toHaveBeenCalled();
});

describe('a page part that fails to download (#3332)', () => {
  const failure = () => new TypeError('Failed to fetch dynamically imported module: /assets/Page-old.js');
  const page = { default: () => <p>the page</p> };
  const realLocation = window.location;
  const reload = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    reload.mockClear();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  });

  const show = (load: () => Promise<typeof page>) => {
    const Page = lazyWithPreload(load);
    render(<ErrorBoundary><React.Suspense fallback={<p>loading</p>}><Page /></React.Suspense></ErrorBoundary>);
  };
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  it('shows the page when the first import fails and the second passes', async () => {
    const load = vi.fn<() => Promise<typeof page>>().mockRejectedValueOnce(failure()).mockResolvedValue(page);
    show(load);
    await wait(0);
    expect(load).toHaveBeenCalledTimes(1); // it waits before it asks again
    expect(screen.getByText('loading')).toBeInTheDocument();
    await wait(5_000);
    expect(screen.getByText('the page')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('offers a reload after the last failure, and reloads only on the press', async () => {
    const load = vi.fn<() => Promise<typeof page>>().mockImplementation(() => Promise.reject(failure()));
    show(load);
    await wait(60_000);
    expect(load).toHaveBeenCalledTimes(3); // the first try and two retries, never more
    expect(screen.getByRole('alert')).toHaveTextContent('This page did not load');
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    const offer = screen.getByRole('button', { name: 'Reload' });
    expect(offer.closest('details')).toBeNull(); // the main action, not a hidden one
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/');
    expect(screen.getByText('Try again')).toBeInTheDocument();
    fireEvent.click(offer);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not repeat an import that failed for another reason', async () => {
    const load = vi.fn<() => Promise<typeof page>>().mockImplementation(() => Promise.reject(new Error('broken module')));
    show(load);
    await wait(60_000);
    expect(load).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
  });
});
