/** Tests for scripts/check-field-bindings.mjs (#3573). Run: node --test scripts/check-field-bindings.test.mjs */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { addedPackages, importedPackages, loadMeanings, makeReader, run, selfTest } from './check-field-bindings.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FX = 'scripts/field-bindings-fixtures';
const meanings = () => loadMeanings(join(HERE, 'field-bindings-fixtures/declared-meanings.json'));
const scan = (...names) => run({ meanings: meanings(), files: names.map((n) => `${FX}/${n}`) });
const cli = (args) => spawnSync('node', [join(HERE, 'check-field-bindings.mjs'), '--meanings', join(HERE, 'field-bindings-fixtures/declared-meanings.json'), ...args], { cwd: join(HERE, '..'), encoding: 'utf8' });

test('every fixture produces the recorded status and rule', () => assert.deepEqual(selfTest(), []));

test('typed internal codes, free currency, a stored label and a wrong source fail with their own rule', () => {
  const rules = (n) => scan(n).records.filter((r) => r.status === 'invalid').map((r) => r.rule);
  assert.deepEqual(rules('typed-code.tsx').sort(), ['typed-internal-code', 'typed-internal-code', 'typed-internal-code', 'typed-internal-code']);
  assert.deepEqual(rules('free-currency.tsx'), ['free-currency']);
  assert.deepEqual(rules('label-as-id.tsx'), ['label-saved-as-id', 'label-saved-as-id']);
  assert.deepEqual(rules('wrong-source.tsx'), ['wrong-source']);
  assert.deepEqual(rules('declared.tsx').sort(), ['wrong-currency', 'wrong-source']);
});

test('a note, a client reference, a fixed status, an amount with a currency label and a read-only currency pass', () => {
  const res = scan('legit.tsx');
  assert.equal(res.counts.invalid, 0);
  assert.equal(res.counts.advisory, 0);
  assert.equal(res.counts.unknown, 0);
  assert.ok(res.records.some((r) => r.rule === 'readonly-currency'));
});

test('indirect growing lists are found through an alias, a wrapper, generated controls and a configured filter', () => {
  const res = scan('indirect.tsx', 'WorkItemSelect.tsx');
  const adv = res.records.filter((r) => r.rule === 'growing-native-select');
  assert.ok(adv.some((r) => r.via.includes('alias:Pick')));
  assert.ok(adv.some((r) => r.via.includes('wrapper:WorkItemSelect')));
  assert.ok(adv.some((r) => r.via.includes('generated')));
  assert.ok(res.records.some((r) => r.via.includes('config') && r.rule === 'filter-renderer-unresolved'));
  assert.equal(res.counts.invalid, 0);
});

test('an unresolved binding stays unknown and is never read as valid', () => {
  const res = scan('indirect.tsx');
  const open = res.records.filter((r) => r.status === 'unknown');
  assert.ok(open.some((r) => r.reason.includes('passed-in-by-caller')));
  assert.ok(open.length >= 2);
});

test('a name such as from, to or picked decides nothing: the options and the stored value do', () => {
  const res = scan('label-as-id.tsx', 'indirect.tsx');
  assert.ok(res.records.some((r) => r.keys.includes('to') && r.entity === 'warehouse' && r.status === 'invalid'));
  assert.ok(res.records.some((r) => r.keys.includes('picked') && r.entity === 'project' && r.status === 'advisory'));
});

test('a change to a shared wrapper names its consumers and the exact binding records that depend on it', () => {
  const res = run({ meanings: meanings(), changed: [`${FX}/WorkItemSelect.tsx`], roots: [FX] });
  assert.equal(res.mode, 'incremental');
  assert.ok(res.affected.some((a) => a.file === `${FX}/indirect.tsx` && a.reason === 'consumer-of-changed'));
  assert.ok(res.affectedRecords.includes(`${FX}/indirect.tsx:17`));
  assert.ok(res.affectedRecords.includes(`${FX}/WorkItemSelect.tsx:6`));
  assert.ok(!res.affected.some((a) => a.file === `${FX}/legit.tsx`));
  assert.match(res.revision, /^[0-9a-f]{40}$/);
  assert.ok(res.records.every((r) => r.dependsOn.length > 0));
});

