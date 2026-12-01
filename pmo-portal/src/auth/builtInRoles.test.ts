import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_ROLES, ROLE_CAPABILITIES, baseLevelOf, builtInRoleName, roleHasCapability, roleSeesPrices,
} from './builtInRoles';

const sql = readFileSync(resolve(__dirname, '../../../supabase/migrations/1200_builtin_role_catalogue.sql'), 'utf8');
const sqlRoles = [...sql.matchAll(/^\('([a-z_]+)','([^']+)','(\w+)','(\w+)',(\d+),'([^']+)','([^']+)'\)[,;]$/gm)]
  .map((m) => ({ key: m[1], base: m[2], tier: m[3], functionKey: m[4], sortOrder: Number(m[5]), nameEn: m[6], nameId: m[7] }));
// The capability rows are the 1200 seed less the rows migration 1539 deletes.
const prune = readFileSync(resolve(__dirname, '../../../supabase/migrations/1539_role_capabilities_prune.sql'), 'utf8');
const pruned = [...(/delete from public\.built_in_role_capabilities\s+where capability in \(([^)]*)\)/.exec(prune)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
// Migration 2043 removes the seeded holders of the validate capability (its gate keeps today's default validators).
const validate = readFileSync(resolve(__dirname, '../../../supabase/migrations/2043_report_validation_checkpoints_expiry.sql'), 'utf8');
const unseeded = [...validate.matchAll(/^delete from public\.built_in_role_capabilities where capability = '([a-z_]+)';$/gm)].map((m) => m[1]);
const seedCaps = [...sql.matchAll(/^\('([a-z_]+)','([a-z_]+)'\)[,;]$/gm)].map((m) => [m[1], m[2]])
  .filter(([, cap]) => !pruned.includes(cap) && !unseeded.includes(cap));
// Migration 1771 adds the two billing-step rights after the seed.
const billing = readFileSync(resolve(__dirname, '../../../supabase/migrations/1771_billing_steps_capabilities.sql'), 'utf8');
const billingCaps = [...billing.matchAll(/^\('([a-z_]+)','(billing_steps_[a-z]+)'\)[,;]$/gm)].map((m) => [m[1], m[2]]);
const jobRights = readFileSync(resolve(__dirname, '../../../supabase/migrations/2822_job_role_step_rights.sql'), 'utf8');
const jobCaps = [...jobRights.matchAll(/^\('([a-z_]+)','(billing_steps_[a-z]+)'\)[,;]$/gm)].map((m) => [m[1], m[2]]);
// Migration 2823 gives the equipment officer the price right (money-visibility change, owner ruling 2026-11-28).
const vendorBill = readFileSync(resolve(__dirname, '../../../supabase/migrations/2823_vendor_bill_job_roles.sql'), 'utf8');
const vendorBillCaps = [...vendorBill.matchAll(/^\('([a-z_]+)','(sees_prices)'\)[,;]$/gm)].map((m) => [m[1], m[2]]);
// Migration 2837 adds the Lead Engineer role (one catalogue row, two capability rows).
const leadEngineer = readFileSync(resolve(__dirname, '../../../supabase/migrations/2837_lead_engineer_role.sql'), 'utf8');
const leadRoles = [...leadEngineer.matchAll(/^\('([a-z_]+)','([^']+)','(\w+)','(\w+)',(\d+),'([^']+)','([^']+)'\)[,;]$/gm)]
  .map((m) => ({ key: m[1], base: m[2], tier: m[3], functionKey: m[4], sortOrder: Number(m[5]), nameEn: m[6], nameId: m[7] }));
const leadCaps = [...leadEngineer.matchAll(/^\('([a-z_]+)','([a-z_]+)'\)[,;]$/gm)].map((m) => [m[1], m[2]]);
// Migration 2911 adds the Operational Manager role (one catalogue row, two capability rows).
const opsManager = readFileSync(resolve(__dirname, '../../../supabase/migrations/2952_operational_manager_role.sql'), 'utf8');
const opsRoles = [...opsManager.matchAll(/^\('([a-z_]+)','([^']+)','(\w+)','(\w+)',(\d+),'([^']+)','([^']+)'\)[,;]$/gm)]
  .map((m) => ({ key: m[1], base: m[2], tier: m[3], functionKey: m[4], sortOrder: Number(m[5]), nameEn: m[6], nameId: m[7] }));
const opsCaps = [...opsManager.matchAll(/^\('([a-z_]+)','([a-z_]+)'\)[,;]$/gm)].map((m) => [m[1], m[2]]);
// Migration 2912 gives the Project Administrator the price right (records a project purchase's quotes, bills and payments).
const projectAdmin = readFileSync(resolve(__dirname, '../../../supabase/migrations/2953_project_administrator_purchasing.sql'), 'utf8');
const projectAdminCaps = [...projectAdmin.matchAll(/^\('([a-z_]+)','([a-z_]+)'\)[,;]$/gm)].map((m) => [m[1], m[2]]);
const sqlCaps = [...seedCaps, ...billingCaps, ...jobCaps, ...vendorBillCaps, ...leadCaps, ...opsCaps, ...projectAdminCaps];

describe('AC-003 built-in roles: frontend table equals the database seed (migration 1200)', () => {
  it('has the same 30 roles, base levels, tiers, functions and names', () => {
    expect(sqlRoles).toHaveLength(28);
    expect(leadRoles).toHaveLength(1);
    expect(opsRoles).toHaveLength(1);
    expect([...BUILT_IN_ROLES]).toEqual([...sqlRoles, ...leadRoles, ...opsRoles]);
  });
  it('has the same capabilities', () => {
    expect(pruned).toHaveLength(5);
    expect(unseeded).toEqual(['daily_report_validate']);
    expect(sqlCaps.length).toBeGreaterThan(0);
    expect(ROLE_CAPABILITIES.map(([k, c]) => [k, c])).toEqual(sqlCaps);
  });
});

describe('AC-001/AC-002 mapping', () => {
  it('maps every key to exactly one of the five access levels', () => {
    for (const role of BUILT_IN_ROLES) {
      expect(['Executive', 'Project Manager', 'Finance', 'Engineer', 'Admin']).toContain(baseLevelOf(role.key));
    }
    expect(new Set(BUILT_IN_ROLES.map((r) => r.key)).size).toBe(30);
  });
  it('spot values and fail-closed unknowns', () => {
    expect(baseLevelOf('billing_officer')).toBe('Finance');
    expect(baseLevelOf('project_administrator')).toBe('Engineer');
    expect(baseLevelOf('administrator')).toBe('Admin');
    expect(baseLevelOf(null)).toBeNull();
    expect(baseLevelOf('nonsense')).toBeNull();
  });
  it('splits 13 managers, 15 officers, 2 field', () => {
    const count = (tier: string) => BUILT_IN_ROLES.filter((r) => r.tier === tier).length;
    expect([count('manager'), count('officer'), count('field')]).toEqual([13, 15, 2]);
  });
});

describe('AC-007/008 capabilities and prices', () => {
  it('medical documents exclude Executive', () => {
    expect(roleHasCapability('executive', 'medical_documents_view')).toBe(false);
    expect(roleHasCapability('hr_officer', 'medical_documents_view')).toBe(true);
    expect(roleHasCapability(null, 'medical_documents_view')).toBe(false);
  });
  it('people documents: HR roles and Administrator only', () => {
    for (const key of ['hr_manager', 'hr_officer', 'administrator']) expect(roleHasCapability(key, 'people_documents_view')).toBe(true);
    for (const key of ['project_manager', 'planner', 'executive']) expect(roleHasCapability(key, 'people_documents_view')).toBe(false);
  });
  it('billing steps: the survey role sees and runs them, field roles hold neither (migration 1771)', () => {
    expect(roleHasCapability('engineer', 'billing_steps_view')).toBe(true);
    expect(roleHasCapability('engineer', 'billing_steps_run')).toBe(false);
    expect(roleHasCapability('quantity_surveyor', 'billing_steps_view')).toBe(true);
    expect(roleHasCapability('quantity_surveyor', 'billing_steps_run')).toBe(true);
    expect(roleHasCapability('quality_inspector', 'billing_steps_view')).toBe(false);
    for (const key of ['foreman', 'field_user']) {
      expect(roleHasCapability(key, 'billing_steps_view')).toBe(false);
      expect(roleHasCapability(key, 'billing_steps_run')).toBe(false);
    }
    expect(roleHasCapability(null, 'billing_steps_view')).toBe(false);
  });
  it('prices: legacy (no key) sees them, field and non-purchasing officers do not', () => {
    expect(roleSeesPrices(null)).toBe(true);
    expect(roleSeesPrices('buyer')).toBe(true);
    expect(roleSeesPrices('equipment_officer')).toBe(true);
    expect(roleSeesPrices('storekeeper')).toBe(false);
    expect(roleSeesPrices('nonsense')).toBe(false);
  });
  it('AC-LEN-001 the Lead Engineer holds exactly the Engineer rows plus the price right', () => {
    const rows = (key: string) => ROLE_CAPABILITIES.filter(([k]) => k === key).map(([, c]) => c).sort();
    expect(rows('lead_engineer')).toEqual([...rows('engineer'), 'sees_prices'].sort());
    expect(roleSeesPrices('lead_engineer')).toBe(true);
    expect(roleSeesPrices('engineer')).toBe(false);
    expect(baseLevelOf('lead_engineer')).toBe('Engineer');
    expect(builtInRoleName('lead_engineer', 'en')).toBe('Lead Engineer');
    expect(builtInRoleName('lead_engineer', 'id')).toBe('Insinyur Utama');
  });
  it('AC-OPM-001 the Operational Manager is a Project Manager-level manager who sees prices', () => {
    const rows = ROLE_CAPABILITIES.filter(([k]) => k === 'operational_manager').map(([, c]) => c).sort();
    expect(rows).toEqual(['billing_steps_view', 'sees_prices']);
    expect(baseLevelOf('operational_manager')).toBe('Project Manager');
    expect(builtInRoleName('operational_manager', 'en')).toBe('Operational Manager');
    expect(builtInRoleName('operational_manager', 'id')).toBe('Manajer Operasional');
  });
  it('AC-PAR-001 the Project Administrator holds the price right; its access level is unchanged', () => {
    expect(projectAdminCaps).toEqual([['project_administrator', 'sees_prices']]);
    expect(roleSeesPrices('project_administrator')).toBe(true);
    expect(baseLevelOf('project_administrator')).toBe('Engineer');
  });
  it('names follow the language, defaulting to English', () => {
    expect(builtInRoleName('storekeeper', 'en')).toBe('Storekeeper');
    expect(builtInRoleName('storekeeper', 'id')).toBe('Penjaga Gudang');
  });
});
