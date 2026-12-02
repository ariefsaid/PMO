import React from 'react';
import { Link } from 'react-router';
import { Icon } from './icons';

/** The one look of a card's way out ("Open sales ›"), for any link component that takes a class. */
// The vendored library's small outline button: a way out reads as a control, not as blue text.
export const cardLinkClass = 'inline-flex min-h-7 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-control font-medium text-foreground shadow-[0_1px_2px_hsl(var(--surface-shadow))] transition-colors hover:bg-surface-hover pointer-coarse:min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
export const CardLinkChevron: React.FC = () => <Icon name="chev" className="size-4 text-muted-foreground" />;

/** A card header's link to the page that owns the card's facts. */
export const CardLink: React.FC<{ to: string; children: React.ReactNode; testId?: string }> = ({ to, children, testId }) => (
  <Link to={to} className={cardLinkClass} data-testid={testId}><span>{children}</span><CardLinkChevron /></Link>
);
