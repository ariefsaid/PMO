import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type Tree = { [key: string]: string | Tree };
const load = (lng: 'en' | 'id', ns: string): Tree =>
  JSON.parse(readFileSync(resolve(__dirname, `../../../public/locales/${lng}/${ns}.json`), 'utf8'));
const at = (tree: Tree, path: string): unknown =>
  path.split('.').reduce<unknown>((node, key) => (node as Tree | undefined)?.[key], tree);
const strings = (node: unknown): string[] =>
  typeof node === 'string' ? [node] : node && typeof node === 'object' ? Object.values(node).flatMap(strings) : [];
const paths = (node: Tree, prefix = ''): [string, string][] =>
  Object.entries(node).flatMap(([key, value]) => (typeof value === 'string' ? [[prefix + key, value]] : paths(value, `${prefix}${key}.`)));
const namespaces = readdirSync(resolve(__dirname, '../../../public/locales/en')).filter((file) => file.endsWith('.json')).map((file) => file.slice(0, -5));

describe('#3090 one word for one thing on Bahasa screens', () => {
  it.each(['leave.goesTo', 'leave.approvalRouting'])('crews %s names the HR Manager as the job role list does', (path) => {
    expect(at(load('id', 'crews'), path)).toContain('Manajer SDM memutuskan');
    expect(at(load('id', 'crews'), path)).not.toContain('HR Manager');
  });

  it('no meeting text keeps the English "action item"', () => {
    const texts = [...strings(load('id', 'meetings')), ...strings(load('id', 'commonPages').meetingDetail), ...strings(load('id', 'common').meetings)];
    expect(texts.filter((text) => /action item|butir tindakan/i.test(text))).toEqual([]);
  });

  it('the timesheets screen uses the terms word, "lembar waktu"', () => {
    expect(at(load('id', 'common'), 'terms.timesheet')).toBe('Lembar waktu');
    expect(strings(load('id', 'timesheets')).filter((text) => /timesheet/i.test(text.replace(/\$t\([^)]*\)/g, '')))).toEqual([]);
  });

  it.each([
    ['common', 'procurementDetail.action.submitRequest'],
    ['procurementRecord', 'action.submit'],
    ['common', 'expenses.actions.submit'],
  ])('%s %s is the one submit button wording', (ns, path) => {
    expect(at(load('id', ns), path)).toBe('Ajukan untuk persetujuan');
  });

  it.each([
    ['procurementRecord', 'holder.nextSubmit'],
    ['expenseClaims', 'holder.nextDraft_one'],
    ['expenseClaims', 'holder.nextDraft_other'],
    ['expenseClaims', 'holder.nextDraftAdvance'],
  ])('%s %s names the submit button beside it', (ns, path) => {
    expect(at(load('id', ns), path)).toMatch(/^ajukan untuk persetujuan\./);
  });

  it('the project form title says "Ubah", like the button that opens it', () => {
    expect(at(load('id', 'common'), 'projectDetail.header.action.edit')).toBe('Ubah');
    expect(at(load('id', 'common'), 'projectForm.title.edit')).toBe('Ubah proyek');
  });

  it('the budget "Watch" status has one word', () => {
    expect(at(load('id', 'project'), 'projectDetail.budget.watch')).toBe(at(load('id', 'finance'), 'projectDetail.budget.watch'));
  });

  it('the issue settings group says "isu", like its cards', () => {
    const groups = at(load('id', 'administration'), 'adminShell.settingsGroups') as Tree;
    expect(groups.projectsIssues).toBe('Isu');
    expect(groups.issuesDescription).toBe('Kelola jenis isu dan pelaporan.');
  });

  it('the meeting form names its date field "Tanggal", beside "Jam"', () => {
    expect(at(load('id', 'common'), 'meetings.form.when.label')).toBe('Tanggal');
    expect(at(load('id', 'meetingCreate'), 'time')).toBe('Jam');
  });

  it('every "Open full page" action has the one Bahasa wording', () => {
    const wordings = namespaces.flatMap((ns) => {
      const id = load('id', ns);
      return paths(load('en', ns)).filter(([, text]) => text === 'Open full page').map(([path]) => `${ns} ${path}: ${String(at(id, path))}`);
    });
    expect(wordings.length).toBeGreaterThan(5);
    expect(wordings.filter((wording) => !wording.endsWith(': Buka halaman lengkap'))).toEqual([]);
    expect(namespaces.filter((ns) => strings(load('id', ns)).some((text) => /halaman penuh/i.test(text)))).toEqual([]);
  });

  it('the purchase tracker can say that an invoice has no payment yet', () => {
    expect(at(load('id', 'procurementRecord'), 'stage.payment')).toBe('pembayaran');
    expect(at(load('id', 'procurementRecord'), 'stage.payments')).toBe('pembayaran');
  });
});

describe('#2355 the setup checklist gives fiscal year work to platform staff', () => {
  it.each(['en', 'id'] as const)('every fiscal year state (%s) names the platform Operator, never the client Admin', (lng) => {
    const { label, ...states } = at(load(lng, 'administration'), 'integrations.fiscalYear') as Tree;
    expect(label).toBeTruthy();
    expect(Object.keys(states)).toHaveLength(8);
    expect(strings(states).filter((text) => !/platform operator|operator platform/i.test(text) || /admin/i.test(text))).toEqual([]);
  });
});

describe('#3090 text that names what the screen really offers', () => {
  it('the project tab key says the live tab label', () => {
    expect(at(load('en', 'common'), 'projectDetail.tabs.workOrders')).toBe(at(load('en', 'common'), 'terms.clientWorkOrder'));
  });

  it.each(['en', 'id'] as const)('the closing-time report (%s) does not send people to a switch that does not exist', (lng) => {
    expect(at(load(lng, 'incidents'), 'closingReport.disabledMessage')).not.toMatch(/Administra/i);
  });

  it.each(['en', 'id'] as const)('the profile preferences (%s) no longer claim to apply before Save', (lng) => {
    expect(at(load(lng, 'profilePreferences'), 'textSize.help')).toBeUndefined();
    expect(at(load(lng, 'profilePreferences'), 'homeLayout.help')).toBeUndefined();
  });

  it.each([
    'src/hooks/useProjectStatusLabel.ts',
    'src/hooks/useProcurementStageLabel.ts',
    'pages/AdministrationExchangeRates.tsx',
    'src/components/fx/FxRateForm.tsx',
    'src/components/fx/FxRateUpload.tsx',
  ])('the code defaults in %s equal the English locale text', (file) => {
    const catalogue = { ...load('en', 'common'), ...load('en', 'commonPages') };
    const source = readFileSync(resolve(__dirname, '../../..', file), 'utf8');
    const calls = [...source.matchAll(/\bt\('([\w.]+)',\s*'((?:[^'\\]|\\.)*)'/g)].map(([, key, text]) => [key, text.replace(/\\'/g, "'")]);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter(([key, text]) => typeof at(catalogue, key) === 'string' && at(catalogue, key) !== text)).toEqual([]);
  });
});
