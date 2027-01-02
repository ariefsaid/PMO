import { scrollBehavior } from '@/src/lib/motion';

/** Where each section of the Materials tab starts, for the links that go to it. */
export const MATERIAL_SECTION = {
  stock: 'wo-material-stock',
  consumables: 'wo-material-consumables',
  equipment: 'wo-material-equipment',
  client: 'wo-material-client',
} as const;

/** What a person does to move the page or to go on with something else. */
const PERSON_ACTS = ['wheel', 'pointerdown', 'keydown'] as const;

/** Ends the hold on the part that was asked for before: only one part is kept in place. */
let release: (() => void) | undefined;

/**
 * Bring a part of the Materials tab into view and put the reading position on it. The parts above read their own data and can still
 * grow while the page moves, so the part is kept in its place until the person scrolls, presses or types.
 */
export function goToMaterialPart(part: HTMLElement | null): void {
  if (!part) return;
  release?.();
  part.tabIndex = -1;
  part.focus({ preventScroll: true });
  // Only the page scrolls: scrollIntoView also moves the app frame around it, which hides the phone's bottom bar.
  const page = part.closest('main');
  if (!page) return;
  const align = (behavior: ScrollBehavior) =>
    page.scrollBy?.({ top: part.getBoundingClientRect().top - page.getBoundingClientRect().top - 24, behavior });
  align(scrollBehavior());
  if (typeof ResizeObserver === 'undefined') return;

  let height = page.scrollHeight;
  const observer = new ResizeObserver(() => {
    if (!part.isConnected) { stop(); return; }
    if (page.scrollHeight === height) return;
    height = page.scrollHeight;
    align('instant');
  });
  const stop = () => {
    observer.disconnect();
    for (const action of PERSON_ACTS) window.removeEventListener(action, stop, true);
    if (release === stop) release = undefined;
  };
  release = stop;
  // The page itself keeps its height; what it holds grows.
  for (const content of page.children) observer.observe(content);
  for (const action of PERSON_ACTS) window.addEventListener(action, stop, { capture: true, passive: true });
}
