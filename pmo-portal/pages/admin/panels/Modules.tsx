import React from 'react';
import { SectionName } from '@/src/components/admin/SectionName';
import OrgModules from '../OrgModules';
import type { PanelProps } from './types';

/** Administration › Modules. Its own chunk (#3243). */
export default function ModulesPanel({ label }: PanelProps) {
  return (
    <div data-testid="administration-panel-modules" className="min-w-0">
      <SectionName name={label('modules')} />
      <OrgModules />
    </div>
  );
}
