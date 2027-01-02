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

## What was corrected

Another session has `my_home_needs`, `my_waiting_for_you_count`, `approvals_inbox`, `daily_profit_projects`, `daily_profit_page` and `dsr_validation_queue`.
These are the three largest of the others that had a clear cause.

| Migration | Read | Cause | Correction |
|---|---|---|---|
| 3385 | `supervisor_loan_crews` | The right to lend was asked for each crew, and each answer asked the right of each of its work orders. | One function gives the set of crews. The right for one crew asks the same function. |
| 3386 | `work_order_dashboard_costs` | The money right is asked for each work order. The database planned its query again each time. | The list of projects with a money right keeps its plan on the connection. |
| 3387 | `management_pack_earned_billed` | All cost lines became JSON, and were then read back from JSON to add them. | The lines are added first. Only the sums become JSON. |

The purchase lists of Finance (`procurements`) are large in total, but this is ten pages of 1,000 rows for each view at 45 ms each. They were not changed.

## Before and after for each corrected read

Milliseconds of database time for one call, through the API as above. The old and the new functions were installed in turn on the same database.
Each figure is the median. The range is in brackets.

| Read | Role | Calls | Before | After | Total before, s | Total after, s |
|---|---|---|---|---|---|---|
| `supervisor_loan_crews` | site supervisor | 3.9 | 410 (383 to 454) | 3.4 (2.8 to 3.4) | 1.60 | 0.01 |
| `work_order_dashboard_costs` | project manager | 5.1 | 259 (216 to 283) | 138 (118 to 151) | 1.32 | 0.70 |
| `work_order_dashboard_costs` | executive | 1.1 | 864 (771 to 881) | 867 (821 to 922) | 0.92 | 0.92 |
| `management_pack_earned_billed` | executive | 1.1 | 2820 (2651 to 3363) | 1530 (1524 to 1556) | 3.10 | 1.68 |

- The first and the last read have three rounds, and the boards have four.
- The executive gains nothing on the boards. An executive has the right to all projects, so the corrected function is not asked. The time is the cost lines of each project.
- Planning stays at about 0.1 ms in each of these calls. This is the planning of the outer call. Planning inside a function counts as run time.

## After

This is the same list of calls as in "Before". It was measured in one run, before a part of 3386 without any gain was removed.
Other reads also differ between the two runs, up to a few tens of percent. That is noise of the machine, so use the table above to judge the correction.

Total: 71.3 s of database time for 3134 calls in two minutes, of which 1.0 s is planning.

