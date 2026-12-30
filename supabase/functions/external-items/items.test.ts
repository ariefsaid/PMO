import { describe, it, afterAll } from '@std/testing/bdd';
import { assertEquals } from '@std/assert';
import { handleItemsRequest, setTestJwks } from './index.ts';
import {
  createJwtAuthority,
  installEdgeEnv,
  withFetchMock,
  supabaseSelect,
  supabaseRpc,
  jsonResponse,
  createAuthedRequest,
  createTestJwksResolver,
  erp,
} from '../_shared/testing/edgeTestKit.ts';

const env = installEdgeEnv();
const originalResolveDns = Deno.resolveDns;
Deno.resolveDns = ((hostname: string, recordType: string) => {
  if (recordType === 'A') return Promise.resolve(['8.8.8.8']);
  if (recordType === 'AAAA') return Promise.resolve(['2001:4860:4860::8888']);
  return Promise.reject(new Error('unexpected DNS query'));
}) as typeof Deno.resolveDns;
const auth = await createJwtAuthority(env.SUPABASE_URL);
setTestJwks(createTestJwksResolver(auth));
afterAll(() => { env.restore(); Deno.resolveDns = originalResolveDns; });
const objectHeaders = { 'content-type': 'application/vnd.pgrst.object+json' };
const profile = () =>
  supabaseSelect('profiles', (call) => {
    assertEquals(call.url.searchParams.get('id'), 'eq.user-test');
    assertEquals(call.headers.get('authorization')?.startsWith('Bearer ey'), true);
    return jsonResponse({ org_id: 'org-test' }, { headers: objectHeaders });
  });
const actor = (role: string) => supabaseRpc('actor_authorization_state', (call) => {
  // AC-CLI-B3: service client, not the caller's token — the API-client guard refuses this RPC for a user token.
  assertEquals(call.headers.get('authorization'), `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`);
  assertEquals(call.bodyJson, { p_org_id: 'org-test', p_user_id: 'user-test' });
  return jsonResponse({ role, active: true });
});
const binding = (status = 'active', config: Record<string, unknown> = { company: 'Test Co' }) =>
  supabaseSelect('external_org_bindings', (call) => {
    assertEquals(call.url.searchParams.get('org_id'), 'eq.org-test');
    assertEquals(call.url.searchParams.get('external_tier'), 'eq.erpnext');
    return jsonResponse(
      {
        secret_ref: 'test-ref',
        site_url: 'https://erp.example.com',
        status,
        activated_at: '2026-10-05',
        config,
      },
      { headers: objectHeaders },
    );
  });
const ownership = (domain: 'revenue' | 'procurement', tier: 'erpnext' | 'odoo') =>
  supabaseSelect('external_domain_ownership', (call) => {
    assertEquals(call.url.searchParams.get('org_id'), 'eq.org-test');
    assertEquals(call.url.searchParams.get('domain'), `eq.${domain}`);
    assertEquals(call.url.searchParams.get('external_tier'), 'in.(erpnext,odoo)');
    return jsonResponse({ external_tier: tier }, { headers: objectHeaders });
  });
async function request(body: unknown = { purpose: 'sales' }) {
  return createAuthedRequest(
    'http://edge.test/items',
    body,
    await auth.mintJwt({ sub: 'user-test' }),
  );
}

