import React from 'react';

/** The rail of a timeline: a vertical line with one dot per entry. Entries are `ActivityTimelineItem`s. */
export const ActivityTimeline: React.FC<{ children: React.ReactNode; className?: string; 'aria-label'?: string }> = ({ children, className, 'aria-label': ariaLabel }) => (
  <ol aria-label={ariaLabel} className={className}>{children}</ol>
);

export interface ActivityTimelineItemProps {
  /** The dot. Pass an icon; the block draws the circle. */
  icon: React.ReactNode;
  /** Highlight the dot: a step that means success, or a step from another system. */
  tone?: 'neutral' | 'success' | 'warning' | 'info' | 'violet';
  children: React.ReactNode;
  'data-testid'?: string;
  id?: string;
}

const DOTS: Record<NonNullable<ActivityTimelineItemProps['tone']>, string> = {
  neutral: 'bg-muted-foreground',
  success: 'bg-success',
  warning: 'bg-warning',
  info: 'bg-info',
  violet: 'bg-violet',
};

const TONES: Record<NonNullable<ActivityTimelineItemProps['tone']>, string> = {
  neutral: 'bg-secondary text-secondary-foreground',
  success: 'bg-success/10 text-success-text',
  warning: 'bg-warning/10 text-warning-foreground',
  info: 'bg-info/10 text-info-foreground',
  violet: 'bg-violet/10 text-status-violet-text',
};

/**
 * One timeline entry: a dot on the rail and its content to the right. The rail line runs from the dot to the
 * next entry and stops after the last one.
 */
export const ActivityTimelineItem: React.FC<ActivityTimelineItemProps> = ({ icon, tone = 'neutral', children, id, 'data-testid': testId }) => (
  <li id={id} data-testid={testId} className="relative grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 pb-4 before:absolute before:bottom-0 before:left-2.5 before:top-6 before:w-px before:bg-border last:pb-0 last:before:hidden">
    <span aria-hidden="true" className={`relative grid size-5 place-items-center rounded-full [&_svg]:size-3 ${TONES[tone]}`}>{icon}<span data-timeline-dot className={`absolute -bottom-0.5 -right-0.5 size-2 rounded-full ring-2 ring-card ${DOTS[tone]}`} /></span>
    <div className="min-w-0">{children}</div>
  </li>
);