test('an import a change adds is reported by package', () => {
  assert.deepEqual([...importedPackages("import x from 'react';\nimport { y } from '@scope/pkg/deep';\nimport z from './local';")].sort(), ['@scope/pkg', 'react']);
  assert.deepEqual(addedPackages("import a from 'react';", "import a from 'react';\nimport b from 'heavy-chart-lib';"), ['heavy-chart-lib']);
  assert.deepEqual(addedPackages("import a from 'react';", "import a from 'react';"), []);
});

test('the command exits 1 for a definite fault, 0 for legitimate and ambiguous uses, and 1 for an ambiguous use only with --strict', () => {
  assert.equal(cli(['--files', `${FX}/typed-code.tsx`, '--quiet']).status, 1);
  assert.equal(cli(['--files', `${FX}/legit.tsx`, '--quiet']).status, 0);
  assert.equal(cli(['--files', `${FX}/indirect.tsx`, '--quiet']).status, 0);
  assert.equal(cli(['--files', `${FX}/indirect.tsx`, '--quiet', '--strict']).status, 1);
  assert.equal(cli(['--files', `${FX}/typed-code.tsx`, '--quiet', '--no-fail']).status, 0);
});

test('a reference commit is scanned in place through git, not merged', () => {
  const rev = 'e418b5ede';
  const probe = spawnSync('git', ['cat-file', '-t', rev], { cwd: join(HERE, '..'), encoding: 'utf8' });
  if (probe.status !== 0) return; // the reference commit is not in this clone
  const res = run({ reader: makeReader(rev), files: ['pmo-portal/pages/MaterialRequestNew.tsx'] });
  assert.ok(res.records.some((r) => r.part === 'MaterialItemCombobox' && r.status === 'ok'));
});

const PROFILE = 'pmo-portal/pages/ProfileSettings.tsx';
const ACCOUNT = 'pmo-portal/src/components/shell/AccountMenu.tsx';
const DEFERRED = 'pmo-portal/src/components/shell/DeferredAccountMenu.tsx';
const CONTEXT_BAR = 'pmo-portal/src/components/shell/ContextBar.tsx';
const RAIL = 'pmo-portal/src/components/shell/Rail.tsx';
const APP_SHELL = 'pmo-portal/App.tsx';
const TEXT_SIZE = 'pmo-portal/src/hooks/useTextSize.ts';
const preferenceFiles = [PROFILE, ACCOUNT, DEFERRED, CONTEXT_BAR, RAIL, APP_SHELL];

function scanPreferences(edits = {}, files = preferenceFiles) {
  const reader = makeReader();
  const read = (file) => edits[file] ? edits[file](reader.read(file) ?? '') : reader.read(file);
  const result = run({ reader: { ...reader, read, exists: (file) => read(file) !== null }, files });
  assert.deepEqual(result.errors, []);
  return result;
}

function replaceSource(source, search, replacement) {
  assert.ok(source.includes(search), `mutation target missing: ${search}`);
  return source.replace(search, replacement);
}

test('the live preference bindings prove each definition and the same two controls at all three lazy account menu mounts', () => {
  const result = scanPreferences();
  assert.deepEqual(result.staleBindings, []);
  const preferences = result.records.filter((r) => r.preference);
  const count = (name) => preferences.filter((r) => r.preference === name).length;
  assert.deepEqual([count('language'), count('theme'), count('text-size')], [1, 4, 5]);
  assert.ok(preferences.every((r) => r.status === 'ok' && r.rule === 'governed-preference'));
  assert.ok(preferences.every((r) => !Object.hasOwn(r, 'accepted')));
  const sizes = preferences.filter((r) => r.preference === 'text-size');
  assert.ok(sizes.every((r) => r.values.join('/') === 'default/large/larger' && r.dependsOn.includes(TEXT_SIZE)));
  assert.ok(sizes.find((r) => r.file === ACCOUNT).via.includes('generated'));
  for (const file of [CONTEXT_BAR, RAIL, APP_SHELL]) {
    const mounted = preferences.filter((r) => r.file === file);
    assert.equal(mounted.length, 2);
    assert.ok(mounted.every((r) => r.dependsOn.includes(ACCOUNT) && r.dependsOn.includes(DEFERRED)));
  }
  // The two "view as" lists, access level and job role, are not preferences.
  assert.deepEqual(result.records.filter((r) => r.file === ACCOUNT && !r.preference).map((r) => r.status), ['unknown', 'unknown']);
  assert.ok(!result.records.some((r) => r.file === DEFERRED || r.component === 'Menu.RadioItem' || r.component === 'SettingRow'));
});