describe('external-items shipped handler', () => {
  it('reads enabled Odoo sales products from the owned company catalogue', async () => {
    await withFetchMock(
      [
        profile(),
        ownership('revenue', 'odoo'),
        supabaseSelect('external_org_bindings', (call) => {
          assertEquals(call.url.searchParams.get('org_id'), 'eq.org-test');
          assertEquals(call.url.searchParams.get('external_tier'), 'eq.odoo');
          return jsonResponse({
            secret_ref: 'test-ref',
            site_url: 'https://odoo.example.com',
            status: 'active',
            activated_at: '2026-10-05',
            config: { odoo_company_id: 45, database: 'odoo_test' },
          }, { headers: objectHeaders });
        }),
        supabaseRpc('read_vault_secret', () => jsonResponse('test-api-key')),
        {
          label: 'odoo-product-catalogue',
          method: 'POST',
          host: 'odoo.example.com',
          pathname: '/json/2/product.product/search_read',
          response: (call) => {
            assertEquals(call.headers.get('authorization'), 'bearer test-api-key');
            assertEquals(call.headers.get('x-odoo-database'), 'odoo_test');
            assertEquals(call.bodyJson, {
              domain: [
                ['active', '=', true],
                ['sale_ok', '=', true],
                ['company_id', 'in', [45, false]],
              ],
              fields: ['default_code', 'name', 'active', 'sale_ok', 'company_id'],
              offset: 0,
              limit: 200,
              order: 'default_code asc',
              context: { allowed_company_ids: [45], company_id: 45 },
            });
            return jsonResponse([
              { id: 61, default_code: 'SVC-100', name: 'Implementation services', active: true, sale_ok: true, company_id: [45, 'Company'] },
              { id: 62, default_code: 'DISABLED', name: 'Disabled service', active: false, sale_ok: true, company_id: [45, 'Company'] },
              { id: 63, default_code: 'PURCHASE', name: 'Purchase only', active: true, sale_ok: false, company_id: [45, 'Company'] },
              { id: 64, default_code: 'OTHER-COMPANY', name: 'Other company', active: true, sale_ok: true, company_id: [46, 'Other'] },
              { id: 65, default_code: 'SHARED', name: 'Shared service', active: true, sale_ok: true, company_id: false },
              { id: 66, default_code: false, name: 'Uncoded service', active: true, sale_ok: true, company_id: false },
            ]);
          },
        },
      ],
      async () => {
        const response = await handleItemsRequest(await request({ purpose: 'sales' }));
        assertEquals(response.status, 200);
        assertEquals(await response.json(), {
          items: [
            { code: 'SVC-100', name: 'Implementation services' },
            { code: 'SHARED', name: 'Shared service' },
          ],
        });
      },
    );
  });

  it('AC-ITM-001 reads enabled ERP sales items using only the verified caller org', async () => {
    await withFetchMock(
      [
        profile(),
        ownership('revenue', 'erpnext'),
        binding(),
        supabaseRpc('read_vault_secret', () => jsonResponse('test:test')),
        erp('erp.example.com', '/api/resource/Item', (call) => {
          assertEquals(call.method, 'GET');
          assertEquals(JSON.parse(call.url.searchParams.get('filters')!), [
            ['disabled', '=', 0],
            ['is_sales_item', '=', 1],
          ]);
          return jsonResponse({
            data: [
              {
                name: 'ITEM-TEST',
                item_name: 'Test service',
                disabled: 0,
                is_sales_item: 1,
                is_purchase_item: 0,
              },
            ],
          });
        }),
      ],
      async () => {
        const response = await handleItemsRequest(
          await request({ purpose: 'sales', orgId: 'org-other' }),
        );
        assertEquals(response.status, 200);
        assertEquals(await response.json(), {
          items: [{ code: 'ITEM-TEST', name: 'Test service' }],
        });
      },
    );
  });

  it('refuses a missing JWT before any read', async () => {
    await withFetchMock([], async ({ calls }) => {
      assertEquals(
        (await handleItemsRequest(new Request('http://edge.test/items', { method: 'POST' })))
          .status,
        401,
      );
      assertEquals(calls.length, 0);
    });
  });

  it('refuses a forged JWT before any profile or ERP read', async () => {
    await withFetchMock([], async ({ calls }) => {
      assertEquals(
        (
          await handleItemsRequest(
            createAuthedRequest('http://edge.test/items', { purpose: 'sales' }, 'forged-token'),
          )
        ).status,
        401,
      );
      assertEquals(calls.length, 0);
    });
  });

  it('returns only enabled purchase items and handles preflight CORS', async () => {
    await withFetchMock(
      [
        profile(),
        ownership('procurement', 'erpnext'),
        binding(),
        supabaseRpc('read_vault_secret', () => jsonResponse('test:test')),
        erp('erp.example.com', '/api/resource/Item', (call) => {
          assertEquals(JSON.parse(call.url.searchParams.get('filters')!), [
            ['disabled', '=', 0],
            ['is_purchase_item', '=', 1],
          ]);
          return jsonResponse({
            data: [
              {
                name: 'ITEM-TEST',
                item_name: 'Test goods',
                disabled: 0,
                is_sales_item: 0,
                is_purchase_item: 1,
              },
              { name: 'ITEM-DISABLED', disabled: 1, is_sales_item: 1, is_purchase_item: 1 },
            ],
          });
        }),
      ],
      async () => {
        const response = await handleItemsRequest(await request({ purpose: 'purchase' }));
        assertEquals(response.status, 200);
        assertEquals(await response.json(), { items: [{ code: 'ITEM-TEST', name: 'Test goods' }] });
        assertEquals(response.headers.get('Access-Control-Allow-Origin'), '*');
        assertEquals(
          (await handleItemsRequest(new Request('http://edge.test/items', { method: 'OPTIONS' })))
            .status,
          200,
        );
      },
    );
  });

  it('refuses a profile hidden by active-member RLS before binding/ERP reads', async () => {
    await withFetchMock(
      [supabaseSelect('profiles', () => jsonResponse(null))],
      async ({ calls }) => {
        assertEquals((await handleItemsRequest(await request())).status, 403);
        assertEquals(calls.filter((c) => c.url.host === 'erp.example.com').length, 0);
      },
    );
  });

  it('refuses inactive binding and invalid purpose without ERP reads', async () => {
    await withFetchMock([profile(), ownership('revenue', 'erpnext'), binding('disconnected')], async ({ calls }) => {
      assertEquals((await handleItemsRequest(await request())).status, 422);
      assertEquals(calls.filter((c) => c.url.host === 'erp.example.com').length, 0);
    });
    await withFetchMock([profile()], async () => {
      assertEquals((await handleItemsRequest(await request({ purpose: 'other' }))).status, 400);
    });
  });
  it('AC-UX-076 serves the verified company chart from the account mirror before ERP fallback', async () => {
    await withFetchMock(
      [
        profile(),
        actor('Admin'),
        binding(),
        supabaseSelect('erp_account_mirror', (call) => {
          assertEquals(call.url.searchParams.get('org_id'), 'eq.org-test');
          assertEquals(call.url.searchParams.get('company'), 'eq.Test Co');
          return jsonResponse([{
            erp_name: '5100 - Labor', account_name: 'Labor', account_number: '5100',
            parent_account: 'Cost of Sales - Test Co', root_type: 'Expense', is_group: false, disabled: false,
          }]);
        }),
      ],
      async ({ calls }) => {
        const response = await handleItemsRequest(await request({ purpose: 'budget-accounts' }));
        assertEquals(response.status, 200);
        assertEquals(await response.json(), {
          accounts: [{
            account: '5100 - Labor', accountName: 'Labor', accountNumber: '5100',
            parentAccount: 'Cost of Sales - Test Co', rootType: 'Expense', isGroup: false, disabled: false,
          }],
          source: 'mirror',
        });
        assertEquals(calls.filter((call) => call.url.host === 'erp.example.com').length, 0);
      },
    );
  });

  it('pages the account mirror past the 1000-row response cap and fails the whole read when a later page fails', async () => {
    const row = (i: number) => ({
      erp_name: `A${i}`, account_name: `A${i}`, account_number: String(i), parent_account: null,
      root_type: 'Expense', is_group: false, disabled: false,
    });
    const mirror = (failSecond: boolean) =>
      supabaseSelect('erp_account_mirror', (call) => {
        const offset = Number(call.url.searchParams.get('offset') ?? 0);
        if (offset === 0) return jsonResponse(Array.from({ length: 1000 }, (_, i) => row(i)));
        return failSecond ? jsonResponse({ message: 'boom' }, { status: 500 }) : jsonResponse([row(1000), row(1001)]);
      });
    await withFetchMock([profile(), actor('Admin'), binding(), mirror(false)], async () => {
      const response = await handleItemsRequest(await request({ purpose: 'budget-accounts' }));
      assertEquals(response.status, 200);
      assertEquals((await response.json()).accounts.length, 1002);
    });
    await withFetchMock([profile(), actor('Admin'), binding(), mirror(true)], async () => {
      const response = await handleItemsRequest(await request({ purpose: 'budget-accounts' }));
      assertEquals(response.status, 502);
    });
  });
  it('AC-UX-076 falls back to the live company chart only when the account mirror is empty', async () => {
    await withFetchMock(
      [
        profile(),
        actor('Admin'),
        binding(),
        supabaseSelect('erp_account_mirror', () => jsonResponse([])),
        binding(),
        supabaseRpc('read_vault_secret', () => jsonResponse('test:test')),
        erp('erp.example.com', '/api/resource/Account', (call) => {
          assertEquals(call.method, 'GET');
          assertEquals(JSON.parse(decodeURIComponent(call.url.searchParams.get('filters')!)), [['company', '=', 'Test Co']]);
          return jsonResponse({ data: [{
            name: '5100 - Labor', company: 'Test Co', account_name: 'Labor', account_number: '5100',
            parent_account: 'Cost of Sales - Test Co', root_type: 'Expense', report_type: 'Profit and Loss',
            is_group: 0, disabled: 0, lft: 3, rgt: 4,
          }] });
        }),
      ],
      async () => {
        const response = await handleItemsRequest(await request({ purpose: 'budget-accounts' }));
        assertEquals(response.status, 200);
        assertEquals(await response.json(), {
          accounts: [{
            account: '5100 - Labor', accountName: 'Labor', accountNumber: '5100',
            parentAccount: 'Cost of Sales - Test Co', rootType: 'Expense', isGroup: false, disabled: false,
          }],
          source: 'erp-fallback',
        });
      },
    );
  });

  it('refuses Project Manager and Engineer before the account mirror or ERP fallback', async () => {
    for (const role of ['Project Manager', 'Engineer']) {
      for (const fallback of [false, true]) {
        const routes = [profile(), actor(role)];
        if (fallback) routes.push(binding());
        await withFetchMock(routes, async ({ calls }) => {
          const response = await handleItemsRequest(await request({ purpose: 'budget-accounts' }));
          assertEquals(response.status, 403);
          assertEquals(await response.json(), { error: 'FORBIDDEN' });
          assertEquals(calls.length, 2);
          assertEquals(calls.some((call) => call.url.pathname.includes('erp_account_mirror')), false);
          assertEquals(calls.some((call) => call.url.host === 'erp.example.com'), false);
        });
      }
    }
  });

  it('allows Admin, Finance, and Executive to read the account catalogue', async () => {
    for (const role of ['Admin', 'Finance', 'Executive']) {
      await withFetchMock([
        profile(), actor(role), binding(),
        supabaseSelect('erp_account_mirror', () => jsonResponse([{
          erp_name: '5100 - Labor', account_name: 'Labor', account_number: '5100',
          parent_account: 'Cost of Sales - Test Co', root_type: 'Expense', is_group: false, disabled: false,
        }])),
      ], async () => {
        const response = await handleItemsRequest(await request({ purpose: 'budget-accounts' }));
        assertEquals(response.status, 200);
      });
    }
  });

  const noErpnextButOdoo = (erpnext: Record<string, unknown> | null, odoo: Record<string, unknown> | null) =>
    supabaseSelect('external_org_bindings', (call) => {
      assertEquals(call.url.searchParams.get('org_id'), 'eq.org-test');
      const row = call.url.searchParams.get('external_tier') === 'eq.odoo' ? odoo : erpnext;
      return jsonResponse(row, { headers: objectHeaders });
    });
  const odooBinding = (over: Record<string, unknown> = {}) => ({
    secret_ref: 'test-ref', site_url: 'https://odoo.example.com', status: 'active', activated_at: '2026-10-05',
    config: { odoo_company_id: 45, database: 'odoo_test' }, ...over,
  });
  const odooAccounts = [
    { account: '5100', accountName: 'Material costs', accountNumber: '5100', parentAccount: 'Direct cost', rootType: 'Expense', isGroup: false, disabled: false },
    { account: '6100', accountName: 'Office rent', accountNumber: '6100', parentAccount: null, rootType: 'Expense', isGroup: false, disabled: false },
    { account: '1100', accountName: 'Cash', accountNumber: '1100', parentAccount: null, rootType: 'Asset', isGroup: false, disabled: true },
  ];

  it('#1507 serves the Odoo company chart from the stored directory, by account code', async () => {
    for (const erpnext of [null, { status: 'disconnected', activated_at: '2026-10-05', config: { company: 'Test Co' } }]) {
      await withFetchMock([
        profile(), actor('Finance'), noErpnextButOdoo(erpnext, odooBinding()),
        supabaseSelect('external_master_records', (call) => {
          const q = call.url.searchParams;
          assertEquals([q.get('org_id'), q.get('external_tier'), q.get('kind'), q.get('tombstoned_at')], ['eq.org-test', 'eq.odoo', 'eq.account', 'is.null']);
          assertEquals(q.get('attrs'), 'cs.{"company_ids":["45"]}');
          return jsonResponse([
            { code: '5100', name: 'Material costs', active: true, attrs: { account_type: 'expense_direct_cost', company_ids: ['45'] } },
            { code: '6100', name: 'Office rent', active: true, attrs: { account_type: 'expense', company_ids: ['45'] } },
            { code: '1100', name: 'Cash', active: false, attrs: { account_type: 'asset_cash', company_ids: ['45'] } },
            { code: null, name: 'No code yet', active: true, attrs: { account_type: 'expense', company_ids: ['45'] } },
          ]);
        }),
      ], async ({ calls }) => {
        const response = await handleItemsRequest(await request({ purpose: 'budget-accounts' }));
        assertEquals(response.status, 200);
        assertEquals(await response.json(), { accounts: odooAccounts, source: 'mirror' });
        assertEquals(calls.filter((c) => c.url.host === 'odoo.example.com').length, 0);
      });
    }
  });

  it('#1507 reads the live Odoo chart only when the stored directory is empty', async () => {
    await withFetchMock([
      profile(), actor('Admin'), noErpnextButOdoo(null, odooBinding()),
      supabaseSelect('external_master_records', () => jsonResponse([])),
      supabaseRpc('read_vault_secret', () => jsonResponse('test-api-key')),
      { label: 'odoo-accounts', method: 'POST', host: 'odoo.example.com', pathname: '/json/2/account.account/search_read',
        response: (call) => {
          assertEquals((call.bodyJson as { domain: unknown }).domain, [['company_ids', 'in', [45]]]);
          return jsonResponse([
            { id: 1, code: '5100', name: 'Material costs', account_type: 'expense_direct_cost', company_ids: [45], active: true, write_date: '2026-10-01 00:00:00' },
            { id: 2, code: '6100', name: 'Office rent', account_type: 'expense', company_ids: [45], active: true, write_date: '2026-10-01 00:00:00' },
            { id: 3, code: '1100', name: 'Cash', account_type: 'asset_cash', company_ids: [45], active: false, write_date: '2026-10-01 00:00:00' },
          ]);
        } },
    ], async () => {
      const response = await handleItemsRequest(await request({ purpose: 'budget-accounts' }));
      assertEquals(response.status, 200);
      assertEquals(await response.json(), { accounts: odooAccounts, source: 'erp-fallback' });
    });
  });

  it('#1507 keeps the role, active and company checks for Odoo', async () => {
    for (const role of ['Project Manager', 'Engineer']) {
      await withFetchMock([profile(), actor(role)], async ({ calls }) => {
        assertEquals((await handleItemsRequest(await request({ purpose: 'budget-accounts' }))).status, 403);
        assertEquals(calls.length, 2);
      });
    }
    const refused: Array<[Record<string, unknown> | null, number, string | undefined]> = [
      [null, 404, undefined],
      [odooBinding({ status: 'disconnected' }), 422, 'Odoo binding is not active'],
      [odooBinding({ activated_at: null }), 422, 'Odoo binding is not active'],
      [odooBinding({ config: { database: 'odoo_test' } }), 422, 'Odoo company is not set'],
    ];
    for (const [odoo, status, message] of refused) {
      await withFetchMock([profile(), actor('Admin'), noErpnextButOdoo(null, odoo)], async ({ calls }) => {
        const response = await handleItemsRequest(await request({ purpose: 'budget-accounts' }));
        assertEquals(response.status, status);
        assertEquals((await response.json()).message, message);
        assertEquals(calls.filter((c) => c.url.host === 'odoo.example.com' || c.url.pathname.includes('external_master_records')).length, 0);
      });
    }
    await withFetchMock([profile(), actor('Admin'), noErpnextButOdoo({ status: 'disconnected', activated_at: null, config: {} }, null)], async () => {
      const response = await handleItemsRequest(await request({ purpose: 'budget-accounts' }));
      assertEquals([response.status, (await response.json()).message], [422, 'ERPNext binding is not active']);
    });
  });

  it('AC-520-7 lists the binding company\'s enabled purchase tax templates for the vendor-invoice picker', async () => {
    await withFetchMock(
      [
        profile(),
        binding(),
        supabaseRpc('read_vault_secret', () => jsonResponse('test:test')),
        erp('erp.example.com', '/api/resource/Purchase%20Taxes%20and%20Charges%20Template', (call) => {
          assertEquals(call.method, 'GET');
          assertEquals(JSON.parse(call.url.searchParams.get('filters')!), [
            ['company', '=', 'Test Co'],
            ['disabled', '=', 0],
          ]);
          return jsonResponse({ data: [{ name: 'Input VAT 11' }, { name: 'Input VAT 0' }] });
        }),
      ],
      async () => {
        const response = await handleItemsRequest(
          await request({ purpose: 'purchase-tax-templates', company: 'Other Co' }),
        );
        assertEquals(response.status, 200);
        assertEquals(await response.json(), {
          templates: [{ name: 'Input VAT 11' }, { name: 'Input VAT 0' }],
        });
      },
    );
  });

  it('AC-520-7 refuses the template list without an ERP company and makes no ERP read', async () => {
    await withFetchMock([profile(), binding('active', {})], async ({ calls }) => {
      const response = await handleItemsRequest(await request({ purpose: 'purchase-tax-templates' }));
      assertEquals(response.status, 422);
      assertEquals(calls.filter((c) => c.url.host === 'erp.example.com').length, 0);
    });
  });
});

