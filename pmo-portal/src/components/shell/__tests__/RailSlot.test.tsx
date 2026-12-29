/**
 * The rail loads on its own (#3534). The drawer opens at once and holds focus while the module is held,
 * the first destination takes focus on arrival only if the person has not moved it, a failed import leaves
 * a way to retry, and nothing but the rail's own slot waits.
 */
import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AppShell } from '../AppShell';
import { RailSlot } from '../RailSlot';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { CHUNK_RELOAD_SESSION_KEY } from '@/src/lib/chunkReload';

vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Executive', realRole: 'Executive' }) }));
vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({ data: {}, isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useUserViews', () => ({ useUserViews: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({ useHasTimesheetApprovalWork: () => ({ data: false }) }));
vi.mock('@/src/hooks/useWaitingForYou', () => ({ useApprovalsEntryOffered: () => false }));
vi.mock('../ApprovalsNavCount', () => ({ ApprovalsNavCount: () => null }));
vi.mock('@/src/hooks/useOverdueInvoiceCount', () => ({ useOverdueInvoiceCount: () => ({ isPending: true }) }));
vi.mock('@/src/auth/useIsOperator', () => ({ useIsOperator: () => false }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true, useBuiltInRoleKey: () => null }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => false }));

const SRC = resolve(__dirname, '../../..');
const specifiers = (rel: string) =>
  [...readFileSync(resolve(SRC, rel), 'utf8').matchAll(/^\s*(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]/gm)].map((m) => m[1]);

/** `downloads`: how many imports in a row fail once `fail` is called. A stale chunk fails its two retries too (#3332). */
function held(downloads = 1) {
  let release!: () => void;
  let fail!: (error: Error) => void;
  const gate = new Promise<void>((res, rej) => { release = res; fail = rej; });
  let calls = 0;
  const source = lazyWithPreload(async () => {
    calls += 1;
    if (calls <= downloads) await gate;
    const m = await import('../Rail');
    return { default: m.Rail };
  });
  return { source, release, fail, calls: () => calls };
}

function shell(source: ReturnType<typeof held>['source'], onClose = vi.fn()) {
  const tree = (
    <MemoryRouter initialEntries={['/']}>
      <button data-drawer-toggle>More</button>
      <AppShell
        rail={<RailSlot source={source} onNavigate={onClose} />}
        header={null}
        railOpen
        onCloseRail={onClose}
        drawerActions={<><button>Account</button><button>Help</button></>}
      >Content</AppShell>
    </MemoryRouter>
  );
  return { onClose, ...render(tree) };
}

beforeAll(async () => { await import('../Rail'); }); // the held import then settles on the gate alone

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), addEventListener() {}, removeEventListener() {} }));
});

