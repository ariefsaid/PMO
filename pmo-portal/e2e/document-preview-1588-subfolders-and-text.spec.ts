// @e2e-isolation: self-isolated — the text journey uploads to its own uniquely titled document (Date.now()); the folder journey adds a synthetic linked row to this page's reads and mocks Microsoft at the custody boundary, so it writes nothing.
import { test, expect, type Page } from '@playwright/test';
import { login } from './helpers';
import { PROJECT_ID, createDocument, openDocumentsTab, openRowMenu, showRegister } from './document-file-upload.helpers';
import { CORS, seedRegisterPage } from './support/m365-documents-mocks';

/**
 * #1588 — a Project Manager reads a file that sits in a sub-folder of a linked Microsoft folder, and a
 * CSV stored in PMO, without leaving the document viewer.
 *
 * Goal oracle: the sub-folder's file opens in the viewer and the way back up returns to the first list;
 * the stored CSV's own characters are on screen, its markup shown as characters.
 */

test.setTimeout(120_000);

const DRIVE = 'synthetic-drive';
const ROOT = 'synthetic-root-folder';
const FOLDER_ID = '90000000-0000-0000-0000-0000000000f2';
const FOLDER_TITLE = 'Synthetic handover folder';
const EMBED = 'https://synthetic.sharepoint.com/sites/project/_layouts/15/embed.aspx?synthetic=1';
const web = (name: string) => `https://synthetic.sharepoint.com/sites/project/Shared%20Documents/${encodeURIComponent(name)}`;
const graphItem = (id: string, name: string, kind: 'file' | 'folder') => ({
  id, name, webUrl: web(name), size: 1000, lastModifiedDateTime: '2026-11-18T09:00:00Z',
  parentReference: { driveId: DRIVE, path: '/drive/root:/Project' },
  ...(kind === 'folder' ? { folder: { childCount: 1 } } : { file: { mimeType: 'application/pdf' } }),
});
const CHILDREN: Record<string, unknown[]> = {
  [ROOT]: [graphItem('sub-drawings', 'Drawings', 'folder'), graphItem('file-plan', 'Handover plan.pdf', 'file')],
  'sub-drawings': [graphItem('file-ga', 'General arrangement.pdf', 'file'), graphItem('file-cad', 'Site model.dwg', 'file')],
};

async function mockMicrosoft(page: Page, previews: unknown[]) {
  await page.route('**/functions/v1/m365-token-custody', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = route.request().postDataJSON() as { action?: string; path?: string; child_item_id?: string; document_ids?: string[] };
    const json = (payload: unknown, status = 200) => route.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(payload) });
    if (body.action === 'connection_status') {
      return json({ connected: true, status: 'active', connected_at: '2026-10-01T00:00:00Z', last_refresh_at: null, scopes: ['Files.Read'] });
    }
    if (body.action === 'check_documents') return json({ checked: body.document_ids?.length ?? 0 });
    if (body.action === 'preview_document') {
      previews.push(body);
      return body.child_item_id === 'file-ga'
        ? json({ name: 'General arrangement.pdf', get_url: EMBED })
        : json({ error: 'PREVIEW_UNSUPPORTED', message: 'stubbed' }, 422);
    }
    const match = body.action === 'graph_proxy' ? /^\/drives\/[^/]+\/items\/([^/]+)\/children$/.exec(body.path ?? '') : null;
    if (match) return json({ value: CHILDREN[decodeURIComponent(match[1])] ?? [] });
    return json({ error: 'INTERNAL_ERROR', message: 'stubbed' }, 500);
  });
  await page.route('https://synthetic.sharepoint.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>Synthetic drawing</p>' }));
  await seedRegisterPage(page, [{
    id: FOLDER_ID, org_id: '00000000-0000-0000-0000-000000000000', project_id: PROJECT_ID,
    author_id: null, title: FOLDER_TITLE, category: null, code: null, revision: null, doc_date: null, file_path: null,
    parent_document_id: null, created_at: '2026-10-01T00:00:00Z', status: 'Draft', source: 'onedrive',
    ms_drive_id: DRIVE, ms_item_id: ROOT, ms_item_kind: 'folder', ms_item_name: 'Handover', ms_web_url: web('Handover'),
    ms_linked_by: '00000000-0000-0000-0000-000000000000', ms_linked_at: '2026-10-01T00:00:00Z', ms_last_verified_at: null,
    ms_drift_state: null, ms_content_tag_at_issue: null, ms_version_id_at_issue: null, ms_check_claim: null,
  }]);
}

