import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { AppError } from '../../../pmo-portal/src/lib/appError.ts';
import { clickUpIdentityPatch, validateClickUpTeam } from './index.ts';

const teamsFetch = (ids: Array<number | string>): typeof fetch =>
  (async () => new Response(JSON.stringify({ teams: ids.map((id) => ({ id })) }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;

Deno.test('#3805 a token with one workspace binds that workspace', async () => {
  assertEquals(await validateClickUpTeam('t', { fetchImpl: teamsFetch([111]) }), '111');
});

Deno.test('#3805 a token with several workspaces keeps the workspace already bound, while the token still has it', async () => {
  assertEquals(await validateClickUpTeam('t', { fetchImpl: teamsFetch([111, 222]) }, '222'), '222');
});

Deno.test('#3805 a token with several workspaces and none bound is refused, not resolved to the first', async () => {
  const err = await assertRejects(() => validateClickUpTeam('t', { fetchImpl: teamsFetch([111, 222]) }), AppError);
  assertEquals((err as AppError).code, 'config-rejected');
  assert((err as AppError).message.includes('2 workspaces'));
});

Deno.test('#3805 several workspaces and a bound one the token has lost is refused', async () => {
  await assertRejects(() => validateClickUpTeam('t', { fetchImpl: teamsFetch([111, 222]) }, '999'), AppError);
});

Deno.test('#3805 with no ClickUp user id the old actor id is cleared and the identity stays incomplete', () => {
  assertEquals(clickUpIdentityPatch(null, '5'), { identity_incomplete: true, clickup_actor_id: null, clickup_team_id: '5' });
});

Deno.test('#3805 with a user id the identity is complete', () => {
  assertEquals(clickUpIdentityPatch('42', '5'), { identity_incomplete: false, clickup_actor_id: '42', clickup_team_id: '5' });
});
