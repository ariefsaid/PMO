import React from 'react';
import { Icon, type IconName } from './Icon';

/** The empty body of a record section. The action is omitted when the viewer has none. */
export const RecordEmptyState: React.FC<{
  title: React.ReactNode;
  description: React.ReactNode;
  icon?: IconName;
  action?: React.ReactNode;
  /** One muted line in place of the icon, title and description stack: the activity panel's empty state. */
  line?: boolean;
}> = ({ title, description, icon = 'inbox', action, line = false }) => line ? (
  <p data-testid="record-empty-state" className="min-w-0 py-2 text-control text-muted-foreground">
    <span className="font-medium text-foreground">{title}</span> {description}{action}
  </p>
) : (
  <div data-testid="record-empty-state" className="flex min-w-0 flex-col items-center gap-3 px-4 py-8 text-center">
    <Icon name={icon} aria-hidden className="size-8 text-muted-foreground" />
    <div className="text-group font-semibold text-foreground">{title}</div>
    <div className="max-w-[44ch] text-control text-muted-foreground">{description}</div>
    {action}
  </div>
);
