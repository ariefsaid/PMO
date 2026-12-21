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
  className?: string;
};

/**
 * The one docked bottom bar of a capture form: a ghost Cancel, the primary that names its
 * result, and the reason the primary is still disabled. It shows from the first paint, before
 * any field is filled (`MobileActionBar` dock="form": fixed above the phone navigation, sticky to the
 * window foot from `sm`). The submit stays `type="submit"` so a wrapping `<form>` drives it.
 */
export const FormBar: React.FC<FormBarProps> = ({ reason, className, ...actions }) => {
  const reasonId = useId();
  return (
    <MobileActionBar dock="form" data-testid="form-bar">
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
        <FormActions {...actions} cancelVariant="ghost" submitDescribedBy={reason ? reasonId : undefined} />
      </div>
    </MobileActionBar>
  );
};
