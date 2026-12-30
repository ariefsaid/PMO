import { scrollBehavior } from '@/src/lib/motion';

/** Where each section of the Materials tab starts, for the links that go to it. */
export const MATERIAL_SECTION = {
  stock: 'wo-material-stock',
  consumables: 'wo-material-consumables',
  equipment: 'wo-material-equipment',
  client: 'wo-material-client',
} as const;

/** Bring a part of the Materials tab into view and put the reading position on it. */
export function goToMaterialPart(part: HTMLElement | null): void {
  if (!part) return;
  part.tabIndex = -1;
  part.focus({ preventScroll: true });
  // Only the page scrolls: scrollIntoView also moves the app frame around it, which hides the phone's bottom bar.
  const page = part.closest('main');
  page?.scrollBy?.({ top: part.getBoundingClientRect().top - page.getBoundingClientRect().top - 24, behavior: scrollBehavior() });
}
