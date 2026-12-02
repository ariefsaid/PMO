import React from 'react';
import { SectionName } from '@/src/components/admin/SectionName';
import TaskTemplates from '../TaskTemplates';
import type { PanelProps } from './types';

/** Administration › Task templates. Its own chunk (#3243). */
export default function TaskTemplatesPanel({ label }: PanelProps) {
  return <div data-testid="administration-panel-task-templates" className="min-w-0"><SectionName name={label('task-templates')} /><TaskTemplates /></div>;
}
