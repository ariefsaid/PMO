import { clsx, type ClassValue } from 'clsx';

/**
 * The class joiner these parts used before they moved out of src/components/ui: classes are joined
 * and never merged. The library joiner (src/components/shadcn/cn) also drops a class that conflicts
 * with a later one, which would change the class string a caller's `className` produces. A part
 * move changes no render, so the figure parts keep this joiner.
 */
export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}
