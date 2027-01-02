# Memory of one database connection per read, 2 January 2027

The small server holds the database, the API and the sign-in service in 320 MB. This table shows what each read of the real pages does to one connection.
Made by `scripts/perf/plan-memory.mjs` on three local stacks with the same seeds. The commits are `origin/dev` 16c5a701, `origin/epic/people-cost` and `origin/box/daily-profit-base` 0c3eca30.
The daily profit seed needs tables that exist only on the third commit, so only that commit has its rows.

- **total** is the memory that the connection keeps after the read ran twice, as `pg_backend_memory_contexts` counts it.
- **private** is the same as Linux counts it. It includes planning memory that the process did not give back.
- **peak** is the highest private memory during the read. The server must have this memory at that moment.
- Each value is the highest over the roles that make the read. A dash means that the read does not exist on that commit.

## Table

| Read, MB | total dev | total epic | total branch | private dev | private epic | private branch | peak dev | peak epic | peak branch |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **All reads on one connection** | **37.9** | **38.2** | **40.8** | **56.3** | **54.2** | **58.6** | **72.3** | **72.8** | **207.2** |
| `rpc/management_pack_earned_billed` | 14.2 | 14.4 | 15.6 | 32.8 | 42.1 | 35.5 | 48.5 | 48.7 | 186.4 |
| `rpc/my_waiting_for_you_count` | 14.5 | 14.5 | 19.2 | 35.5 | 35.6 | 40.6 | 35.5 | 35.6 | 40.6 |
| `rpc/get_executive_dashboard` | 10.2 | 10.2 | 10.4 | 22.5 | 22.4 | 22.6 | 31.8 | 31.8 | 32.7 |
| `rpc/get_management_pack` | 4.5 | 4.5 | 4.5 | 11.9 | 11.9 | 11.9 | 18.3 | 17.9 | 18.3 |
| `procurements` | 4.6 | 4.6 | 4.6 | 17.5 | 17.6 | 17.7 | 17.5 | 17.6 | 17.7 |
| `sales_invoices` | 3 | 3 | 3 | 5.1 | 4.8 | 5.1 | 12.6 | 12.4 | 12.8 |
| `rpc/get_work_in_hand` | 4.3 | 4.3 | 4.3 | 9.1 | 9.1 | 9.1 | 11.9 | 11.9 | 11.8 |
| `rpc/dsr_validation_queue` | 3.8 | 3.8 | 4.1 | 5.4 | 5.5 | 7.4 | 7.1 | 6.9 | 8.7 |
| `tasks` | 2 | 2 | 2 | 4.3 | 4.4 | 4.4 | 8.7 | 8.8 | 8.6 |
| `rpc/billing_entry_links` | 3.4 | 3.4 | 3.4 | 8.1 | 8.2 | 8.1 | 8.1 | 8.2 | 8.1 |
| `rpc/work_order_board_progress` | 1.8 | 1.8 | 1.8 | 4.1 | 4.1 | 4.1 | 8 | 8 | 8 |
| `timesheets` | 2.9 | 3 | 3 | 6.4 | 6.4 | 6.4 | 6.4 | 6.4 | 6.4 |
| `work_order_billing` | 3.3 | 3.3 | 3.3 | 6.3 | 6.3 | 6.3 | 6.3 | 6.3 | 6.3 |
| `rpc/my_home` | 3.7 | 3.7 | 3.7 | 5.6 | 5.7 | 5 | 5.6 | 5.7 | 5.6 |
| `work_orders` | 3.2 | 3.2 | 3.2 | 5.5 | 5.5 | 5.5 | 5.5 | 5.5 | 5.5 |
| `purchase_orders` | 3.1 | 3.1 | 3.6 | 3.6 | 3.6 | 5.3 | 3.6 | 3.6 | 5.3 |
| `rpc/my_home_tasks` | 3.1 | 3.1 | 3.1 | 5.2 | 5.2 | 5.1 | 5.2 | 5.2 | 5.1 |
| `rpc/shell_bootstrap` | 3.5 | 3.5 | 3.5 | 4.7 | 4.7 | 4.8 | 4.7 | 4.7 | 4.8 |
| `projects` | 1.8 | 1.8 | 1.8 | 3.2 | 3.1 | 3.2 | 4.7 | 4.7 | 4.7 |
| `expense_claims` | 2 | 2 | 2.9 | 3.3 | 3.4 | 3.7 | 3.4 | 3.4 | 4.6 |
| `rpc/billing_board` | 3.1 | 3.1 | 3.1 | 4.3 | 4.3 | 4.3 | 4.3 | 4.3 | 4.3 |
| `rpc/mrq_waiting_for_me` | 3.3 | 3.3 | 3.3 | 3.9 | 3.9 | 3.9 | 3.9 | 3.9 | 4 |
| `rpc/supervisor_loan_crews` | 3.4 | 3.4 | 3.4 | 4 | 4 | 4 | 4 | 4 | 4 |
| `rpc/leave_requests_visible` | 1.8 | 1.8 | 1.8 | 3.2 | 4.1 | 4 | 3.9 | 4.1 | 4 |
| `rpc/my_decision_standing` | 2.3 | 2.3 | 2.3 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 |
| `daily_site_reports` | 1.8 | 1.8 | 1.8 | 3.7 | 3.8 | 3.8 | 3.7 | 3.8 | 3.8 |
| `crew_members` | 1.7 | 1.7 | 1.7 | 2.6 | 2.7 | 2.7 | 3.4 | 3.4 | 3.4 |
| `material_requests` | 1.8 | 1.8 | 1.8 | 3 | 2.9 | 3 | 3.2 | 3.2 | 3.2 |
| `rpc/phone_check_in_requests` | 3.3 | 3.3 | 3.3 | 3.1 | 3.1 | 3.2 | 3.1 | 3.1 | 3.2 |
| `expense_claim_lines` | 1.4 | 1.4 | 1.9 | 1.7 | 1.7 | 2.7 | 2.1 | 2.1 | 3.1 |
| `people` | 1.6 | 1.6 | 1.6 | 2.4 | 2.6 | 2.6 | 3.1 | 3 | 3.1 |
| `incoming_payments` | 1.8 | 1.8 | 1.8 | 2.7 | 2.7 | 2.7 | 2.7 | 2.7 | 2.7 |
| `work_order_crews` | 1.8 | 1.8 | 1.8 | 2.3 | 2.3 | 2.3 | 2.3 | 2.4 | 2.5 |
| `rpc/get_daily_report_steps` | 2 | 2 | 2 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 |
| `work_order_lines` | 1.7 | 1.7 | 1.7 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 |
| `rpc/stock_my_default_kept_warehouses` | 1.7 | 1.7 | 1.7 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 |
| `profiles` | 1.6 | 1.6 | 1.6 | 1.9 | 1.9 | 1.9 | 2.1 | 2.2 | 2.1 |
| `rpc/actor_money_projects` | 1.6 | 1.6 | 1.6 | 2.1 | 2.2 | 2.1 | 2.1 | 2.2 | 2.1 |
| `rpc/get_paid_receipt_months` | 1.7 | 1.7 | 1.7 | 2 | 2.1 | 2.1 | 2 | 2.1 | 2.1 |
| `rpc/count_daily_reports_by_status` | 1.6 | 1.6 | 1.6 | 2 | 2 | 2 | 2 | 2 | 2 |
| `crews` | 1.7 | 1.7 | 1.7 | 2 | 2 | 2 | 2 | 2.1 | 2 |
| `expense_claim_files` | 1.4 | 1.4 | 1.4 | 1.7 | 1.7 | 1.7 | 2.2 | 2.2 | 2 |
| `rpc/get_org_discipline_profit_enabled` | 1.7 | 1.7 | 1.7 | 2 | 2 | 2 | 2 | 2 | 2 |
| `organizations` | 1.7 | 1.7 | 1.7 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 |
| `stock_warehouses` | 1.7 | 1.7 | 1.7 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 |
| `notifications` | 1.5 | 1.5 | 1.5 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 |
| `work_order_billing_steps` | 1.4 | 1.4 | 1.4 | 1.7 | 1.7 | 1.7 | 1.8 | 1.9 | 1.8 |
| `material_request_settings` | 1.6 | 1.6 | 1.6 | 1.7 | 1.7 | 1.8 | 1.7 | 1.7 | 1.8 |
| `stock_units` | 1.6 | 1.6 | 1.6 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 |
| `rpc/get_built_in_roles_enabled` | 1.7 | 1.7 | 1.7 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 |
| `spend_approvers` | 1.5 | 1.5 | 1.5 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 |
| `erp_purchase_orphans` | 1.4 | 1.4 | 1.4 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 |
| `rpc/org_reads_erp_ledger` | 1.6 | 1.6 | 1.6 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 |
| `org_payment_channel_settings` | 1.6 | 1.6 | 1.6 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 |
| `stock_transfers` | 1.3 | 1.3 | 1.3 | 1.7 | 1.7 | 1.6 | 1.7 | 1.7 | 1.6 |
| `work_order_acceptances` | 1.3 | 1.3 | 1.3 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 |
| `work_order_closeout_items` | 1.4 | 1.4 | 1.4 | 1.4 | 1.6 | 1.6 | 1.4 | 1.6 | 1.6 |
| `stock_warehouse_keepers` | 1.6 | 1.6 | 1.6 | 1.6 | 1.7 | 1.6 | 1.6 | 1.7 | 1.6 |
| `external_org_bindings` | 1.5 | 1.5 | 1.5 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 |
| `erp_purchase_documents_linked` | 1.3 | 1.3 | 1.3 | 1.5 | 1.6 | 1.5 | 1.5 | 1.6 | 1.5 |
| `absence_reports` | 1.3 | 1.3 | 1.3 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 |
| `erp_employees` | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 |
| `purchase_order_settings` | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.4 | 1.5 | 1.5 | 1.4 |
| `comments` | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 |
| `stock_items` | 1.6 | 1.6 | 1.3 | 2.1 | 2.1 | 1.3 | 2.1 | 2.1 | 1.3 |
| `external_command_outbox` | 1.3 | 1.3 | 1.3 | 1.2 | 1.3 | 1.2 | 1.2 | 1.3 | 1.2 |
| `work_order_areas` | 1.3 | 1.3 | 1.3 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 |
| `work_order_types` | 1.3 | 1.3 | 1.3 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 |
| `crew_loans` | 1.3 | 1.3 | 1.3 | 1 | 1.1 | 1.1 | 1 | 1.1 | 1.1 |
| `work_order_groups` | 1.3 | 1.3 | 1.3 | 1 | 1.1 | 1 | 1 | 1.1 | 1 |
| `cost_disciplines` | 1.3 | 1.3 | 1.3 | 1 | 1 | 1 | 1 | 1 | 1 |
| `spend_approval_settings` | 1.3 | 1.3 | 1.3 | 1 | 1 | 1 | 1 | 1 | 1 |
| `org_three_way_match_settings` | 1.2 | 1.2 | 1.2 | 1 | 0.9 | 0.9 | 1 | 0.9 | 0.9 |
| `rpc/my_home_needs` | – | – | – | – | – | – | – | – | – |
| `rpc/work_order_scope_rates` | – | – | – | – | – | – | – | – | – |
| `rpc/safety_work_order_days` | – | – | – | – | – | – | – | – | – |
| `rpc/site_checkpoints_for_day` | – | – | – | – | – | – | – | – | – |
| `rpc/work_order_roster` | – | – | – | – | – | – | – | – | – |
| `rpc/work_order_section_rollup` | – | – | – | – | – | – | – | – | – |
| `rpc/my_tasks_page` | – | – | – | – | – | – | – | – | – |
| `rpc/get_stock_on_hand_page` | – | – | – | – | – | – | – | – | – |
| `rpc/get_stock_free_reserved` | – | – | – | – | – | – | – | – | – |
| `rpc/get_stock_ledger` | – | – | – | – | – | – | – | – | – |
| `rpc/procurement_open_commitments` | – | – | – | – | – | – | – | – | – |
| `rpc/get_procurement_approval_routes` | – | – | – | – | – | – | – | – | – |
| `rpc/get_projects_delivery` | – | – | – | – | – | – | – | – | – |
| `rpc/work_order_dashboard_costs` | – | – | – | – | – | – | – | – | – |
| `rpc/approvals_inbox` | – | – | – | – | – | – | – | – | – |
| `rpc/project_reserved_position` | – | – | – | – | – | – | – | – | – |
| `rpc/project_committed_spend` | – | – | – | – | – | – | – | – | – |
| `rpc/get_expense_claim_approval_routes` | – | – | – | – | – | – | – | – | – |
| `rpc/get_project_budget` | – | – | – | – | – | – | – | – | – |
| `rpc/project_budget_positions` | – | – | – | – | – | – | – | – | – |
| `rpc/get_project_overview_read` | – | – | – | – | – | – | – | – | – |
| `rpc/get_project_tab_counts` | – | – | – | – | – | – | – | – | – |
| `rpc/get_work_order_performance` | – | – | – | – | – | – | – | – | – |
| `rpc/get_financial_statement_catalogue` | – | – | – | – | – | – | – | – | – |
| `rpc/list_record_history` | – | – | – | – | – | – | – | – | – |
| `rpc/daily_sales_totals` | – | – | – | – | – | – | – | – | – |
| `rpc/daily_sales_page` | – | – | – | – | – | – | – | – | – |
| `rpc/daily_profit_page` | – | – | – | – | – | – | – | – | – |
| `rpc/daily_profit_projects` | – | – | – | – | – | – | – | – | – |
| `rpc/daily_profit_day` | – | – | – | – | – | – | – | – | – |
| `rpc/daily_profit_left_out` | – | – | – | – | – | – | – | – | – |
