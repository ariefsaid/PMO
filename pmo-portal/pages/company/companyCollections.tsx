import React from 'react';
import { Link } from 'react-router';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { formatTableMoney } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { Column } from '@/src/components/templates/table/DataTable';
import type { ContactRow } from '@/src/lib/db/contacts';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { EmbeddedListSpec } from '@/pages/lists/useEmbeddedList';

/**
 * The company record's three collections, as the list block's config (#3277 rules 2–3, 6, 11;
 * #3278). Each function returns only what is true about that collection's rows — columns, the search
 * text, the filter fields, the group dimension — and the block supplies header, toolbar, sort,
 * columns chooser, export and pager. Filter values are the chips builder's fields: one value per key.
 */

type T = (key: string, fallback: string) => string;

const dash = '—';
const text = (v: string | null | undefined) => (v ?? '').trim();

export const COMPANY_CONTACTS_ID = 'company-contacts';

export function companyContactsCollection(t: T): EmbeddedListSpec<ContactRow> {
  const columns: Column<ContactRow>[] = [
    {
      key: 'name', header: t('crm:companyRecord.contacts.col.name', 'Contact'), kind: 'primary', rowHeader: true,
      // The row's own open action, named the way the record list always named it.
      cell: (c) => <Link className="font-medium text-primary-text hover:underline" aria-label={`${t('crm:companyRecord.contacts.openRow', 'Open')} ${c.full_name}`} to={`/contacts/${c.id}`}>{c.full_name}</Link>,
      exportValue: (c) => c.full_name,
    },
    { key: 'title', header: t('crm:companyRecord.contacts.col.title', 'Title'), cell: (c) => text(c.title) || dash, exportValue: (c) => c.title ?? '' },
    {
      key: 'email', header: t('contactDetail.field.email', 'Email'),
      cell: (c) => (c.email ? <a className="hover:underline" href={`mailto:${c.email}`}>{c.email}</a> : dash),
      exportValue: (c) => c.email ?? '',
    },
    {
      key: 'phone', header: t('contactDetail.field.phone', 'Phone'),
      cell: (c) => (c.phone ? <a className="hover:underline" href={`tel:${c.phone.replace(/[^+\d]/g, '')}`}>{c.phone}</a> : dash),
      exportValue: (c) => c.phone ?? '',
    },
  ];
  return {
    search: (c) => [c.full_name, c.title, c.email, c.phone].filter(Boolean).join(' '),
    filterDefs: [
      {
        key: 'state',
        label: t('crm:companyRecord.contacts.filter.state', 'State'),
        kind: 'select',
        options: [
          { value: 'active', label: t('crm:companyRecord.contacts.state.active', 'Active') },
          { value: 'archived', label: t('crm:companyRecord.contacts.state.archived', 'Archived') },
        ],
      },
    ],
    matches: (c, values) => (values.state === 'archived' ? c.archived_at !== null : values.state === 'active' ? c.archived_at === null : true),
    columns,
  };
}

export const COMPANY_PROJECTS_ID = 'company-projects';

export function companyProjectsCollection(t: T, rows: readonly ProjectWithRefs[]): EmbeddedListSpec<ProjectWithRefs> {
  const columns: Column<ProjectWithRefs>[] = [
    {
      key: 'name', header: t('companyDetail.relatedProjects.heading', 'Related projects'), kind: 'primary', rowHeader: true,
      cell: (p) => <Link className="font-medium text-primary-text hover:underline" to={`/projects/${p.id}`}>{projectDisplayName(p)}</Link>,
      exportValue: (p) => projectDisplayName(p),
    },
    { key: 'status', header: t('crm:companyRecord.col.status', 'Status'), kind: 'status', cell: (p) => <StatusPill record="project" state={p.status} />, exportValue: (p) => p.status },
    { key: 'client', header: t('crm:companyRecord.col.client', 'Client'), cell: (p) => text(p.client?.name) || dash, exportValue: (p) => p.client?.name ?? '' },
  ];
  return {
    search: (p) => [projectDisplayName(p), p.status, p.client?.name].filter(Boolean).join(' '),
    filterDefs: [
      {
        key: 'status',
        label: t('crm:companyRecord.col.status', 'Status'),
        kind: 'select',
        options: [...new Set(rows.map((p) => p.status))].sort().map((status) => ({ value: status, label: status })),
      },
    ],
    matches: (p, values) => (values.status ? p.status === values.status : true),
    group: {
      label: t('crm:companyRecord.projects.group.label', 'Group by'),
      options: [{ value: 'status', label: t('crm:companyRecord.projects.group.status', 'Group: Status') }],
      of: (p) => p.status,
    },
    columns,
  };
}

export const COMPANY_PROCUREMENT_ID = 'company-procurement';

export function companyProcurementCollection(t: T, rows: readonly ProcurementWithRefs[]): EmbeddedListSpec<ProcurementWithRefs> {
  const columns: Column<ProcurementWithRefs>[] = [
    {
      key: 'title', header: t('companyDetail.relatedProcurement.heading', 'Procurement'), kind: 'primary', rowHeader: true,
      cell: (p) => <Link className="font-medium text-primary-text hover:underline" to={`/procurement/${p.id}`}>{p.pr_number ?? p.title}</Link>,
      exportValue: (p) => p.pr_number ?? p.title,
    },
    { key: 'status', header: t('crm:companyRecord.col.status', 'Status'), kind: 'status', cell: (p) => <StatusPill record="procurement" state={p.status} />, exportValue: (p) => p.status },
    { key: 'project', header: t('crm:companyRecord.col.project', 'Project'), cell: (p) => (p.project ? projectDisplayName(p.project) : dash), exportValue: (p) => (p.project ? projectDisplayName(p.project) : '') },
    {
      key: 'total', header: t('crm:companyRecord.col.total', 'Total'), kind: 'money', align: 'num',
      cell: (p) => formatTableMoney(p.total_value, p.currency) ?? dash,
      exportValue: (p) => p.total_value, exportType: 'number',
    },
  ];
  return {
    search: (p) => [p.pr_number, p.po_number, p.title, p.status, p.project ? projectDisplayName(p.project) : null].filter(Boolean).join(' '),
    filterDefs: [
      { key: 'status', label: t('crm:companyRecord.col.status', 'Status'), kind: 'select', options: [...new Set(rows.map((p) => p.status))].sort().map((status) => ({ value: status, label: status })) },
    ],
    matches: (p, values) => (values.status ? p.status === values.status : true),
    group: {
      label: t('crm:companyRecord.procurement.group.label', 'Group by'),
      options: [
        { value: 'status', label: t('crm:companyRecord.procurement.group.status', 'Group: Status') },
        { value: 'project', label: t('crm:companyRecord.procurement.group.project', 'Group: Project') },
      ],
      of: (p) => (p.project ? projectDisplayName(p.project) : null),
    },
    columns,
  };
}
