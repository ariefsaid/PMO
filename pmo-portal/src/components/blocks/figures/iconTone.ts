import type { Tone } from '@/src/components/blocks/tone';

/** Solid figure-role ink is paired with the card colour as its on-colour. */
export const ICON_TONE: Record<Tone, string> = {
  neutral: 'bg-hl-figure-neutral-ink',
  positive: 'bg-hl-figure-positive-ink',
  warning: 'bg-hl-figure-warning-ink',
  danger: 'bg-hl-figure-danger-ink',
  info: 'bg-hl-figure-info-ink',
  accent: 'bg-hl-figure-accent-ink',
};
