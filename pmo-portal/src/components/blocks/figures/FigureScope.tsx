import React from 'react';
import { Link } from 'react-router';
import { Popover, PopoverContent, PopoverTrigger } from '@/src/components/shadcn/popover';
import { useTranslation } from 'react-i18next';
import { FigureScopeContext, useFigureScope, type FigureHelpEntry, type FigureScopeValue, type HiddenFigure } from './useFigureScope';

/**
 * One page's figures: tiles inside it that have no value hide themselves and report here, and tiles with
 * help text hand it here. Render `<FigureHiddenLine />` once and pass `<FigureHelpList />` to the page's
 * help control. Outside a scope a tile falls back to showing its reason in place (old behaviour).
 */
export const FigureScope: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [hiddenByOwner, setHiddenByOwner] = React.useState<Record<string, HiddenFigure[]>>({});
  const [helpByOwner, setHelpByOwner] = React.useState<Record<string, FigureHelpEntry[]>>({});
  // Stable setters: tiles key their effects on these, so a new identity per state change would loop.
  const setHidden = React.useCallback((owner: string, entries: HiddenFigure[]) => setHiddenByOwner((prev) => {
    if (entries.length === 0 && !(owner in prev)) return prev;
    const next = { ...prev };
    if (entries.length === 0) delete next[owner]; else next[owner] = entries;
    return next;
  }), []);
  const setHelp = React.useCallback((owner: string, entries: FigureHelpEntry[]) => setHelpByOwner((prev) => {
    if (entries.length === 0 && !(owner in prev)) return prev;
    const next = { ...prev };
    if (entries.length === 0) delete next[owner]; else next[owner] = entries;
    return next;
  }), []);
  const value = React.useMemo<FigureScopeValue>(() => ({
    setHidden,
    setHelp,
    hidden: Object.values(hiddenByOwner).flat(),
    help: Object.values(helpByOwner).flat(),
  }), [setHidden, setHelp, hiddenByOwner, helpByOwner]);
  return <FigureScopeContext.Provider value={value}>{children}</FigureScopeContext.Provider>;
};

/** Several reasons in one line read as sentences: each but the last ends with a full stop. */
const upperFirst = (r: string) => r.charAt(0).toLocaleUpperCase() + r.slice(1);
const joinReasons = (reasons: string[]) => reasons.map(upperFirst).map((r, i) => i < reasons.length - 1 && !/[.!?]$/.test(r) ? `${r}.` : r).join(' ');

