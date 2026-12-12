import React from 'react';
import { Badge } from '@/src/components/reui/badge';
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from '@/src/components/shadcn/card';
import { ActivityTimeline, ActivityTimelineItem } from './ActivityTimeline';
import { Icon } from './Icon';

export interface ActivityPanelProps {
  /** The panel heading (an h2). It names the region. */
  title: React.ReactNode;
  /** One muted line under the heading. */
  description?: React.ReactNode;
  /** A short count text in a badge beside the heading, such as "3 events". */
  countLabel?: React.ReactNode;
  /** A link or button on the right of the heading, such as "Full history". */
  actions?: React.ReactNode;
  /** The events. The panel scrolls them, so a long history never lengthens the page. */
  children: React.ReactNode;
  /** A line under the events, such as a note box or a link to the full history. */
  footer?: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}

/**
 * ActivityPanel: the side panel of a record page. A titled card with a count, one muted line and a
 * scrolling list of events, and an optional footer. It sits in the `sidePanel` slot of `RecordShell`.
 */
export const ActivityPanel: React.FC<ActivityPanelProps> = ({ title, description, countLabel, actions, children, footer, className, 'data-testid': testId }) => {
  const headingId = React.useId();
  return (
    <Card role="region" aria-labelledby={headingId} data-testid={testId ?? 'activity-panel'} className={className}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <h2 id={headingId} className="min-w-0 text-group font-semibold text-foreground">{title}</h2>
          <div className="flex shrink-0 items-center gap-2">
            {countLabel != null && countLabel !== false && <Badge variant="secondary" radius="full" className="font-normal">{countLabel}</Badge>}
            {actions != null && actions !== false && <span data-testid="activity-panel-actions">{actions}</span>}
          </div>
        </div>
        {description != null && description !== false && <CardDescription className="text-control">{description}</CardDescription>}
      </CardHeader>
      <CardContent className="max-h-[32rem] min-w-0 overflow-y-auto">{children}</CardContent>
      {footer != null && footer !== false && <CardFooter data-testid="activity-panel-footer">{footer}</CardFooter>}
    </Card>
  );
};

ActivityPanel.displayName = 'ActivityPanel';

/** A dated event already present on the record, without implying a full change history. */
export const RecordDateActivity: React.FC<{ title: React.ReactNode; description: React.ReactNode; label: React.ReactNode; date: React.ReactNode }> = ({ title, description, label, date }) => (
  <ActivityPanel title={title} description={description}>
    <ActivityTimeline><ActivityTimelineItem icon={<Icon name="calendar" />} tone="info"><div className="text-control"><div className="font-semibold">{label}</div><div className="mt-1 text-muted-foreground">{date}</div></div></ActivityTimelineItem></ActivityTimeline>
  </ActivityPanel>
);
