import React from 'react';
import { ArrowRightIcon } from 'lucide-react';
import { Button, type ButtonProps } from './index';
import { BADGE_TONE, type Tone } from '@/src/components/blocks/tone';
import { cn } from '@/src/components/shadcn/cn';

export interface NextStepButtonProps extends Omit<ButtonProps, 'variant' | 'size' | 'iconOnly'> {
  /** The step's state. It picks the badge colours of that tone for the outline and the text. */
  tone?: Tone;
  /** A leading icon; an arrow when none is given. */
  icon?: React.ReactNode;
}

/** The next-step button inside a table row: a small outline button with an icon, coloured by the step's state. */
export const NextStepButton = React.forwardRef<HTMLButtonElement, NextStepButtonProps>(
  ({ tone = 'neutral', icon, className, children, ...rest }, ref) => (
    <Button
      ref={ref}
      variant="outline"
      size="sm"
      className={cn('border', BADGE_TONE[tone], 'hover:brightness-95 dark:hover:brightness-110', className)}
      {...rest}
    >
      {icon ?? <ArrowRightIcon aria-hidden="true" />}
      {children}
    </Button>
  )
);
NextStepButton.displayName = 'NextStepButton';