/** "3 figures hidden: accounting is not connected · Set up". Renders nothing when every figure has a value. */
const FigureHiddenLineCore: React.FC<{
  className?: string;
  /** "N figures hidden · Why": the reasons and the fix link open from "Why". */
  compact?: boolean;
  /** One panel's own hidden figures (no scope): the line names them — "Not shown yet: Ordered, Delivered · Why" — inside that panel. */
  figures?: HiddenFigure[];
  /** Count explicitly supplied figures the same way as a page scope. */
  countFigures?: boolean;
  /** Name each hidden figure with its reason and fix link in the line itself: "1 figure hidden: Name. Reason · Fix". */
  named?: boolean;
  entries: HiddenFigure[];
  /** Caveat lines, appended inside the one line. */
  extra?: React.ReactNode;
}> = ({ className, compact = false, figures, countFigures = false, named = false, entries: all, extra }) => {
  const { t } = useTranslation('status');
  if (all.length === 0) return extra ? <p role="status" data-testid="figures-hidden" className={className ?? 'text-control text-muted-foreground'}>{extra}</p> : null;
  // A figure that stays on its tile as "—" is unknown, not hidden. The line names it, its reason and its fix once.
  const unknown = all.filter((h) => h.unknown);
  const hidden = all.filter((h) => !h.unknown);
  const unknownPart = unknown.length > 0 && (
    <>
      {t('figures.unknown', {
        count: unknown.length,
        figures: [...new Set(unknown.map((h) => h.label))].join(', '),
        reason: joinReasons([...new Set(unknown.map((h) => h.reason))]),
        defaultValue_one: '{{count}} figure unknown: {{figures}}. {{reason}}',
        defaultValue_other: '{{count}} figures unknown: {{figures}}. {{reason}}',
      })}
      {[...new Map(unknown.flatMap((h) => (h.link ? [[h.link.to, h.link] as const] : []))).values()].map((link) => (
        <React.Fragment key={link.to}>
          {' · '}
          <Link to={link.to} className="font-medium text-primary-text underline-offset-4 hover:underline">{link.label}</Link>
        </React.Fragment>
      ))}
    </>
  );
  if (hidden.length === 0) {
    return <p role="status" data-testid="figures-hidden" className={className ?? 'text-control text-muted-foreground'}>{unknownPart}{extra && <span className="block">{extra}</span>}</p>;
  }
  const reasons = [...new Set(hidden.map((h) => h.reason))];
  const links = [...new Map(hidden.flatMap((h) => (h.link ? [[h.link.to, h.link] as const] : []))).values()];
  if (named) {
    return (
      <p role="status" data-testid="figures-hidden" className={className ?? 'text-control text-muted-foreground'}>
        <span>{t('figures.hiddenNamed', {
          count: hidden.length,
          figures: [...new Set(hidden.map((h) => h.label))].join(', '),
          reason: joinReasons(reasons),
          defaultValue_one: '{{count}} figure hidden: {{figures}}. {{reason}}',
          defaultValue_other: '{{count}} figures hidden: {{figures}}. {{reason}}',
        })}
        {links.map((link) => (
          <React.Fragment key={link.to}>
            {' · '}
            <Link to={link.to} className="font-medium text-primary-text underline-offset-4 hover:underline">{link.label}</Link>
          </React.Fragment>
        ))}</span>
        {unknownPart && <span className="block">{unknownPart}</span>}
        {extra && <span className="block">{extra}</span>}
      </p>
    );
  }
  if (compact) {
    return (
      <p role="status" data-testid="figures-hidden" className={className ?? 'text-control text-muted-foreground'}>
        {unknownPart}{unknownPart && ' · '}
        {figures && !countFigures
          ? t('figures.notShown', 'Not shown yet: {{figures}}', { figures: [...new Set(hidden.map((h) => h.label))].join(', ') })
          : t('figures.hiddenCount', { count: hidden.length, defaultValue_one: '{{count}} figure hidden', defaultValue_other: '{{count}} figures hidden' })}
        {' · '}
        <Popover>
          <PopoverTrigger className="font-medium text-primary-text underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{t('figures.why', 'Why')}</PopoverTrigger>
          <PopoverContent align="start" className="max-w-[min(22rem,calc(100vw-2rem))] text-control leading-snug">
            <ul className="list-disc space-y-1 pl-4">{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
            {links.map((link) => <Link key={link.to} to={link.to} className="mt-2 block font-medium text-primary-text underline-offset-4 hover:underline">{link.label}</Link>)}
          </PopoverContent>
        </Popover>
        {extra && <span className="block">{extra}</span>}
      </p>
    );
  }
  return (
    <p role="status" data-testid="figures-hidden" className={className ?? 'text-control text-muted-foreground'}>
      {unknownPart}{unknownPart && ' · '}
      {t('figures.hidden', { count: hidden.length, reason: reasons.join('; '), defaultValue_one: '{{count}} figure hidden: {{reason}}', defaultValue_other: '{{count}} figures hidden: {{reason}}' })}
      {links.map((link) => (
        <React.Fragment key={link.to}>
          {' · '}
          <Link to={link.to} className="font-medium text-primary-text underline-offset-4 hover:underline">{link.label}</Link>
        </React.Fragment>
      ))}
      {extra && <span className="block">{extra}</span>}
    </p>
  );
};

/**
 * The page's one figures line. Entries come in three kinds, rendered in this order:
 * hidden (not drawn), unknown (a "—" tile) and caveat (a shown figure whose value leaves something out).
 */
export const FigureHiddenLine: React.FC<{
  className?: string;
  /** "N figures hidden · Why": the reasons and the fix link open from "Why". */
  compact?: boolean;
  /** One panel's own hidden figures (no scope): the line names them — "Not shown yet: Ordered, Delivered · Why" — inside that panel. */
  figures?: HiddenFigure[];
  /** Count explicitly supplied figures the same way as a page scope. */
  countFigures?: boolean;
  /** Name each hidden figure with its reason and fix link in the line itself: "1 figure hidden: Name. Reason · Fix". */
  named?: boolean;
}> = (props) => {
  const { t } = useTranslation('status');
  const scope = useFigureScope();
  const all = props.figures ?? scope?.hidden ?? [];
  const caveats = all.filter((h) => h.caveat);
  const groups = [...new Map(caveats.map((c) => [`${c.reason}|${c.link?.to ?? ''}`, c] as const)).entries()].map(([key, first]) => ({
    key,
    first,
    names: [...new Set(caveats.filter((c) => `${c.reason}|${c.link?.to ?? ''}` === key).map((c) => c.label).filter(Boolean))],
  }));
  const extra = groups.length > 0 ? groups.map(({ key, first, names }, i) => (
    <span key={key} className={i > 0 ? 'block' : undefined}>
      {names.length > 0 ? t('figures.caveat', { figures: names.join(', '), reason: first.reason, defaultValue: '{{figures}}: {{reason}}' }) : first.reason}
      {first.link && <>{' · '}<Link to={first.link.to} className="font-medium text-primary-text underline-offset-4 hover:underline">{first.link.label}</Link></>}
    </span>
  )) : undefined;
  return <FigureHiddenLineCore {...props} entries={all.filter((h) => !h.caveat)} extra={extra} />;
};

/** The figure tiles' help texts as one list, for the page's single help control (`PageHeader help`). Null when there is none. */
export const FigureHelpList: React.FC = () => {
  const scope = useFigureScope();
  const help = scope?.help ?? [];
  if (help.length === 0) return null;
  return (
    <dl className="space-y-2" data-testid="figure-help-list">
      {help.map((entry, i) => (
        <div key={`${entry.label}:${i}`}>
          <dt className="font-semibold">{entry.label}</dt>
          <dd>{entry.text}</dd>
        </div>
      ))}
    </dl>
  );
};
