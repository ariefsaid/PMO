# The reads that take the most database time (2 January 2027)

With 100 people on a small server, most failed calls are short reads: `notifications`, `my_home` and `absence_reports`.
This page shows which reads hold the three API connections while those short reads wait.

## Cause

The short reads are not slow. Alone, `notifications` takes 0.6 ms, `absence_reports` 0.7 ms and `my_home` 2.5 ms of database time.
All three together are 2.5% of the total. They fail because long reads hold the connections.

## How it was measured

- The data and the database settings are those of `scripts/perf/limited-server.sh`. The memory limit of 320 MB was not applied, because this machine has version 1 of the Linux control groups.
- The number of calls comes from `load-mix-routes.json` and the roles, screens and think times of `load-mix.mjs`: 100 people for two minutes, after their first screen.
- Each call ran alone through the API, as the role that sends it, on one connection. Two calls came first, then the mean of three calls was taken from `pg_stat_statements`.
- "Run" includes about 0.25 ms to set the role and the rights of each call.

## Before

Total: 76.1 s of database time for 3134 calls in two minutes, of which 1.0 s is planning.

| Read | Role | Calls | Planning, ms per call | Run, ms per call | Total, s | Share |
|---|---|---|---|---|---|---|
| `dsr_validation_queue` | site supervisor | 7.7 | 0.1 | 1439.9 | 11.11 | 14.6% |
| `daily_profit_projects` | finance officer | 3.2 | 0.8 | 1805.0 | 5.78 | 7.6% |
| `approvals_inbox` | project manager | 10.1 | 0.1 | 501.5 | 5.07 | 6.7% |
| `my_home_needs` | project manager | 7.6 | 0.1 | 597.1 | 4.53 | 5.9% |
| `daily_profit_projects` | executive | 2.1 | 0.2 | 1957.8 | 4.18 | 5.5% |
| `my_home_needs` | administrator | 4.0 | 0.1 | 1019.0 | 4.08 | 5.4% |
| `my_home_needs` | executive | 3.2 | 0.1 | 1057.8 | 3.39 | 4.4% |
| `management_pack_earned_billed` | executive | 1.1 | 0.1 | 3155.1 | 3.37 | 4.4% |
| `procurements (list)` | finance officer | 68.8 | 1.9 | 45.0 | 3.23 | 4.2% |
| `my_home_needs` | finance officer | 3.2 | 0.1 | 854.3 | 2.73 | 3.6% |
| `my_home_needs` | site supervisor | 7.7 | 0.1 | 348.2 | 2.69 | 3.5% |
| `supervisor_loan_crews` | site supervisor | 3.9 | 0.1 | 490.5 | 1.89 | 2.5% |
| `approvals_inbox` | finance officer | 3.2 | 0.1 | 588.7 | 1.88 | 2.5% |
| `daily_profit_page` | finance officer | 3.2 | 0.1 | 462.1 | 1.48 | 1.9% |
| `daily_profit_page` | project manager | 5.1 | 0.1 | 284.0 | 1.44 | 1.9% |
| `work_order_dashboard_costs` | project manager | 5.1 | 0.1 | 279.3 | 1.41 | 1.9% |
| `work_order_dashboard_costs` | executive | 1.1 | 0.1 | 1222.2 | 1.30 | 1.7% |
| `daily_profit_page` | executive | 2.1 | 0.1 | 503.0 | 1.07 | 1.4% |
| `my_home_needs` | storekeeper | 4.0 | 0.1 | 241.4 | 0.97 | 1.3% |
| `payment_list_detail` | finance officer | 3.2 | 0.1 | 266.4 | 0.85 | 1.1% |
| `daily_profit_projects` | project manager | 5.1 | 0.1 | 158.9 | 0.80 | 1.1% |
| `payment_list_index` | finance officer | 1.6 | 0.1 | 494.2 | 0.79 | 1.0% |
| `my_home` | field user | 264.0 | 0.1 | 2.4 | 0.64 | 0.8% |
| `daily_profit_day` | project manager | 2.5 | 0.1 | 216.2 | 0.55 | 0.7% |
| `get_expense_claim_approval_routes` | project manager | 5.1 | 0.1 | 101.8 | 0.52 | 0.7% |
| `my_home` | foreman | 180.0 | 0.1 | 2.3 | 0.42 | 0.6% |
| `daily_profit_day` | finance officer | 1.6 | 0.6 | 257.8 | 0.41 | 0.5% |
| `payment_list_index` | executive | 1.1 | 0.1 | 351.4 | 0.37 | 0.5% |
| `payment_request_fast_track_bills` | finance officer | 4.8 | 0.1 | 75.4 | 0.36 | 0.5% |
| `get_stock_on_hand_page` | storekeeper | 12.0 | 0.1 | 29.1 | 0.35 | 0.5% |
| `payment_requests_list` | finance officer | 1.6 | 0.1 | 210.3 | 0.34 | 0.4% |
| `notifications (list)` | field user | 528.0 | 0.2 | 0.4 | 0.31 | 0.4% |

## Finance report read

The read of the Finance report sums is measured but not changed in this batch.
