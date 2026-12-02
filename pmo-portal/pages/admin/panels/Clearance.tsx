import React from 'react';
import { ModuleGate } from '@/src/components/admin/ModuleGate';
import { SectionName } from '@/src/components/admin/SectionName';
import Clearance from '../Clearance';
import type { PanelProps } from './types';

/** Administration › Clearance. Its own chunk (#3243). */
export default function ClearancePanel({ label }: PanelProps) {
  return (
    <div data-testid="administration-panel-clearance" className="min-w-0">
      <SectionName name={label('clearance')} />
      <ModuleGate module="modulePeopleCrews"><Clearance /></ModuleGate>
    </div>
  );
}
