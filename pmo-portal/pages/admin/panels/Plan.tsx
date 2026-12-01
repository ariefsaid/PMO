import React from 'react';
import { SectionName } from '@/src/components/admin/SectionName';
import YourPlan from '../../YourPlan';
import type { PanelProps } from './types';

/** Administration › Your plan. Its own chunk (#3243). */
export default function PlanPanel({ label }: PanelProps) {
  return (
    <div data-testid="administration-panel-plan" className="min-w-0">
      <SectionName name={label('plan')} />
      <YourPlan />
    </div>
  );
}
