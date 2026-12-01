import React from 'react';
import { Link } from 'react-router';
import { formatDay } from '@/src/lib/format';
import type { Column } from '@/src/components/ui/DataTable';
import type { ContactMeetingRef } from '@/src/lib/db/meetings';
import type { CollectionSpec } from '@/src/lib/collections/spec';

/**
 * The contact record's Meetings collection (map #3277 rule 5: full scoped list where people work
 * it, otherwise a count that links to the module list).
 *
 * Today the contact page has no meetings section at all: the contact's timeline unions minuted
 * meetings into its activity feed (`useContactMeetings`, DD-MTG-6), which reads well as history but
 * gives no list to work. This is the reader's half of that list block — the meeting, when it was,
 * and a link to the record — so phase B can render it as a scoped tab or a count + link without
 * inventing the shape again.
 *
 * Deliberately no import: a meeting is created from the Meetings module, never imported into a
 * contact. Export and search come from the block.
 */
export function contactMeetingsCollection(t: (key: string, fallback: string) => string): CollectionSpec<ContactMeetingRef> {
  const columns: Column<ContactMeetingRef>[] = [
    {
      key: 'title', header: t('contactDetail.meetings.col.title', 'Meeting'), kind: 'primary', rowHeader: true,
      cell: (m) => <Link className="font-medium text-primary-text hover:underline" to={`/meetings/${m.id}`}>{m.title}</Link>,
      exportValue: (m) => m.title,
    },
    {
      key: 'occurred', header: t('contactDetail.meetings.col.date', 'Date'), kind: 'date', align: 'num',
      cell: (m) => <span className="tabular-nums">{formatDay(m.occurred_at)}</span>,
      exportValue: (m) => m.occurred_at,
    },
  ];
  return {
    key: 'contact-meetings',
    title: t('contactDetail.meetings.title', 'Meetings'),
    search: (m) => `${m.title} ${formatDay(m.occurred_at)}`,
    filters: [],
    sorts: [
      { key: 'date', label: t('contactDetail.meetings.col.date', 'Date'), compare: (a, b) => a.occurred_at.localeCompare(b.occurred_at) },
      { key: 'title', label: t('contactDetail.meetings.col.title', 'Meeting'), compare: (a, b) => a.title.localeCompare(b.title) },
    ],
    // The only dimension this record's meetings have: the month they happened in.
    groups: [{ key: 'month', label: t('contactDetail.meetings.group.month', 'Month'), of: (m) => m.occurred_at.slice(0, 7) }],
    columns,
    count: (rows) => rows.length,
  };
}
