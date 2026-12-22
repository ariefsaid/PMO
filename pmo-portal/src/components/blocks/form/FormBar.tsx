import React, { useId } from 'react';
import { cn } from '@/src/lib/ui/cn';
import { FormActions, type FormActionsProps } from './FormActions';
import { MobileActionBar } from '@/src/components/templates/MobileActionBar';
import { Icon } from '@/src/components/blocks/Icon';

export type FormBarProps = Omit<FormActionsProps, 'className' | 'submitDescribedBy'> & {
  /**
   * The next missing step (or the role reason), shown as muted text with an info icon:
   * left of the buttons on desktop, on its own line above them on a phone. Linked to the
   * disabled primary through `aria-describedby`.
   */
  reason?: string;
  /**
   * `window` (default): the bar is fixed to the window foot, over the content area.
   * `card`: the bar is the foot of the form's card, sticky to the window foot while the card is taller than the screen.
   */
  placement?: 'window' | 'card';
  className?: string;
};

/**
 * The one docked bottom bar of a capture form: a ghost Cancel, the primary that names its
 * result, and the reason the primary is still disabled. It shows from the first paint, before
 * any field is filled (`MobileActionBar` dock="form": fixed above the phone navigation, sticky to the
 * window foot from `sm`). The submit stays `type="submit"` so a wrapping `<form>` drives it.
 */
export const FormBar: React.FC<FormBarProps> = ({ reason, className, placement = 'window', ...actions }) => {
  const reasonId = useId();
  return (
    <MobileActionBar dock={placement === 'card' ? 'card' : 'form'} data-testid="form-bar">
      <div
        className={cn(
          'flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end sm:gap-3',
          'max-sm:[&_button]:min-h-11',
          className,
        )}
      >
        {reason && (
          <div
            id={reasonId}
            data-testid="form-bar-reason"
            className="flex items-start gap-1.5 text-control text-muted-foreground sm:mr-auto"
          >
            <Icon name="info" aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{reason}</span>
          </div>
        )}
        <FormActions {...actions} extraActions={actions.extraActions ? <div className="max-sm:flex max-sm:flex-1 max-sm:[&>button]:w-full">{actions.extraActions}</div> : undefined} cancelVariant="ghost" submitDescribedBy={reason ? reasonId : undefined} className={cn('max-sm:w-full', actions.extraActions && 'max-sm:flex-wrap')} cancelClassName="max-sm:flex-1" submitClassName={actions.extraActions ? 'max-sm:order-last max-sm:basis-full' : 'max-sm:flex-[2]'} />
      </div>
    </MobileActionBar>
  );
};

/** The title of a form card: the page's one heading, inside the card above its first section. */
export const FormCardTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h1 className="text-page font-semibold text-foreground">{children}</h1>
);
