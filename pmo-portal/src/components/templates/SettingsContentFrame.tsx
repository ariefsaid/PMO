import React from 'react';
import { Link } from 'react-router';
import { Icon } from '@/src/components/blocks/Icon';
import { cn } from '@/src/lib/ui/cn';

/** A settings editor's optional frame; the ref identifies the editor content. `flush` has no padding: the sections inside bring their own. */
export const SettingsContentFrame = React.forwardRef<HTMLDivElement, { framed?: boolean | 'flush'; children: React.ReactNode }>(
  function SettingsContentFrame({ framed = false, children }, ref) {
    return <div ref={ref} className={cn('min-w-0', framed === 'flush' ? 'overflow-hidden rounded-card border border-border bg-card' : framed && 'rounded-card border border-border bg-card p-4')}>{children}</div>;
  },
);

/** The Administration frame as drawn: one bordered card with a breadcrumb row on top, the section menu and the content below it on the canvas. */
export function SettingsShellFrame({ parent, parentTo, crumb, children }: { parent: string; parentTo: string; crumb?: string; children: React.ReactNode }) {
  return (
    <div data-testid="settings-shell-frame" className="overflow-hidden rounded-card border border-border bg-surface-canvas">
      <nav data-slot="settings-shell-crumb" aria-label={parent} className="flex min-h-11 items-center gap-2 border-b border-border bg-card px-4 text-control text-muted-foreground">
        <Link to={parentTo} className="hover:text-foreground">{parent}</Link>
        {crumb && <><Icon name="chev" className="size-3.5" aria-hidden /><span aria-current="page" className="font-medium text-foreground">{crumb}</span></>}
      </nav>
      <div className="p-4">{children}</div>
    </div>
  );
}
