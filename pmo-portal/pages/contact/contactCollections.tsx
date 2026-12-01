import React from 'react';
import { Link } from 'react-router';
import { formatDay } from '@/src/lib/format';
import type { Column } from '@/src/components/ui/DataTable';
import type { ContactMeetingRef } from '@/src/lib/db/meetings';
import type { RecordCollectionConfig } from '@/pages/lists/RecordCollection';

/**
 * The contact record's Meetings collection (#3277 rules 2–3, 6; #3278): the columns, filters and
 * group dimension the block needs. Data comes from `useContactMeetings` — the same RLS-scoped read
 * the activity feed unions in (DD-MTG-6) — so the section and the timeline never disagree.
 */
export const CONTACT_MEETINGS_ID = 'contact-meetings';

type T = (key: string, fallback: string) => string;

export function contactMeetingsCollection(t: T): RecordCollectionConfig<ContactMeetingRef> {
  const columns: Column<ContactMeetingRef>[] = [
    {
      key: 'title', header: t('crm:contactRecord.meetings.col.title', 'Meeting'), kind: 'primary', rowHeader: true,
      cell: (m) => <Link className="font-medium text-primary-text hover:underline" to={`/meetings/${m.id}`}>{m.title}</Link>,
      exportValue: (m) => m.title,
    },
    {
      key: 'occurred', header: t('crm:contactRecord.meetings.col.date', 'Date'), kind: 'date', align: 'num',
      cell: (m) => <span className="tabular-nums">{formatDay(m.occurred_at)}</span>,
      exportValue: (m) => m.occurred_at, exportType: 'date',
    },
  ];
  return {
    search: (m) => `${m.title} ${formatDay(m.occurred_at)}`,
    group: {
      label: t('crm:contactRecord.meetings.group.label', 'Group by'),
      options: [{ value: 'month', label: t('crm:contactRecord.meetings.group.month', 'Group: Month') }],
      // The dimension this record's meetings have: the month they happened in.
      of: (m) => m.occurred_at.slice(0, 7),
    },
    columns,
  };
}
