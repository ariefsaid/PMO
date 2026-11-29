# Route sweep, 2026-11-29 (issue 3018, map 3014)

Measurement only: no app code changed. Method and script: `scripts/perf/route-sweep.mjs` (README: `scripts/perf/README.md`).
Production build (`vite build`, `vite preview`), local Supabase stack with `scripts/perf/large-org-seed.sql` + `large-org-field-seed.sql`
(517 projects, 5,024 purchases, 30,000 tasks, 300 work orders). Headless Chromium, fresh context per load, HTTP cache off, 1440x900.

**Status: sweep complete.** Every openable role-route pair was measured 3 runs per speed (3,378 loads, 0 errors).

## Definitions
- **Roles:** Admin, Executive, Finance, Project Manager, Engineer (seed accounts) and the light field account (`field_user` from the field seed).
- **Opens** = a one-load probe found no redirect and no in-place "no access / not found" screen. Routes a role cannot open are not in the table. The field account opens only `/my`, `/settings/profile` and `/stock/transfers/:id`; every other path redirects it to `/my`.
- **Reads** = fetches to the Supabase origin, excluding `/auth/v1`, started from navigation start until settled. **Peak** = most reads in flight at once.
- **First content** = first moment `<main>` shows a visible h1 with no loading indicator inside it. `n/a` = no h1 ever appeared (`/` and `/finance` have none); read settled for those.
- **Settled** = last read finish or DOM change before 800 ms of quiet with nothing in flight, capped at 30 s (`(cap)` = never quiet within 30 s).
- **1x** = no throttle. **4x** = CPU 4x, 165 ms latency, 1,012,500 B/s down, 168,750 B/s up (README Fast 4G). Medians of 3 runs, ms. Sorted by 4x settled.

## Record ids
Detail routes use one real seed row each (resolved from the database by the script): a large-org project with 10 work orders and 1,000 tasks, the first seed procurement with purchase orders, and the first company, contact, incident, meeting, expense claim, material request, work order, site cash float, asset, site report, person, sales invoice, incoming payment, saved view and stock document (a draft one for `/edit`).
**Not measured (the seed has no row):** `/safety-days/:dayId`, `/quantity-changes/:requestId`, `/subcontract-certificates/:certificateId`, `/stock/transfers/:transferId` (and print), `/stock/work-order-transfer/:transferId`. Legacy redirect-only paths (`/home`, `/reports`, `/sales-invoices`, `/incoming-payments`, `/revenue-by-project`, `/financial-statements`, `/sales/:id`) measure their target and are left out. `/erp-purchases` redirects to `/procurement` for every role (feature off in the seed).

## Load check
Two workers ran in parallel on 4 cores. Six admin role-routes were re-measured alone (3 runs): 4x settled differed by 0.1-3.4% (`/finance/reports` 13,528 solo vs 13,665 sweep; `/approvals` 8,207 vs 8,491; `/stock/ledger` 7,927 vs 8,139; project overview 4,975 vs 5,138). 1x settled ran 4-40% higher in the sweep (`/approvals` 807 vs 1,116 ms). Treat 4x as solid and 1x as an upper bound (about +300 ms).

## Top 15 routes by slow-device settled time, and the biggest cause of each
Worst role per route. Causes come from the median 4x run's read timeline; only #1 was also confirmed in code (`listCalendarTasks` pages with `fetchAllPages`). "Not used by the screen" statements elsewhere are inferences to check before a fix. "Boot" = reads only begin around 4.2 s at 4x (bundle download, parse and auth before the first `organizations` read); that floor is on every route and is not counted as the cause below.

1. **`/calendar`** (all roles, never settles within 30 s at 4x; 5 s at 1x). `tasks` is read as 14 sequential pages (`fetchAllPages`, with `profiles` and `projects` embedded on every row) for one month of the 30,000-task seed. Each page waits for the one before: 22-deep waterfall, last page at 14.7 s. Cause: whole-set paging for a month grid.
2. **`/projects`** (admin 14.6 s; first content 13.4 s). Reads start at 11.6 s: `get_projects_delivery`, `get_projects_money_collection` and `project_budget_positions` start together (peak 11) and all take about 1.2 s; the list waits for them (first content equals settled). Cause: heavy money/delivery functions gate the first paint of the list.
3. **`/finance/reports`** (executive 14.5 s). `get_projects_plan_actual_sources` starts at 12.2 s and runs 2.3 s alone; `organizations` is read 4 times (2.3 s busy) and `sales_invoices`/`projects` twice. Cause: one heavy function at the end of a 13-deep chain, plus duplicate reads.
4. **`/` dashboard** (finance 13.0 s; 55-59 reads, peak 14-16, the most reads of any screen). `get_win_rate` x2, `work_orders` x2, `procurements` x4, `sales_invoices` x3, `get_management_pack` x3, `organizations` x4. Cause: duplicate reads of the same endpoint by separate cards, and every card starts at once.
5. **`/projects/:id/activity`** (admin 11.9 s; 44 reads). `organizations` x6 (2.1 s busy), `get_expense_claim_approval_routes`, `sales_invoices` x2, `procurements` x2, `tasks` x2, none of which the activity feed shows. Cause: shell-level reads and project-header reads repeated for a tab that needs only the feed.
6. **`/crews`** (executive 11.7 s). `people_directory` is read 8 times (4.7 s busy, last at 11.7 s) plus `organizations` x5 and a 1.8 s `companies` read. Cause: paged whole-directory read (3,220 people), repeated per consumer.
7. **`/sales`** (executive 11.7 s). 24 reads but first content at 10.4 s: the page waits for `get_expense_claim_approval_routes`, `expense_claims` and `projects` x2 that start at 6.8-7.1 s. Cause: an approvals/expenses read, unrelated to the pipeline, sits in the path to first content.
8. **`/work-orders`** (admin 11.3 s; peak 15). `work_order_dashboard_costs` starts at 9.2 s and takes 0.8 s after `work_orders` x2 finish. Cause: cost rpc waits for the list, then 15 reads fan out together.
9. **`/projects/:id/overview`** (finance 10.7 s; 38 reads). `organizations` x5, `sales_invoices` x2, `procurements` x2, `get_work_order_performance` last at 10.6 s. Cause: duplicate reads and a late, serial performance rpc.
10. **`/stock`** (engineer 10.6 s). `organizations` x5, `timesheets` x3 (0.7 s busy), `imprest_replenishments`, then `stock_items` last. Cause: shell reads (timesheets, imprest) that the stock list does not use, started before the list.
11. **`/finance`** (executive 10.4 s; no h1). `billing_plan_candidates` and `budget_versions` each take 0.8 s and start together at 8.2 s; `procurements` x3 and `sales_invoices` x2 follow. Cause: billing-plan candidates computed for the hub's summary.
12. **`/projects/:id/procurement`** (admin 10.3 s; peak 14). `project_budget_positions` (0.7 s), `get_procurement_approval_routes` (0.6 s) and `procurement_open_commitments` run in one burst at 8.4-9.9 s. Cause: budget positions and approval routes loaded for a tab that lists purchases.
13. **`/approvals`** (PM 9.9 s; peak 16). `erp_employees` x2 (1.3 s), `material_requests` x3 (0.9 s), `timesheets` x2, `projects` last at 9.7 s. Cause: per-queue duplicate reads from separate sections.
14. **`/finance/receivables`** (finance 9.7 s; first content equals settled). `get_expense_claim_approval_routes` 1.0 s, `billing_plan_candidates` 0.9 s, `billing_board` 0.9 s, then `profiles` at 8.9 s. Cause: board and plan functions run for a receivables list that does not show them.
15. **`/projects/:id/contract`** (admin 9.5 s; first content 13.4 s at 4x). `organizations` x4, `sales_invoices`, `acceptances_awaiting_my_confirmation` start at 9.0 s and finish at 9.3 s; the contract tab renders after the cascade, billing and work-order chunks load. Cause: three lazy chunks plus their reads in series.

**Cross-route findings** (apply to nearly every row, not only the top 15):
- `organizations` is read 3-6 times on every route (about 1-2 s busy at 4x). One read would do.
- `get_expense_claim_approval_routes` appears on `/calendar`, `/sales`, `/projects/:id/activity`, `/projects/:id/contract` and `/finance/receivables`, none of which show approvals.
- Boot (bundle, parse, auth) puts the first read at about 4.2 s at 4x on every route; it is a fixed third to half of the slow-device time on most screens.

## Full table (563 role-route rows, sorted by slow-device settled time)