| Read | Role | Calls | Planning, ms per call | Run, ms per call | Total, s | Share |
|---|---|---|---|---|---|---|
| `dsr_validation_queue` | site supervisor | 7.7 | 0.1 | 1397.2 | 10.78 | 15.1% |
| `approvals_inbox` | project manager | 10.1 | 0.1 | 608.8 | 6.15 | 8.6% |
| `daily_profit_projects` | finance officer | 3.2 | 0.1 | 1712.1 | 5.48 | 7.7% |
| `my_home_needs` | project manager | 7.6 | 0.1 | 583.7 | 4.42 | 6.2% |
| `my_home_needs` | administrator | 4.0 | 0.1 | 987.3 | 3.95 | 5.5% |
| `daily_profit_projects` | executive | 2.1 | 0.1 | 1711.2 | 3.65 | 5.1% |
| `procurements (list)` | finance officer | 68.8 | 1.9 | 43.5 | 3.12 | 4.4% |
| `my_home_needs` | executive | 3.2 | 0.1 | 918.9 | 2.94 | 4.1% |
| `my_home_needs` | finance officer | 3.2 | 0.1 | 867.4 | 2.78 | 3.9% |
| `my_home_needs` | site supervisor | 7.7 | 0.1 | 314.0 | 2.42 | 3.4% |
| `management_pack_earned_billed` | executive | 1.1 | 0.1 | 1766.0 | 1.88 | 2.6% |
| `daily_profit_page` | project manager | 5.1 | 0.1 | 356.3 | 1.80 | 2.5% |
| `approvals_inbox` | finance officer | 3.2 | 0.1 | 504.3 | 1.61 | 2.3% |
| `daily_profit_page` | finance officer | 3.2 | 0.1 | 474.7 | 1.52 | 2.1% |
| `my_home` | field user | 264.0 | 0.1 | 4.5 | 1.21 | 1.7% |
| `my_home_needs` | storekeeper | 4.0 | 0.1 | 246.5 | 0.99 | 1.4% |
| `daily_profit_page` | executive | 2.1 | 0.1 | 451.3 | 0.96 | 1.4% |
| `work_order_dashboard_costs` | executive | 1.1 | 0.1 | 832.2 | 0.89 | 1.2% |
| `daily_profit_projects` | project manager | 5.1 | 0.1 | 165.3 | 0.84 | 1.2% |
| `work_order_dashboard_costs` | project manager | 5.1 | 0.1 | 159.8 | 0.81 | 1.1% |
| `get_expense_claim_approval_routes` | project manager | 5.1 | 0.2 | 155.9 | 0.79 | 1.1% |
| `payment_list_detail` | finance officer | 3.2 | 0.1 | 225.5 | 0.72 | 1.0% |
| `payment_list_index` | finance officer | 1.6 | 0.1 | 375.2 | 0.60 | 0.8% |
| `payment_list_index` | executive | 1.1 | 0.1 | 463.2 | 0.49 | 0.7% |
| `daily_profit_day` | project manager | 2.5 | 0.1 | 184.1 | 0.47 | 0.7% |
| `my_home` | foreman | 180.0 | 0.1 | 2.4 | 0.43 | 0.6% |
| `payment_request_fast_track_bills` | finance officer | 4.8 | 0.1 | 79.2 | 0.38 | 0.5% |
| `payment_requests_list` | finance officer | 1.6 | 0.1 | 229.2 | 0.37 | 0.5% |
| `daily_profit_day` | finance officer | 1.6 | 0.1 | 202.2 | 0.32 | 0.5% |
| `get_expense_claim_approval_routes` | finance officer | 1.6 | 0.2 | 189.4 | 0.30 | 0.4% |
| `daily_profit_left_out` | finance officer | 1.6 | 0.1 | 188.8 | 0.30 | 0.4% |
| `procurements (list)` | project manager | 17.7 | 4.1 | 11.9 | 0.28 | 0.4% |

## The same call twice

The built app sends no call twice on the eleven recorded screens that were checked. The repeats were in the recording only.
They are removed from `load-mix-routes.json`, and `scripts/perf-load-mix.test.mjs` refuses a new one. So no screen was changed.
The next load run therefore sends fewer `notifications` calls: 444 in place of 888. Do not compare its count of failed calls with an earlier run.

## Proof that the answers are the same

- Up to two people of each kind of role, 24 in each of two organisations, asked eight reads with the old and with the new functions. That is 384 pairs as text, which includes the order. There were 0 differences.
- 76 of the 384 pairs are refusals, and they are the same refusals.
- The second organisation is a copy of the first. It has no daily site reports, because the copy could not take them.
- Supervisors lend no crew in this data. So 45 supervisors in each organisation were also given crews in a transaction that was rolled back. There were 0 differences, with 214 and 216 crews that may be lent.
- In the lines without a record, the finance report had no fixed order for lines that tie. 3387 gives them one. The figures and the other lines keep their order.

Memory that the connection keeps after two calls:

| Read | Role | Before, MB | After, MB |
|---|---|---|---|
| `management_pack_earned_billed` | executive | 12.06 | 12.06 |
| `work_order_dashboard_costs` | executive | 10.70 | 10.70 |
| `work_order_dashboard_costs` | project manager | 9.17 | 9.26 |
| `supervisor_loan_crews` | site supervisor | 1.61 | 1.68 |

## What is left

- The cost lines of each project (`work_order_cost_amounts`) are now the largest part of the finance report and of the executive boards. The daily profit reads use them too, so they belong with that work.
- The load run with 100 people was not repeated, so the number of failed calls after this change is not known.
