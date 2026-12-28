import { inArray, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import {
  aiModels,
  aiProviders,
  appSettings,
  distributionStores,
  feeRules as feeRulesTable,
  giftCategories,
  permissions as permissionsTable,
  reportDefinitions as reportDefinitionsTable,
  rolePermissions,
  roles as rolesTable,
  subscriptionPlans,
} from '../schema/index.js';
import {
  aiProviderSeeds,
  distributionStoreSeeds,
  feeRules,
  giftCategoryNames,
  permissions,
  reportDefinitions,
  roles,
  subscriptionPlanSeeds,
} from './reference-data.js';

export interface ReferenceSeedResult {
  roles: number;
  permissions: number;
  rolePermissions: number;
  reportDefinitions: number;
  feeRules: number;
  giftCategories: number;
  aiProviders: number;
  aiModels: number;
  subscriptionPlans: number;
  distributionStores: number;
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

/**
 * Seed or refresh reference data. Safe to run repeatedly.
 * Code-defined definitions (roles, permissions, role-permission matrix) are kept in sync.
 * Admin-editable catalogues (fee rules, plans, stores, categories, providers) are only inserted
 * when missing, so a re-run never resets values changed in the console.
 */
export async function seedReferenceData(db: Database): Promise<ReferenceSeedResult> {
  // Roles: insert missing seeded roles only (names may be edited in the console).
  await db
    .insert(rolesTable)
    .values(roles.map((role) => ({ key: role.key, name: role.name, description: role.description, isSystem: true })))
    .onConflictDoNothing();

  const seededRoleRows = await db
    .select()
    .from(rolesTable)
    .where(inArray(rolesTable.key, roles.map((role) => role.key)));
  const roleIdByKey = new Map(seededRoleRows.map((row) => [row.key, row.id]));

  // Permissions: insert or update so permission keys and high-risk flags stay in sync with code.
  await db
    .insert(permissionsTable)
    .values(
      permissions.map((permission) => ({
        key: permission.key,
        module: permission.module,
        description: permission.description,
        isHighRisk: permission.isHighRisk ?? false,
      })),
    )
    .onConflictDoUpdate({
      target: permissionsTable.key,
      set: {
        module: sql`excluded.module`,
        description: sql`excluded.description`,
        isHighRisk: sql`excluded.is_high_risk`,
      },
    });

  const permissionRows = await db.select().from(permissionsTable);
  const permissionIdByKey = new Map(permissionRows.map((row) => [row.key, row.id]));

  // Role-permission matrix: replace mappings for the seeded roles only. Custom roles are untouched.
  const seededRoleIds = [...roleIdByKey.values()];
  if (seededRoleIds.length > 0) {
    await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, seededRoleIds));
  }
  const mappingRows: Array<{ roleId: string; permissionId: string }> = [];
  for (const role of roles) {
    const roleId = roleIdByKey.get(role.key);
    if (!roleId) continue;
    for (const permission of permissions) {
      if (!role.selects(permission)) continue;
      const permissionId = permissionIdByKey.get(permission.key);
      if (permissionId) mappingRows.push({ roleId, permissionId });
    }
  }
  if (mappingRows.length > 0) {
    await db.insert(rolePermissions).values(mappingRows).onConflictDoNothing();
  }

  // Report definitions (admin-editable metadata: insert missing only).
  await db
    .insert(reportDefinitionsTable)
    .values(
      reportDefinitions.map((report, index) => ({
        key: report.key,
        name: report.name,
        description: report.description,
        category: report.category,
        sortOrder: index,
        formats: { csv: true, pdf: true },
      })),
    )
    .onConflictDoNothing();

  // Fee rules and coin prices (editable in admin: insert missing only).
  await db
    .insert(feeRulesTable)
    .values(
      feeRules.map((rule) => ({
        key: rule.key,
        name: rule.name,
        category: rule.category,
        coinAmount: rule.coinAmount ?? null,
        amountMinor: rule.amountMinor ?? null,
        ratePercent: rule.ratePercent ?? null,
        currency: rule.currency ?? 'NGN',
        description: rule.description,
        isActive: true,
      })),
    )
    .onConflictDoNothing();

  // Gift categories (8)
  await db
    .insert(giftCategories)
    .values(giftCategoryNames.map((name, index) => ({ name, slug: slugify(name), sortOrder: index, isActive: true })))
    .onConflictDoNothing();

  // AI providers and models (insert missing only).
  await db
    .insert(aiProviders)
    .values(
      aiProviderSeeds.map((provider) => ({
        key: provider.key,
        name: provider.name,
        status: provider.status,
        baseUrl: provider.baseUrl,
        metadata: provider.metadata,
      })),
    )
    .onConflictDoNothing();
  const providerRows = await db
    .select()
    .from(aiProviders)
    .where(inArray(aiProviders.key, aiProviderSeeds.map((provider) => provider.key)));
  const providerIdByKey = new Map(providerRows.map((row) => [row.key, row.id]));
  const modelRows: Array<{ providerId: string; key: string; name: string; kind: string; status: string; sortOrder: number }> = [];
  for (const provider of aiProviderSeeds) {
    const providerId = providerIdByKey.get(provider.key);
    if (!providerId) continue;
    for (const [index, modelKey] of provider.models.entries()) {
      modelRows.push({ providerId, key: modelKey, name: modelKey, kind: 'music', status: 'active', sortOrder: index });
    }
  }
  if (modelRows.length > 0) {
    await db.insert(aiModels).values(modelRows).onConflictDoNothing();
  }

  // Subscription plans (insert missing only).
  await db
    .insert(subscriptionPlans)
    .values(
      subscriptionPlanSeeds.map((plan, index) => ({
        key: plan.key,
        name: plan.name,
        description: plan.description,
        priceMinor: plan.priceMinor,
        interval: plan.interval,
        trialDays: plan.trialDays,
        features: plan.features,
        status: 'published',
        sortOrder: index,
      })),
    )
    .onConflictDoNothing();

  // Distribution stores (insert missing only; admin can disable or edit lead times later).
  await db
    .insert(distributionStores)
    .values(
      distributionStoreSeeds.map((store, index) => ({
        key: store.key,
        name: store.name,
        leadTimeDays: store.leadTimeDays,
        sortOrder: index,
        enabled: true,
      })),
    )
    .onConflictDoNothing();

  // Initial app settings (the Installation Wizard completes the rest).
  await db
    .insert(appSettings)
    .values([
      { key: 'installed', value: false },
      { key: 'platform_name', value: 'VocalHive' },
      { key: 'default_currency', value: 'NGN' },
      { key: 'default_timezone', value: 'Africa/Lagos' },
    ])
    .onConflictDoNothing();

  return {
    roles: roleIdByKey.size,
    permissions: permissionRows.length,
    rolePermissions: mappingRows.length,
    reportDefinitions: reportDefinitions.length,
    feeRules: feeRules.length,
    giftCategories: giftCategoryNames.length,
    aiProviders: providerIdByKey.size,
    aiModels: modelRows.length,
    subscriptionPlans: subscriptionPlanSeeds.length,
    distributionStores: distributionStoreSeeds.length,
  };
}
