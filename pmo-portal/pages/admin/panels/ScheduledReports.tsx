import React from 'react';
import { SectionName } from '@/src/components/admin/SectionName';
import { ScheduledReportsSetting } from '@/src/components/emailNotifications/ScheduledReportsSetting';
import type { PanelProps } from './types';

/** Administration › Scheduled reports. Its own chunk (#3243). */
export default function ScheduledReportsPanel({ label }: PanelProps) {
  return (
    <div data-testid="administration-panel-scheduled-reports" className="min-w-0">
      <SectionName name={label('scheduled-reports')} />
      <ScheduledReportsSetting standalone />
    </div>
  );
}