test('#1588: a PM opens a sub-folder of a linked folder, previews its file and comes back up', async ({ page }) => {
  const previews: unknown[] = [];
  await mockMicrosoft(page, previews);
  await login(page, 'pm@acme.test');
  await page.goto(`/projects/${PROJECT_ID}`);
  await page.getByRole('tab', { name: 'Documents' }).click();
  await showRegister(page);
  await page.getByLabel(`View ${FOLDER_TITLE}`).click();
  const drawer = page.getByRole('dialog', { name: FOLDER_TITLE });
  await drawer.getByRole('button', { name: 'Show files' }).click();
  const list = drawer.getByRole('list', { name: 'Files in this folder' });
  await expect(list.getByText('Handover plan.pdf')).toBeVisible({ timeout: 15_000 });

  await list.getByRole('button', { name: 'Show files in Drawings' }).click();
  await expect(list.getByText('General arrangement.pdf')).toBeVisible({ timeout: 15_000 });
  await expect(list.getByText('Handover plan.pdf')).toHaveCount(0);

  await list.getByRole('button', { name: 'Preview General arrangement.pdf' }).click();
  const viewer = page.getByRole('dialog', { name: 'General arrangement.pdf' });
  await expect(viewer.frameLocator('iframe').getByText('Synthetic drawing')).toBeVisible({ timeout: 15_000 });
  expect(previews).toEqual([{ action: 'preview_document', kind: 'project_document', id: FOLDER_ID, child_item_id: 'file-ga' }]);
  await viewer.getByRole('button', { name: 'Close' }).click();

  // A CAD file: the viewer says it has no preview and keeps the way to open it.
  await list.getByRole('button', { name: 'Preview Site model.dwg' }).click();
  const cad = page.getByRole('dialog', { name: 'Site model.dwg' });
  await expect(cad.getByText("Preview isn't available for this file type.")).toBeVisible({ timeout: 15_000 });
  await expect(cad.getByRole('link', { name: 'Open in SharePoint' })).toHaveAttribute('href', web('Site model.dwg'));
  await cad.getByRole('button', { name: 'Close' }).click();

  await drawer.getByRole('button', { name: 'Back to Handover' }).click();
  await expect(list.getByText('Handover plan.pdf')).toBeVisible();
  await expect(drawer.getByRole('button', { name: /^Back to/ })).toHaveCount(0);
});

test('#1588: a PM reads a stored CSV in the viewer as plain text', async ({ page }) => {
  const title = `CSV Journey ${Date.now()}`;
  const csv = 'item,qty\n<b>Cable tray</b>,12\n';
  await login(page, 'pm@acme.test');
  await openDocumentsTab(page);
  const row = await createDocument(page, { title, code: `CSV-${Date.now()}`, category: 'Drawing' });
  await row.getByLabel(`View ${title}`).click();
  const drawer = page.getByRole('dialog', { name: title });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), drawer.getByLabel(`Upload file for ${title}`).click()]);
  await chooser.setFiles({ name: 'cable-tray.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(row.getByText('cable-tray.csv')).toBeVisible({ timeout: 15_000 });
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(drawer).not.toBeVisible({ timeout: 10_000 });

  await openRowMenu(page, row);
  await page.getByRole('menuitem', { name: 'Preview', exact: true }).click();
  const text = page.getByRole('dialog', { name: title }).getByRole('region', { name: title });
  await expect(text).toBeVisible({ timeout: 15_000 });
  expect(await text.textContent()).toBe(csv);
  await expect(text.locator('b')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: title }).getByRole('button', { name: 'Download' })).toBeVisible();
});
