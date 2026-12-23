import React from 'react';

/** A quiet label over a group of a hub (Off track, Position, Links): small capitals, no heading level, no frame. */
export const GroupLabel: React.FC<{ id: string; children: React.ReactNode; className?: string }> = ({ id, children, className }) => (
  <p data-testid={`group-label-${id}`} className={className ?? 'mb-2 text-control font-medium uppercase tracking-wide text-muted-foreground'}>{children}</p>
);
