import React, { useState } from 'react';
import type { TFunction } from 'i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { DisclosurePanel } from '@/src/components/blocks/DisclosurePanel';
import { SelectField } from '@/src/components/blocks/fields/SelectField';
import { ReasonLine } from '@/src/components/blocks/ReasonLine';
import { TextLink } from '@/src/components/blocks/TextLink';
import { ProjectSearchField } from '@/src/components/projects/ProjectSearchField';
import { Drawer, DrawerTotals, type DrawerTotalRow } from '@/src/components/templates/Drawer';
import type { BesideLine } from './ProfitSummaryPanel';

/** The totals on a phone: closed it is one line, opened it holds the figures, what is open and the lines beside the profit. */
export const PhoneProfitTotal: React.FC<{ t: TFunction; label: string; amount: React.ReactNode; rows: DrawerTotalRow[]; findings: React.ReactNode; lines?: BesideLine[]; bills?: string[] }> = ({ t, label, amount, rows, findings, lines = [], bills = [] }) => (
  <DisclosurePanel spacious endArrow data-testid="daily-profit-phone-total" className="rounded-none border-0" label={<>{label} <span className="tabular-nums">{amount}</span></>}>
    <div className="space-y-3 pb-1 pt-2">
      <DrawerTotals rows={rows} />
      {findings}
      {lines.map((line) => (
        <div key={line.key} className="text-control">
          <p className="font-semibold tabular-nums">{line.text}</p>
          <p className="text-muted-foreground">{line.caption}</p>
          {line.onClick && <TextLink className="min-h-11 text-left" onClick={line.onClick}>{t('notice.leftOutLink')}</TextLink>}
        </div>
      ))}
      {bills.map((text) => <ReasonLine key={text}>{text}</ReasonLine>)}
    </div>
  </DisclosurePanel>
);

/** The filter of a phone: one button with the number of filters in use, and a sheet. A choice goes to the address at once. */
export const PhoneProfitFilter: React.FC<{
  t: TFunction; projectId: string; view: string; viewOptions: { value: string; label: string }[];
  onProject: (id: string) => void; onView: (view: string) => void; onClear: () => void;
}> = ({ t, projectId, view, viewOptions, onProject, onView, onClear }) => {
  const [open, setOpen] = useState(false);
  const active = [projectId, view].filter(Boolean).length;
  return (
    <>
      <Button type="button" variant="outline" className="min-h-11 shrink-0" onClick={() => setOpen(true)}>{active > 0 ? t('page.filterCount', { count: active }) : t('page.filter')}</Button>
      {open && (
        <Drawer
          open
          sheetOnPhone
          onClose={() => setOpen(false)}
          title={t('page.filter')}
          footer={(
            <div className="grid w-full grid-cols-2 gap-2">
              <Button type="button" variant="outline" className="min-h-11" disabled={active === 0} onClick={onClear}>{t('page.clearFilters')}</Button>
              <Button type="button" className="min-h-11" onClick={() => setOpen(false)}>{t('page.closeFilter')}</Button>
            </div>
          )}
        >
          <div className="flex flex-col gap-4">
            <ProjectSearchField label={t('page.addFilterProject')} value={projectId} noneLabel={t('page.chooseProject')} anyStage inlineOnPhone onChange={onProject} />
            <SelectField label={t('page.view')} value={view} options={viewOptions} onChange={onView} />
          </div>
        </Drawer>
      )}
    </>
  );
};
