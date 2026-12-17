/**
 * The account menu code is a separate chunk (#3534). These tests hold that chunk's import open, so the
 * first press happens while the code is still loading. The trigger must stay the same button, and the
 * press must open the menu the way a press on a loaded menu does.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const chunk = vi.hoisted(() => ({
  imports: 0,
  arrive: () => {},
  fail: (_reason: Error) => {},
  pending: Promise.resolve(),
}));
const signOut = vi.hoisted(() => vi.fn());

vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({ data: {} }) }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: 'Finance', realRole: 'Finance', canImpersonate: false, viewAs: vi.fn() }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', full_name: 'Ada Lovelace', org_id: 'org-1' }, role: 'Finance', signOut }),
}));
let unmount = () => {};
afterEach(() => { unmount(); signOut.mockClear(); });

/** A fresh module registry per test, so every test meets the chunk before it has loaded. */
async function mountCold() {
  chunk.imports = 0;
  chunk.pending = new Promise<void>((resolve, reject) => { chunk.arrive = resolve; chunk.fail = reject; });
  chunk.pending.catch(() => {});
  vi.resetModules();
  // Registered again for each test: the mock registry keeps the result of a factory that has already run.
  vi.doMock('../AccountMenu', async (importOriginal) => {
    chunk.imports += 1;
    await chunk.pending;
    return importOriginal();
  });
  process.env.RTL_SKIP_AUTO_CLEANUP = 'true';
  const { render, screen, waitFor } = await import('@testing-library/react');
  const { default: userEvent } = await import('@testing-library/user-event');
  const { MemoryRouter } = await import('react-router');
  const { DeferredAccountMenu } = await import('../DeferredAccountMenu');
  const view = render(
    <MemoryRouter>
      <button type="button">Before</button>
      <DeferredAccountMenu />
      <button type="button">After</button>
    </MemoryRouter>,
  );
  unmount = view.unmount;
  const trigger = screen.getByRole('button', { name: /account menu/i });
  return { screen, waitFor, user: userEvent.setup(), trigger };
}

describe('account menu: first press while its code is still loading', () => {
  it('a pointer press opens the menu on the same trigger once the code arrives', async () => {
    const { screen, user, trigger } = await mountCold();
    expect(chunk.imports).toBe(0);

    await user.click(trigger);
    expect(chunk.imports).toBe(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-busy', 'true');

    chunk.arrive();
    const menu = await screen.findByRole('menu');
    expect(screen.getAllByRole('button', { name: /account menu/i })).toEqual([trigger]);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).not.toHaveAttribute('aria-busy');
    expect(menu).toHaveTextContent('Ada Lovelace');
    expect(screen.getByRole('menuitem', { name: /profile & preferences/i })).toHaveAttribute('href', '/settings/profile');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(screen.getByRole('menuitem', { name: /sign out/i }));
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('a keyboard press lands focus on the first item, and Tab leaves in page order', async () => {
    const { screen, waitFor, user, trigger } = await mountCold();
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    chunk.arrive();
    const profile = await screen.findByRole('menuitem', { name: /profile & preferences/i });
    await waitFor(() => expect(profile).toHaveFocus());

    await user.tab();
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: 'After' })).toHaveFocus());

    trigger.focus();
    await user.keyboard('{Enter}');
    const reopened = await screen.findByRole('menu');
    // Shift+Tab must start inside the menu: wait for the keyboard open to move focus there.
    await waitFor(() => expect(reopened).toContainElement(document.activeElement as HTMLElement));
    await user.tab({ shift: true });
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('Tab from the trigger enters the menu when focus is back on the trigger with the menu open', async () => {
    const { screen, waitFor, user, trigger } = await mountCold();
    trigger.focus();
    await user.keyboard('{Enter}');
    chunk.arrive();
    const menu = await screen.findByRole('menu');
    await waitFor(() => expect(menu).toContainElement(document.activeElement as HTMLElement));

    trigger.focus();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    await user.tab();
    await waitFor(() => expect(menu).toContainElement(document.activeElement as HTMLElement));
    expect(screen.getByRole('menu')).toBe(menu);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('button', { name: /account menu/i })).toEqual([trigger]);

    // Leaving the menu still follows page order, and Escape still returns focus to the trigger.
    await user.tab();
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: 'After' })).toHaveFocus());

    trigger.focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    trigger.focus();
    await user.tab();
    await waitFor(() => expect(screen.getByRole('menu')).toContainElement(document.activeElement as HTMLElement));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it('Shift+Tab from the trigger closes the open menu and moves to the control before the trigger', async () => {
    const { screen, waitFor, user, trigger } = await mountCold();
    trigger.focus();
    await user.keyboard('{Enter}');
    chunk.arrive();
    // A keyboard press moves focus into the menu a moment after it renders. Wait for that, or the move can land after
    // trigger.focus() below, and Shift+Tab then starts inside the menu and ends on the trigger.
    const menu = await screen.findByRole('menu');
    await waitFor(() => expect(menu).toContainElement(document.activeElement as HTMLElement));

    trigger.focus();
    await user.tab({ shift: true });
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Before' })).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('a second press before the code arrives withdraws the first', async () => {
    const { screen, waitFor, user, trigger } = await mountCold();
    await user.click(trigger);
    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    chunk.arrive();
    await waitFor(() => expect(trigger).not.toHaveAttribute('aria-busy'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(await screen.findByRole('menu')).toBeInTheDocument();
  });

  it('moving focus away before the code arrives withdraws the press', async () => {
    const { screen, waitFor, user, trigger } = await mountCold();
    trigger.focus();
    await user.keyboard('{Enter}');
    await user.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();

    chunk.arrive();
    await waitFor(() => expect(trigger).not.toHaveAttribute('aria-busy'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();
  });

  it('a failed load reports it, keeps the trigger closed and reaches the stale-chunk guard', async () => {
    const { screen, user, trigger } = await mountCold();
    const rejected = vi.fn();
    window.addEventListener('unhandledrejection', rejected);
    try {
      await user.click(trigger);
      chunk.fail(new Error('chunk gone'));
      expect(await screen.findByRole('status')).toHaveTextContent('The account menu could not load.');
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(trigger).not.toHaveAttribute('aria-busy');
      expect(rejected).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('unhandledrejection', rejected);
    }
  });
});
