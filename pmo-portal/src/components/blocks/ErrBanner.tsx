import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { Icon } from '@/src/components/blocks/Icon';
import { Button } from '@/src/components/shadcn/button';

export interface ErrBannerProps {
  title: React.ReactNode;
  sub?: React.ReactNode;
  /** Optional trailing action (e.g. "Review"). */
  action?: { label: string; onClick: () => void; disabled?: boolean };
  className?: string;
}

/**
 * A destructive-tinted banner for an EXPECTED, recoverable state — e.g. a week
 * returned for changes. It is `role="status"` (not `alert`): it is part of the
 * normal flow, announced politely, not a fetch failure (those use ListState's
 * `role="alert"`). The title uses the theme's destructive text token, which clears AA on the tint in both themes.
 */
export const ErrBanner: React.FC<ErrBannerProps> = ({ title, sub, action, className }) => (
  <div
    role="status"
    className={cn(
      'mb-3.5 flex items-start gap-2.5 rounded-lg border border-destructive/15 bg-destructive/10 px-3 py-2.5',
      className
    )}
  >
    <Icon name="alert" className="mt-px size-[17px] shrink-0 text-destructive" />
    <div className="min-w-0 flex-1">
      {/* The theme's AA destructive text: a fixed deep red read 1.9:1 on dark surfaces. */}
      <div className="text-sm font-medium text-destructive-text">
        {title}
      </div>
      {sub && <div className="mt-px text-sm text-muted-foreground">{sub}</div>}
    </div>
    {action && (
      <Button type="button" variant="outline" size="sm" onClick={action.onClick} disabled={action.disabled} className="touch-target shrink-0">
        {action.label}
      </Button>
    )}
  </div>
);
