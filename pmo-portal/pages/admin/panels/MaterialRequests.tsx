import React from 'react';
import { MaterialRequestSettingsContent } from '../../MaterialRequestSettings';

export default function MaterialRequestsPanel() { return <div data-testid="administration-panel-material-requests" className="overflow-hidden rounded-xl border border-border bg-card [&>section]:rounded-none [&>section]:border-0 [&>section+section]:border-t"><MaterialRequestSettingsContent showReadOnlyNotice /></div>; }
