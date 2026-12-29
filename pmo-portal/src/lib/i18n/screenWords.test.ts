import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type Tree = { [key: string]: string | Tree };
const load = (lng: 'en' | 'id', ns: string): Tree =>
  JSON.parse(readFileSync(resolve(__dirname, `../../../public/locales/${lng}/${ns}.json`), 'utf8'));
const at = (tree: Tree, path: string): unknown =>
  path.split('.').reduce<unknown>((node, key) => (node as Tree | undefined)?.[key], tree);
const strings = (node: unknown): string[] =>
  typeof node === 'string' ? [node] : node && typeof node === 'object' ? Object.values(node).flatMap(strings) : [];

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
