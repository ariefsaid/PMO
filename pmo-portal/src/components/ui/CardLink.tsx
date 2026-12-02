import React from 'react';
import { Link } from 'react-router';
import { Icon } from './icons';

/** The one look of a card's way out ("Open sales ›"), for any link component that takes a class. */
export const cardLinkClass = 'inline-flex items-center gap-1 text-control font-medium text-primary-text hover:underline pointer-coarse:min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
export const CardLinkChevron: React.FC = () => <Icon name="chev" className="size-4" />;

/** A card header's link to the page that owns the card's facts. */
export const CardLink: React.FC<{ to: string; children: React.ReactNode }> = ({ to, children }) => (
  <Link to={to} className={cardLinkClass}><span>{children}</span><CardLinkChevron /></Link>
);