// ── #751: the binding's host is judged by the ADDRESS it resolves to, not just its text ──

/** Swap the module DNS mock for one guard scenario; restore the module mock afterwards. */
async function withDns(
  records: { A?: string[]; AAAA?: string[] } | 'failure',
  run: () => Promise<void>,
): Promise<void> {
  const moduleMock = Deno.resolveDns;
  Deno.resolveDns = ((hostname: string, recordType: string) => {
    if (records === 'failure') return Promise.reject(new Error('dns unavailable'));
    const answer = records[recordType as 'A' | 'AAAA'];
    if (!answer) return Promise.reject(new Deno.errors.NotFound('no record'));
    return Promise.resolve(answer);
  }) as typeof Deno.resolveDns;
  try {
    await run();
  } finally {
    Deno.resolveDns = moduleMock;
  }
}

describe('external-items — host guard (#751)', () => {
  const HOST = 'rebind.erp.test';
  const routes = () => [
    profile(),
    ownership('revenue', 'erpnext'),
    supabaseSelect('external_org_bindings', (call) => {
      assertEquals(call.url.searchParams.get('org_id'), 'eq.org-test');
      assertEquals(call.url.searchParams.get('external_tier'), 'eq.erpnext');
      return jsonResponse(
        { secret_ref: 'test-ref', site_url: `https://${HOST}`, status: 'active', activated_at: '2026-10-05', config: {} },
        { headers: objectHeaders },
      );
    }),
  ];

  const resolvingPrivate: Array<[string, { A?: string[]; AAAA?: string[] }]> = [
    ['the loopback (127.0.0.1)', { A: ['127.0.0.1'] }],
    ['a private 10/8 address (10.x)', { A: ['10.1.2.3'] }],
    ['a link-local address (169.254.x)', { A: ['169.254.169.254'] }],
    ['an IPv4-mapped loopback (::ffff:127.0.0.1)', { A: ['203.0.113.9'], AAAA: ['::ffff:127.0.0.1'] }],
  ];
  for (const [where, records] of resolvingPrivate) {
    it(`#751 refuses a binding whose site name resolves to ${where} — no Vault read, no ERP call`, async () => {
      await withFetchMock(routes(), async ({ calls }) =>
        withDns(records, async () => {
          const response = await handleItemsRequest(await request({ purpose: 'sales' }));
          assertEquals(response.status, 422);
          assertEquals(await response.json(), {
            error: 'config-rejected',
            message: 'ERPNext site URL is not permitted',
          });
          assertEquals(calls.filter((c) => c.url.pathname === '/rest/v1/rpc/read_vault_secret').length, 0);
          assertEquals(calls.filter((c) => c.url.host === HOST).length, 0);
        }));
    });
  }

  it('#751 fails closed when the resolver errors — no Vault read, no ERP call', async () => {
    await withFetchMock(routes(), async ({ calls }) =>
      withDns('failure', async () => {
        const response = await handleItemsRequest(await request({ purpose: 'sales' }));
        assertEquals(response.status, 422);
        assertEquals(await response.json(), {
          error: 'config-rejected',
          message: 'ERPNext site URL is not permitted',
        });
        assertEquals(calls.filter((c) => c.url.pathname === '/rest/v1/rpc/read_vault_secret').length, 0);
        assertEquals(calls.filter((c) => c.url.host === HOST).length, 0);
      }));
  });
});
