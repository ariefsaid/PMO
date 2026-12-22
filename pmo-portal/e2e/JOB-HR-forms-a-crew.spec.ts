// @e2e-isolation: self-isolated — creates its own uniquely-named people and a disposable HR Officer login; the crew it forms is uniquely coded; cleanup ends the placements and archives the crew and people (a crew's history is kept by design).
/**
 * JOB-HR — the HR Officer forms a crew (#3155, owner ruling 29 Nov: "HR officer can form a crew").
 * Signed in as the HR Officer job role (base access level Engineer, not a crew manager), the officer opens Crews, makes a new crew
 * and adds two people from the register.
 * Goal oracle: the crew is listed and its people panel shows both people.
 */
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { visibleToast } from './helpers';
import { need, ORG_ID, serviceClient } from './support/jobJourney';
import { endCrewRows } from './support/crewJourney';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(180_000);
const must = need('JOB-HR');

test('JOB-HR the HR Officer forms a crew and adds two people to it', async ({ page }) => {
  const db: SupabaseClient = serviceClient('JOB-HR');
  const run = `E2E-HR-${Date.now()}`;
  const code = run.slice(-14);
  const people = [`${run} Citra`, `${run} Dodi`];
  const personIds: string[] = [];
  const hr = await roleJobUser(db, 'hr_officer', `hr-crew-${Date.now()}`);
  try {
    for (const name of people) {
      personIds.push(must('person', await db.from('people').insert({ org_id: ORG_ID, kind: 'own', name }).select('id').single()).id as string);
    }
    await hr.signIn(page);
    await page.goto('/crews');
    await page.getByRole('button', { name: /^(New crew|Kru baru)$/ }).first().click();
    const form = page.getByRole('dialog');
    await form.getByLabel(/^(Code|Kode)/).fill(code);
    await form.getByLabel(/^(Name|Nama)/).fill(`${run} crew`);
    await form.getByRole('button', { name: /^(Create crew|Buat kru)$/ }).click();
    await expect(visibleToast(page, /Crew created|Kru dibuat/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('row').filter({ hasText: `${run} crew` }).filter({ hasText: code })).toBeVisible();

    await page.getByRole('button', { name: new RegExp(`(Show the people in|Tampilkan anggota) ${run} crew`) }).click();
    for (const person of people) {
      await page.getByRole('button', { name: /^(Add person|Tambah orang)$/ }).first().click();
      const place = page.getByRole('dialog');
      await place.getByRole('combobox', { name: /^(Person|Orang)/ }).click();
      await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(person);
      await page.getByRole('listbox').getByRole('option', { name: new RegExp(person) }).click();
      await place.getByRole('button', { name: /^(Add person|Tambah orang)$/ }).click();
      await expect(visibleToast(page, /Person placed|Orang ditempatkan/).last()).toBeVisible({ timeout: 15_000 });
    }

    // Goal: after a reload the crew is still listed and its people panel shows both people.
    await page.reload();
    await expect(page.getByRole('row').filter({ hasText: `${run} crew` }).filter({ hasText: code })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: new RegExp(`(Show the people in|Tampilkan anggota) ${run} crew`) }).click();
    for (const person of people) await expect(page.getByRole('row', { name: new RegExp(person) })).toBeVisible({ timeout: 20_000 });
  } finally {
    // ponytail: best-effort cleanup; a failed delete must not mask the journey's own result.
    try {
      const crews = await db.from('crews').select('id').eq('org_id', ORG_ID).eq('code', code);
      const crewIds = (crews.data ?? []).map((c) => c.id as string);
      if (crewIds.length) {
        await endCrewRows(db, crewIds);
        await db.from('crews').update({ archived_at: new Date().toISOString() }).in('id', crewIds);
      }
      if (personIds.length) await db.from('people').update({ archived_at: new Date().toISOString() }).in('id', personIds);
    } catch (e) { console.warn('JOB-HR cleanup', e); }
    try { await hr.cleanup(); } catch (e) { console.warn('JOB-HR login cleanup', e); }
  }
});
