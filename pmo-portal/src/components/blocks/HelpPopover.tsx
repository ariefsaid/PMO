import React from 'react';
import { useTranslation } from 'react-i18next';
import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { Popover, PopoverContent, PopoverTrigger } from '@/src/components/shadcn/popover';
import { Icon } from '@/src/components/blocks/Icon';
import { MenuOnDemand } from '@/src/components/blocks/MenuOnDemand';
import { cn } from '@/src/components/shadcn/cn';

export interface HelpPopoverProps {
  /** What the help is about; names the button ("About {{subject}}"). */
  subject: string;
  ariaLabel?: string;
  children: React.ReactNode;
  className?: string;
  side?: PopoverPrimitive.Positioner.Props['side'];
}

/** A `?` button whose popover holds the explanation. Focus, Escape, outside-press and placement come from Base UI. */
export const HelpPopover: React.FC<HelpPopoverProps> = ({ subject, ariaLabel, children, className, side }) => {
  const { t } = useTranslation('dashboard');
  const name = ariaLabel ?? t('helpPopover.label', 'About {{subject}}', { subject });
  return (
    <Popover>
      <PopoverTrigger
        aria-label={name}
        className={cn('touch-target grid size-6 shrink-0 cursor-help place-items-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-3.5', className)}
      >
        <Icon name="help" />
      </PopoverTrigger>
      <PopoverContent aria-label={name} align="start" side={side} className="max-w-[min(20rem,calc(100vw-2rem))] text-control leading-snug">{children}</PopoverContent>
    </Popover>
  );
};

const textHelpClass = 'touch-target inline-flex min-w-0 cursor-help text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring';

/** An existing value or label that reveals its explanation when pressed. */
export const TextHelp: React.FC<{ content: React.ReactNode; children: React.ReactNode; /** Told when the popover opens or closes. */ onOpenChange?: (open: boolean) => void }> = ({ content, children, onOpenChange }) => {
  const triggerId = React.useId();
  return (
  <MenuOnDemand aria-haspopup="dialog" data-slot="popover-trigger" className={textHelpClass} menu={(ref) => (
    <Popover onOpenChange={onOpenChange ? (open) => onOpenChange(open) : undefined}>
      <PopoverTrigger id={triggerId} ref={ref} onClick={(event) => event.stopPropagation()} className={textHelpClass}>{children}</PopoverTrigger>
      <PopoverContent aria-labelledby={triggerId} align="start" className="max-w-[min(20rem,calc(100vw-2rem))] text-control leading-snug">{content}</PopoverContent>
    </Popover>
  )}>
    {children}
  </MenuOnDemand>
  );
};
