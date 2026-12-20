import React from 'react';
import { MaterialRequestSettingsContent } from '../../MaterialRequestSettings';

export default function MaterialRequestsPanel() { return <div data-testid="administration-panel-material-requests" className="flex flex-col gap-4"><MaterialRequestSettingsContent showReadOnlyNotice /></div>; }
