import React from 'react';
import { Link } from 'react-router';
import { cn } from '@/src/components/shadcn/cn';

export type TextLinkProps = {
  children: React.ReactNode;
  /** Size, spacing and touch height where the text needs them. The colour and the underline come from here. */
  className?: string;
  title?: string;
  'aria-label'?: string;
  'aria-expanded'?: boolean;
} & ({ /** The page it opens. */ to: string; onClick?: never } | { /** The action it runs, on this page. */ onClick: () => void; to?: never });

/** A quiet link inside a line of text. `to` renders a native link, `onClick` a button. */
export const TextLink: React.FC<TextLinkProps> = ({ to, onClick, className, children, ...rest }) => {
  const look = cn('text-primary-text hover:underline', className);
  return to !== undefined
    ? <Link to={to} className={look} {...rest}>{children}</Link>
    : <button type="button" onClick={onClick} className={look} {...rest}>{children}</button>;
};
