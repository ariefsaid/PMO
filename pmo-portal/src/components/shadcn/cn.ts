import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The app's own font sizes (index.css --text-*). Unknown to tailwind-merge, `text-button` read as a
// colour and dropped a button's text colour (a small blue button got dark text).
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      rounded: [{ rounded: ['badge', 'card'] }],
      'font-size': [{ text: ['button', 'control', 'group', 'label', 'metric', 'page', 'section', 'support'] }],
    },
  },
});

/**
 * className joiner for the vendored shadcn/ReUI primitives. Unlike the app's own `cn` (`src/lib/ui/cn`, clsx only),
 * this merges conflicting Tailwind utilities, which those primitives rely on for `className` overrides.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