describe('lazy rail in the drawer', () => {
  it('opens at once with a translated loading line and keeps Tab inside', async () => {
    const { source, release } = held();
    shell(source);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('status')).toHaveTextContent('Loading navigation…');
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    const user = userEvent.setup();
    await user.tab();
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await act(async () => { release(); });
  });

  it('keeps Tab on the dialog when nothing in it can take focus', async () => {
    const { source } = held();
    render(
      <MemoryRouter><AppShell rail={<RailSlot source={source} />} header={null} railOpen onCloseRail={() => {}}>x</AppShell></MemoryRouter>,
    );
    const dialog = screen.getByRole('dialog');
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    expect(dialog).toHaveFocus();
    await userEvent.setup().tab();
    expect(dialog).toHaveFocus();
  });

  it('closes on Escape while the module is held', async () => {
    const { source } = held();
    const { onClose } = shell(source);
    await userEvent.setup().keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('moves focus to the first destination on arrival when the person has not moved it', async () => {
    const { source, release } = held();
    shell(source);
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    await act(async () => { release(); });
    const dialog = screen.getByRole('dialog');
    const first = (await within(dialog).findAllByRole('link'))[0];
    expect(first).toHaveFocus();
    expect(within(dialog).queryByText('Loading navigation…')).not.toBeInTheDocument();
  });

  it('leaves focus alone on arrival when the person already moved it', async () => {
    const { source, release } = held();
    shell(source);
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    const dialog = screen.getByRole('dialog');
    const help = within(dialog).getByRole('button', { name: 'Help' });
    await userEvent.setup().tab(); // the person moves focus from the first control to the next
    expect(help).toHaveFocus();
    await act(async () => { release(); });
    await within(dialog).findAllByRole('link');
    expect(help).toHaveFocus();
  });

  it('shows a message and retries a failed import instead of an empty drawer', async () => {
    const { source, fail } = held();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    shell(source);
    await act(async () => { fail(new Error('Network down')); await new Promise((r) => setTimeout(r, 5)); });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Navigation did not load.');
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect((await within(dialog).findAllByRole('link')).length).toBeGreaterThan(0);
  });

  it('navigates from the arrived rail and closes the drawer', async () => {
    const { source, release } = held();
    const { onClose } = shell(source);
    await act(async () => { release(); });
    const link = (await within(screen.getByRole('dialog')).findAllByRole('link'))[0];
    await userEvent.setup().click(link);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('a failed rail import recovers (#3526)', () => {
  const STALE = 'Failed to fetch dynamically imported module: /assets/Rail-old.js';
  const reload = vi.fn();
  beforeEach(() => {
    sessionStorage.clear();
    reload.mockClear();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  async function failFirst(message: string) {
    const h = held(message === STALE ? 3 : 1);
    const view = shell(h.source);
    await act(async () => { h.fail(new Error(message)); await new Promise((r) => setTimeout(r, 5)); });
    const dialog = screen.getByRole('dialog');
    await within(dialog).findByRole('alert', undefined, { timeout: 3_000 });
    return { ...h, ...view, dialog };
  }

  it('Try again reloads the tab once for a stale chunk, and only on the press', async () => {
    const { dialog, calls } = await failFirst(STALE);
    expect(reload).not.toHaveBeenCalled();
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(CHUNK_RELOAD_SESSION_KEY)).toBe('1');
    expect(calls()).toBe(3);
  });

  it('after the one reload was used, a stale chunk retries in place and never reloads again', async () => {
    sessionStorage.setItem(CHUNK_RELOAD_SESSION_KEY, '1');
    const { dialog, calls } = await failFirst(STALE);
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(reload).not.toHaveBeenCalled();
    expect((await within(dialog).findAllByRole('link')).length).toBeGreaterThan(0);
    expect(calls()).toBe(4);
  });

  it('an unrelated failure retries in place and never reloads', async () => {
    const { dialog } = await failFirst('Network down');
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(reload).not.toHaveBeenCalled();
    expect((await within(dialog).findAllByRole('link')).length).toBeGreaterThan(0);
    expect(sessionStorage.getItem(CHUNK_RELOAD_SESSION_KEY)).toBeNull();
  });

  it('a later mount after a recovered failure shows the rail with no press', async () => {
    const { dialog, source, unmount } = await failFirst('Network down');
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Try again' }));
    await within(dialog).findAllByRole('link');
    unmount();
    shell(source);
    expect((await within(screen.getByRole('dialog')).findAllByRole('link')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a later mount after an unretried failure loads again by itself', async () => {
    const { source, unmount } = await failFirst('Network down');
    unmount();
    shell(source);
    expect((await within(screen.getByRole('dialog')).findAllByRole('link')).length).toBeGreaterThan(0);
  });

  it('keeps keyboard focus in the rail after Try again on a wide screen', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
    const h = held();
    render(<MemoryRouter><RailSlot source={h.source} /></MemoryRouter>);
    await act(async () => { h.fail(new Error('Network down')); await new Promise((r) => setTimeout(r, 5)); });
    const retry = screen.getByRole('button', { name: 'Try again' });
    retry.focus();
    await userEvent.setup().keyboard('{Enter}');
    const first = (await screen.findAllByRole('link'))[0];
    expect(document.activeElement).not.toBe(document.body);
    expect(first).toHaveFocus();
  });
});

describe('static boundary (#3534)', () => {
  it('the phone bar and the shell index load no rail module', () => {
    expect(specifiers('components/shell/PhoneNavBar.tsx')).not.toContain('./Rail');
    expect(specifiers('components/shell/index.ts')).not.toContain('./Rail');
    expect(specifiers('components/shell/navVisibility.ts').some((s) => s.includes('Rail'))).toBe(false);
  });

  it('App.tsx reaches the rail only through a dynamic import', () => {
    const app = readFileSync(resolve(SRC, '../App.tsx'), 'utf8');
    expect(specifiers('../App.tsx').some((s) => /shell\/Rail$/.test(s))).toBe(false);
    expect(app).toMatch(/lazyWithPreload\(\(\) => import\('@\/src\/components\/shell\/Rail'\)/);
  });

  it('Rail still exports the destination data its consumers import', async () => {
    const rail = await import('../Rail');
    const leaf = await import('../navVisibility');
    expect(rail.ALL_ITEMS).toBe(leaf.ALL_ITEMS);
    expect(rail.visibleNavItems).toBe(leaf.visibleNavItems);
  });
});
