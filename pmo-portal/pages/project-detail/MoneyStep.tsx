import React from 'react';
import { TextHelp as Tooltip } from '@/src/components/blocks/HelpPopover';
import { Figure } from '@/src/components/blocks/figures';
import { ExactAmount } from '@/src/components/blocks/figures/ExactAmount';
import { ProgressBar } from '@/src/components/blocks/figures';
import { LIST_BAND_CELL_CLASS } from '@/src/components/templates/ListFigureBand';

export interface MoneyStepProps {
  label: string;
  /** The short amount drawn on the card ("Rp 1,42 M"). */
  value: string;
  /** The exact amount behind a short one: in the card's accessible name and at the top of its help. */
  exact?: string;
  percentage?: number | null;
  /** A second line that holds an amount, short as drawn. */
  caption?: string;
  /** The same caption with its exact amount, for the accessible name. */
  captionExact?: string;
  detail: string;
  lead?: boolean;
}

/** One card of the contract row. Display only: the caller passes the amounts already calculated. */
export const MoneyStep: React.FC<MoneyStepProps> = ({ label, value, exact, percentage, caption, captionExact, detail, lead = false }) => {
  const name = exact ?? value;
  const nameCaption = captionExact ?? caption;
  const help = exact && exact !== value || captionExact && captionExact !== caption
    ? <>
      {exact && exact !== value && <span data-testid="money-step-exact" className="block font-medium tabular-nums text-foreground">{exact}</span>}
      {captionExact && captionExact !== caption && <span className="block tabular-nums text-foreground">{captionExact}</span>}
      {detail}
    </>
    : detail;
  return (
    <li aria-label={`${label} ${name}${percentage == null ? '' : ` ${percentage}%`}${nameCaption ? ` ${nameCaption}` : ''}`} className={LIST_BAND_CELL_CLASS}>
      <div className="block">
        <Tooltip content={detail}>
          <span className="block w-fit cursor-help text-sm text-muted-foreground">{label}</span>
        </Tooltip>
      </div>
      <div className="block">
        <Figure tier={lead ? 'tile' : 'table'} className="block w-fit cursor-help text-foreground">
          {exact && exact !== value ? <ExactAmount value={value} exact={exact} popover={help} /> : <Tooltip content={help}><span>{value}</span></Tooltip>}
        </Figure>
      </div>
      {percentage != null && percentage >= 0 && <span className="block w-full max-w-36">
        <ProgressBar value={percentage} showValue compact aria-label={label} tone={percentage > 100 ? 'destructive' : 'neutral'} />
      </span>}
      {percentage != null && percentage < 0 && <span className="block text-sm tabular-nums text-muted-foreground">{percentage}%</span>}
      {caption && <span className="block text-sm text-muted-foreground">{caption}</span>}
    </li>
  );
};
