import { RoutedApp, createAppRouter } from './App';
import { noteNavigation } from './src/lib/pwa';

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
