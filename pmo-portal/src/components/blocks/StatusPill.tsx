import React from 'react';
import { useTranslation } from 'react-i18next';
import { statusLabel, statusVariantOf, type StatusRecord } from '@/src/lib/status/statusMap';
import { cn } from '@/src/components/shadcn/cn';
import { BADGE_TONE } from './tone';
import { Badge as LibraryBadge, type BadgeProps as LibraryBadgeProps } from '@/src/components/reui/badge';

export type StatusVariant =
  | 'open'
  | 'progress'
  | 'won'
  | 'lost'
  | 'warn'
  | 'overdue'
  | 'neutral'
  | 'draft'
  | 'superseded'
  | 'violet';

/**
 * Status is conveyed through a light library badge: the tone picks the badge variant, whose text uses the
 * "*-text" colours. The label always carries the status meaning, including for people who do not
 * distinguish the colours.
 */
type PillTone = { variant: LibraryBadgeProps['variant']; className?: string };

const STYLES: Record<StatusVariant, PillTone> = {
  // Open, in-flight and categorical states are normal: neutral grey. Colour is for done, waiting and exceptions.
  open: { variant: 'secondary' },
  won: { variant: 'success-light' },
  lost: { variant: 'destructive-light' },
  // Overdue is red, same as `lost` (screen rule: overdue / over budget / rejected = red).
  overdue: { variant: 'destructive-light' },
  warn: { variant: 'warning-light' },
  violet: { variant: 'secondary' },
  progress: { variant: 'secondary' },
  neutral: { variant: 'secondary' },
  draft: { variant: 'secondary' },
  superseded: { variant: 'secondary' },
};

/** A pill shows its small dot only where the approved picture draws one: record headers and the receivables lists. */
const StatusDotContext = React.createContext(false);
export const StatusDotProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => <StatusDotContext.Provider value>{children}</StatusDotContext.Provider>;

interface StatusPillBase extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** Draw the small dot before the name (off by default; the dot is picture by picture). */
  dot?: boolean;
  /** Only for a sentence-long label that must wrap; a status name never does (it shortens with an ellipsis, full text in `title`). */
  wrap?: boolean;
}

/** The legacy call: the caller picks the variant and supplies the words. */
interface StatusPillByVariant extends StatusPillBase {
  variant: StatusVariant;
  children: React.ReactNode;
  record?: never;
  state?: never;
}

/** The vocabulary call: record type + stored state; label and tone come from `statusMap`. */
interface StatusPillByState extends StatusPillBase {
  record: StatusRecord;
  state: string;
  /** Only when the screen must say something other than the shared name; the tone still follows the state. */
  children?: React.ReactNode;
  variant?: never;
}

export type StatusPillProps = StatusPillByVariant | StatusPillByState;

const PillBody: React.FC<StatusPillBase & { variant: StatusVariant; children: React.ReactNode }> = ({
  variant,
  children,
  wrap = false,
  dot = false,
  className,
  style,
  ...rest
}) => {
  const s = STYLES[variant];
  const inDotScope = React.useContext(StatusDotContext);
  const showDot = dot || inDotScope;
  return (
    <LibraryBadge
      variant={s.variant}
      size="default"
      radius="default"
      className={cn(
        ({ open: BADGE_TONE.neutral, won: BADGE_TONE.positive, lost: BADGE_TONE.danger, overdue: BADGE_TONE.danger, warn: BADGE_TONE.warning, violet: BADGE_TONE.neutral, progress: BADGE_TONE.neutral, neutral: BADGE_TONE.neutral, draft: BADGE_TONE.neutral, superseded: BADGE_TONE.neutral })[variant],
        'min-w-0 max-w-full rounded-badge border font-medium',
        wrap ? 'h-auto min-h-5 whitespace-normal' : 'h-5 whitespace-nowrap',
        className
      )}
      style={style}
      title={typeof children === 'string' ? children : undefined}
      {...rest}
    >
      {showDot && <span data-slot="status-dot" aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />}
      {/* Not `.truncate`: table cells rewrite that class to wrap. */}
      <span className={wrap ? 'min-w-0 break-words' : 'min-w-0 overflow-hidden text-ellipsis'}>{children}</span>
    </LibraryBadge>
  );
};

/** Reads the shared map; split out so the legacy path keeps calling no hook. */
const StateStatusPill: React.FC<StatusPillByState> = ({ record, state, children, ...rest }) => {
  const { t } = useTranslation('status');
  return (
    <PillBody variant={statusVariantOf(record, state)} {...rest}>
      {children ?? statusLabel(record, state, t)}
    </PillBody>
  );
};

export const StatusPill: React.FC<StatusPillProps> = (props) =>
  props.record !== undefined
    ? <StateStatusPill {...props} />
    : <PillBody {...props} />;

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** Active context (e.g. active nav item) flips to the primary tint. */
  active?: boolean;
  /** A count on a waiting attention surface. */
  attention?: boolean;
}

/** Count badge: a quiet secondary library badge; primary tint in an active context. */
export const Badge: React.FC<BadgeProps> = ({ active = false, attention = false, className, children, ...rest }) => (
  <LibraryBadge
    variant={active ? 'primary-light' : 'secondary'}
    size={attention ? 'xl' : 'default'}
    className={cn('rounded-badge font-medium tabular-nums', attention && 'border-0 bg-card py-0 text-control font-semibold leading-6 text-warning-foreground', className)}
    {...rest}
  >
    {children}
  </LibraryBadge>
);
