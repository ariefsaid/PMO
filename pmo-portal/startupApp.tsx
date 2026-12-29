import { RoutedApp, createAppRouter } from './App';
import { watchSignOutForFormDrafts } from './src/lib/formDraft/store';
import { noteNavigation } from './src/lib/pwa';

watchSignOutForFormDrafts(); // #3570: a sign-out on any screen removes the kept forms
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
