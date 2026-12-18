import test from 'node:test';
import assert from 'node:assert/strict';
import * as proof from './proof.mjs';
import { blockingFindings, rawColours, critiqueScore, renderPlan, refClipSelector, takeClicks, detectorFindings, landedOnRoute, TEXT_SIZES, WIDTHS } from './proof.mjs';

test('the app renders each width and size in both themes beside one reusable reference', () => {
  const plan = renderPlan();
  assert.equal(plan.length, 18);
  assert.deepEqual(TEXT_SIZES.map((s) => s.name), ['default', 'large', 'larger']);
  assert.deepEqual(WIDTHS, [1440, 390]);
  for (const width of WIDTHS) for (const { name } of TEXT_SIZES) {
    const pair = plan.filter((r) => r.width === width && r.size === name);
    assert.deepEqual(pair.filter((r) => r.side === 'app').map((r) => r.theme), ['light', 'dark']);
    assert.equal(pair.filter((r) => r.side === 'reference').length, 1);
  }
});

test('only a taste FAIL, a detector warning or error, and a raw colour block', () => {
  const found = blockingFindings({
    taste: [{ level: 'FAIL', id: 'heavy-shadow', width: 1440 }, { level: 'WARN', id: 'edge-text', width: 390 }],
    detect: [{ antipattern: 'nested-cards', severity: 'warning' }, { antipattern: 'em-dash-overuse', severity: 'advisory', advisory: true }],
    raw: [{ where: 'style', value: '#ff00aa' }],
  });
  assert.deepEqual(found.map((f) => f.id).sort(), ['heavy-shadow', 'nested-cards', 'raw-colour']);
});

test('no findings, no block', () => {
  assert.deepEqual(blockingFindings({ taste: [], detect: [], raw: [] }), []);
});

test('raw colours: literal colours in inline style or arbitrary classes, never a token', () => {
  const hits = rawColours([
    { style: 'background:#ff00aa', cls: '' },
    { style: 'color: rgb(1, 2, 3)', cls: '' },
    { style: '', cls: 'p-2 bg-[#12ab34] text-sm' },
    { style: 'color: var(--foreground)', cls: 'text-muted-foreground bg-[var(--card)]' },
    { style: 'width: 20px', cls: 'w-[320px]' },
    { style: '', cls: 'bg-[hsl(var(--input))] from-[hsl(var(--foreground)/0.16)]' },
    { style: 'mask-image: linear-gradient(to right, #000, transparent)', cls: '' },
  ]);
  assert.equal(hits.length, 3);
});

test('critique score: the newest snapshot that names the route; none is not an error', () => {
  const snaps = [
    { mtime: 1, text: '{"target":"/other","total_score":30,"max_score":40}' },
    { mtime: 2, text: '{"target":"/procurement","total_score":24,"max_score":32}' },
    { mtime: 3, text: '{"target":"/procurement","total_score":28,"max_score":40}' },
  ];
  assert.equal(critiqueScore(snaps, '/procurement'), '28/40');
  assert.equal(critiqueScore(snaps, '/nowhere'), null);
  assert.equal(critiqueScore([], '/procurement'), null);
});

test('the same finding on two widths is one line with a count', () => {
  const found = blockingFindings({ taste: [{ level: 'FAIL', id: 'heavy-shadow', message: 'x', width: 1440 }, { level: 'FAIL', id: 'heavy-shadow', message: 'x', width: 390 }] });
  assert.equal(found.length, 1);
  assert.equal(found[0].count, 2);
});

test('an allowed id does not block', () => {
  assert.equal(blockingFindings({ detect: [{ antipattern: 'nested-cards', severity: 'warning' }], allow: ['nested-cards'] }).length, 0);
});

test('the reference clip: an empty value means the whole page, "preview" means the block preview frame, anything else is a selector', () => {
  assert.equal(refClipSelector(undefined), null);
  assert.equal(refClipSelector(''), null);
  assert.equal(refClipSelector('preview'), 'iframe[src*="/preview/"]');
  assert.equal(refClipSelector('#frame'), '#frame');
});

