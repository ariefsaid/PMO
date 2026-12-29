import React, { useId, useState } from 'react';
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import { cn } from '@/src/components/shadcn/cn';
import { Tooltip as LibraryTooltip, TooltipTrigger } from '@/src/components/shadcn/tooltip';

export interface TooltipProps {
  /** Tooltip body (string or rich node, e.g. tabular key/value rows). */
  content: React.ReactNode;
  /** Optional bold title line. */
  title?: string;
  children: React.ReactElement;
  /** Let the trigger fill its row (a bar or a full-width line) instead of shrinking to its content. */
  block?: boolean;
  className?: string;
  /** Keep the tooltip closed (for example while a popover on the same trigger shows the same text). */
  suppress?: boolean;
}

export { TOOLTIP_OPEN_DELAY_MS } from './tooltipDelay';

/**
 * Library tooltip (inverse surface, arrow) on Base UI: opens on hover AND keyboard focus, closes on Escape/blur,
 * portals out of clipping ancestors and flips/clamps to the viewport. Non-interactive; never steals focus.
 */
export const Tooltip: React.FC<TooltipProps> = ({ content, title, children, block = false, className, suppress = false }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <LibraryTooltip open={open && !suppress} onOpenChange={setOpen}>
      {/* The wrapper keeps the trigger's layout box identical for every call site; focus reaches it by bubbling.
          No trigger-level delay: it overrides the app provider (delay ?? providerDelay ?? 600) and would
          re-introduce the instant flash the provider exists to stop. */}
      <TooltipTrigger
        render={<span className={block ? 'relative flex w-full' : 'relative inline-flex min-w-0 max-w-full'} />}
      >
        {React.cloneElement(children as React.ReactElement<Record<string, unknown>>, { 'aria-describedby': open ? id : undefined })}
      </TooltipTrigger>
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner side="bottom" sideOffset={8} collisionPadding={8} className="z-[900]">
          <BaseTooltip.Popup
            id={id}
            role="tooltip"
            className={cn(
              // Library popup look. The positioner stays above dialogs (z 780-820), which the library's z-50 is not.
              'tooltip-anim pointer-events-none z-[900] w-[280px] max-w-[calc(100vw-16px)] origin-(--transform-origin) rounded-md bg-foreground px-3 py-1.5 text-xs text-background',
              className,
            )}
          >
            {title && <span className="mb-1 block font-semibold">{title}</span>}
            <span className="block opacity-80">{content}</span>
            <BaseTooltip.Arrow className="size-2.5 rotate-45 rounded-xs bg-foreground data-[side=bottom]:-top-1" />
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </LibraryTooltip>
  );
};
