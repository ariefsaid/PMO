import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import i18next from 'i18next';
import ts from 'typescript';
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import en from '@/public/locales/en/ui.json';
import id from '@/public/locales/id/ui.json';
import { useSaveErrorLine } from '@/src/hooks/useSaveErrorLine';
import { AppError } from './appError';
import { classifyMutationError, isGenericHeadline } from './classifyMutationError';

// #3878: the classifier's own headlines and details read in the person's language.
const classify = (err: unknown) => classifyMutationError(err, undefined, { suppressCapture: true });

describe('classifyMutationError in Indonesian (#3878)', () => {
  beforeEach(async () => {
    i18next.addResourceBundle('en', 'ui', en, true, true);
    i18next.addResourceBundle('id', 'ui', id, true, true);
    await i18next.changeLanguage('id');
  });
  afterEach(async () => {
    await i18next.changeLanguage('en');
    i18next.removeResourceBundle('en', 'ui');
    i18next.removeResourceBundle('id', 'ui');
  });

  it.each([
    ['already exists', new AppError('duplicate key value violates unique constraint "x"', '23505'), 'duplicate',
      'Data itu sudah ada.', 'Catatan lain sudah memakai salah satu nilai ini. Ubah nilainya lalu coba lagi.'],
    ['no permission', new AppError('permission denied for table companies', '42501'), 'permission_denied',
      'Anda tidak punya izin untuk melakukan itu.', 'Peran Anda tidak mengizinkan perubahan ini. Tanyakan kepada administrator jika seharusnya boleh.'],
    ['move not allowed', new AppError('server sentence', 'P0001'), 'illegal_transition',
      'Pemindahan itu tidak diizinkan dari tahap saat ini.', 'server sentence'],
    ['still in use', new AppError('violates foreign key constraint "x"', '23503'), 'in_use',
      'Masih digunakan', 'Catatan lain masih merujuk ke catatan ini. Hapus atau alihkan rujukan itu dulu, atau arsipkan catatan ini.'],
    ['timed out', new TypeError('Failed to fetch'), 'timeout',
      'Waktu permintaan habis — kami tidak dapat memastikan apakah perubahan tersimpan.', 'Koneksi terputus sebelum server menjawab.'],
    ['update failed', { message: 'x' }, 'unclassified', 'Pembaruan gagal', 'Terjadi kesalahan'],
  ])('%s', (_name, err, classification, headline, detail) => {
    expect(classify(err)).toMatchObject({ classification, headline, detail });
  });

  it.each([
    ['a purchase rule', new AppError('server text', '23514', 'gate_request_before_order'), 'Organisasi Anda mewajibkan permintaan pembelian sebelum pesanan.'],
    ['a purchase with journal lines', new AppError('server text', '23514', 'purchase-move-has-journal-lines'), id.mutationError.purchaseHasJournalLines],
    ['a stale record', new AppError('timesheet entry changed; reload the week', '40001'), id.mutationError.staleDetail],
    ['an open close-out item', new AppError('server text', '55000', 'closeout-incomplete'), id.mutationError.closeoutIncomplete],
    ['the Billing Officer limit', new AppError('server text', '42501', 'billing-officer-steps-only'), id.mutationError.billingOfficerSteps],
    ['a receipt amount', new AppError('server text', 'receipt-amount-invalid', 'receipt-amount-invalid'), id.mutationError.receiptAmount],
  ])('#2745 %s reads by its code, whatever the database says', (_name, err, detail) => {
    expect(classify(err).detail).toBe(detail);
    expect(classify(err).rawDetail).not.toBe(detail);
  });

  it('#2745 a headline that already states the named refusal stands alone', () => {
    const overrides = { 'invoice-has-receipts': 'Batalkan pembayaran faktur ini dulu' };
    expect(classifyMutationError(new AppError('server text', 'invoice-has-receipts', 'invoice-has-receipts'), overrides, { suppressCapture: true }))
      .toMatchObject({ headline: overrides['invoice-has-receipts'], detail: '' });
    expect(classifyMutationError(new AppError('ERP text', 'commit-rejected'), { 'commit-rejected': 'Ditolak' }, { suppressCapture: true }).detail).toBe('ERP text');
  });

  it('callers still recognise the general headline, and a known reason stands alone', () => {
    expect(isGenericHeadline(classify({ message: 'x' }).headline)).toBe(true);
    expect(isGenericHeadline(classify(new AppError('x', 'P0001')).headline)).toBe(false);
    const { result } = renderHook(() => useSaveErrorLine());
    expect(result.current(new AppError('server sentence', '22023'))).toBe('Server sentence');
    expect(result.current({ message: 'x' })).toBe(id.saveError.failed);
  });

  it('shows the English text while the catalogue is not loaded', () => {
    i18next.removeResourceBundle('en', 'ui');
    i18next.removeResourceBundle('id', 'ui');
    expect(classify(new AppError('x', '23505'))).toMatchObject({
      headline: 'That already exists.', detail: 'Another record already uses one of these values. Change it and try again.',
    });
  });
});

// Server-written texts the classifier matches; it does not author them.
const SERVER_TEXT = new Set(['TASK_RULE_MESSAGES', 'MEETING_READ_DENIED_MARKER']);
const PROSE = /[A-Za-z]\S*\s|\s\S*[A-Za-z]|^[A-Z][a-z]+[.!?]?$/;

/** English sentences written straight into the source, and the `[key, English]` pair of every `t()` call. */
function scan(source: string) {
  const fixed: string[] = [];
  const pairs: [string, string][] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node) || ts.isImportDeclaration(node)) return;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && SERVER_TEXT.has(node.name.text)) return;
    if (ts.isCallExpression(node)) {
      const [key, english, ...rest] = node.arguments;
      if (ts.isIdentifier(node.expression) && node.expression.text === 't' && key && english
        && ts.isStringLiteralLike(key) && ts.isStringLiteralLike(english) && rest.length === 0) {
        pairs.push([key.text, english.text]);
        return;
      }
      const callee = node.expression.getText();
      if (callee === 'console.debug') return;
      // The text of a server message being recognised, as in `rawDetail.includes('…')`.
      if (callee.endsWith('.includes')) return;
    }
    if ((ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) && PROSE.test(node.text)) fixed.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true));
  return { fixed, pairs };
}

const at = (catalogue: unknown, path: string) => path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], catalogue);

describe('no fixed English text in classifyMutationError.ts (#3878)', () => {
  const { fixed, pairs } = scan(readFileSync(join(process.cwd(), 'src/lib/classifyMutationError.ts'), 'utf8'));

  it('every sentence is the English fallback of a locale key', () => {
    expect(fixed).toEqual([]);
    expect(pairs.length).toBeGreaterThan(20);
  });

  it.each(pairs)('%s holds the same English and an Indonesian text', (key, english) => {
    const [ns, path] = key.split(':');
    expect(ns).toBe('ui'); // the catalogue every signed-in route loads
    expect(at(en, path)).toBe(english);
    expect(at(id, path)).toMatch(/\S/);
    expect(at(id, path)).not.toBe(english);
  });

  it('the check finds a new fixed text', () => {
    expect(scan("const r = { headline: 'Save failed', detail: `Try ${x} again.` };").fixed).toEqual(['Save failed', 'Try ', ' again.']);
    expect(scan("return { headline: 'Refused' };").fixed).toEqual(['Refused']);
    expect(scan("t('ui:a.b', 'Save failed'); const c = 'REQUEST_TIMEOUT';").fixed).toEqual([]);
  });
});
