import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  preload: vi.fn(),
  note: vi.fn(),
  subscribe: vi.fn(),
  watchSignOut: vi.fn(),
}));
vi.mock('./App', () => ({
  RoutedApp: () => <main>Routed app</main>,
  createAppRouter: () => ({ subscribe: state.subscribe }),
  preloadForPath: state.preload,
}));
vi.mock('./src/lib/pwa', () => ({ noteNavigation: state.note }));
vi.mock('./src/lib/formDraft/store', () => ({ watchSignOutForFormDrafts: state.watchSignOut }));

it('checks for updates only when the pathname changes', async () => {
  window.history.replaceState({}, '', '/projects');
  const { default: StartupApp } = await import('./startupApp');
  render(<StartupApp />);
  expect(screen.getByRole('main')).toHaveTextContent('Routed app');
  const onNavigate = state.subscribe.mock.calls[0][0];
  onNavigate({ location: { pathname: '/projects' } });
  expect(state.note).not.toHaveBeenCalled();
  onNavigate({ location: { pathname: '/approvals' } });
  expect(state.note).toHaveBeenCalledTimes(1);
  onNavigate({ location: { pathname: '/approvals' } });
  expect(state.note).toHaveBeenCalledTimes(1);
  window.history.replaceState({}, '', '/');
});

it('removes kept forms at sign-out from the start, whatever screen the person is on (#3570)', async () => {
  vi.resetModules();
  await import('./startupApp');
  expect(state.watchSignOut).toHaveBeenCalledTimes(1);
});
