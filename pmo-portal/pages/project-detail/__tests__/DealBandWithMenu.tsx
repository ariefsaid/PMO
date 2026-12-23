import React, { useState } from 'react';
import { RecordMenu, type RecordMenuItem } from '@/src/components/templates/RecordMenu';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import DealBand from '../../sales/DealBand';

/** The deal band with a stand-in for the page header's menu, which shows the outcomes on a phone. */
export const DealBandWithMenu: React.FC<{ project: ProjectWithRefs }> = ({ project }) => {
  const [items, setItems] = useState<RecordMenuItem[]>([]);
  return <>{items.length > 0 && <RecordMenu items={items} ariaLabel="Project actions" />}<DealBand project={project} onPhoneMenuItems={setItems} /></>;
};
