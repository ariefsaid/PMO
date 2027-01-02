# Memory of one database connection per read, 2 January 2027

The small server holds the database, the API and the sign-in service in 320 MB. This page shows what each read of the real pages does to one connection, and what was corrected.
`scripts/perf/plan-memory.mjs` made the tables. It uses the memory settings of the small server: `work_mem` 2184 kB and no JIT.

## Result

One connection runs all reads of the mix, each two times.

| Commit and data | Kept in the database process, MB | Private memory after all reads, MB | Highest private memory, MB |
| --- | ---: | ---: | ---: |
| `origin/dev` 16c5a701 | 59.9 | 96.6 | 96.6 |
| `origin/epic/people-cost` 9a0ec90d | 60.4 | 90.5 | 93.9 |
| `origin/box/daily-profit-base` 0c3eca30, same data as dev | 76.7 | 104.9 | 150.7 |
| The same, corrected | 76.7 | 116.6 | 116.6 |
| `origin/box/daily-profit-base` 0c3eca30, with the daily profit data | 77.8 | 130.9 | 254.4 |
| The same, corrected | 77.8 | 130.2 | 226.9 |

- The corrections lower the peaks. They do not lower the memory that a connection keeps.
- On dev one connection also holds about 95 MB after it has run every read. Each connection of a pool gets there when it lives long enough.
- Private memory after all reads moves by about 10 MB between two runs, because the C library decides what it gives back.
- The daily profit data adds equipment hours, stock and receipts. It loads only on the third commit, because its tables do not exist on the other two. A comparison of the load test on dev with the load test on this branch compares the data too.

## Causes

1. **`dp_cost_people` (3283, line 19) had `set work_mem = '32MB'`.** The setting holds for each sort, hash and stored set in the function and in every function below it, such as `labour_cost_lines`. The query keeps the stored sets `lines`, `spans` and `placed` at the same time. `daily_profit_projects` took 126 MB on each call, also on a warm connection. Without the setting a repeated call takes 14 to 25 MB in the same time.
2. **`management_pack_earned_billed` (3144, the `return jsonb_build_object`) made a 16 MB answer as `jsonb`.** With the daily profit data the answer has 37,705 cost lines, and 16,200 of them are equipment hours without a rate. Dev has 5,175 lines. The database took the whole answer apart and built it again in `get_projects_plan_actual_sources` and once more in this function. This is the size of the answer and not a query plan.
3. **The daily profit functions add 17 MB of kept memory** to each connection that reads daily profit: 13 MB of query plans, and the rest is table descriptions. They are about 30 plpgsql functions, and each keeps its prepared queries. No single function stands out.

What was not the cause:

- Query plans do not explain the peaks. An empty period makes the same plans and stays small.
- The approval figures (`get_expense_claim_approval_routes`, used by Home, the waiting count and the approvals inbox) take 34 MB on this branch and 29 MB on dev. They are large, but not new.
- A generic plan for `dp_goods_cost` saves no memory and is six times slower.

## Corrections

| Change | Before, MB | After, MB |
| --- | ---: | ---: |
| 3283: `dp_cost_people` has no own `work_mem`. Peak of `daily_profit_projects` | 111.7 | 67.7 |
| 3310: `management_pack_earned_billed` returns `json`. Its peak on a new connection | 186.3 | 145.2 |
| 3310: its peak on a warm connection | 143.6 | 93.9 |

The first correction has a cost. The people cost of two months over all projects now writes 79 MB of temporary files, and one month writes 26 MB. One project writes none. Values of 4, 6 and 8 MB were tried: they still write 48 to 69 MB and have higher peaks.

## Left to decide

- The Finance report still needs 94 to 145 MB with this data, because its answer is 16 MB. Only a smaller answer corrects this, for example sums for each project, source and month. That changes what the function returns, so it was not done.
- The list file of daily profit (`daily_profit_projects` with `days`) gives a 37 MB answer for two months over all projects. The load mix does not call it, so it is not in the table.
- A shorter life for the connections of the API (`db-pool-max-lifetime`) would give back the kept memory of all reads, on dev too. It was not tried.
- The load test with 100 people on the limited server was not repeated here.

