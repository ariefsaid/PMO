import { describe, vi } from 'vitest';
import * as profiles from '@/src/lib/db/profiles';
import * as spend from '@/src/lib/db/spendApprovers';
import * as users from '@/src/lib/db/adminUsers';
import * as operators from '@/src/lib/db/operators';
import * as usage from '@/src/lib/db/usage';
import * as views from '@/src/lib/db/userViews';
import * as features from '@/src/lib/db/orgFeatures';
import * as orgPlan from '@/src/lib/db/orgPlan';
import * as orgs from '@/src/lib/db/orgs';
import * as domains from '@/src/lib/db/externalDomainOwnership';
import {
  profileRepository, operatorRepository, usageRepository, userViewRepository, orgFeatureRepository,
  orgSettingsRepository, creditsRepository,
} from './admin';
import { externalDomainOwnershipRepository } from './externalDomainOwnership';
import { itDelegates } from './__tests__/delegation';

vi.mock('@/src/lib/db/profiles');
vi.mock('@/src/lib/db/spendApprovers');
vi.mock('@/src/lib/db/adminUsers');
vi.mock('@/src/lib/db/operators');
vi.mock('@/src/lib/db/usage');
vi.mock('@/src/lib/db/userViews');
vi.mock('@/src/lib/db/orgFeatures');
vi.mock('@/src/lib/db/orgPlan');
vi.mock('@/src/lib/db/orgs');
vi.mock('@/src/lib/db/externalDomainOwnership');

describe('profileRepository', () => {
  // listUsers & co live in adminUsers; the profile reads in profiles
  itDelegates(profileRepository as never, { ...profiles, ...users }, [
    ['listProjectManagers', 'listProjectManagers', []],
    ['listOrgProfiles', 'listOrgProfiles', []],
    ['listUsers', 'listUsers', []],
    ['updateUserRole', 'updateUserRole', ['u1', 'Finance']],
    ['assignUserManager', 'assignUserManager', ['u1', 'u2']],
    ['inviteUser', 'inviteUser', [{ email: 'a@b.co' }]],
    ['setUserStatus', 'setUserStatus', [{ userId: 'u1', status: 'inactive' }]],
  ]);
});

describe('operatorRepository', () => {
  itDelegates(operatorRepository as never, operators, [['isOperator', 'isOperator', []]]);
});

describe('usageRepository', () => {
  itDelegates(usageRepository as never, usage, [
    ['getOrgUsageSummary', 'getOrgUsageSummary', []],
    ['getOperatorUsageSummary', 'getOperatorUsageSummary', ['o1']],
    ['listOperatorOrgs', 'listOperatorOrgs', []],
    ['getOrgAgentRunStats', 'getOrgAgentRunStats', []],
    ['getOperatorAgentRunStats', 'getOperatorAgentRunStats', ['o1']],
  ]);
});

describe('userViewRepository', () => {
  itDelegates(userViewRepository as never, views, [
    ['list', 'listUserViews', []],
    ['get', 'getUserView', ['v1']],
    ['create', 'createUserView', [{ name: 'Mine' }]],
    ['update', 'updateUserView', ['v1', { name: 'New' }]],
    ['archive', 'archiveUserView', ['v1']],
    ['delete', 'deleteUserView', ['v1']],
  ]);
});

describe('orgFeatureRepository and credits', () => {
  itDelegates(orgFeatureRepository as never, { ...features, ...orgPlan }, [
    ['listOwn', 'listOwnResolvedFeatures', []],
    ['listForOrg', 'listOperatorResolvedFeatures', ['org-1']],
    ['listOverrides', 'listOperatorOrgOverrides', ['org-1']],
    ['getPlanCatalogue', 'getPlanCatalogue', []],
    ['getOrgPlan', 'getOrgPlan', ['org-1']],
    ['getOwnPlan', 'getOwnPlan', []],
    ['toggle', 'toggleOrgFeature', [{ feature: 'agent', enabled: true }]],
    ['clearOverride', 'clearOrgFeatureOverride', [{ orgId: 'org-1', key: 'crm' }]],
    ['setOrgPlan', 'setOrgPlan', [{ orgId: 'org-1', planId: 'starter' }]],
    ['setGlobal', 'setGlobalFeature', [{ key: 'stock', enabled: false }]],
    ['setPlanFeature', 'setPlanFeature', [{ planId: 'starter', key: 'stock', enabled: true }]],
    ['setPlanLimits', 'setPlanLimits', [{ planId: 'starter', seatLimit: 10, projectLimit: 25, aiMonthlyMessages: 300 }]],
    ['setFeedbackSurveys', 'setFeedbackSurveys', [true]],
    // Plans S4 (FR-PLN-016): the member-scoped plan projection seam.
    ['currentPlan', 'getOwnOrgPlan', []],
  ]);
  itDelegates(creditsRepository as never, features, [
    ['getOrgBalance', 'getOrgCreditBalance', ['o1']],
    ['grant', 'grantOrgCredits', [{ orgId: 'o1', amount: 5 }]],
  ]);
});

describe('orgSettingsRepository', () => {
  itDelegates(orgSettingsRepository as never, { ...orgs, ...spend }, [
    ['getWithholdingAccounts', 'getOrgWithholdingAccounts', []],
    ['setWithholdingAccounts', 'setOrgWithholdingAccounts', [{ defaultAccount: '2100 - WHT', pph23Account: null, pph42Account: null }, { old: 'A' }]],
    ['getVendorTaxAccounts', 'getOrgVendorTaxAccounts', []],
    ['setVendorTaxAccounts', 'setOrgVendorTaxAccounts', [{ ppn: 'A' }, { old: 'A' }]],
    ['getDownPaymentItem', 'getOrgDownPaymentItem', []],
    ['getProcurementGates', 'getOrgProcurementGates', []],
    ['setProcurementGates', 'setOrgProcurementGates', [{ requirePo: true }]],
    ['setDownPaymentItem', 'setOrgDownPaymentItem', ['DP', null]],
    ['getProjectNumberPattern', 'getOrgProjectNumberPattern', []],
    ['getProjectNumberTimezone', 'getOrgProjectNumberTimezone', []],
    ['setProjectNumberPattern', 'setOrgProjectNumberPattern', ['PRJ-{YY}-{NNNN}']],
    ['getProjectClassificationOptions', 'getOrgProjectClassificationOptions', []],
    ['setProjectClassificationOptions', 'setOrgProjectClassificationOptions', [['A', 'B']]],
    ['getTaxDefault', 'getOrgTaxDefault', []],
    ['setTaxDefault', 'setOrgTaxDefault', [{ rate: 11 }]],
    ['listSpendApprovers', 'listSpendApprovers', []],
    ['addSpendApprover', 'addSpendApprover', ['pr1', 'p1']],
    ['removeSpendApprover', 'removeSpendApprover', ['sa1']],
  ]);
});

describe('externalDomainOwnershipRepository', () => {
  itDelegates(externalDomainOwnershipRepository as never, domains, [
    ['listOwn', 'listOwnExternalDomainOwnership', []],
  ]);
});
