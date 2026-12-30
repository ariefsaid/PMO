import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import i18next from 'i18next';
import { parseRefusal, refusalText } from './refusals';
import idRefusals from '@/public/locales/id/refusals.json';
import idCommon from '@/public/locales/id/common.json';

/** The real instance from test/setup.ts, loaded with the shipped English catalogue. */
const tReal = i18next.t.bind(i18next) as unknown as TFunction;

/** A catalogue stand-in: `refusals:CODE` → sentence, `{{x}}` filled from options; a missing key returns the default. */
const sentences: Record<string, string> = {
  PCI_CREW: 'You are not in that crew today.',
  ATT_DAY_CEILING: '{{hours}} hours on {{workOrder}}.',
  WOS_ITEM: 'That item cannot be planned',
  WOS_ITEM_detail: 'Choose a live stock item.',
  STK_INSUFFICIENT: 'Not enough stock.',
  STK_INSUFFICIENT_figures: 'Only {{available}} on hand; you asked for {{requested}}.',
};
const t = ((key: string, opts?: Record<string, unknown>) => {
  const raw = sentences[key.replace(/^refusals:/, '')];
  if (raw === undefined) return (opts?.defaultValue as string | undefined) ?? key;
  return raw.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => String(opts?.[k] ?? ''));
}) as unknown as TFunction;

describe('#3514 the refusals of a template applied to a work order', () => {
  it.each(['WBS_APPLY_ROLE', 'WBS_HAS_STEPS', 'WBS_APPLY_EMPTY'])('%s has a plain sentence in English and Indonesian', (code) => {
    expect(refusalText({ code: '55000', message: `${code}: x` }, tReal).known).toBe(true);
    expect(idRefusals).toHaveProperty(code);
  });
});

describe('AC-CHR-008 the change-request refusals', () => {
  it('has an English sentence for every new code', () => {
    for (const code of ['QCR_NOT_APPROVER', 'QCR_SOD_AUTHOR', 'QCR_APPROVER_ROLE_UNKNOWN', 'QCR_APPROVER_ROLE_LIGHT', 'QCR_APPROVER_ROLE_CANNOT_READ']) {
      expect(refusalText({ code: '42501', message: `${code}: x` }, tReal).known).toBe(true);
    }
  });
});

