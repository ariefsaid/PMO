import React from 'react';
import { Badge } from '@/src/components/reui/badge';

/**
 * The mark of a changed line. The words always carry the meaning, colour never stands alone (EXPERIENCE, Accessibility). Blue is for what the checker
 * changed when the author or the validator reads it. Grey is for the checker's own working view, for the author's own changes and removals, and for a plain removed line.
 */
export const LineLabelBadge: React.FC<{ tone: 'grey' | 'blue'; children: React.ReactNode; testId?: string }> = ({ tone, children, testId }) => (
  <Badge variant={tone === 'blue' ? 'info-light' : 'secondary'} className="border-transparent font-normal" data-testid={testId}>{children}</Badge>
);
