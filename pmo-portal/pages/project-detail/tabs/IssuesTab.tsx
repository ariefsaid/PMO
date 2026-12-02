import React from 'react';
import { IncidentsList } from '../../incidents/IncidentsList';

const IssuesTab: React.FC<{ projectId: string; onCountChange?: (count: number | null) => void }> = ({ projectId, onCountChange }) => (
  <IncidentsList scope={{ projectId }} embedded onCountChange={onCountChange} />
);

export default IssuesTab;
