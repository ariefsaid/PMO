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

// The outline variant sets its own dark colours, so the dark ones are named here whole.
const DARK_TONE: Record<Tone, string> = {
  neutral: 'dark:border-hl-badge-neutral-line dark:bg-hl-badge-neutral', positive: 'dark:border-hl-badge-positive-line dark:bg-hl-badge-positive',
  warning: 'dark:border-hl-badge-warning-line dark:bg-hl-badge-warning', danger: 'dark:border-hl-badge-danger-line dark:bg-hl-badge-danger',
  info: 'dark:border-hl-badge-info-line dark:bg-hl-badge-info', accent: 'dark:border-hl-badge-accent-line dark:bg-hl-badge-accent',
};

/** The next-step button inside a table row: a small outline button with an icon, coloured by the step's state. */
export const NextStepButton = React.forwardRef<HTMLButtonElement, NextStepButtonProps>(
  ({ tone = 'neutral', icon, className, children, ...rest }, ref) => (
    <Button
      ref={ref}
      variant="outline"
      size="sm"
      className={cn('border', BADGE_TONE[tone], DARK_TONE[tone], 'hover:brightness-95 dark:hover:brightness-110', className)}
      {...rest}
    >
      {icon ?? <ArrowRightIcon aria-hidden="true" />}
      {children}
    </Button>
  )
);
NextStepButton.displayName = 'NextStepButton';
