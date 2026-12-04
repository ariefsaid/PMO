import { expect, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { baseLevelOf } from '../../src/auth/builtInRoles';
import { e2eDbContainer, ORG_ID, need, ok, serviceClient, sqlAsOwner } from './jobFixtures';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type JobRoleOptions = {
  jobRole: string;
  role?: string;
  org?: string;
  service?: SupabaseClient;
  run?: string;
  displayName?: string;
};

/** Create a disposable login and its job-role profile for a journey. */
export async function jobRoleUser({
  jobRole, role, org = ORG_ID, service = serviceClient('job-role fixture'), run, displayName,
}: JobRoleOptions) {
  const email = `${run ?? `journey-${crypto.randomUUID()}`}@example.test`;
  const password = `${crypto.randomUUID()}-Aa1!`;
  const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw created.error ?? new Error('No user created');
  const id = created.data.user.id;
  try {
    need('job profile', await service.from('profiles').upsert({
      id,
      org_id: org,
      email,
      full_name: displayName ?? run ?? 'Journey worker',
      role: role ?? baseLevelOf(jobRole) ?? 'Engineer',
      status: 'active',
      built_in_role: jobRole,
      locale: 'en',
      number_locale: 'en-US',
    }).select('id').single());
  } catch (error) { await service.auth.admin.deleteUser(id); throw error; }
  return {
    id,
    email,
    password,
    removeLogin: () => cleanup(),
    async signIn(page: Page) {
      await page.context().clearCookies();
      await page.goto('/login');
      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      await page.reload();
      await page.getByLabel(/email/i).fill(email);
      await page.getByLabel(/password/i).fill(password);
      await page.getByRole('button', { name: /sign in/i }).click();
      await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
    },
    cleanup,
  };
  async function cleanup() {
    // A user in a disposable organisation of its own can be deleted at once: nobody else notifies that organisation's holders,
    // and the journey deletes the organisation next, which needs its profiles gone.
    if (org !== ORG_ID) { await deleteNow(); return; }
    // In the shared seed organisation another journey's submit for approval reads every holder of a role and then inserts one
    // notice each, so a profile deleted in between fails THAT journey (notifications_owner_id_fkey). Retire it (no longer a
    // recipient) and leave the delete to the sweep after the whole run (global teardown), when no other worker can read it.
    retireProfile(id);
  }
  async function deleteNow() {
    ok('notification cleanup', await service.from('notifications').delete().eq('owner_id', id));
    releaseProfileReferences(id);
    ok('profile cleanup', await service.from('profiles').delete().eq('id', id));
    ok('login cleanup', await service.auth.admin.deleteUser(id));
  }
}

/** Take a disposable profile out of every approval/notification recipient list (one UPDATE, no wait) and record it for the
 *  end-of-run sweep (`sweepRetiredProfiles`). The profile stays, so a journey that already read it can still notify it. */
export function retireProfile(id: string): void {
  const body = `set session_replication_role = replica;
    update public.profiles set role = 'Engineer', built_in_role = null, status = 'disabled' where id = '${id}';`;
  try {
    execFileSync('docker', ['exec', '-i', e2eDbContainer(), 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1'], { input: body, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  } catch { sqlAsOwner(body); }
  appendFileSync(retiredFile(), `${id}\n`);
}

/** One list per database, shared by every worker and lane of a run (and any run killed before its sweep). */
function retiredFile(): string {
  return join(tmpdir(), `pmo-e2e-retired-profiles-${(process.env.SUPABASE_URL ?? e2eDbContainer()).replace(/[^a-z0-9]+/gi, '_')}.txt`);
}

/** Delete every retired disposable profile and its login. Runs once, after all workers have finished (global setup and teardown),
 *  so no journey can still be reading them. Returns the ids it could not delete (kept on the list for the next sweep). */
export async function sweepRetiredProfiles(service: SupabaseClient): Promise<string[]> {
  const file = retiredFile();
  if (!existsSync(file)) return [];
  const ids = [...new Set(readFileSync(file, 'utf8').split('\n').map((x) => x.trim()).filter((x) => /^[0-9a-f-]{36}$/.test(x)))];
  const failed: string[] = [];
  for (const id of ids) {
    try {
      ok('notification cleanup', await service.from('notifications').delete().eq('owner_id', id));
      releaseProfileReferences(id);
      ok('profile cleanup', await service.from('profiles').delete().eq('id', id));
      const gone = await service.auth.admin.deleteUser(id);
      if (gone.error && !/not found/i.test(gone.error.message)) throw gone.error;
    } catch (error) { console.warn(`[e2e] retired profile ${id} not removed: ${(error as Error).message}`); failed.push(id); }
  }
  if (failed.length) writeFileSync(file, failed.join('\n') + '\n'); else rmSync(file);
  return failed;
}

/** Rows the disposable user created (a project it managed, a request it raised, a warehouse it kept) still point at its profile.
 *  Nullable references are cleared (the row is deleted where its state requires the person) and required ones deleted, so the profile can go whatever a journey did. Scoped to this one id.
 *  Cascading deletes are tried first; if an append-only rule blocks them, the same pass runs with triggers off. */
export function releaseProfileReferences(id: string): void {
  const body = `do $$ declare r record; begin
    for r in select c.conrelid::regclass as tbl, a.attname as col, a.attnotnull as req
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
      where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.confdeltype not in ('c', 'n')
        and c.conrelid <> 'public.profiles'::regclass loop
      if r.req then execute format('delete from %s where %I = %L', r.tbl, r.col, '${id}');
      else
        begin execute format('update %s set %I = null where %I = %L', r.tbl, r.col, r.col, '${id}');
        exception when check_violation then execute format('delete from %s where %I = %L', r.tbl, r.col, '${id}'); end;
      end if;
    end loop;
    update public.profiles set manager_id = null where manager_id = '${id}';
  end $$;`;
  try {
    execFileSync('docker', ['exec', '-i', e2eDbContainer(), 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1'], { input: body, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  } catch {
    sqlAsOwner(body);
  }
}