describe('parseRefusal', () => {
  it('reads family, code and sentence from FAMILY_CODE: text', () => {
    expect(parseRefusal({ code: '23514', message: 'PCI_CREW: you are not in that crew today' }))
      .toMatchObject({ family: 'PCI', code: 'PCI_CREW', text: 'you are not in that crew today' });
  });
  it('finds the code when the message carries text before it', () => {
    expect(parseRefusal(new Error('failed: CWO_DECIDED: already decided'))?.code).toBe('CWO_DECIDED');
  });
  it('takes figures from a details JSON of strings', () => {
    expect(parseRefusal({ message: 'STK_INSUFFICIENT: x', details: '{"available":"5","requested":"6"}' })?.values)
      .toEqual({ available: '5', requested: '6' });
    expect(parseRefusal({ message: 'STK_INSUFFICIENT: x', details: 'not json' })?.values).toEqual({});
  });
  it('#2745 takes every figure from details, never from the sentence', () => {
    expect(parseRefusal({ message: 'ATT_DAY_CEILING: reworded, 7 hours on WO-9', details: '{"hours":"20","workOrder":"WO-1"}' })?.values)
      .toEqual({ hours: '20', workOrder: 'WO-1' });
    for (const message of ['ATT_DAY_CEILING: this person already has 20 hours on WO-1 that day', 'HC_DATE_OLD: the earliest date open for a head count is 2026-03-01',
      'MRQ_OUT_OF_ORDER: step 2 is not the open step', 'RSV_EXCEEDS_FREE: only 6 is free at this location', 'OPN_OVER_ISSUE: row 7', 'CTR_QTY_EXCEEDS_USABLE: only 3 usable']) {
      expect(parseRefusal({ message })?.values, message).toEqual({});
    }
  });
  it('#2745 writes a date as the person reads dates', () => {
    expect(parseRefusal({ message: 'HC_DATE_OLD: x', details: '{"date":"2026-03-01"}' })?.values.date).toMatch(/^1 Mar/);
  });
  it('takes the usable tool count from details, so a reworded sentence cannot change it', () => {
    expect(parseRefusal({ message: 'CTR_QTY_EXCEEDS_USABLE: reworded, limit 9', details: '3' })?.values).toEqual({ usable: '3' });
  });
  it('AC-SCS-012 reads the claimable headroom of the claim-cap refusal', () => {
    expect(parseRefusal({ message: 'CLM_OVER_CAP: only 2 unit still claimable on this work-order line (accepted 3, already claimed 1); lower the quantity or confirm the next acceptance', details: '{"headroom":"2"}' })?.values)
      .toEqual({ headroom: '2' });
    expect(parseRefusal({ message: 'CLM_OVER_CAP: only 0 unit still claimable on this work-order line (ordered 10, already claimed 10); lower the quantity', details: '{"headroom":"0"}' })?.values)
      .toEqual({ headroom: '0' });
  });
  it('reads the headroom of the contract-quantity refusal of a claim without a work order', () => {
    expect(parseRefusal({ message: 'CLM_OVER_CONTRACT: only 2.5 m3 still claimable on this contract line (contract 100, already claimed 97.5); lower the quantity', details: '{"headroom":"2.5"}' }))
      .toMatchObject({ code: 'CLM_OVER_CONTRACT', values: { headroom: '2.5' } });
  });
  it('is null for anything that is not a refusal', () => {
    expect(parseRefusal({ code: '42501', message: 'permission denied for table x' })).toBeNull();
    expect(parseRefusal({ message: 'Update failed: try later' })).toBeNull();
    expect(parseRefusal(null)).toBeNull();
    expect(parseRefusal('PCI_CREW: x')).toBeNull();
  });
});