| Route | Role | Reads (1x / 4x) | Peak in flight (1x / 4x) | First content ms (1x / 4x) | Settled ms (1x / 4x) |
|---|---|---|---|---|---|
| `/calendar` | executive | 37 / 37 | 7 / 9 | 829 / 7110 | 5438 / 30000 (cap) |
| `/calendar` | admin | 40 / 40 | 8 / 11 | 824 / 7106 | 5489 / 30000 (cap) |
| `/calendar` | finance | 39 / 39 | 8 / 11 | 767 / 6663 | 4826 / 30000 (cap) |
| `/calendar` | engineer | 37 / 37 | 8 / 8 | 688 / 6632 | 4798 / 30000 (cap) |
| `/calendar` | pm | 36 / 36 | 6 / 9 | 761 / 6527 | 4741 / 29123 (cap) |
| `/projects` | admin | 31 / 31 | 10 / 11 | 3133 / 13435 | 3442 / 14612 |
| `/finance/reports` | executive | 31 / 31 | 9 / 9 | 1387 / 9342 | 4208 / 14450 |
| `/finance/reports` | admin | 34 / 34 | 9 / 13 | 1266 / 9055 | 3762 / 13665 |
| `/projects` | finance | 30 / 30 | 8 / 11 | 1909 / 11546 | 2153 / 13254 |
| `/` | finance | 59 / 55 | 16 / 14 | 2205 / n/a | 2694 / 13043 |
| `/` | admin | 51 / 51 | 15 / 14 | 1940 / 11491 | 2535 / 12842 |
| `/projects/:projectId/activity` | admin | 44 / 44 | 12 / 12 | 1715 / 11962 | 1715 / 11881 |
| `/crews` | executive | 39 / 39 | 12 / 11 | 1386 / 8991 | 2052 / 11745 |
| `/sales` | executive | 24 / 24 | 7 / 9 | 1292 / 10439 | 1532 / 11709 |
| `/sales` | admin | 27 / 27 | 8 / 11 | 1645 / 10587 | 1939 / 11545 |
| `/crews` | admin | 42 / 42 | 12 / 17 | 1419 / 8640 | 1696 / 11389 |
| `/work-orders` | admin | 34 / 34 | 11 / 15 | 1293 / 9218 | 2318 / 11274 |
| `/work-orders` | executive | 31 / 31 | 10 / 9 | 1585 / 9147 | 2683 / 11050 |
| `/crews` | pm | 38 / 38 | 13 / 15 | 1271 / 8676 | 1393 / 10986 |
| `/sales` | finance | 26 / 26 | 10 / 11 | 1314 / 9795 | 1620 / 10819 |
| `/projects` | pm | 27 / 23 | 6 / 9 | 2898 / 14324 | 4065 / 10776 |
| `/projects` | executive | 28 / 24 | 7 / 9 | 2238 / n/a | 2238 / 10769 |
| `/projects/:projectId/overview` | finance | 39 / 38 | 11 / 11 | 1384 / 11234 | 1777 / 10717 |
| `/work-orders` | finance | 33 / 33 | 11 / 15 | 1056 / 9158 | 1869 / 10641 |
| `/stock` | engineer | 29 / 29 | 8 / 8 | 937 / 10450 | 976 / 10600 |
| `/sales` | pm | 24 / 24 | 7 / 9 | 1196 / 9790 | 1424 / 10504 |
| `/finance` | executive | 43 / 38 | 14 / 13 | 1749 / n/a | 2206 / 10419 |
| `/finance/reports` | finance | 33 / 30 | 11 / 11 | 1344 / 8989 | 3656 / 10363 |
| `/projects/:projectId/procurement` | admin | 31 / 31 | 11 / 14 | 1913 / 10239 | 1941 / 10342 |
| `/finance` | admin | 47 / 42 | 18 / 17 | 1849 / n/a | 2317 / 10170 |
| `/finance` | finance | 46 / 41 | 13 / 16 | 1524 / n/a | 1986 / 10120 |
| `/approvals` | pm | 31 / 31 | 8 / 16 | 1048 / 8306 | 1282 / 9882 |
| `/finance/receivables` | finance | 34 / 34 | 11 / 11 | 1239 / 9699 | 1247 / 9699 |
| `/work-orders` | pm | 31 / 30 | 10 / 13 | 1247 / 9140 | 2519 / 9657 |
| `/` | engineer | 27 / 27 | 8 / 11 | 1009 / 8453 | 1531 / 9588 |
| `/projects/:projectId/contract` | admin | 83 / 29 | 32 / 11 | 1923 / 13353 | 1923 / 9500 |
| `/projects` | engineer | 26 / 26 | 8 / 5 | 966 / 8942 | 1045 / 9494 |
| `/crews` | engineer | 33 / 33 | 8 / 9 | 882 / 7803 | 1114 / 9457 |
| `/finance/receivables` | admin | 35 / 35 | 9 / 11 | 1197 / 8976 | 1269 / 9443 |
| `/finance/work-in-hand` | executive | 23 / 23 | 8 / 9 | 1332 / 8278 | 1465 / 9375 |
| `/work-orders` | engineer | 28 / 28 | 8 / 11 | 961 / 8679 | 961 / 9334 |
| `/approvals` | executive | 37 / 37 | 13 / 9 | 1629 / 8936 | 1726 / 9330 |
| `/finance/receivables` | executive | 32 / 32 | 9 / 10 | 1317 / 9324 | 1346 / 9324 |
| `/crews` | finance | 35 / 35 | 12 / 15 | 1146 / 7862 | 1243 / 9216 |
| `/material-requests` | pm | 24 / 24 | 6 / 9 | 899 / 7100 | 1179 / 9182 |
| `/finance/work-in-hand` | finance | 25 / 25 | 8 / 11 | 1245 / 8030 | 1371 / 9162 |
| `/finance/work-in-hand` | admin | 26 / 26 | 9 / 11 | 1234 / 7990 | 1378 / 9146 |
| `/procurement` | engineer | 28 / 28 | 8 / 5 | 1158 / 8250 | 1158 / 9121 |
| `/finance/work-in-hand` | pm | 21 / 21 | 6 / 9 | 2440 / 8644 | 2538 / 8875 |
| `/procurement` | admin | 42 / 30 | 10 / 13 | 1813 / n/a | 1826 / 8618 |
| `/procurement` | finance | 41 / 29 | 8 / 11 | 1572 / n/a | 1580 / 8615 |
| `/procurement` | executive | 38 / 26 | 8 / 9 | 1884 / n/a | 1899 / 8575 |
| `/sales-invoices/:invoiceId` | pm | 30 / 30 | 7 / 11 | 770 / 7533 | 866 / 8503 |
| `/approvals` | admin | 32 / 32 | 14 / 13 | 1116 / 8491 | 1116 / 8491 |
| `/procurement/new` | engineer | 31 / 31 | 9 / 9 | 1001 / 8433 | 1002 / 8433 |
| `/approvals` | finance | 34 / 34 | 9 / 12 | 961 / 8040 | 1014 / 8381 |
| `/sales-invoices/:invoiceId` | finance | 32 / 32 | 8 / 13 | 877 / 7592 | 1045 / 8329 |
| `/finance/receivables` | pm | 20 / 20 | 7 / 9 | 732 / 8314 | 911 / 8314 |
| `/finance/receivables` | engineer | 21 / 21 | 9 / 8 | 585 / 8263 | 689 / 8263 |
| `/equipment/assets/:assetId` | finance | 33 / 33 | 9 / 15 | 1159 / 8256 | 1159 / 8256 |
| `/stock/ledger` | finance | 28 / 28 | 8 / 11 | 1044 / 7806 | 1079 / 8240 |
| `/companies/:companyId` | admin | 31 / 31 | 9 / 13 | 1012 / 8223 | 1012 / 8229 |
| `/procurement/:procurementId/purchase-orders/:orderId/print` | engineer | 26 / 27 | 8 / 8 | n/a / n/a | 665 / 8202 |
| `/finance` | pm | 20 / 20 | 7 / 9 | 732 / 8198 | 909 / 8198 |
| `/companies/:companyId` | pm | 27 / 27 | 6 / 10 | 1066 / 8195 | 1066 / 8195 |
| `/site-reports` | admin | 29 / 29 | 8 / 16 | 981 / 7494 | 995 / 8191 |
| `/approvals` | engineer | 24 / 25 | 8 / 11 | 788 / 7523 | 882 / 8191 |
| `/stock/new/issue` | pm | 29 / 29 | 10 / 12 | 1059 / 7692 | 1159 / 8184 |
| `/stock/ledger` | pm | 26 / 26 | 7 / 9 | 909 / 7810 | 927 / 8180 |
| `/finance` | engineer | 21 / 21 | 8 / 8 | 589 / 8177 | 695 / 8177 |
| `/sales-invoices/:invoiceId` | admin | 33 / 33 | 10 / 13 | 846 / 7456 | 970 / 8173 |
| `/sales-invoices/:invoiceId` | executive | 30 / 30 | 7 / 13 | 833 / 7410 | 932 / 8171 |
| `/stock/ledger` | admin | 29 / 29 | 10 / 11 | 986 / 7799 | 1015 / 8139 |
| `/companies/:companyId` | executive | 28 / 28 | 7 / 11 | 831 / 7901 | 831 / 8131 |
| `/companies/:companyId` | finance | 30 / 30 | 7 / 13 | 867 / 7976 | 867 / 8099 |
| `/contacts` | executive | 24 / 24 | 9 / 10 | 1077 / 7880 | 1160 / 8081 |
| `/contacts` | admin | 27 / 27 | 9 / 11 | 1098 / 7835 | 1230 / 8076 |
| `/stock/setup` | engineer | 30 / 30 | 9 / 9 | 764 / 7281 | 764 / 8072 |
| `/site-reports` | engineer | 25 / 25 | 8 / 5 | 861 / 7277 | 861 / 8067 |
| `/site-reports` | finance | 29 / 29 | 8 / 13 | 939 / 7660 | 939 / 8064 |
| `/stock/setup` | executive | 30 / 30 | 11 / 12 | 990 / 7501 | 1079 / 8058 |
| `/stock/new/receive` | pm | 29 / 29 | 10 / 10 | 1004 / 7948 | 1024 / 8056 |
| `/stock/setup` | admin | 33 / 33 | 12 / 14 | 1035 / 7488 | 1050 / 8053 |
| `/material-requests/:requestId` | finance | 42 / 42 | 14 / 18 | 937 / 7284 | 1041 / 8049 |
| `/stock/setup` | pm | 29 / 29 | 11 / 11 | 982 / 7559 | 988 / 8045 |
| `/stock/ledger` | executive | 26 / 26 | 7 / 9 | 892 / 7689 | 918 / 8044 |
| `/stock/setup` | finance | 32 / 32 | 11 / 11 | 1048 / 7542 | 1100 / 8035 |
| `/site-reports/:reportId` | engineer | 37 / 37 | 10 / 17 | 764 / 7603 | 775 / 8032 |
| `/finance/billing-plan` | finance | 28 / 28 | 8 / 12 | 1051 / 7597 | 1051 / 8028 |
| `/site-reports` | executive | 25 / 25 | 7 / 13 | 1042 / 7337 | 1094 / 8016 |
| `/timesheets` | engineer | 27 / 27 | 8 / 7 | 756 / 7221 | 796 / 8016 |
| `/companies` | admin | 26 / 26 | 10 / 11 | 1001 / 7832 | 1163 / 8010 |
| `/stock/ledger` | engineer | 27 / 27 | 8 / 13 | 785 / 7657 | 805 / 7998 |
| `/site-reports/:reportId` | finance | 41 / 41 | 13 / 12 | 1054 / 7915 | 1084 / 7991 |
| `/site-reports/:reportId` | admin | 42 / 42 | 13 / 12 | 934 / 7803 | 963 / 7988 |
| `/stock/new/issue` | engineer | 30 / 30 | 8 / 16 | 783 / 7584 | 817 / 7970 |
| `/stock/new/return` | pm | 29 / 29 | 12 / 17 | 996 / 7642 | 1041 / 7968 |
| `/site-reports/crews` | finance | 25 / 26 | 8 / 13 | 1940 / 7954 | 970 / 7954 |
| `/stock/new/issue` | admin | 32 / 32 | 10 / 13 | 982 / 7577 | 1029 / 7949 |
| `/incidents` | admin | 27 / 27 | 10 / 11 | 1094 / 7725 | 1152 / 7948 |
| `/site-reports` | pm | 26 / 26 | 7 / 10 | 988 / 7482 | 988 / 7944 |
| `/stock/reorder` | admin | 31 / 31 | 8 / 11 | 998 / 7942 | 1051 / 7942 |
| `/equipment/assets/:assetId` | engineer | 28 / 28 | 8 / 8 | 776 / 7303 | 776 / 7934 |
| `/material-requests/:requestId/edit` | engineer | 34 / 34 | 10 / 10 | 740 / 7011 | 803 / 7933 |
| `/expenses/:claimId` | pm | 31 / 31 | 8 / 13 | 933 / 7394 | 1036 / 7931 |
| `/stock/new/receive` | admin | 32 / 32 | 9 / 12 | 980 / 7736 | 988 / 7929 |
| `/stock/new/return` | finance | 30 / 30 | 14 / 13 | 1062 / 7404 | 1178 / 7928 |
| `/stock/new/transfer` | finance | 30 / 30 | 9 / 13 | 1031 / 7477 | 1140 / 7927 |
| `/expenses/:claimId` | engineer | 32 / 32 | 8 / 8 | 739 / 7048 | 786 / 7919 |
| `/companies` | executive | 23 / 23 | 7 / 9 | 1312 / 7663 | 1404 / 7918 |
| `/stock/new/transfer` | admin | 32 / 32 | 13 / 13 | 844 / 7566 | 992 / 7911 |
| `/equipment/assets/:assetId` | admin | 34 / 34 | 8 / 15 | 1071 / 7911 | 1071 / 7911 |
| `/stock/new/return` | engineer | 30 / 30 | 8 / 16 | 759 / 7521 | 789 / 7905 |
| `/material-requests/settings` | executive | 25 / 25 | 8 / 9 | 1059 / 7316 | 1265 / 7901 |
| `/procurement/new` | executive | 28 / 28 | 9 / 11 | 772 / 6798 | 937 / 7898 |
| `/equipment/assets/:assetId` | pm | 31 / 31 | 7 / 14 | 1003 / 7898 | 1003 / 7898 |
| `/site-reports/:reportId` | pm | 36 / 36 | 11 / 10 | 801 / 7668 | 879 / 7892 |
| `/stock/new/return` | admin | 32 / 32 | 9 / 14 | 868 / 7564 | 902 / 7890 |
| `/stock/new/issue` | finance | 30 / 30 | 9 / 13 | 900 / 7299 | 967 / 7877 |
| `/material-requests/:requestId` | admin | 43 / 43 | 15 / 18 | 889 / 7205 | 999 / 7877 |
| `/finance/billing-plan` | executive | 26 / 26 | 9 / 9 | 1196 / 7463 | 1196 / 7874 |
| `/material-requests/:requestId` | engineer | 40 / 40 | 12 / 13 | 757 / 6936 | 817 / 7873 |
| `/procurement/new` | admin | 31 / 31 | 10 / 12 | 814 / 6809 | 981 / 7871 |
| `/meetings/new` | executive | 22 / 22 | 7 / 9 | 882 / 7276 | 1055 / 7869 |
| `/stock/new/receive` | finance | 31 / 31 | 10 / 12 | 996 / 7583 | 1061 / 7869 |
| `/finance/payables` | admin | 37 / 30 | 9 / 11 | 1464 / n/a | 1476 / 7865 |
| `/procurement/new` | finance | 30 / 30 | 11 / 13 | 763 / 6794 | 870 / 7858 |
| `/contacts` | finance | 26 / 26 | 9 / 13 | 852 / 7498 | 886 / 7858 |
| `/stock/new/return` | executive | 28 / 28 | 8 / 12 | 847 / 7281 | 932 / 7856 |
| `/material-requests/:requestId` | executive | 40 / 40 | 14 / 16 | 1018 / 7146 | 1108 / 7851 |
| `/stock/new/receive` | engineer | 30 / 30 | 8 / 16 | 810 / 7619 | 810 / 7850 |
| `/site-reports/:reportId` | executive | 39 / 39 | 13 / 12 | 922 / 7623 | 931 / 7843 |
| `/finance/billing-plan` | admin | 29 / 29 | 9 / 11 | 1097 / 7365 | 1097 / 7843 |
| `/stock/new/transfer` | executive | 28 / 28 | 9 / 14 | 979 / 7264 | 1076 / 7840 |
| `/projects/new` | admin | 28 / 28 | 8 / 11 | 1170 / 7316 | 1424 / 7837 |
| `/contacts` | pm | 23 / 23 | 9 / 10 | 819 / 7435 | 819 / 7834 |
| `/stock/new/transfer` | pm | 29 / 29 | 11 / 12 | 1087 / 7551 | 1119 / 7829 |
| `/meetings/new` | admin | 25 / 25 | 8 / 11 | 934 / 7332 | 1146 / 7816 |
| `/procurement/new` | pm | 28 / 28 | 8 / 11 | 787 / 6714 | 869 / 7815 |
| `/stock/documents` | engineer | 26 / 26 | 8 / 8 | 688 / 6932 | 688 / 7811 |
| `/stock/new/transfer` | engineer | 30 / 30 | 8 / 16 | 760 / 7536 | 779 / 7809 |
| `/material-requests/settings` | admin | 33 / 33 | 11 / 11 | 1044 / 7353 | 1139 / 7804 |
| `/incidents` | executive | 24 / 24 | 7 / 9 | 984 / 7566 | 1040 / 7802 |
| `/stock/new/issue` | executive | 28 / 28 | 9 / 14 | 845 / 7211 | 917 / 7799 |
| `/stock/new/receive` | executive | 29 / 29 | 8 / 10 | 987 / 7414 | 1035 / 7798 |
| `/expenses/:claimId` | finance | 34 / 34 | 11 / 15 | 880 / 7395 | 1016 / 7797 |
| `/stock` | finance | 30 / 29 | 8 / 11 | 1273 / n/a | 1349 / 7796 |
| `/stock` | pm | 28 / 27 | 9 / 14 | 1305 / n/a | 1305 / 7792 |
| `/finance/payables` | executive | 34 / 27 | 9 / 9 | 1452 / n/a | 1462 / 7786 |
| `/finance/payables` | finance | 36 / 29 | 8 / 11 | 1487 / n/a | 1500 / 7785 |
| `/material-requests/:requestId` | pm | 39 / 39 | 14 / 21 | 927 / 7154 | 1012 / 7784 |
| `/equipment/assets/:assetId` | executive | 29 / 29 | 9 / 9 | 965 / 7652 | 980 / 7780 |
| `/material-requests/:requestId/edit` | finance | 35 / 35 | 11 / 16 | 932 / 7240 | 1001 / 7759 |
| `/expenses/new` | admin | 30 / 30 | 12 / 11 | 948 / 7510 | 1054 / 7757 |
| `/companies` | finance | 25 / 25 | 8 / 13 | 911 / 7404 | 982 / 7755 |
| `/stock` | executive | 28 / 27 | 7 / 14 | 1179 / n/a | 1241 / 7755 |
| `/stock` | admin | 31 / 30 | 8 / 12 | 1149 / n/a | 1227 / 7745 |
| `/incoming-payments/:receiptId` | executive | 25 / 25 | 9 / 12 | 925 / 7473 | 1008 / 7743 |
| `/contacts/:contactId` | pm | 26 / 26 | 6 / 10 | 849 / 7480 | 906 / 7735 |
| `/stock/documents/:documentId` | admin | 31 / 31 | 11 / 11 | 915 / 7313 | 985 / 7733 |
| `/stock/reorder` | finance | 30 / 30 | 12 / 11 | 1074 / 7706 | 1128 / 7723 |
| `/contacts/:contactId` | executive | 27 / 27 | 9 / 10 | 888 / 7561 | 949 / 7723 |
| `/stock/documents/:documentId` | engineer | 29 / 29 | 8 / 13 | 719 / 7237 | 752 / 7717 |
| `/equipment` | admin | 32 / 32 | 9 / 11 | 964 / 7485 | 1072 / 7708 |
| `/expenses/:claimId` | executive | 32 / 32 | 9 / 13 | 965 / 7107 | 1047 / 7707 |
| `/incidents` | engineer | 24 / 24 | 8 / 11 | 737 / 7300 | 737 / 7707 |
| `/stock/documents` | finance | 28 / 28 | 9 / 11 | 963 / 7103 | 995 / 7706 |
| `/equipment` | engineer | 29 / 29 | 8 / 8 | 752 / 7047 | 773 / 7705 |
| `/material-requests/:requestId/edit` | admin | 36 / 36 | 11 / 16 | 931 / 7256 | 1061 / 7701 |
| `/material-requests/:requestId/edit` | executive | 33 / 33 | 11 / 16 | 904 / 7248 | 1012 / 7700 |
| `/expenses/new` | pm | 27 / 27 | 9 / 10 | 975 / 7302 | 1004 / 7698 |
| `/stock/reorder` | executive | 28 / 28 | 8 / 9 | 944 / 7473 | 948 / 7697 |
| `/incoming-payments/:receiptId` | pm | 24 / 24 | 7 / 12 | 844 / 7435 | 878 / 7697 |
| `/equipment/availability` | executive | 29 / 29 | 8 / 9 | 917 / 7344 | 986 / 7695 |
| `/equipment/availability` | admin | 32 / 32 | 11 / 11 | 962 / 7196 | 1097 / 7694 |
| `/stock/reorder` | pm | 27 / 27 | 9 / 10 | 1115 / 7466 | 1121 / 7693 |
| `/expenses/new` | executive | 27 / 27 | 11 / 9 | 963 / 7297 | 1053 / 7688 |
| `/incoming-payments/:receiptId` | finance | 27 / 27 | 9 / 14 | 796 / 7456 | 831 / 7687 |
| `/companies` | pm | 22 / 22 | 8 / 11 | 806 / 7191 | 806 / 7685 |
| `/meetings/new` | pm | 21 / 21 | 6 / 9 | 808 / 7071 | 907 / 7683 |
| `/stock/reorder` | engineer | 28 / 28 | 8 / 9 | 736 / 7487 | 736 / 7683 |
| `/expenses/:claimId` | admin | 35 / 35 | 8 / 15 | 859 / 7291 | 988 / 7676 |
| `/material-requests/new` | executive | 26 / 26 | 7 / 9 | 1041 / 7674 | 1195 / 7674 |
| `/contacts/:contactId` | admin | 30 / 30 | 10 / 11 | 875 / 7484 | 885 / 7670 |
| `/equipment` | executive | 29 / 29 | 8 / 10 | 898 / 7329 | 928 / 7664 |
| `/finance/payables` | pm | 20 / 20 | 6 / 9 | 756 / 7663 | 911 / 7663 |
| `/stock/documents/:documentId` | finance | 30 / 30 | 10 / 11 | 882 / 7203 | 1007 / 7662 |
| `/meetings/:meetingId` | pm | 25 / 25 | 7 / 14 | 1005 / 7324 | 1012 / 7660 |
| `/stock/documents/:documentId` | pm | 28 / 28 | 8 / 9 | 873 / 7202 | 901 / 7660 |
| `/equipment` | pm | 28 / 28 | 6 / 10 | 949 / 7250 | 983 / 7658 |
| `/stock/documents/:documentId` | executive | 28 / 28 | 8 / 9 | 857 / 7113 | 908 / 7658 |
| `/incoming-payments/:receiptId` | admin | 28 / 28 | 11 / 14 | 828 / 7464 | 945 / 7650 |
| `/contacts/:contactId` | finance | 29 / 29 | 8 / 14 | 808 / 7397 | 829 / 7646 |
| `/incidents` | pm | 23 / 23 | 8 / 11 | 839 / 7191 | 839 / 7644 |
| `/stock/usage-standards` | pm | 25 / 25 | 7 / 9 | 911 / 7481 | 963 / 7640 |
| `/equipment` | finance | 31 / 31 | 11 / 12 | 850 / 7331 | 958 / 7635 |
| `/imprest/:floatId` | finance | 33 / 33 | 16 / 19 | 1049 / 7486 | 1057 / 7632 |
| `/meetings/new` | engineer | 22 / 22 | 8 / 8 | 689 / 7157 | 728 / 7628 |
| `/incidents` | finance | 26 / 26 | 10 / 14 | 825 / 7255 | 896 / 7620 |
| `/timesheets` | executive | 23 / 23 | 8 / 7 | 990 / 7161 | 1119 / 7618 |
| `/meetings/new` | finance | 24 / 24 | 10 / 11 | 749 / 6876 | 811 / 7613 |
| `/expenses/new` | engineer | 28 / 28 | 8 / 13 | 818 / 7300 | 818 / 7609 |
| `/stock/documents` | pm | 25 / 25 | 7 / 10 | 911 / 7105 | 923 / 7603 |
| `/meetings/:meetingId` | engineer | 26 / 26 | 8 / 8 | 784 / 7028 | 784 / 7600 |
| `/meetings/:meetingId` | admin | 29 / 29 | 11 / 16 | 1016 / 7368 | 1038 / 7593 |
| `/expenses/new` | finance | 29 / 29 | 8 / 12 | 860 / 7167 | 896 / 7593 |
| `/procurement/:procurementId/purchase-orders/:orderId/print` | admin | 31 / 31 | 11 / 16 | 902 / 7239 | 941 / 7592 |
| `/stock/opening` | pm | 21 / 21 | 6 / 9 | 832 / 6470 | 938 / 7585 |
| `/stock/documents` | admin | 29 / 29 | 8 / 11 | 898 / 7057 | 941 / 7580 |
| `/timesheets` | admin | 26 / 26 | 10 / 12 | 947 / 7273 | 1081 / 7577 |
| `/equipment/assets` | pm | 23 / 23 | 9 / 12 | 904 / 7171 | 921 / 7571 |
| `/equipment-plans` | engineer | 23 / 23 | 8 / 8 | 813 / 6285 | 853 / 7569 |
| `/timesheets` | pm | 26 / 26 | 6 / 10 | 810 / 7224 | 845 / 7569 |
| `/views/:viewId/edit` | executive | 22 / 22 | 9 / 10 | n/a / n/a | 835 / 7560 |
| `/administration/all-settings` | admin | 29 / 29 | 11 / 11 | 861 / 6685 | 1042 / 7558 |
| `/stock/opening` | engineer | 22 / 22 | 8 / 8 | 715 / 6457 | 739 / 7557 |
| `/material-requests/:requestId/edit` | pm | 33 / 33 | 12 / 14 | 1016 / 7158 | 1101 / 7555 |
| `/equipment/availability` | finance | 31 / 31 | 11 / 11 | 1004 / 7170 | 1064 / 7555 |
| `/procurement/:procurementId/purchase-orders/:orderId/print` | pm | 27 / 27 | 11 / 14 | 1089 / 7188 | 1229 / 7554 |
| `/views/new` | admin | 24 / 24 | 8 / 11 | 743 / 6691 | 941 / 7551 |
| `/views/new` | finance | 23 / 23 | 10 / 11 | 849 / 6724 | 1012 / 7549 |
| `/stock/usage-standards` | finance | 28 / 28 | 9 / 11 | 936 / 7257 | 1003 / 7548 |
| `/equipment/availability` | pm | 28 / 28 | 6 / 9 | 996 / 7167 | 1048 / 7534 |
| `/equipment/assets` | admin | 27 / 27 | 9 / 11 | 916 / 7381 | 1003 / 7534 |
| `/stock/at-risk` | pm | 23 / 23 | 6 / 12 | 904 / 7048 | 913 / 7533 |
| `/finance/payables` | engineer | 21 / 21 | 8 / 8 | 544 / 7532 | 600 / 7532 |
| `/stock/at-risk` | engineer | 24 / 24 | 8 / 11 | 762 / 7069 | 762 / 7530 |
| `/finance/statements` | finance | 27 / 27 | 11 / 12 | 948 / 7133 | 1015 / 7528 |
| `/stock/opening` | finance | 23 / 23 | 7 / 11 | 867 / 6505 | 1013 / 7519 |
| `/stock/documents` | executive | 26 / 26 | 7 / 10 | 853 / 7054 | 862 / 7515 |
| `/stock/opening` | admin | 24 / 24 | 8 / 11 | 798 / 6533 | 1035 / 7512 |
| `/stock/usage-standards` | admin | 29 / 29 | 9 / 11 | 931 / 7237 | 1016 / 7509 |
| `/stock/usage-standards` | engineer | 26 / 26 | 8 / 10 | 804 / 7269 | 804 / 7508 |
| `/views/new` | executive | 21 / 21 | 7 / 9 | 951 / 6655 | 1114 / 7506 |
| `/equipment/assets` | executive | 23 / 23 | 9 / 9 | 894 / 7079 | 899 / 7505 |
| `/finance/reports` | pm | 20 / 20 | 6 / 9 | 766 / 7503 | 955 / 7503 |
| `/stock/transfers/new` | engineer | 27 / 27 | 8 / 8 | n/a / n/a | 726 / 7502 |
| `/procurement/:procurementId/purchase-orders/:orderId/print` | finance | 30 / 30 | 11 / 16 | 925 / 7114 | 957 / 7502 |
| `/equipment/assets` | finance | 25 / 25 | 8 / 13 | 869 / 7038 | 983 / 7502 |
| `/administration/all-settings` | executive | 26 / 26 | 8 / 9 | 737 / 6891 | 910 / 7501 |
| `/stock/at-risk` | finance | 25 / 25 | 8 / 12 | 872 / 7046 | 906 / 7494 |
| `/views/new` | pm | 20 / 20 | 6 / 9 | 831 / 6699 | 952 / 7490 |
| `/views/:viewId/edit` | pm | 21 / 21 | 9 / 10 | n/a / n/a | 928 / 7486 |
| `/procurement/:procurementId/purchase-orders/:orderId/print` | executive | 28 / 28 | 8 / 14 | 874 / 7094 | 902 / 7484 |
| `/stock/usage-standards` | executive | 26 / 26 | 8 / 9 | 1051 / 7129 | 1181 / 7484 |
| `/views/:viewId` | admin | 26 / 26 | 9 / 12 | 908 / 7356 | 1011 / 7481 |
| `/stock/work-order-transfer` | engineer | 26 / 26 | 8 / 8 | 798 / 6704 | 815 / 7480 |
| `/equipment/assets` | engineer | 23 / 23 | 8 / 10 | 759 / 7033 | 759 / 7478 |
| `/views/:viewId/edit` | finance | 24 / 24 | 11 / 12 | n/a / n/a | 803 / 7477 |
| `/stock/at-risk` | admin | 26 / 26 | 11 / 13 | 816 / 6969 | 856 / 7471 |
| `/finance/statements` | executive | 25 / 25 | 8 / 10 | 869 / 6957 | 884 / 7470 |
| `/my-tasks` | admin | 25 / 25 | 9 / 11 | 900 / 6869 | 1117 / 7469 |
| `/stock/transfers/new` | admin | 30 / 30 | 10 / 15 | n/a / n/a | 837 / 7468 |
| `/stock/transfers/new` | pm | 26 / 26 | 8 / 15 | n/a / n/a | 872 / 7465 |
| `/stock/opening` | executive | 21 / 21 | 7 / 9 | 777 / 6429 | 846 / 7458 |
| `/stock/transfers/new` | executive | 27 / 27 | 8 / 14 | n/a / n/a | 898 / 7456 |
| `/my-tasks` | executive | 22 / 22 | 7 / 9 | 903 / 6986 | 997 / 7455 |
| `/views/new` | engineer | 21 / 21 | 8 / 8 | 699 / 6497 | 699 / 7455 |
| `/stock/at-risk` | executive | 23 / 23 | 7 / 10 | 885 / 6806 | 934 / 7454 |
| `/finance/statements` | pm | 20 / 20 | 7 / 9 | 696 / 7454 | 890 / 7454 |
| `/stock/transfers/new` | finance | 29 / 29 | 8 / 17 | n/a / n/a | 880 / 7445 |
| `/quantity-changes` | admin | 28 / 28 | 10 / 11 | 1069 / 6978 | 1191 / 7445 |
| `/finance/statements` | admin | 28 / 28 | 11 / 13 | 765 / 7059 | 799 / 7445 |
| `/material-requests/new` | pm | 26 / 26 | 9 / 9 | 842 / 7287 | 874 / 7443 |
| `/views/:viewId/edit` | engineer | 22 / 22 | 8 / 8 | n/a / n/a | 739 / 7439 |
| `/views/:viewId/edit` | admin | 26 / 26 | 9 / 12 | 774 / 6899 | 883 / 7434 |
| `/views/:viewId` | pm | 22 / 22 | 8 / 10 | 839 / 7223 | 839 / 7433 |
| `/stock/work-order-transfer` | executive | 26 / 26 | 8 / 14 | 946 / 6965 | 1017 / 7433 |
| `/equipment/availability` | engineer | 28 / 28 | 8 / 11 | 787 / 7090 | 801 / 7428 |
| `/incidents/:incidentId` | executive | 25 / 25 | 9 / 13 | 1004 / 6946 | 1072 / 7427 |
| `/my-tasks` | engineer | 23 / 23 | 8 / 9 | 720 / 6803 | 743 / 7424 |
| `/meetings` | engineer | 24 / 24 | 8 / 8 | 741 / 6784 | 741 / 7422 |
| `/material-requests/new` | admin | 29 / 29 | 10 / 11 | 940 / 7315 | 1070 / 7419 |
| `/my-tasks` | finance | 24 / 24 | 8 / 12 | 852 / 6764 | 938 / 7415 |
| `/finance/reports` | engineer | 21 / 21 | 8 / 8 | 479 / 7414 | 560 / 7414 |
| `/projects/new` | pm | 25 / 25 | 7 / 9 | 743 / 6802 | 812 / 7414 |
| `/equipment/people/:personId` | pm | 25 / 25 | 6 / 11 | 712 / 7009 | 716 / 7409 |
| `/projects/new` | executive | 25 / 25 | 7 / 9 | 748 / 6985 | 903 / 7408 |
| `/master-data/account` | finance | 28 / 28 | 12 / 11 | 951 / 7127 | 1084 / 7408 |
| `/master-data/warehouse` | executive | 26 / 26 | 7 / 9 | 903 / 6877 | 907 / 7407 |
| `/views/:viewId` | executive | 23 / 23 | 8 / 10 | 886 / 7142 | 912 / 7407 |
| `/my-tasks` | pm | 22 / 22 | 9 / 10 | 733 / 6757 | 755 / 7403 |
| `/stock/work-order-transfer` | finance | 28 / 28 | 11 / 16 | 906 / 6944 | 918 / 7403 |
| `/incidents/closing-time` | admin | 27 / 27 | 11 / 13 | 993 / 7157 | 1091 / 7400 |
| `/timesheets/review` | admin | 26 / 26 | 9 / 11 | 923 / 7042 | 1046 / 7397 |
| `/imprest/:floatId` | admin | 34 / 34 | 10 / 19 | 877 / 7304 | 886 / 7397 |
| `/material-requests` | admin | 24 / 24 | 8 / 11 | 851 / 6598 | 992 / 7396 |
| `/stock/work-order-transfer` | admin | 29 / 29 | 8 / 16 | 882 / 6898 | 912 / 7395 |
| `/finance/statements` | engineer | 21 / 21 | 9 / 8 | 504 / 7389 | 561 / 7389 |
| `/stock/work-order-transfer` | pm | 25 / 25 | 7 / 14 | 891 / 6851 | 924 / 7388 |
| `/views/:viewId` | engineer | 23 / 23 | 8 / 9 | 703 / 7060 | 703 / 7388 |
| `/master-data/product` | finance | 28 / 28 | 12 / 11 | 970 / 7008 | 1079 / 7386 |
| `/equipment/people/:personId` | finance | 28 / 28 | 10 / 13 | 923 / 7108 | 966 / 7380 |
| `/meetings` | executive | 24 / 24 | 7 / 9 | 909 / 6872 | 995 / 7379 |
| `/views/:viewId` | finance | 25 / 25 | 9 / 12 | 878 / 7240 | 972 / 7378 |
| `/meetings` | admin | 27 / 27 | 10 / 14 | 969 / 6950 | 1045 / 7374 |
| `/master-data/warehouse` | admin | 29 / 29 | 8 / 11 | 828 / 6896 | 908 / 7372 |
| `/equipment/people/:personId` | executive | 26 / 26 | 9 / 11 | 814 / 7020 | 892 / 7370 |
| `/expenses` | admin | 30 / 30 | 10 / 16 | 983 / 6966 | 1044 / 7370 |
| `/master-data/account` | admin | 29 / 29 | 8 / 11 | 856 / 6909 | 937 / 7370 |
| `/material-requests/settings` | engineer | 25 / 25 | 8 / 11 | 729 / 6626 | 747 / 7370 |
| `/stock/transfers` | finance | 26 / 26 | 11 / 14 | 790 / 6404 | 941 / 7369 |
| `/work-orders/:id/material-completion` | executive | 25 / 25 | 7 / 13 | 854 / 6905 | 1002 / 7365 |
| `/material-requests/:requestId/delivery-note` | engineer | 34 / 34 | 11 / 11 | 728 / 6583 | 762 / 7364 |
| `/material-requests/new` | finance | 28 / 28 | 8 / 11 | 817 / 7061 | 872 / 7364 |
| `/master-data/warehouse` | pm | 25 / 25 | 8 / 9 | 879 / 6868 | 942 / 7363 |
| `/material-requests/:requestId/delivery-note` | admin | 37 / 37 | 14 / 22 | 893 / 6914 | 938 / 7359 |
| `/material-requests` | executive | 21 / 21 | 7 / 9 | 1009 / 6613 | 1150 / 7357 |
| `/master-data/warehouse` | finance | 28 / 28 | 8 / 11 | 916 / 7027 | 1021 / 7353 |
| `/incidents/:incidentId` | pm | 24 / 24 | 7 / 9 | 881 / 6836 | 995 / 7351 |
| `/master-data/product` | executive | 26 / 26 | 7 / 9 | 837 / 6851 | 859 / 7349 |
| `/purchase-types/settings` | admin | 27 / 27 | 9 / 12 | 797 / 6519 | 957 / 7349 |
| `/equipment/people/:personId` | admin | 29 / 29 | 11 / 13 | 880 / 7186 | 891 / 7349 |
| `/incidents/:incidentId` | finance | 27 / 27 | 11 / 15 | 731 / 6903 | 801 / 7347 |
| `/administration/clearance/:personId` | finance | 28 / 28 | 8 / 14 | 846 / 7144 | 900 / 7347 |
| `/stock/transfers` | executive | 24 / 24 | 8 / 11 | 802 / 6375 | 893 / 7346 |
| `/subcontract-certificates` | finance | 27 / 27 | 10 / 11 | 881 / 6884 | 917 / 7346 |
| `/incidents/:incidentId` | admin | 28 / 28 | 9 / 15 | 842 / 6903 | 882 / 7344 |
| `/administration/clearance/:personId` | executive | 26 / 26 | 9 / 12 | 837 / 6910 | 899 / 7340 |
| `/material-requests/new` | engineer | 27 / 27 | 8 / 9 | 762 / 7188 | 762 / 7340 |
| `/equipment-plans` | admin | 26 / 26 | 9 / 12 | 845 / 6408 | 1017 / 7338 |
| `/expenses` | executive | 27 / 27 | 11 / 14 | 1048 / 6924 | 1135 / 7338 |
| `/material-requests/:requestId/delivery-note` | pm | 33 / 33 | 11 / 20 | 847 / 6844 | 880 / 7336 |
| `/quantity-changes` | engineer | 23 / 23 | 8 / 10 | 737 / 6791 | 744 / 7335 |
| `/journals` | finance | 25 / 25 | 8 / 11 | 854 / 7245 | 918 / 7332 |
| `/master-data/product` | engineer | 26 / 26 | 8 / 8 | 694 / 6749 | 694 / 7329 |
| `/stock/transfers` | engineer | 24 / 24 | 8 / 8 | 701 / 6331 | 727 / 7328 |
| `/quantity-changes` | finance | 25 / 25 | 11 / 13 | 786 / 6822 | 833 / 7326 |
| `/material-requests` | engineer | 21 / 21 | 8 / 7 | 673 / 6646 | 673 / 7326 |
| `/incidents/closing-time` | executive | 24 / 24 | 7 / 9 | 905 / 7164 | 966 / 7325 |
| `/finance/billing-board` | executive | 27 / 27 | 9 / 13 | 898 / 6856 | 1116 / 7324 |
| `/meetings` | finance | 26 / 26 | 10 / 14 | 761 / 6713 | 767 / 7323 |
| `/stock/transfers` | admin | 27 / 27 | 11 / 13 | 885 / 6404 | 1080 / 7321 |
| `/work-orders/:id/material-completion` | pm | 24 / 24 | 9 / 13 | 877 / 6848 | 956 / 7320 |
| `/master-data/account` | executive | 26 / 26 | 8 / 9 | 920 / 6761 | 1008 / 7320 |
| `/stock/transfers` | pm | 23 / 23 | 7 / 12 | 772 / 6338 | 852 / 7316 |
| `/journals` | admin | 26 / 26 | 9 / 11 | 948 / 7234 | 1074 / 7315 |
| `/meetings` | pm | 23 / 23 | 7 / 12 | 811 / 6805 | 811 / 7314 |
| `/master-data/warehouse` | engineer | 26 / 26 | 8 / 8 | 730 / 6657 | 730 / 7314 |
| `/safety` | engineer | 24 / 24 | 8 / 8 | 1110 / 6775 | 1110 / 7312 |
| `/settings/profile` | admin | 25 / 25 | 8 / 11 | 858 / 6481 | 958 / 7311 |
| `/quantity-changes` | executive | 23 / 23 | 7 / 11 | 944 / 6666 | 990 / 7311 |
| `/subcontract-certificates` | pm | 24 / 24 | 8 / 13 | 838 / 6610 | 914 / 7309 |
| `/subcontract-certificates` | executive | 25 / 25 | 7 / 11 | 800 / 6624 | 897 / 7306 |
| `/master-data/product` | admin | 29 / 29 | 8 / 12 | 945 / 6791 | 1035 / 7306 |
| `/master-data/product` | pm | 25 / 25 | 9 / 9 | 898 / 6821 | 960 / 7305 |
| `/settings/profile` | finance | 24 / 24 | 8 / 11 | 782 / 6623 | 1002 / 7304 |
| `/material-requests/settings` | pm | 24 / 24 | 6 / 9 | 868 / 6806 | 883 / 7301 |
| `/material-requests/:requestId/delivery-note` | finance | 36 / 36 | 12 / 22 | 829 / 6809 | 866 / 7300 |
| `/journals` | executive | 23 / 23 | 7 / 9 | 877 / 6853 | 991 / 7300 |
| `/incidents/:incidentId` | engineer | 25 / 25 | 8 / 12 | 693 / 6769 | 693 / 7298 |
| `/purchase-types/settings` | executive | 24 / 24 | 7 / 12 | 735 / 6314 | 797 / 7297 |
| `/work-orders/:id/material-completion` | engineer | 25 / 25 | 8 / 8 | 685 / 6546 | 685 / 7291 |
| `/material-requests/:requestId/delivery-note` | executive | 34 / 34 | 14 / 20 | 860 / 6820 | 950 / 7291 |
| `/imprest/:floatId` | executive | 31 / 31 | 11 / 17 | 1053 / 7171 | 1053 / 7288 |
| `/administration/clearance/:personId` | admin | 29 / 29 | 9 / 14 | 784 / 6975 | 860 / 7286 |
| `/work-orders/:id/material-completion` | finance | 27 / 27 | 8 / 15 | 718 / 6898 | 793 / 7286 |
| `/work-orders/:id/material-completion` | admin | 28 / 28 | 12 / 15 | 896 / 6964 | 1062 / 7284 |
| `/finance/billing-board` | finance | 29 / 29 | 10 / 16 | 947 / 6914 | 1137 / 7283 |
| `/finance/billing-board` | pm | 20 / 20 | 6 / 9 | 799 / 7282 | 944 / 7282 |
| `/quantity-changes` | pm | 22 / 22 | 7 / 11 | 832 / 6626 | 832 / 7278 |
| `/subcontract-certificates` | admin | 28 / 28 | 8 / 15 | 761 / 6685 | 785 / 7278 |
| `/administration/clearance/:personId` | pm | 25 / 25 | 6 / 12 | 685 / 6837 | 691 / 7276 |
| `/subcontract-certificates` | engineer | 25 / 25 | 8 / 8 | 784 / 6457 | 784 / 7275 |
| `/settings/profile` | executive | 22 / 22 | 8 / 9 | 799 / 6448 | 923 / 7271 |
| `/settings/profile` | pm | 21 / 21 | 6 / 9 | 794 / 6731 | 947 / 7271 |
| `/expenses` | pm | 26 / 26 | 7 / 14 | 815 / 6869 | 829 / 7271 |
| `/finance/billing-board` | admin | 30 / 30 | 9 / 16 | 794 / 6842 | 959 / 7269 |
| `/expenses` | engineer | 27 / 27 | 8 / 14 | 738 / 6781 | 738 / 7266 |
| `/equipment/expiring` | pm | 21 / 21 | 7 / 10 | 791 / 6712 | 879 / 7265 |
| `/equipment-plans` | finance | 25 / 25 | 10 / 13 | 706 / 6288 | 815 / 7263 |
| `/equipment-plans` | executive | 23 / 23 | 7 / 11 | 826 / 6288 | 855 / 7259 |
| `/equipment-plans/settings` | admin | 26 / 26 | 8 / 12 | 799 / 6361 | 1049 / 7255 |
| `/journals` | pm | 20 / 20 | 6 / 9 | 701 / 7251 | 839 / 7251 |
| `/equipment/expiring` | finance | 24 / 24 | 10 / 12 | 813 / 6780 | 860 / 7249 |
| `/equipment-plans` | pm | 22 / 22 | 7 / 11 | 759 / 6277 | 802 / 7248 |
| `/safety` | admin | 27 / 27 | 8 / 14 | 1402 / 7152 | 1402 / 7248 |
| `/material-requests/settings` | finance | 27 / 27 | 8 / 13 | 776 / 6677 | 927 / 7248 |
| `/integrations` | finance | 24 / 24 | 9 / 11 | 896 / 6736 | 1010 / 7243 |
| `/integrations` | executive | 22 / 22 | 9 / 10 | 918 / 6564 | 1075 / 7236 |
| `/equipment/expiring` | executive | 22 / 22 | 8 / 10 | 820 / 6644 | 926 / 7235 |
| `/expenses` | finance | 29 / 29 | 8 / 16 | 835 / 6836 | 906 / 7234 |
| `/imprest/:floatId` | pm | 30 / 30 | 10 / 17 | 965 / 7119 | 965 / 7233 |
| `/equipment/expiring` | admin | 25 / 25 | 8 / 12 | 839 / 6730 | 974 / 7229 |
| `/site-reports/crews` | admin | 26 / 26 | 10 / 11 | 851 / 6982 | 940 / 7228 |
| `/leave` | finance | 23 / 23 | 8 / 11 | 743 / 6520 | 846 / 7221 |
| `/incidents/closing-time` | engineer | 24 / 24 | 8 / 10 | 726 / 6943 | 726 / 7213 |
| `/finance/billing-board` | engineer | 21 / 21 | 8 / 8 | 473 / 7212 | 544 / 7212 |
| `/equipment/expiring` | engineer | 22 / 22 | 8 / 8 | 670 / 6612 | 670 / 7211 |
| `/equipment-plans/settings` | executive | 23 / 23 | 7 / 11 | 754 / 6238 | 860 / 7211 |
| `/material-requests` | finance | 23 / 23 | 11 / 11 | 759 / 6412 | 807 / 7207 |
| `/site-reports/crews` | pm | 22 / 22 | 8 / 11 | 847 / 6669 | 929 / 7201 |
| `/settings/profile` | engineer | 22 / 22 | 8 / 9 | 634 / 6405 | 671 / 7201 |
| `/journals` | engineer | 21 / 21 | 8 / 8 | 540 / 7190 | 636 / 7190 |
| `/finance/opening-balances` | executive | 23 / 23 | 9 / 10 | 826 / 6330 | 944 / 7190 |
| `/views` | executive | 21 / 21 | 7 / 9 | 807 / 6382 | 1001 / 7188 |
| `/finance/opening-balances` | pm | 20 / 20 | 9 / 9 | 735 / 7187 | 888 / 7187 |
| `/site-reports/crews` | executive | 23 / 23 | 7 / 10 | 913 / 6778 | 1043 / 7186 |
| `/equipment-plans/settings` | pm | 22 / 22 | 6 / 11 | 759 / 6238 | 804 / 7186 |
| `/purchase-types/settings` | engineer | 24 / 24 | 8 / 11 | 726 / 6214 | 753 / 7185 |
| `/incidents/closing-time` | pm | 23 / 23 | 9 / 10 | 768 / 6985 | 768 / 7183 |
| `/equipment-plans/settings` | engineer | 23 / 23 | 8 / 10 | 686 / 6331 | 705 / 7180 |
| `/finance/opening-balances` | finance | 25 / 25 | 11 / 11 | 801 / 6769 | 910 / 7179 |
| `/leave` | pm | 20 / 20 | 8 / 9 | 803 / 6477 | 825 / 7174 |
| `/leave` | admin | 24 / 24 | 9 / 11 | 806 / 6481 | 949 / 7174 |
| `/purchase-types/settings` | finance | 26 / 26 | 8 / 14 | 643 / 6208 | 716 / 7173 |
| `/views` | pm | 20 / 20 | 6 / 9 | 874 / 6417 | 970 / 7172 |
| `/views` | finance | 23 / 23 | 10 / 11 | 795 / 6372 | 935 / 7171 |
| `/finance/opening-balances` | admin | 26 / 26 | 10 / 12 | 784 / 6629 | 841 / 7171 |
| `/purchase-types/settings` | pm | 23 / 23 | 9 / 12 | 763 / 6175 | 789 / 7170 |
| `/integrations` | pm | 21 / 21 | 6 / 9 | 811 / 6529 | 904 / 7170 |
| `/imprest` | pm | 23 / 23 | 7 / 11 | 832 / 6662 | 871 / 7169 |
| `/leave` | executive | 21 / 21 | 8 / 9 | 823 / 6483 | 927 / 7168 |
| `/site-reports/crews` | engineer | 23 / 23 | 8 / 10 | 742 / 6823 | 742 / 7167 |
| `/imprest` | admin | 27 / 27 | 9 / 13 | 910 / 6773 | 1007 / 7166 |
| `/safety` | executive | 24 / 24 | 7 / 9 | 1485 / 7029 | 1485 / 7161 |
| `/leave` | engineer | 21 / 21 | 8 / 8 | 687 / 6507 | 687 / 7160 |
| `/finance/billing-plan` | pm | 20 / 20 | 7 / 9 | 792 / 7158 | 962 / 7158 |
| `/imprest` | executive | 24 / 24 | 7 / 11 | 833 / 6693 | 878 / 7157 |
| `/imprest` | finance | 26 / 26 | 11 / 13 | 817 / 6694 | 853 / 7156 |
| `/imprest` | engineer | 23 / 23 | 8 / 8 | 718 / 6512 | 718 / 7152 |
| `/equipment-plans/settings` | finance | 25 / 25 | 8 / 13 | 711 / 6203 | 776 / 7151 |
| `/safety` | finance | 26 / 26 | 8 / 14 | 1226 / 7082 | 1226 / 7146 |
| `/views` | admin | 24 / 24 | 8 / 11 | 800 / 6383 | 977 / 7143 |
| `/safety` | pm | 23 / 23 | 7 / 10 | 1231 / 7040 | 1231 / 7142 |
| `/integrations` | admin | 25 / 25 | 9 / 12 | 817 / 6555 | 920 / 7139 |
| `/incidents/closing-time` | finance | 26 / 26 | 8 / 12 | 827 / 6986 | 842 / 7137 |
| `/finance/work-in-hand` | engineer | 21 / 21 | 8 / 8 | 557 / 7097 | 632 / 7097 |
| `/views` | engineer | 21 / 21 | 8 / 8 | 650 / 6444 | 650 / 7096 |
| `/integrations` | engineer | 22 / 22 | 8 / 9 | 663 / 6312 | 663 / 7085 |
| `/finance/opening-balances` | engineer | 21 / 21 | 9 / 8 | 500 / 7068 | 546 / 7068 |
| `/finance/billing-plan` | engineer | 21 / 21 | 8 / 8 | 525 / 7059 | 581 / 7059 |
| `/projects/:projectId/tasks` | admin | 45 / 6 | 11 / 3 | 2598 / 15970 | 3628 / 6162 |
| `/administration/features` | executive | 22 / 3 | 8 / 2 | 979 / n/a | 1150 / 5458 |
| `/administration/accounting` | executive | 47 / 3 | 22 / 2 | n/a / n/a | 1612 / 5385 |
| `/procurement/:procurementId/quotes` | executive | 40 / 3 | 10 / 2 | 1119 / n/a | 1219 / 5375 |
| `/administration/clearance` | admin | 32 / 3 | 10 / 2 | 1503 / n/a | 1720 / 5320 |
| `/administration/people` | engineer | 25 / 4 | 8 / 2 | 941 / n/a | 941 / 5311 |
| `/administration/people` | executive | 28 / 3 | 8 / 2 | 1991 / n/a | 2123 / 5281 |
| `/projects/:projectId/orders` | finance | 48 / 3 | 15 / 2 | 1109 / 10255 | 1649 / 5271 |
| `/administration/scheduled-reports` | admin | 26 / 3 | 8 / 2 | 934 / n/a | 1153 / 5271 |
| `/projects/work-in-hand` | admin | 30 / 3 | 11 / 2 | 1216 / 10023 | 1976 / 5269 |
| `/administration/clearance` | executive | 29 / 3 | 7 / 2 | 1299 / n/a | 1299 / 5268 |
| `/projects/:projectId/procurement` | executive | 28 / 3 | 12 / 2 | 1350 / 10074 | 1388 / 5263 |
| `/administration/document-categories` | admin | 27 / 3 | 8 / 2 | 1025 / n/a | 1464 / 5261 |
| `/administration/people` | admin | 33 / 3 | 13 / 2 | 2305 / n/a | 2395 / 5256 |
| `/administration/terminology` | executive | 22 / 3 | 7 / 2 | 1213 / n/a | 1457 / 5237 |
| `/administration/document-types` | executive | 24 / 3 | 7 / 2 | 1111 / n/a | 1155 / 5236 |
| `/administration/people` | pm | 27 / 3 | 7 / 2 | 2440 / n/a | 2524 / 5236 |
| `/projects/:projectId/budget` | executive | 30 / 3 | 9 / 2 | 1132 / 9462 | 1171 / 5226 |
| `/projects/:projectId/contract` | executive | 80 / 3 | 37 / 2 | 2219 / n/a | 2402 / 5222 |
| `/projects/:projectId/documents` | executive | 28 / 3 | 9 / 2 | 1281 / 10560 | 1288 / 5208 |
| `/administration/terminology` | admin | 25 / 3 | 8 / 2 | 1240 / n/a | 1364 / 5202 |
| `/administration/plan` | admin | 26 / 3 | 8 / 2 | 1125 / n/a | 1201 / 5199 |
| `/administration/integrations` | executive | 36 / 3 | 12 / 2 | 1205 / n/a | 2018 / 5198 |
| `/administration/modules` | admin | 31 / 3 | 8 / 2 | 1290 / n/a | 1365 / 5198 |
| `/administration/document-types` | finance | 26 / 3 | 8 / 2 | 1205 / n/a | 1369 / 5194 |
| `/administration/exchange-rates` | finance | 27 / 3 | 8 / 2 | 918 / n/a | 1061 / 5192 |
| `/procurement/:procurementId/files` | admin | 48 / 3 | 11 / 2 | 1341 / n/a | 1343 / 5187 |
| `/administration/accounting` | admin | 50 / 3 | 23 / 2 | n/a / n/a | 1495 / 5184 |
| `/administration/document-types` | engineer | 24 / 4 | 8 / 2 | 875 / n/a | 875 / 5182 |
| `/procurement/:procurementId/details` | pm | 40 / 3 | 16 / 2 | 1140 / n/a | 1357 / 5175 |
| `/administration/modules` | executive | 28 / 3 | 8 / 2 | 1216 / n/a | 1233 / 5173 |
| `/administration/features` | admin | 25 / 3 | 8 / 2 | 1088 / n/a | 1295 / 5164 |
| `/projects/:projectId/orders` | admin | 49 / 3 | 16 / 2 | 1346 / 10022 | 1744 / 5161 |
| `/projects/:projectId/tasks` | executive | 42 / 3 | 9 / 2 | 2784 / n/a | 3609 / 5159 |
| `/projects/:projectId/procurement` | finance | 30 / 3 | 8 / 2 | 1277 / n/a | 1281 / 5154 |
| `/procurement/:procurementId/items` | executive | 44 / 3 | 12 / 2 | 1072 / n/a | 1176 / 5153 |
| `/administration/projects` | executive | 37 / 3 | 12 / 2 | 1227 / n/a | 1280 / 5149 |
| `/projects/:projectId/budget` | admin | 34 / 3 | 13 / 2 | 1390 / 10203 | 1584 / 5149 |
| `/administration/integrations` | admin | 44 / 3 | 14 / 2 | 1440 / n/a | 2340 / 5144 |
| `/projects/:projectId/overview` | admin | 40 / 3 | 11 / 2 | 1480 / n/a | 1638 / 5138 |
| `/projects/:projectId/documents` | admin | 31 / 3 | 11 / 2 | 1201 / n/a | 1208 / 5137 |
| `/administration/exchange-rates` | admin | 28 / 3 | 10 / 2 | 939 / n/a | 1110 / 5125 |
| `/administration/people` | finance | 30 / 3 | 9 / 2 | 1972 / n/a | 1972 / 5122 |
| `/administration/usage` | executive | 22 / 3 | 8 / 2 | 921 / n/a | 1203 / 5117 |
| `/work-orders/:id` | finance | 43 / 3 | 11 / 2 | 1315 / n/a | 1502 / 5117 |
| `/administration/credits` | executive | 23 / 3 | 7 / 2 | 989 / n/a | 1125 / 5112 |
| `/projects/:projectId/overview (seed demo project)` | executive | 41 / 3 | 13 / 2 | 1420 / n/a | 1481 / 5106 |
| `/administration/cost-attribution` | finance | 27 / 3 | 11 / 2 | 1302 / n/a | 1477 / 5104 |
| `/projects/:projectId/tasks` | finance | 45 / 3 | 11 / 2 | 2408 / n/a | 3113 / 5104 |
| `/administration/users` | executive | 34 / 3 | 7 / 2 | 1283 / n/a | 1365 / 5103 |
| `/procurement/:procurementId` | executive | 47 / 3 | 16 / 2 | 1135 / n/a | 1289 / 5103 |
| `/administration/credits` | admin | 26 / 3 | 9 / 2 | 954 / n/a | 1084 / 5102 |
| `/procurement/:procurementId/details` | admin | 44 / 3 | 13 / 2 | 1170 / n/a | 1295 / 5098 |
| `/projects/:projectId/budget` | finance | 33 / 3 | 11 / 2 | 1350 / n/a | 1357 / 5093 |
| `/administration/plan` | executive | 23 / 3 | 9 / 2 | 1049 / n/a | 1135 / 5090 |
| `/projects/:projectId/contract` | engineer | 28 / 4 | 10 / 2 | 1066 / n/a | 1066 / 5086 |
| `/administration/usage` | admin | 25 / 3 | 9 / 2 | 972 / n/a | 1162 / 5085 |
| `/projects/work-in-hand` | engineer | 14 / 4 | 10 / 2 | 747 / n/a | 773 / 5080 |
| `/projects/:projectId/budget` | pm | 29 / 3 | 6 / 2 | 1173 / n/a | 1253 / 5075 |
| `/projects/:projectId/materials` | pm | 32 / 3 | 7 / 2 | 1230 / n/a | 1230 / 5074 |
| `/procurement/:procurementId/quotes` | admin | 44 / 3 | 13 / 2 | 1189 / n/a | 1283 / 5068 |
| `/administration/document-types` | admin | 27 / 3 | 8 / 2 | 1138 / n/a | 1286 / 5063 |
| `/projects/:projectId/overview (seed demo project)` | finance | 42 / 3 | 11 / 2 | 1459 / n/a | 1522 / 5058 |
| `/projects/:projectId/contract` | pm | 31 / 3 | 9 / 2 | 1314 / n/a | 1314 / 5046 |
| `/projects/:projectId/orders` | executive | 46 / 3 | 15 / 2 | 1056 / n/a | 1449 / 5043 |
| `/procurement/:procurementId/items` | pm | 44 / 3 | 11 / 2 | 1157 / n/a | 1271 / 5041 |
| `/administration/exchange-rates` | executive | 22 / 3 | 8 / 2 | 925 / n/a | 1189 / 5040 |
| `/projects/:projectId/materials` | executive | 30 / 3 | 9 / 2 | 1580 / n/a | 1580 / 5039 |
| `/projects/:projectId/overview (seed demo project)` | admin | 44 / 3 | 11 / 2 | 1342 / n/a | 1395 / 5039 |
| `/procurement/:procurementId/items` | finance | 47 / 3 | 11 / 2 | 1095 / n/a | 1217 / 5037 |
| `/projects/:projectId/materials` | admin | 33 / 3 | 11 / 2 | 1240 / n/a | 1240 / 5034 |
| `/procurement/:procurementId/items` | admin | 48 / 3 | 12 / 2 | 976 / n/a | 1078 / 5031 |
| `/work-orders/:id` | admin | 44 / 3 | 13 / 2 | 1153 / n/a | 1164 / 5031 |
| `/procurement/:procurementId/items` | engineer | 30 / 4 | 8 / 2 | n/a / n/a | 813 / 5030 |
| `/projects/:projectId/documents` | pm | 29 / 3 | 10 / 2 | 1195 / n/a | 1205 / 5017 |
| `/procurement/:procurementId/files` | executive | 44 / 3 | 12 / 2 | 1364 / n/a | 1374 / 5017 |
| `/administration/document-categories` | executive | 22 / 3 | 8 / 2 | 868 / n/a | 936 / 5013 |
| `/projects/:projectId/orders` | engineer | 33 / 4 | 11 / 2 | 805 / n/a | 901 / 5011 |
| `/projects/:projectId/activity` | executive | 41 / 3 | 13 / 2 | 1505 / n/a | 1568 / 5010 |
| `/work-orders/:id` | executive | 41 / 3 | 13 / 2 | 1314 / n/a | 1316 / 5006 |
| `/projects/work-in-hand` | executive | 27 / 3 | 10 / 2 | 1090 / n/a | 1940 / 5006 |
| `/projects/:projectId/contract` | finance | 82 / 3 | 41 / 2 | 1613 / n/a | 1650 / 5004 |
| `/procurement/:procurementId/details` | finance | 43 / 3 | 10 / 2 | 1150 / n/a | 1263 / 5001 |
| `/administration/projects` | admin | 48 / 3 | 13 / 2 | 1547 / n/a | 1547 / 4998 |
| `/projects/:projectId/documents` | finance | 30 / 3 | 11 / 2 | 999 / n/a | 1004 / 4998 |
| `/administration/cost-attribution` | admin | 28 / 3 | 10 / 2 | 1028 / n/a | 1165 / 4997 |
| `/procurement/:procurementId/quotes` | pm | 40 / 3 | 9 / 2 | 1076 / n/a | 1203 / 4996 |
| `/administration/cost-attribution` | executive | 25 / 3 | 9 / 2 | 1233 / n/a | 1349 / 4994 |
| `/work-orders/:id` | pm | 40 / 3 | 13 / 2 | 1194 / n/a | 1197 / 4993 |
| `/administration/users` | admin | 37 / 3 | 9 / 2 | 1186 / n/a | 1306 / 4992 |
| `/administration/scheduled-reports` | executive | 22 / 3 | 7 / 2 | 891 / n/a | 1019 / 4991 |
| `/projects/:projectId/overview` | executive | 37 / 3 | 10 / 2 | 1160 / n/a | 1212 / 4979 |
| `/procurement/:procurementId/files` | finance | 47 / 3 | 12 / 2 | 1315 / n/a | 1319 / 4978 |
| `/projects/:projectId/overview` | engineer | 27 / 4 | 10 / 2 | 892 / n/a | 892 / 4976 |
| `/administration/clearance` | pm | 28 / 3 | 6 / 2 | 1294 / n/a | 1294 / 4975 |
| `/procurement/:procurementId/files` | pm | 44 / 3 | 10 / 2 | 1271 / n/a | 1275 / 4974 |
| `/work-orders/:id` | engineer | 41 / 4 | 13 / 2 | 912 / n/a | 912 / 4969 |
| `/projects/work-in-hand` | finance | 29 / 3 | 11 / 2 | 1163 / n/a | 1967 / 4964 |
| `/projects/:projectId/documents` | engineer | 27 / 4 | 8 / 2 | 890 / n/a | 895 / 4962 |
| `/procurement/:procurementId` | finance | 50 / 3 | 14 / 2 | 1127 / n/a | 1270 / 4961 |
| `/projects/:projectId/materials` | engineer | 29 / 4 | 8 / 2 | 1001 / n/a | 1021 / 4959 |
| `/projects/:projectId/procurement` | engineer | 24 / 4 | 8 / 2 | 892 / n/a | 899 / 4959 |
| `/projects/:projectId/procurement` | pm | 29 / 3 | 10 / 2 | 1178 / n/a | 1178 / 4958 |
| `/projects/:projectId/activity` | engineer | 34 / 4 | 9 / 2 | 1014 / n/a | 1089 / 4957 |
| `/procurement/:procurementId/quotes` | finance | 43 / 3 | 11 / 2 | 1072 / n/a | 1151 / 4950 |
| `/projects/:projectId/overview (seed demo project)` | pm | 41 / 3 | 11 / 2 | 1347 / n/a | 1393 / 4938 |
| `/administration/clearance` | finance | 31 / 3 | 9 / 2 | 1370 / n/a | 1722 / 4936 |
| `/projects/:projectId/orders` | pm | 32 / 3 | 10 / 2 | 910 / 9545 | 1058 / 4931 |
| `/administration/document-types` | pm | 23 / 3 | 8 / 2 | 1001 / n/a | 1107 / 4931 |
| `/projects/:projectId/activity` | finance | 43 / 3 | 12 / 2 | 1412 / n/a | 1462 / 4920 |
| `/projects/:projectId/overview (seed demo project)` | engineer | 35 / 4 | 10 / 2 | 956 / n/a | 995 / 4920 |
| `/projects/:projectId/tasks` | engineer | 40 / 4 | 8 / 2 | 958 / n/a | 1074 / 4918 |
| `/procurement/:procurementId` | engineer | 30 / 4 | 8 / 2 | n/a / n/a | 790 / 4917 |
| `/procurement/:procurementId` | pm | 47 / 3 | 12 / 2 | 1071 / n/a | 1186 / 4913 |
| `/settings/profile` | field | 3 / 3 | 1 / 2 | n/a / n/a | 510 / 4905 |
| `/projects/:projectId/budget` | engineer | 27 / 4 | 8 / 2 | 923 / n/a | 961 / 4901 |
| `/` | pm | 31 / 3 | 9 / 2 | n/a / n/a | 8948 / 4889 |
| `/procurement/:procurementId/quotes` | engineer | 30 / 4 | 8 / 2 | n/a / n/a | 778 / 4888 |
| `/projects/:projectId/overview` | pm | 30 / 3 | 9 / 2 | 1229 / n/a | 1229 / 4881 |
| `/projects/:projectId/materials` | finance | 32 / 3 | 8 / 2 | 1134 / n/a | 1134 / 4880 |
| `/projects/:projectId/activity` | pm | 36 / 3 | 10 / 2 | 1345 / n/a | 1365 / 4878 |
| `/procurement/:procurementId/details` | executive | 40 / 3 | 9 / 2 | 1061 / n/a | 1152 / 4877 |
| `/projects/:projectId/tasks` | pm | 44 / 3 | 10 / 2 | 2381 / n/a | 3013 / 4866 |
| `/projects/work-in-hand` | pm | 26 / 3 | 9 / 2 | 2096 / n/a | 2284 / 4865 |
| `/procurement/:procurementId` | admin | 51 / 3 | 14 / 2 | 1148 / n/a | 1307 / 4865 |
| `/procurement/:procurementId/files` | engineer | 30 / 4 | 8 / 2 | n/a / n/a | 778 / 4841 |
| `/` | executive | 48 / 3 | 19 / 2 | 1713 / n/a | 2279 / 4830 |
| `/procurement/:procurementId/details` | engineer | 30 / 4 | 8 / 2 | n/a / n/a | 779 / 4823 |
| `/procurement` | pm | 39 / 3 | 7 / 2 | 1682 / n/a | 1691 / 4816 |
| `/my` | field | 6 / 2 | 2 / 2 | 581 / n/a | 650 / 4380 |
| `/stock/transfers/new` | field | 12 / 2 | 6 / 2 | n/a / n/a | 583 / 4373 |
