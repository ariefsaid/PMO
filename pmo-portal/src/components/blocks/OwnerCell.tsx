import React from 'react';
import { Avatar, AvatarFallback } from '@/src/components/shadcn/avatar';
import { initials } from '@/src/lib/initials';
import { cn } from '@/src/components/shadcn/cn';

export interface OwnerCellProps {
  name: string | null | undefined;
  /** The grey line under the name (a role). */
  detail?: string;
  /** What to show when the owner is not set. */
  empty: string;
  className?: string;
}

/** The person who owns a row: an avatar, the name and, when known, a grey line under it. */
export const OwnerCell: React.FC<OwnerCellProps> = ({ name, detail, empty, className }) => (
  <div className={cn('flex min-w-0 items-center gap-2', className)}>
    <Avatar aria-hidden="true" className="size-5 shrink-0"><AvatarFallback className="bg-secondary text-label font-semibold text-secondary-foreground">{initials(name ?? '')}</AvatarFallback></Avatar>
    <div className="flex min-w-0 flex-col">
      <span className={cn('line-clamp-1 text-control leading-tight', name ? 'text-foreground' : 'text-muted-foreground')}>{name || empty}</span>
      {detail && <span className="line-clamp-1 text-label leading-tight text-muted-foreground">{detail}</span>}
    </div>
  </div>
);
