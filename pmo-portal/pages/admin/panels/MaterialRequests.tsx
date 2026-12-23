import React from 'react';
import { SettingsContentFrame } from '@/src/components/templates/SettingsContentFrame';
import { MaterialRequestSettingsContent } from '../../MaterialRequestSettings';

export default function MaterialRequestsPanel() {
  return <SettingsContentFrame framed="flush"><div data-testid="administration-panel-material-requests" className="[&>section]:rounded-none [&>section]:border-0 [&>section+section]:border-t"><MaterialRequestSettingsContent showReadOnlyNotice /></div></SettingsContentFrame>;
}