test('--click flags are pulled out in order and the other arguments stay', () => {
  const { steps, rest } = takeClicks(['/x', '--click', '[data-testid=a]', '--ref', 'https://r.example', '--click', 'button.b']);
  assert.deepEqual(steps, ['[data-testid=a]', 'button.b']);
  assert.deepEqual(rest, ['/x', '--ref', 'https://r.example']);
  assert.deepEqual(takeClicks(['/x']).steps, []);
  assert.deepEqual(takeClicks(['/x', '--click']).rest, ['/x', '--click']);
});

test('the detector: empty output, a failed start or a bad exit is a blocking detector-error, never no findings', () => {
  for (const r of [{ status: 0, stdout: '' }, { status: 1, stdout: '[]', stderr: 'boom' }, { status: null, stdout: '', error: new Error('ENOENT') }, { status: 0, stdout: 'not json' }, { status: 0, stdout: '{}' }]) {
    const found = detectorFindings(r);
    assert.equal(found.length, 1);
    assert.equal(found[0].antipattern, 'detector-error');
    assert.equal(blockingFindings({ detect: found }).length, 1);
  }
});

test('the detector: exit 0 and exit 2 with a JSON list are real results', () => {
  assert.deepEqual(detectorFindings({ status: 0, stdout: '[]' }), []);
  assert.deepEqual(detectorFindings({ status: 2, stdout: '[{"antipattern":"x"}]' }), [{ antipattern: 'x' }]);
});

test('the page must land on the route: a redirect to the sign-in page fails', () => {
  assert.equal(landedOnRoute('http://localhost:5173/procurement', '/procurement'), true);
  assert.equal(landedOnRoute('http://localhost:5173/procurement/?tab=a#x', '/procurement'), true);
  assert.equal(landedOnRoute('http://localhost:5173/login', '/procurement'), false);
  assert.equal(landedOnRoute('http://localhost:5173/login?next=%2Fprocurement', '/procurement'), false);
  assert.equal(landedOnRoute('http://localhost:5173/', '/'), true);
});

test('unusable detector results and a wrong route cannot be excused as design exceptions', () => {
  for (const stdout of ['[]', '[null]', '[{}]']) {
    const detect = detectorFindings({ status: 2, stdout });
    assert.deepEqual(blockingFindings({ detect, allow: ['detector-error'] }).map((f) => f.id), ['detector-error']);
  }
  assert.equal(landedOnRoute('http://localhost:5173/other/procurement', '/procurement'), false);
  assert.equal(landedOnRoute('http://localhost:5173/projects?tab=list', '/projects?tab=board'), false);
  assert.equal(landedOnRoute('http://localhost:5173/projects?tab=board', '/projects?tab=board'), true);
  assert.equal(blockingFindings({ detect: [{ antipattern: 'wrong-page' }], allow: ['wrong-page'] }).length, 1);
});

test('dark dialog findings retain the offending elements and preserve advisory status', () => {
  const detect = ['#owner', '#next'].map((selector) => ({ selector, antipattern: 'side-tab', severity: 'warning' }));
  detect.push({ antipattern: 'example', severity: 'advisory' });
  assert.deepEqual(blockingFindings({ detect }).map((f) => f.selector), ['#owner', '#next']);
});

test('proof can inspect a parked skill in this checkout or its parent worktree without loading it as a skill', () => {
  const local = '/work/.claude/skills-parked/taste/scripts/inspect.mjs';
  const parent = '/main/.claude/skills-parked/taste/scripts/inspect.mjs';
  const active = '/work/.claude/skills/taste/scripts/inspect.mjs';
  const pick = (...files) => proof.findInspector('/work', '/main', file => files.includes(file));
  assert.equal(pick(parent), parent);
  assert.equal(pick(local, parent), local);
  assert.equal(pick(active), active);
  assert.throws(() => pick(), /inspector/i);
});
