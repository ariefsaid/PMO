import React from 'react';
import { Card, CardContent } from '@/src/components/shadcn/card';

/**
 * PanelCard: a plain card for the side panel of a record page, such as a budget impact or a money summary.
 * It brings its own padding and does not scroll. A card with a title, a count and events is `ActivityPanel`.
 */
export const PanelCard: React.FC<{ children: React.ReactNode; className?: string; 'data-testid'?: string }> = ({ children, className, 'data-testid': testId }) => (
  // A summary that has nothing to show renders nothing inside, and the card then hides itself.
  <Card data-testid={testId} className={['has-[>[data-slot=card-content]:empty]:hidden', className].filter(Boolean).join(' ')}>
    <CardContent className="min-w-0">{children}</CardContent>
  </Card>
);