describe('refusalText', () => {
  it('AC-TREE-115: renders the depth limit in English and Bahasa Indonesia', async () => {
    const error = { code: '23514', message: 'TASK_TREE_DEPTH: A task can sit at most 32 levels down' };
    expect(refusalText(error, tReal)).toMatchObject({ headline: 'A task can sit at most 32 levels down.', known: true });

    const instance = i18next.createInstance();
    await instance.init({ lng: 'id', resources: { id: { refusals: idRefusals } } });
    expect(refusalText(error, instance.t.bind(instance) as TFunction)).toMatchObject({
      headline: 'Tugas hanya boleh berada hingga 32 tingkat ke bawah.', known: true,
    });
  });

  it('renders configured work-order terminology and the Timesheet label in Indonesian refusals', async () => {
    const instance = i18next.createInstance();
    await instance.init({ lng: 'id', resources: { id: { refusals: idRefusals, common: { ...idCommon, terms: { ...idCommon.terms, clientWorkOrder: 'SPK khusus' } } } }, initImmediate: false });
    const translate = instance.t.bind(instance) as TFunction;
    for (const code of ['CSR_ALLOCATION', 'CSR_WORK_ORDER', 'RSV_NOT_FOUND', 'RSV_NO_BORROW_APPROVER', 'RSV_WORK_ORDER', 'STK_WOT_EXCEEDS', 'STK_WOT_INCOMPLETE', 'STK_WOT_LOCATION', 'STK_WOT_OFF', 'STK_WOT_PROJECT', 'STK_WOT_SYSTEM']) {
      expect(refusalText(new Error(`${code}: x`), translate).headline).toContain('SPK khusus');
    }
    for (const code of ['ATT_HAS_TIMESHEET', 'ATT_LOCKED', 'ATT_TS_MANUAL_ENTRY', 'ATT_TS_NOT_DRAFT']) {
      expect(refusalText(new Error(`${code}: x`), translate).headline).toContain('Lembar waktu');
    }
    expect(refusalText(new Error('PCI_CREW: x'), translate).headline).toBe('Anda tidak ada di kru itu hari ini. Pilih kru lain atau tanyakan ke supervisor Anda.');
  });
  it('is the catalogue sentence for the code, never the server text or the code', () => {
    const r = refusalText({ code: '23514', message: 'PCI_CREW: you are not in that crew today' }, t);
    expect(r).toEqual({ headline: 'You are not in that crew today.', detail: '', known: true });
  });
  it('carries a second line when the code has a _detail entry', () => {
    expect(refusalText({ message: 'WOS_ITEM: the item is not a live stock item' }, t))
      .toMatchObject({ headline: 'That item cannot be planned', detail: 'Choose a live stock item.' });
  });
  it('fills the figures in', () => {
    expect(refusalText({ message: 'ATT_DAY_CEILING: x', details: '{"hours":"20","workOrder":"WO-1"}' }, t).headline).toBe('20 hours on WO-1.');
  });
  it('prefers the _figures sentence when the refusal carries figures', () => {
    expect(refusalText({ message: 'STK_INSUFFICIENT: x', details: '{"available":"5","requested":"6"}' }, t).headline)
      .toBe('Only 5 on hand; you asked for 6.');
    expect(refusalText({ message: 'STK_INSUFFICIENT: x' }, t).headline).toBe('Not enough stock.');
  });
  it('extra values from the caller reach the sentence', () => {
    const t2 = ((k: string, o?: Record<string, unknown>) => `${k}|${String(o?.section)}`) as unknown as TFunction;
    expect(refusalText({ message: 'WOS_ITEM: x' }, t2, { values: { section: 'area' } }).headline).toBe('refusals:WOS_ITEM|area');
  });
  it('a code with no sentence shows the shared classifier headline and never the prefixed text', () => {
    const r = refusalText({ code: 'P0001', message: 'ZZZ_NEW: something raw' }, t, { context: { suppressCapture: true } });
    expect(r.headline).toBe("That move isn't allowed from the current stage.");
    expect(r.detail).toBe('');
    expect(r.known).toBe(false);
  });
  it('a non-refusal error is the classifier headline and detail', () => {
    const r = refusalText({ code: '23505', message: 'duplicate key' }, t, { context: { suppressCapture: true } });
    expect(r).toMatchObject({ headline: 'That already exists.', detail: 'Another record already uses one of these values. Change it and try again.' });
  });
});

describe('#2745 refusals that the app once recognised by their English words', () => {
  const idT = async () => {
    const instance = i18next.createInstance();
    await instance.init({ lng: 'id', resources: { id: { refusals: idRefusals, common: idCommon } } });
    return instance.t.bind(instance) as TFunction;
  };
  it.each(['HC_SOD', 'IMP_LIMIT_MISSING', 'SFD_LOCKED', 'SFD_NOTE_MISSING', 'SPC_OVER_CAP', 'SPC_CAP_UNREADABLE', 'SPC_LINES_MISMATCH'])('%s reads from the catalogue in both languages', async (code) => {
    const english = refusalText({ code: '23514', message: `${code}: reworded` }, tReal);
    const indonesian = refusalText({ code: '23514', message: `${code}: reworded` }, await idT());
    expect([english.known, indonesian.known]).toEqual([true, true]);
    expect(indonesian.headline).not.toBe(english.headline);
  });
  it('a section that cannot be archived names what is open in the reader\'s language', async () => {
    const err = { code: '23514', message: 'WOS_ARCHIVE_BLOCKED: 2 task(s) of this section are not done', details: '{"tasks":"2","requests":"1"}' };
    expect(refusalText(err, tReal).detail).toBe('Tasks not done: 2. Material requests still draft or waiting: 1.');
    expect(refusalText(err, await idT()).detail).toBe('Tugas yang belum selesai: 2. Permintaan material yang masih draf atau menunggu: 1.');
  });
});

