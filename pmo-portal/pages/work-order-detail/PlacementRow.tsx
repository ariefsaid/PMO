import React from 'react';
import { Link } from 'react-router';
import { Button } from '@/src/components/shadcn/button';

interface PlacementRowProps {
  label: string;
  /** Where the value is set, when that is another screen. */
  to?: string | null;
  /** Opens the place where the value is set, when that is a dialog of this page. */
  onOpen?: () => void;
  linkText?: string;
  /** Keep the label, the value and the link on one line on a phone too. */
  inline?: boolean;
  children: React.ReactNode;
}

/** One value of the work order: its name, its value and, when it can be set, the way there. */
export const PlacementRow: React.FC<PlacementRowProps> = ({ label, to, onOpen, linkText, inline = false, children }) => (
  <div className={`grid gap-x-4 gap-y-1 border-t border-border py-3 first:border-t-0 first:pt-0 last:pb-0 ${inline ? 'grid-cols-[7.5rem_minmax(0,1fr)]' : 'sm:grid-cols-[7.5rem_minmax(0,1fr)]'}`}>
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="flex min-w-0 items-start justify-between gap-3 text-foreground">
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {to && <Link to={to} aria-label={`${linkText}: ${label}`} className="shrink-0 font-medium text-primary-text hover:underline">{linkText}</Link>}
      {/* The 44px phone target reaches into the row's own padding, so the row stays as tall as its text. */}
      {onOpen && <Button type="button" variant="link" onClick={onOpen} aria-label={`${linkText}: ${label}`} className="hit-target touch-target h-auto shrink-0 justify-end p-0 text-control text-primary-text max-sm:-my-3">{linkText}</Button>}
    </dd>
  </div>
);