test('a preference cannot become free text, or take a growing record selector', () => {
  for (const [control, options] of [
    ['TextField', 'languageOptions'],
    ['Combobox', 'languageOptions'],
    ['SelectField', "useProjects().data.map((project) => ({ value: project.id, label: project.name }))"],
  ]) {
    const { records } = scanPreferences({
      [PROFILE]: (source) => source.replace(/<SelectField(\s+label=\{t\('profileSettings\.language\.label'[\s\S]*?)options=\{languageOptions\}/, `<${control}$1options={${options}}`),
    });
    const language = records.find((r) => r.preference === 'language');
    assert.equal(language?.status, 'invalid');
    assert.equal(language.rule, control === 'SelectField' ? 'wrong-preference-source' : 'wrong-preference-control');
  }
});

test('preference values must match their source type and generated radio items must forward the source value', () => {
  for (const edits of [
    { [ACCOUNT]: (source) => replaceSource(source, "['default', 'large', 'larger']", "['default', 'large', 'enormous']") },
    { [ACCOUNT]: (source) => replaceSource(source, "['default', 'large', 'larger']", "[{ value: 'default' }, { value: 'large' }, { value: 'larger' }]") },
    { [ACCOUNT]: (source) => replaceSource(source, 'const zoom =', "const TEXT_SIZES = ['default', 'large', 'enormous']; const zoom =") },
    { [ACCOUNT]: (source) => replaceSource(source, 'key={size} value={size}', 'key={size} value={textSizeLabel(size)}') },
    { [TEXT_SIZE]: (source) => replaceSource(source, "'default' | 'large' | 'larger'", "'default' | 'large' | 'enormous'") },
    { [ACCOUNT]: (source) => replaceSource(source, '<Menu.RadioItem value="dark"', '<Menu.RadioItem value="system"') },
  ]) {
    const result = scanPreferences(edits);
    assert.ok(result.records.some((r) => r.file === ACCOUNT && r.status === 'invalid' && r.rule === 'wrong-preference-values'));
  }
});

test('matching uses data bindings instead of labels or lines and detects a writer that rewrites the selected value', () => {
  const moved = scanPreferences({ [PROFILE]: (source) => '\n\n' + source.replaceAll('Interface language', 'Translated copy') });
  assert.equal(moved.records.find((r) => r.preference === 'language')?.status, 'ok');
  const drift = scanPreferences({ [PROFILE]: (source) => replaceSource(source, 'setLanguageChoice(value as LocaleChoice)', 'setLanguageChoice(value.trim() as LocaleChoice)') });
  assert.equal(drift.records.find((r) => r.preference === 'language')?.rule, 'wrong-preference-writer');
  const missing = scanPreferences({ [PROFILE]: (source) => source.replace(/<SelectField\s+label=\{t\('profileSettings\.language\.label'[\s\S]*?\/>/, '') });
  assert.deepEqual(missing.staleBindings.map((b) => b.key), ['languageChoice']);
  assert.ok(!missing.records.some((r) => r.preference === 'language'));
});

test('new preference inputs remain visible and ambiguous matches fail', () => {
  const extra = 'pmo-portal/pages/NewPreferences.tsx';
  const control = '<input value={languageChoice} onChange={setLanguageChoice} />';
  const result = scanPreferences({ [extra]: () => `const NewPreferences = () => ${control}` }, [...preferenceFiles, extra]);
  assert.equal(result.records.find((r) => r.file === extra)?.rule, 'unregistered-preference');
  assert.equal(result.records.find((r) => r.file === extra)?.status, 'unknown');
  const duplicate = scanPreferences({ [PROFILE]: (source) => source + `\nconst More = () => ${control};\n` });
  assert.equal(duplicate.records.filter((r) => r.rule === 'ambiguous-preference-binding').length, 2);
});

test('a direct account menu import links its controls even when only the consumer is scanned', () => {
  const file = 'pmo-portal/pages/NewPreferences.tsx';
  const result = scanPreferences({
    [file]: () => `import { AccountMenu as Menu } from '../src/components/shell/AccountMenu';
      const NewPreferences = () => <Menu />;`,
  }, [file]);
  assert.deepEqual(result.records.map((r) => r.preference), ['theme', 'text-size']);
  assert.ok(result.records.every((r) => r.status === 'ok' && r.definitionFile === ACCOUNT));
});

test('a lazy preference mount requires a rendered component fed by the real dynamic import', () => {
  const result = scanPreferences({
    [DEFERRED]: (source) => replaceSource(source, 'module.AccountMenu', 'module.OtherMenu'),
  });
  for (const file of [CONTEXT_BAR, RAIL, APP_SHELL]) {
    const uses = result.records.filter((r) => r.file === file && r.preference);
    assert.equal(uses.length, 2);
    assert.ok(uses.every((r) => r.status === 'unknown' && r.rule === 'preference-mount-unresolved'));
  }
});

test('a changed text-size vocabulary reaches the profile and all lazy mounts', () => {
  const result = run({ changed: [TEXT_SIZE] });
  const sizes = result.records.filter((r) => r.preference === 'text-size');
  assert.deepEqual(sizes.map((r) => r.file).sort(), [PROFILE, ACCOUNT, CONTEXT_BAR, RAIL, APP_SHELL].sort());
  for (const r of sizes) assert.ok(result.affectedRecords.includes(`${r.file}:${r.line}`));
});

const ASSET_PICKER = 'pmo-portal/src/components/equipment/AssetSearchField.tsx';
const ASSET_SEARCH = 'pmo-portal/src/hooks/useEquipmentAssetSearch.ts';
const ASSET_DAL = 'pmo-portal/src/lib/db/equipment.ts';
const ASSET_REPO = 'pmo-portal/src/lib/repositories/equipment.ts';
const USAGE = 'pmo-portal/pages/equipment/EquipmentUsage.tsx';
const RENTAL = 'pmo-portal/pages/equipment/RentalInvoiceCheck.tsx';
const ORDER = 'pmo-portal/pages/work-order-detail/WorkOrderEquipmentSection.tsx';
const assetFiles = [ASSET_PICKER, USAGE, RENTAL, ORDER];
const scanAssets = (edits, files = assetFiles) => scanPreferences(edits, files);

test('the shared asset picker and four callers prove server search, equipment IDs and per-use scope', () => {
  const result = scanAssets();
  assert.deepEqual(result.staleBindings, []);
  const uses = result.records.filter((r) => r.assetPicker);
  assert.deepEqual(uses.map((r) => r.scope).sort(), ['register', 'register', 'rented', 'shared', 'unassigned']);
  assert.ok(uses.every((r) => r.status === 'ok' && r.searchMode === 'server' &&
    r.entity === 'equipmentAsset' && r.stores === 'id' && r.source === 'useEquipmentAssetSearch' &&
    r.dependsOn.includes(ASSET_DAL)));
});

test('a native select or text input cannot replace a declared asset search field', () => {
  for (const tag of ['select', 'input', 'TextField']) {
    const result = scanAssets({
      [RENTAL]: (source) => replaceSource(source, '<AssetSearchField rentedOnly', `<${tag} rentedOnly`),
    });
    assert.equal(result.records.find((r) => r.file === RENTAL && r.assetPicker)?.rule, 'wrong-asset-control');
  }
  const result = scanAssets({ [ASSET_PICKER]: (source) => replaceSource(source, 'serverSearch={{', 'options={{') });
  assert.ok(result.records.filter((r) => r.assetPicker).every((r) => r.rule === 'wrong-asset-search'));
});

test('asset source and option identity are checked through the repository and query, including when only a caller is scanned', () => {
  for (const [file, search, replacement, rule] of [
    [ASSET_PICKER, 'value: a.id', 'value: a.name', 'wrong-asset-identity'],
    [ASSET_PICKER, 'onChange(v, row)', 'onChange(row?.name ?? null, row)', 'wrong-asset-identity'],
    [ASSET_REPO, 'dal.searchAssetPickerOptions(input)', 'dal.listAssets(input.offset)', 'wrong-asset-source'],
    [ASSET_DAL, "client.from('equipment_assets').select(ASSET_PICKER_COLUMNS)", "client.from('other_assets').select(ASSET_PICKER_COLUMNS)", 'wrong-asset-source'],
  ]) {
    const result = scanAssets({ [file]: (source) => replaceSource(source, search, replacement) }, [RENTAL]);
    assert.equal(result.records.find((r) => r.assetPicker)?.rule, rule);
  }
});

test('asset scope cannot be dropped by the caller, shared field, hook or DAL', () => {
  for (const [file, search, replacement, scope] of [
    [RENTAL, ' rentedOnly module=', ' module=', 'rented'],
    [ORDER, 'excludeIds={takenIds}', 'excludeIds={[]}', 'unassigned'],
    [ORDER, 'rows.map((row) => row.asset_id)', 'rows.map((row) => row.id)', 'unassigned'],
    [USAGE, "required module=\"equipment\"", 'module="equipment"', 'register'],
    [ASSET_PICKER, '{ rentedOnly, excludeIds }', '{ rentedOnly }', 'rented'],
    [ASSET_SEARCH, "excludeIds: excludedKey.split(',')", 'excludeIds: []', 'unassigned'],
    [ASSET_DAL, ".is('archived_at', null);\n  if (input.ownership)", ";\n  if (input.ownership)", 'rented'],
  ]) {
    const result = scanAssets({ [file]: (source) => replaceSource(source, search, replacement) });
    assert.ok(result.records.some((r) => r.assetPicker && r.scope === scope && r.rule === 'wrong-asset-scope'), file);
  }
});

test('asset consumers forward the chosen ID to their typed destinations and new callers remain open', () => {
  const wrongWrite = scanAssets({
    [ORDER]: (source) => replaceSource(source, 'asset_id: picked', 'asset_id: notice'),
    [USAGE]: (source) => replaceSource(source, '({ ...d, assetId: v })', '({ ...d, assetId: "machine name" })'),
  });
  assert.equal(wrongWrite.records.filter((r) => r.assetPicker && r.rule === 'wrong-asset-identity').length, 2);
  const extra = 'pmo-portal/pages/equipment/NewAssetUse.tsx';
  const result = scanAssets({
    [extra]: () => `import { AssetSearchField as Pick } from '@/src/components/equipment/AssetSearchField';
      export const NewAssetUse = () => <Pick value={id} onChange={setId} module="equipment" />;`,
  }, [extra]);
  assert.equal(result.records[0]?.rule, 'unregistered-asset-picker');
  assert.equal(result.records[0]?.status, 'unknown');
});

const JOB_OPTIONS = 'pmo-portal/src/hooks/useJobRoleOptions.ts';
const JOB_CATALOG = 'pmo-portal/src/auth/builtInRoles.ts';
const JOB_ORDER = 'pmo-portal/pages/admin/OrderJobRolesSection.tsx';
const JOB_APPROVAL = 'pmo-portal/pages/MaterialRequestSettings.tsx';
const JOB_CATEGORY = 'pmo-portal/pages/AdministrationDocumentCategories.tsx';
const JOB_CLOSEOUT = 'pmo-portal/pages/work-order-detail/CloseoutSection.tsx';
const jobFiles = [JOB_ORDER, JOB_APPROVAL, JOB_CATEGORY, JOB_CLOSEOUT,
  'pmo-portal/pages/admin/WorkOrderCloseoutTemplate.tsx', 'pmo-portal/pages/admin-users/UserForms.tsx'];
const scanJobs = (edits) => scanPreferences(edits, jobFiles);

test('the grouped job role source proves six fields and retains the closeout container as an occurrence', () => {
  const result = scanJobs();
  assert.deepEqual(result.staleBindings, []);
  const fields = result.records.filter((r) => r.boundedChoice === 'job-role');
  assert.equal(fields.length, 6);
  assert.ok(fields.every((r) => r.status === 'ok' && r.stores === 'key' && r.dependsOn.includes(JOB_CATALOG)));
  assert.equal(fields.filter((r) => !r.tiers.includes('field')).length, 2);
  assert.equal(result.records.find((r) => r.component === 'CloseoutBody')?.rule, 'wrapper-not-control');
  assert.equal(result.records.find((r) => r.source === 'useInviteJobRoleOptions')?.status, 'unknown');
});

test('job role fields reject free text, transformed writes, and an alternative option source', () => {
  for (const [search, replacement, rule] of [
    ['<SelectField label={t(\'settings.jobRole\'', '<TextField label={t(\'settings.jobRole\'', 'wrong-bounded-choice-control'],
    ['jobRole: v, role: base', 'jobRole: base, role: base', 'wrong-bounded-choice-value'],
    ['options={jobRoleOptions}', 'options={roleOptions}', 'wrong-bounded-choice-source'],
  ]) {
    const result = scanJobs({ [JOB_APPROVAL]: (source) => replaceSource(source, search, replacement) });
    assert.equal(result.records.find((r) => r.file === JOB_APPROVAL && r.boundedChoice)?.rule, rule);
  }
});

test('order role keys reach both the standalone and the section save', () => {
  for (const call of ['write(current, false)', 'write(keys, true)', 'save.mutateAsync(value)']) {
    const result = scanJobs({ [JOB_ORDER]: (source) => replaceSource(source, call, call.replace(/current|keys|value/, '[]')) });
    assert.equal(result.records.find((r) => r.file === JOB_ORDER && r.boundedChoice)?.rule, 'wrong-bounded-choice-value');
  }
});

test('job role tiers, disabled headings, and exclusion filters are part of the field contract', () => {
  for (const [file, search, replacement, rule] of [
    [JOB_ORDER, "['manager', 'officer']", "['manager', 'officer', 'field']", 'wrong-bounded-choice-scope'],
    [JOB_CATEGORY, "o.value !== 'administrator' && !hidden.includes(o.value)", '!hidden.includes(o.value)', 'wrong-bounded-choice-scope'],
    [JOB_OPTIONS, 'value: role.key', 'value: role.nameEn', 'wrong-bounded-choice-source'],
    [JOB_OPTIONS, 'disabled: true', 'disabled: false', 'wrong-bounded-choice-source'],
    ['pmo-portal/src/components/blocks/fields/SelectField.tsx', 'disabled={o.disabled}', 'disabled={false}', 'wrong-bounded-choice-control'],
  ]) {
    const result = scanJobs({ [file]: (source) => replaceSource(source, search, replacement) });
    assert.ok(result.records.some((r) => r.boundedChoice && r.rule === rule), file);
  }
});

test('a container that starts taking a field binding cannot be dismissed as a wrapper occurrence', () => {
  const result = scanJobs({
    [JOB_CLOSEOUT]: (source) => replaceSource(source, '({ workOrderId, projectId, status, footer, today', '({ workOrderId, projectId, status, footer, value, today'),
  });
  const wrapper = result.records.find((r) => r.component === 'CloseoutBody');
  assert.equal(wrapper?.status, 'unknown');
  assert.notEqual(wrapper.rule, 'wrapper-not-control');
});

const FLOATS = 'pmo-portal/pages/ImprestFloats.tsx';
const MATERIALS = 'pmo-portal/pages/MaterialRequests.tsx';
const REVIEW = 'pmo-portal/pages/TimesheetReview.tsx';
const ON_HAND = 'pmo-portal/pages/stock/StockOnHand.tsx';
const FILTER_CHIPS = 'pmo-portal/pages/lists/ListFilterChips.tsx';
const FILTER_EDITORS = 'pmo-portal/src/components/reui/filters/filters-editors.tsx';
const filterFiles = [FLOATS, MATERIALS, REVIEW, ON_HAND];
const scanReadFilters = (edits) => scanPreferences(edits, filterFiles);
const provedFilters = (result) => result.records.filter((r) => r.usage === 'read-filter');

test('a filter writer with tracking still forwards the selected ID unchanged', () => {
  const record = () => provedFilters(scanReadFilters()).find((r) => r.file === ON_HAND);
  assert.equal(record()?.status, 'ok');
  const changed = provedFilters(scanReadFilters({
    [ON_HAND]: (source) => replaceSource(source, "warehouse: next.warehouse ?? ''", "warehouse: next.kind ?? ''"),
  })).find((r) => r.file === ON_HAND);
  assert.equal(changed?.rule, 'wrong-filter-value');
});

test('four configured fields prove the shared searchable renderer and retain their URL filter IDs', () => {
  const result = scanReadFilters();
  const records = provedFilters(result);
  assert.equal(records.length, 4);
  assert.ok(records.every((r) => r.status === 'ok' && r.rule === 'searchable-read-filter' &&
    r.searchMode === 'local' && r.stores === 'id' && r.dependsOn.includes(FILTER_EDITORS)));
  assert.ok(result.records.some((r) => r.file === FLOATS && r.status === 'ok' &&
    r.keys.includes('projectId') && r.usage === undefined));
});

test('a select configuration advises when the shared default or an explicit override disables search', () => {
  for (const [file, from, to] of [
    [FILTER_EDITORS, 'searchable={field.searchable ?? true}', 'searchable={field.searchable ?? false}'],
    [FILTER_CHIPS, 'options: def.options ?? [],', 'options: def.options ?? [], searchable: false,'],
    [FILTER_EDITORS, '!searchable && "sr-only"', 'searchable && "sr-only"'],
  ]) {
    const records = provedFilters(scanReadFilters({ [file]: (source) => replaceSource(source, from, to) }));
    assert.equal(records.length, 4);
    assert.ok(records.every((r) => r.status === 'advisory'), file);
  }
  const explicitlyEnabled = provedFilters(scanReadFilters({
    [FILTER_CHIPS]: (source) => replaceSource(source, 'options: def.options ?? [],', 'options: def.options ?? [], searchable: true,'),
    [FILTER_EDITORS]: (source) => replaceSource(source, 'searchable={field.searchable ?? true}', 'searchable={field.searchable ?? false}'),
  }));
  assert.equal(explicitlyEnabled.length, 4);
  assert.ok(explicitlyEnabled.every((r) => r.status === 'ok'));
  const forwarded = provedFilters(scanReadFilters({
    [FILTER_CHIPS]: (source) => replaceSource(source, 'options: def.options ?? [],', 'options: def.options ?? [], searchable: def.searchable,'),
    [ON_HAND]: (source) => replaceSource(source, "key: 'warehouse', label:", "key: 'warehouse', searchable: false, label:"),
  }));
  assert.equal(forwarded.find((r) => r.file === ON_HAND)?.rule, 'filter-search-disabled');
  assert.equal(forwarded.filter((r) => r.status === 'ok').length, 3);
});

test('a wrong renderer or unsupported editor override leaves the declared configuration open', () => {
  for (const [file, from, to] of [
    [MATERIALS, '<ListFilterChips', '<OtherFilter'],
    [FILTER_CHIPS, 'options: def.options ?? [],', "options: def.options ?? [], editor: 'text',"],
    [FILTER_EDITORS, 'select: FilterSelectEditor', 'select: FilterTextEditor'],
  ]) {
    const records = provedFilters(scanReadFilters({ [file]: (source) => replaceSource(source, from, to) }));
    assert.ok(records.some((r) => r.file === MATERIALS && r.status === 'advisory' && r.rule === 'filter-renderer-unresolved'));
  }
});

test('declared read filters detect lost options, a different source and a label used instead of an ID', () => {
  for (const [file, from, to, status, rule] of [
    [ON_HAND, 'loadOptions: loadWarehouseOptions,', '', 'invalid', 'wrong-filter-source'],
    [ON_HAND, 'loadOptions: loadWarehouseOptions,', 'loadOptions: loadProjects,', 'invalid', 'wrong-filter-source'],
    [ON_HAND, 'value: w.id, label: w.name', 'value: w.name, label: w.name', 'invalid', 'wrong-filter-value'],
    [FLOATS, "kind: 'select', options: projectOptions", "kind: 'select', loadOptions: loadProjects, options: projectOptions", 'invalid', 'wrong-filter-source'],
    [MATERIALS, "useAllWorkOrders(view === 'all' && (filterMenuTouched || Boolean(workOrderId)))", 'useProjectPickerOptions()', 'invalid', 'wrong-filter-source'],
    [REVIEW, 'value: p.id, label: projectDisplayName(p)', 'value: p.name, label: projectDisplayName(p)', 'invalid', 'wrong-filter-value'],
    [REVIEW, "project: next.project ?? ''", "project: next.person ?? ''", 'invalid', 'wrong-filter-value'],
  ]) {
    const r = provedFilters(scanReadFilters({ [file]: (source) => replaceSource(source, from, to) })).find((row) => row.file === file);
    assert.equal(r?.status, status);
    assert.equal(r?.rule, rule);
  }
});

test('a declared code-based read filter can coexist with an invalid code written as a record ID', () => {
  const file = 'pmo-portal/pages/ReadFilterFixture.tsx';
  const options = '(warehouses.data ?? []).map((w) => ({ value: w.code, label: w.name }))';
  const { readFilter } = loadMeanings().bindings.find((b) => b.file === ON_HAND && b.readFilter);
  const declared = loadMeanings();
  declared.bindings.push({ file, key: 'warehouse', readFilter: {
    ...readFilter, loadOptions: undefined, optionFlow: undefined, owner: 'ReadFilterFixture', local: 'warehouseCode', options, stores: 'label',
    read: ['rows.filter((row) => row.warehouseCode === warehouseCode)'],
  } });
  const fixture = `import { ListPage } from '@/src/components/templates/ListPage';
    import { ListFilterChips } from '@/pages/lists/ListFilterChips';
    import { useStockWarehouses } from '@/src/hooks/useStock';
    import { useUrlFilters } from '@/src/hooks/useUrlFilters';
    import { SelectField } from '@/src/components/blocks/fields';
    const ReadFilterFixture = () => {
      const { values, setFilters } = useUrlFilters(['warehouse']);
      const warehouseCode = values.warehouse;
      const warehouses = useStockWarehouses(false);
      const visible = rows.filter((row) => row.warehouseCode === warehouseCode);
      return <ListPage filterBuilder={<ListFilterChips
        defs={[{ key: 'warehouse', kind: 'select', options: ${options} }]}
        values={{ warehouse: warehouseCode }} onChange={(next) => setFilters({ warehouse: next.warehouse ?? '' })} />}>
          <SelectField value={warehouseId} onChange={setWarehouseId} options={${options}} />
        </ListPage>;
    };`;
  const reader = makeReader();
  const result = run({ meanings: declared, files: [file], reader: {
    ...reader, read: (path) => path === file ? fixture : reader.read(path),
  } });
  assert.deepEqual(result.errors, []);
  const filter = provedFilters(result)[0];
  assert.equal(filter?.rule, 'searchable-read-filter');
  assert.equal(filter?.stores, 'label');
  assert.equal(result.records.find((r) => r.component === 'SelectField')?.rule, 'label-saved-as-id');
});
