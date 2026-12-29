import React from 'react';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { TextHelp } from '@/src/components/blocks/HelpPopover';

/**
 * A short amount on a card with its exact amount behind it (#3849):
 * - mouse and keyboard focus: the library tooltip shows the exact amount;
 * - a tap or a press: a popover shows it (and the card's own help), for touch, where a tooltip never opens;
 * - a screen reader: the exact amount is the button's name, the short form is hidden from it.
 * There is no native title, so the exact amount is never drawn twice, and the tooltip steps aside while the popover is open.
 */
export const ExactAmount: React.FC<{ value: React.ReactNode; exact: string; popover?: React.ReactNode }> = ({ value, exact, popover }) => {
  const [pressed, setPressed] = React.useState(false);
  return (
    <Tooltip content={exact} suppress={pressed}>
      <TextHelp onOpenChange={setPressed} content={popover ?? <span data-testid="exact-amount" className="tabular-nums text-foreground">{exact}</span>}>
        <span aria-hidden="true">{value}</span>
        <span className="sr-only">{exact}</span>
      </TextHelp>
    </Tooltip>
  );
};
