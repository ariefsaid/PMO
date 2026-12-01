import React from 'react';
import { Link } from 'react-router';
import { StatusPill } from '@/src/components/ui';
import { formatTableMoney } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { Column } from '@/src/components/ui/DataTable';
import type { ContactRow } from '@/src/lib/db/contacts';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { CollectionSpec } from '@/src/lib/collections/spec';

/**
 * The company record's three collections, as data (map #3277 rules 2–3, 5, 11).
 *
 * Today these are three hand-built cards with no search, filter, sort, group, columns or export
 * (each is a link list). This module is the page's own half of the list block: what a contact, a
 * project and a procurement each are, so the three tabs render the same block as the directory
 * pages instead of a third kind of list.
 *
 * `count` is the tab badge: the scoped set's size, not the narrowed view's — the badge answers
 * "how much is in here", while the toolbar's "showing n of N" answers "what am I looking at".
 */

const dash = '—';
const text = (v: string | null | undefined) => (v ?? '').trim();

export function companyContactsCollection(t: (key: string, fallback: string) => string): CollectionSpec<ContactRow> {
  const columns: Column<ContactRow>[] = [
    {
      key: 'name', header: t('companyDetail.contacts.col.name', 'Contact'), kind: 'primary', rowHeader: true,
      cell: (c) => <Link className="font-medium text-primary-text hover:underline" to={`/contacts/${c.id}`}>{c.full_name}</Link>,
      exportValue: (c) => c.full_name,
    },
    { key: 'title', header: t('companyDetail.contacts.col.title', 'Title'), cell: (c) => text(c.title) || dash, exportValue: (c) => c.title ?? '' },
    {
      key: 'email', header: t('companyDetail.field.email', 'Email'),
      cell: (c) => (c.email ? <a className="hover:underline" href={`mailto:${c.email}`}>{c.email}</a> : dash),
      exportValue: (c) => c.email ?? '',
    },
    {
      key: 'phone', header: t('companyDetail.field.phone', 'Phone'),
      cell: (c) => (c.phone ? <a className="hover:underline" href={`tel:${c.phone.replace(/[^+\d]/g, '')}`}>{c.phone}</a> : dash),
      exportValue: (c) => c.phone ?? '',
    },
  ];
  return {
    key: 'company-contacts',
    title: t('companyDetail.contacts.title', 'Contacts'),
    search: (c) => [c.full_name, c.title, c.email, c.phone].filter(Boolean).join(' '),
    filters: [
      {
        key: 'state',
        label: t('companyDetail.contacts.filter.state', 'State'),
        options: [
          { value: '', label: t('common:filter.all', 'All') },
          { value: 'active', label: t('companyDetail.contacts.state.active', 'Active') },
          { value: 'archived', label: t('companyDetail.contacts.state.archived', 'Archived') },
        ],
        test: (c, v) => (v === 'archived' ? c.archived_at !== null : c.archived_at === null),
      },
    ],
    sorts: [
      { key: 'name', label: t('companyDetail.contacts.col.name', 'Contact'), compare: (a, b) => a.full_name.localeCompare(b.full_name) },
      { key: 'title', label: t('companyDetail.contacts.col.title', 'Title'), compare: (a, b) => text(a.title).localeCompare(text(b.title)) },
    ],
    groups: [],
    columns,
    count: (rows) => rows.filter((c) => c.archived_at === null).length,
  };
}

export function companyProjectsCollection(t: (key: string, fallback: string) => string): CollectionSpec<ProjectWithRefs> {
  const columns: Column<ProjectWithRefs>[] = [
    {
      key: 'name', header: t('companyDetail.relatedProjects.heading', 'Related projects'), kind: 'primary', rowHeader: true,
      cell: (p) => <Link className="font-medium text-primary-text hover:underline" to={`/projects/${p.id}`}>{projectDisplayName(p)}</Link>,
      exportValue: (p) => projectDisplayName(p),
    },
    { key: 'status', header: t('common:col.status', 'Status'), kind: 'status', cell: (p) => <StatusPill record="project" state={p.status} />, exportValue: (p) => p.status },
    { key: 'client', header: t('common:col.client', 'Client'), cell: (p) => text(p.client?.name) || dash, exportValue: (p) => p.client?.name ?? '' },
  ];
  return {
    key: 'company-projects',
    title: t('companyDetail.relatedProjects.heading', 'Related projects'),
    search: (p) => [projectDisplayName(p), p.status, p.client?.name].filter(Boolean).join(' '),
    filters: [
      {
        key: 'status',
        label: t('common:col.status', 'Status'),
        // The statuses the page's own rows carry; '' is All.
        options: [{ value: '', label: t('common:filter.all', 'All') }],
        test: (p, v) => p.status === v,
      },
    ],
    sorts: [
      { key: 'name', label: t('common:col.name', 'Name'), compare: (a, b) => projectDisplayName(a).localeCompare(projectDisplayName(b)) },
      { key: 'status', label: t('common:col.status', 'Status'), compare: (a, b) => a.status.localeCompare(b.status) },
    ],
    groups: [{ key: 'status', label: t('common:col.status', 'Status'), of: (p) => p.status }],
    columns,
    count: (rows) => rows.length,
  };
}

export function companyProcurementCollection(t: (key: string, fallback: string) => string): CollectionSpec<ProcurementWithRefs> {
  const columns: Column<ProcurementWithRefs>[] = [
    {
      key: 'title', header: t('companyDetail.relatedProcurement.heading', 'Procurement'), kind: 'primary', rowHeader: true,
      cell: (p) => <Link className="font-medium text-primary-text hover:underline" to={`/procurement/${p.id}`}>{p.pr_number ?? p.title}</Link>,
      exportValue: (p) => p.pr_number ?? p.title,
    },
    { key: 'status', header: t('common:col.status', 'Status'), kind: 'status', cell: (p) => <StatusPill record="procurement" state={p.status} />, exportValue: (p) => p.status },
    { key: 'project', header: t('common:col.project', 'Project'), cell: (p) => (p.project ? projectDisplayName(p.project) : dash), exportValue: (p) => (p.project ? projectDisplayName(p.project) : '') },
    {
      key: 'total', header: t('common:col.total', 'Total'), kind: 'money', align: 'num',
      cell: (p) => formatTableMoney(p.total_value, p.currency) ?? dash,
      exportValue: (p) => p.total_value,
    },
  ];
  return {
    key: 'company-procurement',
    title: t('companyDetail.relatedProcurement.heading', 'Procurement'),
    search: (p) => [p.pr_number, p.po_number, p.title, p.status, p.project ? projectDisplayName(p.project) : null].filter(Boolean).join(' '),
    filters: [
      {
        key: 'status',
        label: t('common:col.status', 'Status'),
        options: [{ value: '', label: t('common:filter.all', 'All') }],
        test: (p, v) => p.status === v,
      },
    ],
    sorts: [
      { key: 'title', label: t('common:col.name', 'Name'), compare: (a, b) => (a.pr_number ?? a.title).localeCompare(b.pr_number ?? b.title) },
      { key: 'status', label: t('common:col.status', 'Status'), compare: (a, b) => a.status.localeCompare(b.status) },
      { key: 'total', label: t('common:col.total', 'Total'), compare: (a, b) => a.total_value - b.total_value },
    ],
    groups: [{ key: 'status', label: t('common:col.status', 'Status'), of: (p) => p.status }],
    columns,
    count: (rows) => rows.length,
  };
}
