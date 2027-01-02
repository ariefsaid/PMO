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
| **All reads on one connection** | **60** | **60.4** | **77.8** | **94.5** | **91.5** | **122.8** | **94.5** | **94** | **247.6** |
| `rpc/management_pack_earned_billed` | 14.2 | 14.4 | 15.6 | 32.8 | 42.2 | 35.5 | 48.8 | 48.7 | 186.3 |
| `rpc/daily_profit_projects` | – | – | 16.8 | – | – | 49.3 | – | – | 110 |
| `rpc/my_home_needs` | 21.4 | 21.4 | 21.8 | 47.2 | 47.2 | 52.7 | 47.2 | 47.2 | 68.3 |
| `rpc/approvals_inbox` | 20.1 | 20.1 | 20.7 | 36.7 | 36.7 | 42.9 | 36.7 | 36.7 | 42.9 |
| `rpc/daily_profit_page` | – | – | 17.6 | – | – | 33.4 | – | – | 41.3 |
| `rpc/daily_profit_day` | – | – | 17.7 | – | – | 32.1 | – | – | 41.2 |
| `rpc/my_waiting_for_you_count` | 14.5 | 14.5 | 19.2 | 35.5 | 35.7 | 40.7 | 35.5 | 35.7 | 40.7 |
| `rpc/get_project_overview_read` | 11.5 | 11.6 | 11.9 | 33.6 | 33.5 | 39.8 | 34.4 | 34.9 | 39.8 |
| `rpc/get_expense_claim_approval_routes` | 10.4 | 10.4 | 11.4 | 28.7 | 28.5 | 33.6 | 28.7 | 28.5 | 33.6 |
| `rpc/get_work_order_performance` | 12.4 | 12.7 | 13.6 | 23.5 | 24 | 32.8 | 31.7 | 30.6 | 32.8 |
| `rpc/get_executive_dashboard` | 10.2 | 10.2 | 10.4 | 22.5 | 22.6 | 22.6 | 31.8 | 31.8 | 32.7 |
| `rpc/work_order_dashboard_costs` | 14.1 | 14.4 | 15.6 | 32.3 | 29.5 | 29.2 | 32.3 | 29.5 | 29.2 |
| `rpc/daily_profit_left_out` | – | – | 6.2 | – | – | 21.1 | – | – | 28.9 |
| `rpc/get_management_pack` | 4.5 | 4.5 | 4.5 | 16.2 | 16.2 | 16.2 | 28.1 | 28.1 | 28.1 |
| `procurements` | 4.6 | 4.6 | 4.6 | 17.5 | 17.6 | 17.7 | 17.5 | 17.6 | 17.7 |
| `rpc/daily_sales_page` | 5.4 | 5.4 | 5.3 | 16.6 | 16.6 | 16.7 | 16.6 | 16.6 | 16.7 |
| `rpc/project_budget_positions` | 5 | 5 | 5 | 14.6 | 14.7 | 15.9 | 14.6 | 14.7 | 15.9 |
| `sales_invoices` | 3 | 3 | 3 | 5.1 | 4.9 | 5.1 | 12.8 | 12.8 | 12.7 |
| `rpc/get_procurement_approval_routes` | 6 | 6 | 6 | 11.7 | 11.8 | 11.9 | 11.8 | 12 | 12.1 |
| `rpc/get_work_in_hand` | 4.3 | 4.3 | 4.3 | 9.1 | 9.2 | 9.1 | 11.7 | 11.9 | 12 |
| `rpc/get_projects_delivery` | 4 | 4 | 4 | 9.5 | 9.2 | 9.6 | 11.3 | 11.3 | 11.7 |
| `rpc/list_record_history` | 3.7 | 3.7 | 3.7 | 6.7 | 6.7 | 6.9 | 10.2 | 10 | 10.1 |
| `rpc/get_stock_on_hand_page` | 3.6 | 3.6 | 3.6 | 6.4 | 6.3 | 7.1 | 7.8 | 7.7 | 9.1 |
| `tasks` | 2 | 2 | 2 | 4.4 | 4.4 | 4.4 | 8.8 | 8.8 | 8.9 |
| `rpc/dsr_validation_queue` | 3.8 | 3.8 | 4.1 | 5.4 | 5.5 | 7.6 | 7.3 | 7.1 | 8.8 |
| `rpc/work_order_roster` | 3 | 3 | 3 | 8.4 | 8.5 | 8.5 | 8.4 | 8.5 | 8.5 |
| `rpc/billing_entry_links` | 3.4 | 3.4 | 3.4 | 8.2 | 8.2 | 8.1 | 8.2 | 8.2 | 8.1 |
| `rpc/work_order_board_progress` | 1.8 | 1.8 | 1.8 | 4.1 | 4.1 | 4.1 | 8 | 8 | 7.9 |
| `rpc/project_committed_spend` | 3.2 | 3.2 | 3.4 | 5.6 | 5.6 | 6.3 | 5.6 | 5.6 | 7.5 |
| `rpc/procurement_open_commitments` | 3.5 | 3.5 | 3.5 | 5.5 | 5.5 | 5.7 | 6.6 | 6.7 | 7.2 |
| `rpc/daily_sales_totals` | 4.6 | 4.6 | 4.5 | 6.7 | 6.7 | 5.9 | 6.7 | 6.7 | 7.1 |
| `timesheets` | 2.9 | 3 | 3 | 6.4 | 6.4 | 6.4 | 6.4 | 6.4 | 6.4 |
| `work_order_billing` | 3.3 | 3.3 | 3.3 | 5.7 | 5.7 | 5.7 | 5.9 | 5.9 | 6.1 |
| `rpc/get_project_tab_counts` | 3.9 | 3.9 | 3.9 | 5.4 | 5.4 | 5.3 | 6 | 6 | 6 |
| `rpc/my_home` | 3.7 | 3.7 | 3.7 | 5.6 | 5.7 | 5.7 | 5.6 | 5.7 | 5.7 |
| `rpc/get_stock_ledger` | 3.5 | 3.5 | 3.5 | 4.3 | 4.3 | 4.2 | 5.9 | 5.9 | 5.6 |
| `work_orders` | 3.2 | 3.2 | 3.2 | 5.5 | 5.5 | 5.5 | 5.5 | 5.5 | 5.5 |
| `rpc/my_tasks_page` | 3.1 | 3.1 | 3.1 | 5.3 | 5.4 | 5.4 | 5.3 | 5.4 | 5.4 |
| `rpc/my_home_tasks` | 3.1 | 3.1 | 3.1 | 5.2 | 5.2 | 5.2 | 5.2 | 5.2 | 5.2 |
| `purchase_orders` | 3.1 | 3.1 | 3.6 | 3.6 | 3.6 | 4.8 | 3.6 | 3.6 | 5.1 |
| `rpc/get_financial_statement_catalogue` | 3.4 | 3.4 | 3.4 | 5 | 5 | 5 | 5 | 5 | 5 |
| `expense_claims` | 2 | 2 | 2.9 | 3.4 | 3.4 | 3.7 | 3.4 | 3.4 | 4.8 |
| `rpc/shell_bootstrap` | 3.5 | 3.5 | 3.5 | 4.7 | 4.7 | 4.7 | 4.7 | 4.7 | 4.7 |
| `projects` | 1.8 | 1.8 | 1.8 | 3.2 | 3.2 | 3.3 | 4.8 | 4.7 | 4.7 |
| `rpc/billing_board` | 3.1 | 3.1 | 3.1 | 4.4 | 4.3 | 4.4 | 4.4 | 4.3 | 4.4 |
| `rpc/leave_requests_visible` | 1.8 | 1.8 | 1.8 | 3.3 | 4 | 4.1 | 3.8 | 4 | 4.1 |
| `rpc/mrq_waiting_for_me` | 3.3 | 3.3 | 3.3 | 3.9 | 3.9 | 3.9 | 3.9 | 4.1 | 4 |
| `rpc/supervisor_loan_crews` | 3.4 | 3.4 | 3.4 | 4 | 4 | 4 | 4 | 4 | 4 |
| `rpc/work_order_section_rollup` | 2.9 | 2.9 | 2.9 | 2.4 | 2.5 | 2.6 | 3.9 | 3.9 | 3.9 |
| `rpc/my_decision_standing` | 2.3 | 2.3 | 2.3 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 |
| `daily_site_reports` | 1.8 | 1.8 | 1.8 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 |
| `rpc/work_order_scope_rates` | 3.5 | 3.5 | 3.5 | 3.7 | 3.8 | 3.8 | 3.7 | 3.8 | 3.8 |
| `rpc/project_reserved_position` | 3.1 | 3.1 | 3.1 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 | 3.8 |
| `rpc/get_stock_free_reserved` | 3.3 | 3.3 | 3.3 | 3.7 | 3.7 | 3.6 | 3.7 | 3.7 | 3.6 |
| `material_requests` | 1.8 | 1.8 | 1.8 | 2.9 | 3 | 3 | 3.1 | 3.2 | 3.3 |
| `crew_members` | 1.7 | 1.7 | 1.7 | 2.7 | 2.7 | 2.7 | 3.4 | 3.5 | 3.3 |
| `rpc/phone_check_in_requests` | 3.3 | 3.3 | 3.3 | 3.2 | 3.2 | 3.2 | 3.2 | 3.2 | 3.2 |
| `expense_claim_lines` | 1.4 | 1.4 | 1.9 | 1.8 | 1.8 | 2.7 | 2.2 | 2.1 | 3.1 |
| `people` | 1.6 | 1.6 | 1.6 | 2.5 | 2.5 | 2.6 | 3 | 3.1 | 3.1 |
| `rpc/safety_work_order_days` | 1.9 | 1.9 | 2 | 2.7 | 2.7 | 2.8 | 2.8 | 2.7 | 2.8 |
| `incoming_payments` | 1.8 | 1.8 | 1.8 | 2.7 | 2.7 | 2.7 | 2.7 | 2.7 | 2.7 |
| `work_order_crews` | 1.8 | 1.8 | 1.8 | 2.3 | 2.3 | 2.3 | 2.4 | 2.5 | 2.5 |
| `rpc/get_project_budget` | 1.8 | 1.8 | 1.8 | 2.4 | 2.4 | 2.4 | 2.4 | 2.4 | 2.4 |
| `rpc/get_daily_report_steps` | 2 | 2 | 2 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 | 2.3 |
| `work_order_lines` | 1.7 | 1.7 | 1.7 | 2.4 | 2.3 | 2.3 | 2.4 | 2.3 | 2.3 |
| `rpc/stock_my_default_kept_warehouses` | 1.7 | 1.7 | 1.7 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 |
| `rpc/actor_money_projects` | 1.6 | 1.6 | 1.6 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 | 2.2 |
| `profiles` | 1.6 | 1.6 | 1.6 | 1.9 | 1.9 | 1.9 | 2.2 | 2.1 | 2.1 |
| `rpc/get_paid_receipt_months` | 1.7 | 1.7 | 1.7 | 2.1 | 2.1 | 2.1 | 2.1 | 2.1 | 2.1 |
| `rpc/count_daily_reports_by_status` | 1.6 | 1.6 | 1.6 | 2 | 1.9 | 2 | 2 | 1.9 | 2 |
| `crews` | 1.7 | 1.7 | 1.7 | 2 | 2 | 2 | 2.1 | 2.1 | 2 |
| `stock_warehouses` | 1.7 | 1.7 | 1.7 | 1.9 | 1.9 | 2 | 1.9 | 1.9 | 2 |
| `expense_claim_files` | 1.4 | 1.4 | 1.4 | 1.8 | 1.8 | 1.7 | 2.2 | 2.1 | 2 |
| `rpc/get_org_discipline_profit_enabled` | 1.7 | 1.7 | 1.7 | 2 | 2 | 2 | 2 | 2 | 2 |
| `organizations` | 1.7 | 1.7 | 1.7 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 |
| `rpc/site_checkpoints_for_day` | 1.4 | 1.5 | 1.5 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 |
| `erp_purchase_orphans` | 1.4 | 1.4 | 1.4 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 | 1.9 |
| `notifications` | 1.5 | 1.5 | 1.5 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 |
| `work_order_billing_steps` | 1.4 | 1.4 | 1.4 | 1.7 | 1.7 | 1.7 | 1.8 | 1.9 | 1.8 |
| `stock_units` | 1.6 | 1.6 | 1.6 | 1.7 | 1.7 | 1.8 | 1.7 | 1.7 | 1.8 |
| `rpc/get_built_in_roles_enabled` | 1.7 | 1.7 | 1.7 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 | 1.8 |
| `spend_approvers` | 1.5 | 1.5 | 1.5 | 1.8 | 1.9 | 1.8 | 1.8 | 1.9 | 1.8 |
| `stock_transfers` | 1.3 | 1.3 | 1.3 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 |
| `material_request_settings` | 1.6 | 1.6 | 1.6 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 |
| `stock_warehouse_keepers` | 1.6 | 1.6 | 1.6 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 |
| `rpc/org_reads_erp_ledger` | 1.6 | 1.6 | 1.6 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 | 1.7 |
| `org_payment_channel_settings` | 1.6 | 1.6 | 1.6 | 1.8 | 1.8 | 1.7 | 1.8 | 1.8 | 1.7 |
| `work_order_acceptances` | 1.3 | 1.3 | 1.3 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 |
| `work_order_closeout_items` | 1.4 | 1.4 | 1.4 | 1.5 | 1.6 | 1.6 | 1.5 | 1.6 | 1.6 |
| `external_org_bindings` | 1.5 | 1.5 | 1.5 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 | 1.6 |
| `erp_purchase_documents_linked` | 1.3 | 1.3 | 1.3 | 1.6 | 1.5 | 1.6 | 1.6 | 1.5 | 1.6 |
| `purchase_order_settings` | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 |
| `comments` | 1.4 | 1.4 | 1.4 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 | 1.5 |
| `absence_reports` | 1.3 | 1.3 | 1.3 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 | 1.4 |
| `erp_employees` | 1.4 | 1.4 | 1.4 | 1.5 | 1.5 | 1.4 | 1.5 | 1.5 | 1.4 |
| `stock_items` | 1.6 | 1.6 | 1.3 | 2 | 2 | 1.3 | 2 | 2 | 1.3 |
| `external_command_outbox` | 1.3 | 1.3 | 1.3 | 1.3 | 1.3 | 1.2 | 1.3 | 1.3 | 1.2 |
| `work_order_areas` | 1.3 | 1.3 | 1.3 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 |
| `work_order_groups` | 1.3 | 1.3 | 1.3 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 |
| `work_order_types` | 1.3 | 1.3 | 1.3 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 |
| `crew_loans` | 1.3 | 1.3 | 1.3 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 | 1.1 |
| `cost_disciplines` | 1.3 | 1.3 | 1.3 | 1 | 1 | 1 | 1 | 1 | 1 |
| `spend_approval_settings` | 1.3 | 1.3 | 1.3 | 1 | 1 | 1 | 1 | 1 | 1 |
| `org_three_way_match_settings` | 1.2 | 1.2 | 1.2 | 1 | 1 | 1 | 1 | 1 | 1 |