describe('#2745 the reason inside a refused import row', () => {
  const row = (reason: string) => ({ code: '23514', message: 'IMPORT_ROW: row 3: reworded', details: JSON.stringify({ row: '3', reason }) });
  const idT = async () => {
    const instance = i18next.createInstance();
    await instance.init({ lng: 'id', resources: { id: { refusals: idRefusals, common: idCommon } } });
    return instance.t.bind(instance) as TFunction;
  };
  it('reads in the language of the reader when it starts with a known code', async () => {
    const err = row('RSP_PERSON: the responsible person must be an active member of this organisation');
    expect(refusalText(err, tReal).headline).toBe('Row 3 was refused, so nothing was imported: Choose an active member of this organisation as the responsible person.');
    expect(refusalText(err, await idT()).headline).toBe('Baris 3 ditolak, jadi tidak ada yang diimpor: Pilih anggota aktif organisasi ini sebagai penanggung jawab.');
  });
  it('keeps the second line of the reason', () => {
    expect(refusalText(row('WO_AREA: x'), tReal).headline).toContain('That check-in area is not valid. Give a latitude');
  });
  it('keeps the text when it does not start with a known code', () => {
    expect(refusalText(row('the work order and contract line must belong to the same project'), tReal).headline)
      .toBe('Row 3 was refused, so nothing was imported: the work order and contract line must belong to the same project');
    expect(refusalText(row('see RSP_PERSON: x'), tReal).headline).toContain('see RSP_PERSON: x');
  });
  it('drops the prefix of a code that has no sentence', () => {
    expect(refusalText(row('ZZZ_NEW: something plain'), tReal).headline).toMatch(/: something plain$/);
  });
});

describe('refusalText: the candidate work order rules (AC-CWO-002..007)', () => {
  const en = (m: string) => refusalText(new Error(m), tReal).headline;
  it('names the unmet checks, and every other rule reads as its sentence', () => {
    expect(refusalText({ message: 'CWO_NOT_READY: x', details: '{"names":"medical, badge"}' }, tReal).headline).toBe('These required checks are not ready: medical, badge');
    expect(en('CWO_DECIDED: gone')).toBe('This candidate has already been decided.');
    expect(en('CWO_NA_NOTE: need note')).toBe('Add a note to mark this not applicable.');
    expect(en('CWO_REASON: too long')).toBe('Give a reason of 1 to 500 characters.');
    expect(en('CWO_REPLACES: wrong project')).toBe('Only a rejected candidate of this project can be replaced.');
  });
});

describe('parseRefusal: stock and reservation rules (FR-STK-080, AC-RSV-002)', () => {
  it('reads the figure of a reservation refusal, and none when it names none', () => {
    expect(parseRefusal({ message: 'RSV_EXCEEDS_FREE: only 6 is free at this location', details: '{"n":"6"}' })?.values.n).toBe('6');
    expect(parseRefusal({ message: 'RSV_NO_BORROW_APPROVER: ask an Admin' })?.values).toEqual({});
  });
  it('reads a stock refusal with the sentence the database wrote', () => {
    expect(parseRefusal({ code: 'P0001', message: 'STK_NOT_FOUND: the unit is not in your organisation' }))
      .toMatchObject({ family: 'STK', code: 'STK_NOT_FOUND', text: 'the unit is not in your organisation' });
  });
});

describe('JOB-PU1 an order refused for its supplier is said in plain words (the shipped catalogue)', () => {
  const err = Object.assign(new Error('ORDER_NEEDS_SUPPLIER: choose the supplier before the order is recorded'), { code: '23514' });
  it('names what to do and shows no code', () => {
    const r = refusalText(err, tReal);
    expect(r).toEqual({ headline: 'Choose the supplier first', detail: 'An order needs its supplier. Choose it, then record the order.', known: true });
    expect(JSON.stringify(r)).not.toContain('ORDER_NEEDS_SUPPLIER');
  });
  it('leaves any other error alone', () => {
    expect(parseRefusal(new Error('boom'))).toBeNull();
  });
});
