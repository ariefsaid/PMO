import { RoutedApp, createAppRouter, preloadForPath } from './App';
import { noteNavigation } from './src/lib/pwa';

// Download only the opening route. RequireAuth still decides access after identity resolves.
preloadForPath(window.location.pathname);
const router = createAppRouter();
let lastPath = window.location.pathname;
router.subscribe((state) => {
  if (state.location.pathname === lastPath) return;
  lastPath = state.location.pathname;
  noteNavigation();
});

export default function StartupApp() {
  return <RoutedApp router={router} />;
}
