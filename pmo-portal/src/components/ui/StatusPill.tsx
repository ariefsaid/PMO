import React from 'react';
import { useTranslation } from 'react-i18next';
import { statusLabel, statusVariantOf, type StatusRecord } from '@/src/lib/status/statusMap';
import { cn } from './cn';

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
 * Status is conveyed through a paired semantic surface + text token. The label always
 * carries the status meaning, including for people who do not distinguish the colours;
 * the former decorative leading dot is banned (owner taste ban 2026-10-29) — colour
 * plus label carry the state, so pills render text only.
 */
interface PillStyle {
  /** Label text color as a Tailwind utility (neutral + warning variants). */
  labelCls?: string;
  /** Label text color via an AA token (hsl(var(--status-*-text))) — colored variants. */
  labelColor?: string;
  /** Paired semantic status surface. */
  surfaceCls: string;
}

const STYLES: Record<StatusVariant, PillStyle> = {
  // Colored variants use the matching status surface and AA text tokens.
  open: { labelColor: 'hsl(var(--status-open-text))', surfaceCls: 'bg-status-neutral-surface' },
  won: { labelColor: 'hsl(var(--status-won-text))', surfaceCls: 'bg-status-success-surface' },
  lost: { labelColor: 'hsl(var(--status-lost-text))', surfaceCls: 'bg-status-danger-surface' },
  violet: { labelColor: 'hsl(var(--status-violet-text))', surfaceCls: 'bg-status-violet-surface' },
  // Warning variants use the AA amber label on the matching pale surface.
  warn: { labelCls: 'text-warning-foreground', surfaceCls: 'bg-status-warning-surface' },
  // Overdue is an exception: red, same as `lost` (screen rule: overdue / over budget / rejected = red).
  overdue: { labelColor: 'hsl(var(--status-lost-text))', surfaceCls: 'bg-status-danger-surface' },
  // Neutral variants share the AA neutral label + surface pair.
  progress: { labelCls: 'text-count-foreground', surfaceCls: 'bg-status-neutral-surface' },
  neutral: { labelCls: 'text-count-foreground', surfaceCls: 'bg-status-neutral-surface' },
  draft: { labelCls: 'text-count-foreground', surfaceCls: 'bg-status-neutral-surface' },
  superseded: { labelCls: 'text-count-foreground', surfaceCls: 'bg-status-neutral-surface' },
};

interface StatusPillBase extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'> {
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
  className,
  style,
  ...rest
}) => {
  const s = STYLES[variant];
  return (
    <span
      className={cn(
        // The vendored library's badge: a small rounded box, its own tint, a hairline in the label's own colour.
        'inline-flex h-auto min-h-6 items-center rounded-md border border-[color-mix(in_oklab,currentColor_22%,transparent)] px-2 text-control font-medium',
        s.surfaceCls,
        'min-w-0 max-w-full',
        !wrap && 'whitespace-nowrap',
        s.labelCls,
        className
      )}
      style={s.labelColor ? { color: s.labelColor, ...style } : style}
      title={typeof children === 'string' ? children : undefined}
      {...rest}
    >
      {/* Not `.truncate`: table cells rewrite that class to wrap. */}
      <span className={wrap ? 'min-w-0 break-words' : 'min-w-0 overflow-hidden text-ellipsis'}>{children}</span>
    </span>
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
}

/** Count badge — quiet secondary fill; primary tint in an active context. */
export const Badge: React.FC<BadgeProps> = ({ active = false, className, children, ...rest }) => (
  <span
    className={cn(
      'inline-grid min-w-[20px] place-items-center rounded-full px-2 text-support font-semibold tabular',
      active ? 'bg-primary/15 text-primary' : 'bg-secondary text-muted-foreground',
      className
    )}
    {...rest}
  >
    {children}
  </span>
);