## Table

- **total** is the memory that the connection keeps after the read ran twice, as `pg_backend_memory_contexts` counts it.
- **private** is the same as Linux counts it. It includes memory that the process did not give back.
- **peak** is the highest private memory during the read.
- Each value is the highest over the roles that make the read. A dash means that the read does not exist on that commit.
- The branch columns have the daily profit data.

| Read, MB | total, dev | total, epic | total, branch before | total, branch after | private, dev | private, epic | private, branch before | private, branch after | peak, dev | peak, epic | peak, branch before | peak, branch after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **All reads on one connection** | 59.9 | 60.4 | 77.8 | 77.8 | 96.6 | 90.5 | 130.9 | 130.2 | 96.6 | 93.9 | 254.4 | 226.9 |
| `rpc/management_pack_earned_billed` | 14.2 | 14.4 | 15.6 | 15.6 | 31.7 | 42.1 | 35.5 | 51.4 | 47.5 | 46.4 | 186.3 | 145.2 |
| `rpc/daily_profit_projects` | – | – | 16.8 | 16.8 | – | – | 45 | 43.6 | – | – | 111.7 | 67.7 |
| `rpc/my_home_needs` | 21.4 | 21.4 | 21.8 | 21.8 | 47.2 | 48.8 | 53.4 | 53.4 | 47.2 | 48.8 | 70.2 | 70.2 |
| `rpc/approvals_inbox` | 20.1 | 20.1 | 20.7 | 20.7 | 36.6 | 36.7 | 42.9 | 42.9 | 36.6 | 36.7 | 42.9 | 42.9 |
| `rpc/daily_profit_page` | – | – | 17.6 | 17.6 | – | – | 33.4 | 33.4 | – | – | 40.9 | 40.9 |
| `rpc/my_waiting_for_you_count` | 14.5 | 14.5 | 19.2 | 19.2 | 35.7 | 35.5 | 40.5 | 40.5 | 35.7 | 35.5 | 40.5 | 40.5 |
| `rpc/daily_profit_day` | – | – | 17.7 | 17.7 | – | – | 32 | 32.1 | – | – | 40.5 | 40 |
| `rpc/get_project_overview_read` | 11.5 | 11.6 | 11.9 | 11.9 | 33.5 | 33.6 | 34.6 | 34.6 | 34.6 | 34.6 | 35 | 34.9 |
| `rpc/get_expense_claim_approval_routes` | 10.4 | 10.4 | 11.4 | 11.4 | 28.6 | 28.5 | 33.7 | 33.6 | 28.6 | 28.5 | 33.7 | 33.6 |
| `rpc/get_work_order_performance` | 12.4 | 12.7 | 13.6 | 13.6 | 23.5 | 27 | 33 | 32.9 | 31.8 | 29.7 | 33 | 32.9 |
| `rpc/get_executive_dashboard` | 10.2 | 10.2 | 10.4 | 10.4 | 22.6 | 22.6 | 22.6 | 22.6 | 31.9 | 32 | 32.8 | 32.9 |
| `rpc/daily_profit_left_out` | – | – | 6.2 | 6.2 | – | – | 21.1 | 21 | – | – | 28.9 | 28.9 |
| `rpc/work_order_dashboard_costs` | 14.1 | 14.4 | 15.6 | 15.6 | 32.3 | 29.5 | 28.7 | 28.7 | 32.3 | 29.5 | 28.7 | 28.7 |
| `rpc/get_management_pack` | 4.5 | 4.5 | 4.5 | 4.5 | 16 | 16 | 16 | 16 | 27.9 | 27.8 | 27.9 | 28 |
| `procurements` | 4.6 | 4.6 | 4.6 | 4.6 | 17.7 | 17.5 | 17.9 | 17.8 | 17.7 | 17.5 | 17.9 | 17.8 |
| `rpc/daily_sales_page` | 5.4 | 5.4 | 5.3 | 5.3 | 16.6 | 16.6 | 16.7 | 16.7 | 16.6 | 16.6 | 16.7 | 16.7 |
| `rpc/project_budget_positions` | 5 | 5 | 5 | 5 | 14.6 | 14.6 | 15.9 | 15.8 | 14.6 | 14.6 | 15.9 | 15.8 |
| `sales_invoices` | 3 | 3 | 3 | 3 | 5.1 | 4.8 | 5.1 | 5.2 | 12.8 | 12.7 | 12.8 | 12.5 |
| `rpc/get_procurement_approval_routes` | 6 | 6 | 6 | 6 | 11.7 | 11.7 | 11.8 | 11.8 | 11.9 | 11.9 | 12 | 12.1 |
| `rpc/get_work_in_hand` | 4.3 | 4.3 | 4.3 | 4.3 | 9.1 | 9 | 9.1 | 9 | 11.9 | 12 | 12 | 11.9 |
| `rpc/get_projects_delivery` | 4 | 4 | 4 | 4 | 9.5 | 9.5 | 9.6 | 9.6 | 11.5 | 11.4 | 11.6 | 11.7 |
| `rpc/list_record_history` | 3.7 | 3.7 | 3.7 | 3.7 | 7 | 7 | 7 | 7 | 10.1 | 10 | 10.2 | 10.2 |
| `rpc/dsr_validation_queue` | 3.8 | 3.8 | 4.1 | 4.1 | 5.4 | 5.4 | 7.6 | 7.6 | 7.2 | 7.1 | 8.9 | 8.8 |
| `rpc/get_stock_on_hand_page` | 3.6 | 3.6 | 3.6 | 3.6 | 6.3 | 8 | 7.1 | 7.1 | 7.8 | 8 | 8.9 | 9 |
| `rpc/work_order_roster` | 3 | 3 | 3 | 3 | 8.4 | 8.5 | 8.6 | 8.5 | 8.4 | 8.5 | 8.6 | 8.5 |
| `tasks` | 1.9 | 1.9 | 1.9 | 1.9 | 4.4 | 4.4 | 4.3 | 4.4 | 8.8 | 8.7 | 8.6 | 9 |
| `rpc/billing_entry_links` | 3.4 | 3.4 | 3.4 | 3.4 | 8.2 | 8.1 | 8.2 | 8.2 | 8.2 | 8.1 | 8.2 | 8.2 |
| `rpc/work_order_board_progress` | 1.8 | 1.8 | 1.8 | 1.8 | 4.1 | 4.1 | 4.1 | 4.1 | 7.9 | 8 | 7.9 | 7.9 |
| `rpc/project_committed_spend` | 3.2 | 3.2 | 3.4 | 3.4 | 5.6 | 5.6 | 6.4 | 6.3 | 5.6 | 5.6 | 7.5 | 7.4 |
| `rpc/daily_sales_totals` | 4.6 | 4.6 | 4.5 | 4.5 | 6.7 | 6.7 | 5.9 | 5.9 | 6.7 | 6.7 | 7.2 | 7.1 |
| `rpc/procurement_open_commitments` | 3.5 | 3.5 | 3.5 | 3.5 | 5.6 | 5.6 | 5.8 | 5.8 | 6.6 | 6.5 | 7.1 | 7 |
| `timesheets` | 3 | 3 | 3 | 3 | 6.4 | 6.3 | 6.4 | 6.3 | 6.4 | 6.3 | 6.4 | 6.3 |
| `work_order_billing` | 3.3 | 3.3 | 3.3 | 3.3 | 5.7 | 5.7 | 5.7 | 5.7 | 6.1 | 6.1 | 6 | 6 |
| `rpc/get_project_tab_counts` | 3.9 | 3.9 | 3.9 | 3.9 | 5.4 | 5.4 | 5.4 | 5.5 | 5.9 | 6 | 6 | 6.2 |
| `rpc/get_stock_ledger` | 3.5 | 3.5 | 3.5 | 3.5 | 4.2 | 4.2 | 4.1 | 4.2 | 5.9 | 5.8 | 5.8 | 5.7 |
| `rpc/my_home` | 3.7 | 3.7 | 3.7 | 3.7 | 5.6 | 5 | 5 | 5.7 | 5.6 | 5.6 | 5.7 | 5.8 |
| `work_orders` | 3.2 | 3.2 | 3.2 | 3.2 | 5.5 | 5.5 | 5.6 | 5.6 | 5.5 | 5.5 | 5.6 | 5.6 |
| `rpc/my_tasks_page` | 3 | 3 | 3.1 | 3.1 | 5.3 | 5.3 | 5.4 | 5.5 | 5.3 | 5.3 | 5.4 | 5.5 |
| `purchase_orders` | 3.1 | 3.1 | 3.6 | 3.6 | 3.6 | 3.5 | 4.8 | 4.8 | 3.6 | 3.5 | 5.3 | 5.1 |
| `rpc/my_home_tasks` | 3.1 | 3.1 | 3.1 | 3.1 | 5.3 | 5.2 | 5.2 | 5.2 | 5.3 | 5.2 | 5.2 | 5.2 |
| `rpc/get_financial_statement_catalogue` | 3.4 | 3.4 | 3.4 | 3.4 | 4.9 | 5 | 5 | 5 | 4.9 | 5 | 5 | 5 |
| `expense_claims` | 2 | 2 | 2.9 | 2.9 | 3.4 | 3.4 | 3.5 | 3.8 | 3.5 | 3.4 | 4.9 | 4.8 |
| `rpc/shell_bootstrap` | 3.6 | 3.6 | 3.6 | 3.6 | 4.7 | 4.7 | 4.7 | 4.8 | 4.7 | 4.7 | 4.7 | 4.8 |
| `projects` | 1.8 | 1.8 | 1.8 | 1.8 | 3.2 | 3.2 | 3.2 | 3.1 | 4.8 | 4.7 | 4.7 | 4.8 |
| `rpc/billing_board` | 3.1 | 3.1 | 3.1 | 3.1 | 4.3 | 4.3 | 4.3 | 4.3 | 4.3 | 4.3 | 4.3 | 4.3 |
| `rpc/leave_requests_visible` | 1.8 | 1.8 | 1.8 | 1.8 | 3.2 | 4 | 4.1 | 4.1 | 3.7 | 4 | 4.1 | 4.1 |
| `rpc/supervisor_loan_crews` | 3.4 | 3.4 | 3.4 | 3.4 | 4 | 4 | 4 | 4 | 4 | 4 | 4 | 4 |
| `rpc/work_order_section_rollup` | 2.8 | 2.8 | 2.8 | 2.8 | 2.5 | 2.6 | 2.5 | 2.7 | 3.8 | 3.8 | 3.9 | 3.8 |
| `rpc/mrq_waiting_for_me` | 3.2 | 3.2 | 3.3 | 3.3 | 3.9 | 4 | 3.9 | 4 | 3.9 | 4 | 3.9 | 4 |
| `rpc/project_reserved_position` | 3.1 | 3.1 | 3.1 | 3.1 | 3.9 | 3.8 | 3.9 | 3.8 | 3.9 | 3.8 | 3.9 | 3.8 |
| `rpc/my_decision_standing` | 2.3 | 2.3 | 2.3 | 2.3 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 |
| `daily_site_reports` | 1.8 | 1.8 | 1.8 | 1.8 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 |
| `rpc/work_order_scope_rates` | 3.5 | 3.5 | 3.5 | 3.5 | 3.7 | 3.7 | 3.7 | 3.7 | 3.7 | 3.7 | 3.7 | 3.7 |
| `rpc/get_stock_free_reserved` | 3.3 | 3.3 | 3.3 | 3.3 | 3.7 | 3.7 | 3.7 | 3.7 | 3.7 | 3.7 | 3.7 | 3.7 |
| `crew_members` | 1.7 | 1.7 | 1.7 | 1.7 | 2.7 | 2.6 | 2.7 | 2.7 | 3.4 | 3.4 | 3.5 | 3.4 |
| `rpc/phone_check_in_requests` | 3.3 | 3.3 | 3.3 | 3.3 | 3.2 | 3.1 | 3.2 | 3.2 | 3.2 | 3.1 | 3.2 | 3.2 |
| `material_requests` | 1.8 | 1.8 | 1.8 | 1.8 | 2.9 | 2.9 | 3 | 3 | 3.1 | 3.1 | 3.1 | 3.2 |
| `expense_claim_lines` | 1.4 | 1.4 | 1.9 | 1.9 | 1.7 | 1.7 | 2.8 | 2.7 | 2.1 | 2.1 | 3 | 3.1 |
| `people` | 1.6 | 1.6 | 1.6 | 1.6 | 2.3 | 2.6 | 2.5 | 2.5 | 2.9 | 3.1 | 2.9 | 3 |
| `rpc/safety_work_order_days` | 1.9 | 1.9 | 1.9 | 1.9 | 2.8 | 2.7 | 2.8 | 2.7 | 2.8 | 2.7 | 2.8 | 2.7 |
| `incoming_payments` | 1.8 | 1.8 | 1.8 | 1.8 | 2.7 | 2.7 | 2.7 | 2.7 | 2.7 | 2.7 | 2.7 | 2.7 |
| `work_order_crews` | 1.8 | 1.8 | 1.8 | 1.8 | 2.3 | 2.3 | 2.3 | 2.3 | 2.5 | 2.7 | 2.5 | 2.7 |
| `rpc/get_project_budget` | 1.8 | 1.8 | 1.8 | 1.8 | 2.4 | 2.4 | 2.4 | 2.4 | 2.4 | 2.4 | 2.4 | 2.4 |
| `rpc/get_daily_report_steps` | 2 | 2 | 2 | 2 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 |
| `work_order_lines` | 1.7 | 1.7 | 1.7 | 1.7 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 |
| `rpc/stock_my_default_kept_warehouses` | 1.7 | 1.7 | 1.7 | 1.7 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 |
| `rpc/actor_money_projects` | 1.6 | 1.6 | 1.6 | 1.6 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 |
| `profiles` | 1.5 | 1.5 | 1.5 | 1.5 | 2 | 1.9 | 1.9 | 1.9 | 2.1 | 2.3 | 2.1 | 2.1 |
| `expense_claim_files` | 1.4 | 1.4 | 1.4 | 1.4 | 1.7 | 1.7 | 1.7 | 1.7 | 2.1 | 2 | 2.1 | 2.1 |
| `rpc/get_paid_receipt_months` | 1.7 | 1.7 | 1.7 | 1.7 | 2.1 | 2.1 | 2.1 | 2.1 | 2.1 | 2.1 | 2.1 | 2.1 |
| `rpc/count_daily_reports_by_status` | 1.6 | 1.6 | 1.6 | 1.6 | 2 | 1.9 | 2 | 2 | 2 | 1.9 | 2 | 2 |
| `crews` | 1.7 | 1.7 | 1.7 | 1.7 | 2 | 2 | 2 | 2 | 2 | 2.1 | 2 | 2.2 |
| `rpc/get_org_discipline_profit_enabled` | 1.6 | 1.6 | 1.7 | 1.7 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 |
| `organizations` | 1.6 | 1.6 | 1.7 | 1.7 | 1.9 | 1.9 | 1.9 | 2 | 1.9 | 1.9 | 1.9 | 2 |
| `rpc/site_checkpoints_for_day` | 1.4 | 1.4 | 1.4 | 1.4 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 |
| `stock_warehouses` | 1.7 | 1.7 | 1.7 | 1.7 | 1.9 | 2 | 1.9 | 1.9 | 1.9 | 2 | 1.9 | 1.9 |
| `erp_purchase_orphans` | 1.4 | 1.4 | 1.4 | 1.4 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 |
| `notifications` | 1.5 | 1.5 | 1.5 | 1.5 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 |
| `work_order_billing_steps` | 1.4 | 1.4 | 1.4 | 1.4 | 1.7 | 1.7 | 1.7 | 1.7 | 1.9 | 1.8 | 1.8 | 2 |
| `rpc/get_built_in_roles_enabled` | 1.6 | 1.6 | 1.7 | 1.7 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 |
| `spend_approvers` | 1.5 | 1.5 | 1.5 | 1.5 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 |
| `org_payment_channel_settings` | 1.6 | 1.6 | 1.6 | 1.6 | 1.8 | 1.7 | 1.8 | 1.8 | 1.8 | 1.7 | 1.8 | 1.8 |
| `stock_transfers` | 1.3 | 1.3 | 1.3 | 1.3 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 |
| `material_request_settings` | 1.6 | 1.6 | 1.6 | 1.6 | 1.7 | 1.7 | 1.7 | 1.8 | 1.7 | 1.7 | 1.7 | 1.8 |
| `stock_units` | 1.6 | 1.6 | 1.6 | 1.6 | 1.7 | 1.8 | 1.7 | 1.7 | 1.7 | 1.8 | 1.7 | 1.7 |
| `stock_warehouse_keepers` | 1.6 | 1.6 | 1.6 | 1.6 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 |
| `rpc/org_reads_erp_ledger` | 1.6 | 1.6 | 1.6 | 1.6 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 |
| `work_order_acceptances` | 1.3 | 1.3 | 1.3 | 1.3 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 |
| `work_order_closeout_items` | 1.4 | 1.4 | 1.4 | 1.4 | 1.5 | 1.6 | 1.6 | 1.6 | 1.5 | 1.6 | 1.6 | 1.6 |
| `external_org_bindings` | 1.5 | 1.5 | 1.5 | 1.5 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 |
| `erp_purchase_documents_linked` | 1.3 | 1.3 | 1.3 | 1.3 | 1.6 | 1.5 | 1.6 | 1.6 | 1.6 | 1.5 | 1.6 | 1.6 |
| `erp_employees` | 1.4 | 1.4 | 1.4 | 1.4 | 1.5 | 1.4 | 1.5 | 1.5 | 1.5 | 1.4 | 1.5 | 1.5 |
| `purchase_order_settings` | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 |
| `comments` | 1.4 | 1.4 | 1.4 | 1.4 | 1.5 | 1.4 | 1.5 | 1.5 | 1.5 | 1.4 | 1.5 | 1.5 |
| `absence_reports` | 1.3 | 1.3 | 1.3 | 1.3 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 |
| `stock_items` | 1.6 | 1.6 | 1.3 | 1.3 | 2 | 2.1 | 1.3 | 1.3 | 2 | 2.1 | 1.3 | 1.3 |
| `external_command_outbox` | 1.3 | 1.3 | 1.3 | 1.3 | 1.3 | 1.2 | 1.3 | 1.3 | 1.3 | 1.2 | 1.3 | 1.3 |
| `work_order_areas` | 1.3 | 1.3 | 1.3 | 1.3 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 |
| `work_order_groups` | 1.3 | 1.3 | 1.3 | 1.3 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 |
| `work_order_types` | 1.3 | 1.3 | 1.3 | 1.3 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 |
| `crew_loans` | 1.3 | 1.3 | 1.3 | 1.3 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 |
| `cost_disciplines` | 1.3 | 1.3 | 1.3 | 1.3 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 |
| `spend_approval_settings` | 1.3 | 1.3 | 1.3 | 1.3 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 |
| `org_three_way_match_settings` | 1.2 | 1.2 | 1.2 | 1.2 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 |
