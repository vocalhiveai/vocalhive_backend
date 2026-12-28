import { Injectable } from '@nestjs/common';
import {
  and,
  count,
  eq,
  inArray,
  isNull,
  adminUserRoles,
  adminUsers,
  permissions as permissionsTable,
  rolePermissions,
  roles as rolesTable,
} from '@vocalhive/db';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { KernelError } from '../../../platform/domain/errors.js';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';

export interface CreateRoleInput {
  key: string;
  name: string;
  description?: string;
  permissionKeys: string[];
}

export interface UpdateRoleInput {
  name?: string;
  description?: string;
  permissionKeys?: string[];
}

@Injectable()
export class RolesService {
  constructor(private readonly database: DatabaseService) {}

  async listRoles() {
    const rows = await this.database.db
      .select()
      .from(rolesTable)
      .where(isNull(rolesTable.deletedAt))
      .orderBy(rolesTable.key);
    const ids = rows.map((row) => row.id);
    const mappingRows = ids.length
      ? await this.database.db
          .select({ roleId: rolePermissions.roleId, key: permissionsTable.key })
          .from(rolePermissions)
          .innerJoin(permissionsTable, eq(rolePermissions.permissionId, permissionsTable.id))
          .where(inArray(rolePermissions.roleId, ids))
      : [];
    const userCountRows = ids.length
      ? await this.database.db
          .select({ roleId: adminUserRoles.roleId, value: count() })
          .from(adminUserRoles)
          .where(inArray(adminUserRoles.roleId, ids))
          .groupBy(adminUserRoles.roleId)
      : [];
    const keysByRole = new Map<string, string[]>();
    for (const mapping of mappingRows) {
      const list = keysByRole.get(mapping.roleId) ?? [];
      list.push(mapping.key);
      keysByRole.set(mapping.roleId, list);
    }
    const userCountByRole = new Map(userCountRows.map((row) => [row.roleId, Number(row.value)]));
    return rows.map((row) => ({
      id: row.id,
      key: row.key,
      name: row.name,
      description: row.description,
      isSystem: row.isSystem,
      permissionKeys: (keysByRole.get(row.id) ?? []).sort(),
      userCount: userCountByRole.get(row.id) ?? 0,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  async listPermissions() {
    const rows = await this.database.db
      .select()
      .from(permissionsTable)
      .orderBy(permissionsTable.module, permissionsTable.key);
    return rows.map((row) => ({
      id: row.id,
      key: row.key,
      module: row.module,
      description: row.description ?? '',
      isHighRisk: row.isHighRisk,
    }));
  }

  async accessReview() {
    const [roleList, permissionList, adminRows, adminRoleRows] = await Promise.all([
      this.listRoles(),
      this.listPermissions(),
      this.database.db
        .select({ id: adminUsers.id, fullName: adminUsers.fullName, email: adminUsers.email, status: adminUsers.status })
        .from(adminUsers)
        .where(isNull(adminUsers.deletedAt)),
      this.database.db
        .select({ adminUserId: adminUserRoles.adminUserId, key: rolesTable.key, name: rolesTable.name })
        .from(adminUserRoles)
        .innerJoin(rolesTable, eq(adminUserRoles.roleId, rolesTable.id)),
    ]);
    const rolesByAdmin = new Map<string, Array<{ key: string; name: string }>>();
    for (const row of adminRoleRows) {
      const list = rolesByAdmin.get(row.adminUserId) ?? [];
      list.push({ key: row.key, name: row.name });
      rolesByAdmin.set(row.adminUserId, list);
    }
    const highRiskPermissions = permissionList.filter((permission) => permission.isHighRisk);
    const highRiskKeys = new Set(highRiskPermissions.map((permission) => permission.key));
    const permissionsByRole = new Map(roleList.map((role) => [role.key, new Set(role.permissionKeys)]));
    const privilegedAdmins = adminRows
      .map((admin) => {
        const roles = rolesByAdmin.get(admin.id) ?? [];
        const highRiskKeysForAdmin = [
          ...new Set(roles.flatMap((role) => [...(permissionsByRole.get(role.key) ?? [])].filter((key) => highRiskKeys.has(key)))),
        ].sort();
        return { ...admin, roles, highRiskPermissions: highRiskKeysForAdmin };
      })
      .filter((admin) => admin.highRiskPermissions.length > 0 || admin.roles.some((role) => role.key === 'super_admin'));
    return {
      generatedAt: new Date().toISOString(),
      highRiskPermissions,
      privilegedAdmins,
      rolesWithoutUsers: roleList.filter((role) => role.userCount === 0).map((role) => ({ id: role.id, key: role.key, name: role.name })),
    };
  }

  private async resolvePermissions(actor: RequestActor, keys: string[]) {
    const unique = [...new Set(keys)];
    if (unique.length === 0) return [];
    const rows = await this.database.db.select().from(permissionsTable).where(inArray(permissionsTable.key, unique));
    const found = new Set(rows.map((row) => row.key));
    const missing = unique.filter((key) => !found.has(key));
    if (missing.length > 0) throw new KernelError('PERMISSION_NOT_FOUND', `Unknown permission: ${missing.join(', ')}`, 400);
    const highRisk = rows.filter((row) => row.isHighRisk);
    if (highRisk.length > 0 && !actor.roles.includes('super_admin')) {
      throw new KernelError('HIGH_RISK_PERMISSION_FORBIDDEN', 'Only a Super Admin can grant high-risk permissions', 403, {
        permissionKeys: highRisk.map((row) => row.key),
      });
    }
    return rows;
  }

  private async getRole(roleId: string) {
    const rows = await this.database.db
      .select()
      .from(rolesTable)
      .where(and(eq(rolesTable.id, roleId), isNull(rolesTable.deletedAt)))
      .limit(1);
    const role = rows[0];
    if (!role) throw new KernelError('ROLE_NOT_FOUND', 'Role not found', 404);
    const mappingRows = await this.database.db
      .select({ key: permissionsTable.key })
      .from(rolePermissions)
      .innerJoin(permissionsTable, eq(rolePermissions.permissionId, permissionsTable.id))
      .where(eq(rolePermissions.roleId, roleId));
    return {
      id: role.id,
      key: role.key,
      name: role.name,
      description: role.description,
      isSystem: role.isSystem,
      permissionKeys: mappingRows.map((row) => row.key).sort(),
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
    };
  }

  async createRole(actor: RequestActor, input: CreateRoleInput) {
    const key = input.key.trim().toLowerCase();
    const existing = await this.database.db.select({ id: rolesTable.id }).from(rolesTable).where(eq(rolesTable.key, key)).limit(1);
    if (existing.length > 0) throw new KernelError('ROLE_KEY_EXISTS', 'A role with this key already exists', 409);
    const permissionRows = await this.resolvePermissions(actor, input.permissionKeys);
    const roleId = await this.database.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(rolesTable)
        .values({ key, name: input.name.trim(), description: input.description?.trim() || null, isSystem: false })
        .returning({ id: rolesTable.id });
      const role = inserted[0];
      if (!role) throw new KernelError('ROLE_CREATE_FAILED', 'Role could not be created', 500);
      if (permissionRows.length > 0) {
        await tx
          .insert(rolePermissions)
          .values(permissionRows.map((permission) => ({ roleId: role.id, permissionId: permission.id })))
          .onConflictDoNothing();
      }
      return role.id;
    });
    return this.getRole(roleId);
  }

  async updateRole(actor: RequestActor, roleId: string, input: UpdateRoleInput) {
    const rows = await this.database.db
      .select()
      .from(rolesTable)
      .where(and(eq(rolesTable.id, roleId), isNull(rolesTable.deletedAt)))
      .limit(1);
    const role = rows[0];
    if (!role) throw new KernelError('ROLE_NOT_FOUND', 'Role not found', 404);
    if (role.isSystem) throw new KernelError('SYSTEM_ROLE_READONLY', 'Seeded system roles cannot be edited', 409);
    const before = await this.getRole(roleId);
    const permissionRows = input.permissionKeys !== undefined ? await this.resolvePermissions(actor, input.permissionKeys) : undefined;
    await this.database.db.transaction(async (tx) => {
      const set: { name?: string; description?: string | null; updatedAt: Date } = { updatedAt: new Date() };
      if (input.name !== undefined) set.name = input.name.trim();
      if (input.description !== undefined) set.description = input.description.trim() || null;
      await tx.update(rolesTable).set(set).where(eq(rolesTable.id, roleId));
      if (permissionRows !== undefined) {
        await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
        if (permissionRows.length > 0) {
          await tx.insert(rolePermissions).values(permissionRows.map((permission) => ({ roleId, permissionId: permission.id })));
        }
      }
    });
    return { before, role: await this.getRole(roleId) };
  }
}
