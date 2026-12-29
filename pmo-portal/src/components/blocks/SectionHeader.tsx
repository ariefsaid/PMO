import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

export interface SectionHeaderProps {
  /** The section title, rendered as an <h2>. */
  title: React.ReactNode;
  /** The heading's id, so a section can name itself with `aria-labelledby`. */
  id?: string;
  /** Optional trailing action slot (e.g. a "Grant credits" button) on the same row. */
  action?: React.ReactNode;
  className?: string;
}

/**
 * The shared section-header molecule (`docs/decisions.md` "section-header molecule"): one
 * consistently-structured row — `<h2>` title + an optional trailing action slot — used by every
 * `/administration` section (Users, Credits, Usage, Features) so no section rolls its own
 * one-off header markup.
 */
export const SectionHeader: React.FC<SectionHeaderProps> = ({ title, id, action, className }) => (
  <div className={cn('mb-3 flex flex-wrap items-center justify-between gap-2', className)}>
    <h2 id={id} className="text-sm font-semibold">{title}</h2>
    {action}
  </div>
);
