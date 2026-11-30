import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  preload: vi.fn(),
  note: vi.fn(),
  subscribe: vi.fn(),
}));
vi.mock('./App', () => ({
  RoutedApp: () => <main>Routed app</main>,
  createAppRouter: () => ({ subscribe: state.subscribe }),
  preloadForPath: state.preload,
}));
vi.mock('./src/lib/pwa', () => ({ noteNavigation: state.note }));

it('preloads the opening path once and checks for updates only when the pathname changes', async () => {
  window.history.replaceState({}, '', '/projects');
  const { default: StartupApp } = await import('./startupApp');
  render(<StartupApp />);
  expect(screen.getByRole('main')).toHaveTextContent('Routed app');
  expect(state.preload).toHaveBeenCalledExactlyOnceWith('/projects');
  const onNavigate = state.subscribe.mock.calls[0][0];
  onNavigate({ location: { pathname: '/projects' } });
  expect(state.note).not.toHaveBeenCalled();
  onNavigate({ location: { pathname: '/approvals' } });
  expect(state.note).toHaveBeenCalledTimes(1);
  onNavigate({ location: { pathname: '/approvals' } });
  expect(state.note).toHaveBeenCalledTimes(1);
  window.history.replaceState({}, '', '/');
});
