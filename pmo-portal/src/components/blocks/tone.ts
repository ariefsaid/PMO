/** The six highlight tones. Each one maps to the `--hl-*` roles in index.css, never to a colour of its own. */
export type Tone = 'neutral' | 'positive' | 'warning' | 'danger' | 'info' | 'accent';

// A badge is a light fill, a thin border of the same hue and the tone's ink; the caller adds `border`.
// Class names are written whole so Tailwind finds them.
export const BADGE_TONE: Record<Tone, string> = {
  neutral: 'border-hl-badge-neutral-line bg-hl-badge-neutral text-hl-badge-neutral-ink',
  positive: 'border-hl-badge-positive-line bg-hl-badge-positive text-hl-badge-positive-ink',
  warning: 'border-hl-badge-warning-line bg-hl-badge-warning text-hl-badge-warning-ink',
  danger: 'border-hl-badge-danger-line bg-hl-badge-danger text-hl-badge-danger-ink',
  info: 'border-hl-badge-info-line bg-hl-badge-info text-hl-badge-info-ink',
  accent: 'border-hl-badge-accent-line bg-hl-badge-accent text-hl-badge-accent-ink',
};

export const FIGURE_TONE: Record<Tone, string> = {
  neutral: 'bg-hl-figure-neutral text-hl-figure-neutral-ink',
  positive: 'bg-hl-figure-positive text-hl-figure-positive-ink',
  warning: 'bg-hl-figure-warning text-hl-figure-warning-ink',
  danger: 'bg-hl-figure-danger text-hl-figure-danger-ink',
  info: 'bg-hl-figure-info text-hl-figure-info-ink',
  accent: 'bg-hl-figure-accent text-hl-figure-accent-ink',
};

export const VARIANCE_TONE: Record<Tone, string> = {
  neutral: 'bg-hl-variance-neutral text-hl-variance-neutral-ink',
  positive: 'bg-hl-variance-positive text-hl-variance-positive-ink',
  warning: 'bg-hl-variance-warning text-hl-variance-warning-ink',
  danger: 'bg-hl-variance-danger text-hl-variance-danger-ink',
  info: 'bg-hl-variance-info text-hl-variance-info-ink',
  accent: 'bg-hl-variance-accent text-hl-variance-accent-ink',
};

export const BAR_TONE: Record<Tone, string> = {
  neutral: 'bg-hl-bar-neutral',
  positive: 'bg-hl-bar-positive',
  warning: 'bg-hl-bar-warning',
  danger: 'bg-hl-bar-danger',
  info: 'bg-hl-bar-info',
  accent: 'bg-hl-bar-accent',
};

export const DOT_TONE: Record<Tone, string> = {
  neutral: 'bg-hl-dot-neutral',
  positive: 'bg-hl-dot-positive',
  warning: 'bg-hl-dot-warning',
  danger: 'bg-hl-dot-danger',
  info: 'bg-hl-dot-info',
  accent: 'bg-hl-dot-accent',
};
