# Lead Engineer built-in role

## Scope

In scope: one new built-in role, `lead_engineer` (English "Lead Engineer", Bahasa "Insinyur Utama"): Engineer access level, project control function, officer tier. It holds every right the Engineer role holds, plus the price right, so it can check a draft work order's contract lines against the rate catalogue (*daftar tarif*) in an organisation that hides prices.
Out of scope: any change to the Engineer role (it still sees no rates while prices are hidden); BOQ and revenue figures (outside the hide-prices rule); a rate-catalogue write right.

## Requirements

- FR-LEN-001: The system shall provide a built-in role `lead_engineer` with base level Engineer, tier officer, function project control, and default English and Bahasa Indonesia names.
- FR-LEN-002: The Lead Engineer shall hold every capability row the Engineer role holds, so the two stay identical, and every fixed rule written against the engineer key shall admit a Lead Engineer; no other role gains anything. Role lists an organisation configures (the billing step owner, the close-out owner, approval and material-request job-role steps, roles that may order, attendance and daily-report lists) do not inherit: they must name Lead Engineer itself.
- FR-LEN-003: **Money-visibility change for every organisation:** the Lead Engineer holds the price right (`sees_prices`). Where an organisation hides prices from requesters, a Lead Engineer is shown rates (contract line and rate catalogue) and an Engineer is not; with hide-prices off nothing changes.
- FR-LEN-004: If a person of another organisation asks for these rates, then the system shall refuse, whatever the role.

## Acceptance

- AC-LEN-001: Given the catalogue, then `lead_engineer` exists with the stated base level, tier, function and names, and its capability rows are the Engineer's rows plus `sees_prices`; the Engineer's rows are unchanged. (pgTAP 2837, unit `builtInRoles.test.ts`)
- AC-LEN-002: Given a Lead Engineer, when they capture a draft work order or open an engineer-only screen, then it is allowed as for an Engineer; given a Planner or any other role, then it is still refused. (pgTAP 2837, unit `policy.jobRoleRights.test.ts`)
- AC-LEN-003: Given an organisation that hides prices, when a Lead Engineer reads the rate catalogue, then the real rate is returned; when an Engineer, a Planner, or a Lead Engineer of another organisation does, then no rate is returned. (pgTAP 2837)
- AC-LEN-004: Given an organisation that hides prices and a Lead Engineer signed in on the screen, when they open a draft work order, then the rate catalogue shows the real rate, and a check comment recorded on their task is still there after a reload. (e2e `JOB-LEN-lead-engineer-checks-rates.spec.ts`)
