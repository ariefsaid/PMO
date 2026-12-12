import React from 'react';
import { Avatar, AvatarFallback } from '@/src/components/shadcn/avatar';
import { initials } from '@/src/lib/initials';
import { cn } from '@/src/components/shadcn/cn';

export interface OwnerCellProps {
  name: string | null | undefined;
  /** The grey line under the name (a role). */
  detail?: string;
  /** Optional emphasis for the detail, such as an overdue stage age. */
  detailClassName?: string;
  /** What to show when the owner is not set. */
  empty: string;
  /** `md` is the people-list size: a larger avatar and a name set in the medium weight. Default `sm`. */
  size?: 'sm' | 'md';
  className?: string;
}

/** The person who owns a row: an avatar, the name and, when known, a grey line under it. */
export const OwnerCell: React.FC<OwnerCellProps> = ({ name, detail, detailClassName, empty, size = 'sm', className }) => (
  <div className={cn('flex min-w-0 items-center', size === 'md' ? 'gap-2.5' : 'gap-2', className)}>
    <Avatar aria-hidden="true" className={cn('shrink-0', size === 'md' ? 'size-8' : 'size-5')}><AvatarFallback className="bg-secondary text-label font-semibold text-secondary-foreground">{initials(name ?? '')}</AvatarFallback></Avatar>
    <div className="flex min-w-0 flex-col">
      <span className={cn('line-clamp-1 text-control leading-tight', size === 'md' && 'font-medium', name ? 'text-foreground' : 'text-muted-foreground')}>{name || empty}</span>
      {detail && <span className={cn("line-clamp-1 text-label leading-tight text-muted-foreground", detailClassName)}>{detail}</span>}
    </div>
  </div>
);
