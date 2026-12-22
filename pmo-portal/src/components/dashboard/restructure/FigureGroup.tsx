import React, { useId } from 'react';
import { Figure } from '@/src/components/blocks/figures';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListState } from '@/src/components/blocks/ListState';
import { HelpPopover } from '@/src/components/blocks/HelpPopover';

export interface DashboardFigure {
  id: string;
  label: string;
  /** Null means the source cannot prove a value; it is rendered as an explained dash. */
  value: React.ReactNode | null;
  /** Per-currency pieces of `value`: with more than one, each currency sits on its own line (never wrapped mid-pair). */
  lines?: string[];
  /** Exact amount behind a short figure (hover + screen reader). */
  exactValue?: string;
  subline?: React.ReactNode;
  href?: string;
  unavailableReason?: string;
  title?: string;
  help?: string;
  /** Per-currency amounts behind the figure (major units); null = not known, `[]` = known to be none. Tiles format these, never `value`. */
  amounts?: Array<{ currency: string; amount: number }> | null;
  /** A count the figure carries beside its money ("Won": 3 deals). */
  count?: number;
}

interface FigureGroupPropsBase {
  heading: string;
  basis?: string;
  figures: DashboardFigure[];
  isPending?: boolean;
  className?: string;
  /** Let the containing area panel own the heading and basis line. */
  hideHeading?: boolean;
  /** Fixed two-up grid for narrow cards (default packs as many 10.5rem columns as fit). */
  twoUp?: boolean;
}

export type FigureGroupProps = FigureGroupPropsBase & (
  | { isError?: boolean; onRetry: () => void }
  | { isError?: false; onRetry?: () => void }
);

export const FigureGroup: React.FC<FigureGroupProps> = ({
  heading,
  basis,
  figures,
  isPending = false,
  isError = false,
  onRetry,
  className = '',
  hideHeading = false,
  twoUp = false,
}) => {
  const { t } = useTranslation('dashboard');
  const uid = useId();
  if (isPending) return <ListState variant="loading" shape="cards" rows={Math.max(figures.length, 2)} testId="figure-group-loading" className={className} />;
  if (isError) return (
    <ListState
      variant="error"
      title={t('figures.error', 'These figures could not be loaded.')}
      sub={t('figures.errorSub', 'Retry to check the latest figures.')}
      onRetry={onRetry!}
      className={className}
    />
  );

  return (
    <section aria-label={basis ? `${heading} · ${basis}` : heading} className={className}>
      {!hideHeading && <div className="mb-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 className="text-[18px] font-semibold leading-[1.3]">{heading}</h2>
        {basis && <span className="text-control text-muted-foreground">{basis}</span>}
      </div>}
      <div className={figures.length === 1 ? 'grid grid-cols-1 gap-x-4' : twoUp ? 'grid grid-cols-2 gap-x-4' : 'grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-x-4'}>
        {figures.map((figure) => {
          const value = figure.value === null ? (
            <span title={figure.unavailableReason ?? t('figures.unknownReason', 'The source could not provide this figure.')}>—
              <span className="sr-only"> {figure.unavailableReason ?? t('figures.unknownReason', 'The source could not provide this figure.')}</span>
            </span>
          ) : figure.lines && figure.lines.length > 1 ? (
            <span title={figure.title}>{figure.lines.map((line) => <span key={line} className="block">{line}</span>)}</span>
          ) : (
            <span title={figure.title}>{figure.value}</span>
          );
          const content = (
            <>
              <span id={`${uid}-${figure.id}-label`} className="flex min-h-11 items-center gap-1 text-control text-muted-foreground">
                {figure.label}
                {figure.help && (
                  <HelpPopover className="pointer-events-auto relative z-10" subject={figure.label} ariaLabel={t('kpi.aboutMetric', 'About this metric') + ': ' + figure.label}>{figure.help}</HelpPopover>
                )}
              </span>
              <Figure id={`${uid}-${figure.id}-value`} className="mt-1 block">{value}</Figure>
              {figure.subline && <span id={`${uid}-${figure.id}-subline`} className="mt-1 block text-control text-muted-foreground">{figure.subline}</span>}
            </>
          );

          return (
            <div key={figure.id} className="relative min-w-0 border-b border-border/70 py-3">
              {figure.href && <Link to={figure.href} aria-labelledby={`${uid}-${figure.id}-label ${uid}-${figure.id}-value${figure.subline ? ` ${uid}-${figure.id}-subline` : ''}`} className="peer absolute inset-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />}
              <div className={figure.href ? 'pointer-events-none relative peer-hover:underline' : undefined}>{content}</div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
