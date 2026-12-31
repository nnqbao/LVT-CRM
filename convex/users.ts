import {
  createAccount,
  getAuthSessionId,
  getAuthUserId,
  invalidateSessions,
  modifyAccountCredentials,
  retrieveAccount,
} from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { canCreateAssignments, isTeamLeadLevel } from "./assignmentPolicy";
import { loadUnitLeads } from "./unitRoster";
import { isDutyWeekReviewer } from "./dutyApproval";
import {
  activePositionLevel,
  adminPermissionOrThrow,
  authUserIdOrThrow,
  currentUserOrThrow,
  isNannyRole,
  isOperationalManagerRole,
  isSystemRole,
  normalizeEmail,
  resolveUserMenuAccess,
  SYSTEM_ROLES,
  ASSIGNABLE_ROLES,
  NANNY_ROLE_RETIRED,
} from "./lib";
import { publicSessionUser } from "./userAvatarPolicy";
import { syncDutiesForUnit } from "./unitRoster";
import { loginIdErrorForRole, isLoginUsername } from "./loginId";
import { assertGenderFitsClasses } from "./boardingMeals";
import { canReadFeedback, canSeeFeedbackMenu } from "./feedbackPolicy";
import { canReadRegister, canWriteRegister } from "./officeRegisterPolicy";
import { sharedEntryIdsFor } from "./officeRegister";
import { canSeeAiSettings } from "./ai";
import { canReadRecords, canWriteRecords } from "./publicRecordsPolicy";

const userArgs = {
  email: v.string(),
  name: v.string(),
  role: v.string(),
  departmentId: v.optional(v.string()),
  permissionGroupId: v.optional(v.string()),
  positionId: v.optional(v.string()),
  /** "nam" | "nu"; omitted = unchanged. */
  gender: v.optional(v.string()),
  /** Phòng ban and chức vụ there; omitted = unchanged (units.setUserUnits). */
  units: v.optional(v.array(v.object({ unitId: v.string(), role: v.union(v.literal("member"), v.literal("deputy"), v.literal("head")) }))),
};

const isGender = (value: string) => value === "nam" || value === "nu";

function cleanUserInput(args: {
  email: string;
  name: string;
  role: string;
  departmentId?: string;
  permissionGroupId?: string;
  positionId?: string;
  gender?: string;
}) {
  const name = args.name.trim();
  const email = normalizeEmail(args.email);
  const role = args.role.trim();
  // Bảo mẫu: no Tổ chuyên môn, chức vụ or nhóm quyền (fixed Nghiệp vụ bán trú access, lib.resolveUserMenuAccess).
  const departmentId = isNannyRole(role) ? undefined : args.departmentId?.trim() || undefined;
  const positionId = isNannyRole(role) ? undefined : args.positionId?.trim() || undefined;
  if (!name || name.length > 120) throw new Error("INVALID_NAME");
  if (!isSystemRole(role)) throw new Error("INVALID_ROLE");
  const permissionGroupId =
    role === "user" ? args.permissionGroupId?.trim() || undefined : undefined;
  // Bảo mẫu: tên đăng nhập instead of email (loginId.ts). Stored in the same `email` field.
  const loginError = loginIdErrorForRole(email, isNannyRole(role));
  // ConvexError so the code reaches the form (self-hosted Convex masks plain errors as "Server Error").
  if (loginError) throw new ConvexError(loginError);
  if (args.gender && !isGender(args.gender)) throw new ConvexError("INVALID_GENDER");
  return { name, email, role, departmentId, permissionGroupId, positionId, gender: args.gender || undefined };
}

const MIN_PASSWORD_LENGTH = 8;
const FORGOT_PASSWORD_COOLDOWN_MS = 5 * 60 * 1000;

function assertPasswordLength(password: string, code = "PASSWORD_TOO_SHORT") {
  if (!password || password.length < MIN_PASSWORD_LENGTH) throw new Error(code);
}

async function assertCurrentPassword(ctx: any, email: string, currentPassword: string) {
  assertPasswordLength(currentPassword, "CURRENT_PASSWORD_INVALID");
  try {
    const retrieved = await retrieveAccount(ctx, {
      provider: "password",
      account: { id: normalizeEmail(email), secret: currentPassword },
    });
    if (retrieved === null) throw new Error("CURRENT_PASSWORD_INVALID");
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    if (
      raw.includes("CURRENT_PASSWORD_INVALID") ||
      raw.includes("InvalidSecret") ||
      raw.includes("InvalidAccountId")
    ) {
      throw new Error("CURRENT_PASSWORD_INVALID");
    }
    throw error;
  }
}

function randomTemporaryPassword(length = 12): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i]! % alphabet.length]!;
  }
  return out;
}

async function auditBestEffort(
  ctx: { runMutation: (ref: any, args: any) => Promise<any> },
  entry: {
    actorUserId: string;
    action: string;
    targetUserId?: string;
    targetEmail?: string;
    details?: string;
  },
) {
  try {
    await ctx.runMutation(internal.users.audit, entry);
  } catch {
    /* An audit outage must not conceal the primary operation result. */
  }
}

export const current = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    return await ctx.db.get(userId);
  },
});

/** Session payload for navigation: user + resolved menu access + related labels. */
export const sessionContext = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    if (!user) return null;

    const menuAccess = await resolveUserMenuAccess(ctx, user);
    const [departments, groups, positions] = await Promise.all([
      ctx.db.query("departments").collect(),
      ctx.db.query("permissionGroups").collect(),
      ctx.db.query("positions").collect(),
    ]);

    const department = user.departmentId
      ? departments.find((d) => d._id === user.departmentId)
      : undefined;
    const permissionGroup = user.permissionGroupId
      ? groups.find((g) => g._id === user.permissionGroupId)
      : undefined;
    const position = user.positionId
      ? positions.find((p) => p._id === user.positionId)
      : undefined;

    const isUnitLeader = (await loadUnitLeads(ctx, String(user._id))).length > 0;
    return {
      user: publicSessionUser(user as unknown as Record<string, unknown>),
      isAdmin: user.role === "admin",
      isModerator: user.role === "moderator",
      isOperationalManager: isOperationalManagerRole(user.role),
      menuAccess,
      department: department
        ? { _id: department._id, name: department.name, code: department.code }
        : null,
      permissionGroup: permissionGroup
        ? { _id: permissionGroup._id, name: permissionGroup.name }
        : null,
      position: position
        ? { _id: position._id, name: position.name, level: position.level, code: position.code }
        : null,
      // UX hints only; duties mutations re-check both on the server.
      canCreateDuties: canCreateAssignments(user.role, activePositionLevel(user, positions)) || isUnitLeader,
      isTeamLead: !isOperationalManagerRole(user.role) && isTeamLeadLevel(activePositionLevel(user, positions)),
      isDutyReviewer: isDutyWeekReviewer(user, activePositionLevel(user, positions)),
      // Góp ý (convex/feedback.ts re-checks): menu for BGH 4–5★ + admin, content for BGH only.
      canSeeFeedback: canSeeFeedbackMenu({ ...user, level: activePositionLevel(user, positions) }),
      canReadFeedback: canReadFeedback({ ...user, level: activePositionLevel(user, positions) }),
      // Sổ văn bản (convex/officeRegister.ts re-checks): văn thư write, BGH read.
      canReadRegister: canReadRegister({ ...user, level: activePositionLevel(user, positions) }),
      canWriteRegister: canWriteRegister({ ...user, level: activePositionLevel(user, positions) }),
      // Văn bản được chia sẻ (góp ý tập huấn 2026-12-21): opens Sổ văn bản with only the shared list.
      hasSharedRegister: (await sharedEntryIdsFor(ctx, user)).size > 0,
      // Thiết lập AI (convex/ai.ts re-checks): Super Admin emails only.
      canSeeAiSettings: canSeeAiSettings(user),
      // Trưởng / Phó phòng of an active Phòng ban (work.ts and duties.ts re-check loadUnitLeads on every write).
      isUnitLeader,
      // Hồ sơ công khai (convex/publicRecords.ts re-checks): văn thư write, every staff member reads.
      canReadRecords: canReadRecords(user),
      canWriteRecords: canWriteRecords(user),
    };
  },
});

export const bootstrap = query({
  args: {},
  handler: async (ctx) => {
    const { user } = await adminPermissionOrThrow(ctx, "users:read");
    const [users, departments, permissionGroups, positions, units, unitMembers] = await Promise.all([
      ctx.db.query("users").collect(),
      ctx.db.query("departments").collect(),
      ctx.db.query("permissionGroups").collect(),
      ctx.db.query("positions").collect(),
      ctx.db.query("units").collect(),
      ctx.db.query("unitMembers").collect(),
    ]);
    return {
      units: units
        .filter((unit) => unit.active)
        .sort((a, b) => a.name.localeCompare(b.name, "vi"))
        .map((unit) => ({
          _id: unit._id,
          name: unit.name,
          headUserId: unit.headUserId || "",
          deputyUserIds: unit.deputyUserIds || [],
          memberUserIds: unitMembers.filter((row) => String(row.unitId) === String(unit._id)).map((row) => String(row.userId)),
        })),
      currentUser: user,
      users,
      departments,
      permissionGroups,
      positions,
      systemRoles: ASSIGNABLE_ROLES,
    };
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    await adminPermissionOrThrow(ctx, "users:read");
    return await ctx.db.query("users").collect();
  },
});

export const requireAdmin = internalQuery({
  args: { permission: v.string() },
  handler: async (ctx, args) => (await adminPermissionOrThrow(ctx, args.permission)).user._id,
});

export const requireCurrentUser = internalQuery({
  args: {},
  handler: async (ctx) => currentUserOrThrow(ctx),
});

export const commitOwnAvatar = internalMutation({
  args: {
    storageId: v.id("_storage"),
    fileName: v.string(),
    contentType: v.string(),
    fileSize: v.number(),
    checksum: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await currentUserOrThrow(ctx);
    const now = Date.now();
    const previousId = user.avatarStorageId;
    await ctx.db.patch(user._id, {
      avatarStorageId: args.storageId,
      avatarFileName: args.fileName,
      avatarContentType: args.contentType,
      avatarSize: args.fileSize,
      avatarChecksum: args.checksum,
      avatarUpdatedAt: now,
      updatedAt: now,
      updatedBy: String(user._id),
    });
    return { previousId: previousId ?? null, avatarVersion: args.checksum };
  },
});

export const byId = internalQuery({
  args: { id: v.id("users") },
  handler: async (ctx, args) => {
    await adminPermissionOrThrow(ctx, "users:read");
    return await ctx.db.get(args.id);
  },
});

export const byEmail = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const email = normalizeEmail(args.email);
    return await ctx.db.query("users").withIndex("email", (q) => q.eq("email", email)).unique();
  },
});

export const currentForPasswordChange = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => await ctx.db.get(args.userId),
});

export const hasActiveAdmin = internalQuery({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").collect();
    return users.some((user) => user.role === "admin" && user.status === "active");
  },
});

/** Refuse disable/delete/demote when this is the last active administrator. */
export const assertNotLastActiveAdmin = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const target = await ctx.db.get(args.userId);
    if (!target || target.role !== "admin" || target.status !== "active") return true;
    const others = (await ctx.db.query("users").collect()).some(
      (user) => user.role === "admin" && user.status === "active" && user._id !== args.userId,
    );
    if (!others) throw new Error("LAST_ACTIVE_ADMIN");
    return true;
  },
});

export const assertRoleAndAssignments = internalQuery({
  args: {
    role: v.string(),
    departmentId: v.optional(v.string()),
    permissionGroupId: v.optional(v.string()),
    positionId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!isSystemRole(args.role)) throw new Error("INVALID_ROLE");
    if (args.departmentId) {
      const department = (await ctx.db.query("departments").collect()).find(
        (item) => item._id === args.departmentId,
      );
      if (!department?.active) throw new Error("INVALID_DEPARTMENT");
    }
    if (args.permissionGroupId) {
      const group = (await ctx.db.query("permissionGroups").collect()).find(
        (item) => item._id === args.permissionGroupId,
      );
      if (!group?.active) throw new Error("INVALID_PERMISSION_GROUP");
    }
    if (args.positionId) {
      const position = (await ctx.db.query("positions").collect()).find(
        (item) => item._id === args.positionId,
      );
      if (!position?.active) throw new Error("INVALID_POSITION");
    }
    return true;
  },
});

/** @deprecated Prefer assertRoleAndAssignments; kept for internal callers during migration. */
export const assertRoleAndDepartment = internalQuery({
  args: { role: v.string(), departmentId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!isSystemRole(args.role)) throw new Error("INVALID_ROLE");
    if (args.departmentId) {
      const department = (await ctx.db.query("departments").collect()).find(
        (item) => item._id === args.departmentId,
      );
      if (!department?.active) throw new Error("INVALID_DEPARTMENT");
    }
    return true;
  },
});

export const clearLoginLock = internalMutation({
  args: { id: v.id("users"), actorUserId: v.string() },
  handler: async (ctx, args) => {
    const target = await ctx.db.get(args.id);
    if (!target) return;
    if (!target.loginLockedAt && !target.failedLoginCount && !target.failedLoginWindowStart) {
      return;
    }
    await ctx.db.patch(args.id, {
      loginLockedAt: undefined,
      failedLoginCount: undefined,
      failedLoginWindowStart: undefined,
      updatedBy: args.actorUserId,
      updatedAt: Date.now(),
    });
  },
});

export const patchById = internalMutation({
  args: {
    id: v.id("users"),
    actorUserId: v.string(),
    email: v.optional(v.string()),
    role: v.optional(v.string()),
    departmentId: v.optional(v.union(v.string(), v.null())),
    permissionGroupId: v.optional(v.union(v.string(), v.null())),
    positionId: v.optional(v.union(v.string(), v.null())),
    name: v.optional(v.string()),
    gender: v.optional(v.string()),
    status: v.optional(v.string()),
    mustChangePassword: v.optional(v.boolean()),
    lastPasswordResetAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { id, actorUserId, ...raw } = args;
    const patch: Record<string, unknown> = {};

    if (raw.email !== undefined) {
      const email = normalizeEmail(raw.email);
      const duplicate = await ctx.db
        .query("users")
        .withIndex("email", (q) => q.eq("email", email))
        .unique();
      if (duplicate && duplicate._id !== id) throw new ConvexError("EMAIL_TAKEN");
      patch.email = email;
    }
    if (raw.role !== undefined) {
      if (!isSystemRole(raw.role)) throw new Error("INVALID_ROLE");
      patch.role = raw.role;
    }
    if (raw.name !== undefined) patch.name = raw.name;
    if (raw.gender !== undefined) {
      await assertGenderFitsClasses(ctx, String(id), raw.gender);
      patch.gender = raw.gender;
    }
    if (raw.status !== undefined) patch.status = raw.status;
    if (raw.mustChangePassword !== undefined) patch.mustChangePassword = raw.mustChangePassword;
    if (raw.lastPasswordResetAt !== undefined) patch.lastPasswordResetAt = raw.lastPasswordResetAt;

    if (raw.departmentId !== undefined) {
      if (raw.departmentId === null || raw.departmentId === "") {
        patch.departmentId = undefined;
      } else {
        const department = (await ctx.db.query("departments").collect()).find(
          (item) => item._id === raw.departmentId,
        );
        if (!department?.active) throw new Error("INVALID_DEPARTMENT");
        patch.departmentId = raw.departmentId;
      }
    }
    if (raw.permissionGroupId !== undefined) {
      if (raw.permissionGroupId === null || raw.permissionGroupId === "") {
        patch.permissionGroupId = undefined;
      } else {
        const group = (await ctx.db.query("permissionGroups").collect()).find(
          (item) => item._id === raw.permissionGroupId,
        );
        if (!group?.active) throw new Error("INVALID_PERMISSION_GROUP");
        patch.permissionGroupId = raw.permissionGroupId;
      }
    }
    if (raw.positionId !== undefined) {
      if (raw.positionId === null || raw.positionId === "") {
        patch.positionId = undefined;
      } else {
        const position = (await ctx.db.query("positions").collect()).find(
          (item) => item._id === raw.positionId,
        );
        if (!position?.active) throw new Error("INVALID_POSITION");
        patch.positionId = raw.positionId;
      }
    }

    const current = await ctx.db.get(id);
    const now = Date.now();
    if (isNannyRole((patch.role as string | undefined) ?? current?.role)) {
      // A Bảo mẫu never keeps a Tổ chuyên môn, chức vụ, nhóm quyền or Phòng ban.
      patch.departmentId = undefined;
      patch.positionId = undefined;
      patch.permissionGroupId = undefined;
      const memberships = await ctx.db.query("unitMembers").withIndex("by_user", (q) => q.eq("userId", id)).collect();
      for (const row of memberships) await ctx.db.delete(row._id);
      await ctx.db.patch(id, { ...patch, updatedBy: actorUserId, updatedAt: now });
      for (const unitId of new Set(memberships.map((row) => String(row.unitId)))) await syncDutiesForUnit(ctx, unitId, now);
      return;
    }
    await ctx.db.patch(id, { ...patch, updatedBy: actorUserId, updatedAt: now });
  },
});

export const audit = internalMutation({
  args: {
    actorUserId: v.string(),
    action: v.string(),
    targetUserId: v.optional(v.string()),
    targetEmail: v.optional(v.string()),
    details: v.optional(v.string()),
  },
  handler: async (ctx, args) => ctx.db.insert("auditLogs", { ...args, at: Date.now() }),
});

/** The account is already saved at this point, so a failure says exactly what is missing. */
async function saveUserUnits(ctx: any, userId: Id<"users">, units: { unitId: string; role: "member" | "deputy" | "head" }[]) {
  try {
    await ctx.runMutation(internal.units.setUserUnits, { userId, units });
  } catch (error) {
    console.error("setUserUnits failed", error);
    throw new ConvexError("USER_UNITS_FAILED");
  }
}

export const create = action({
  args: { ...userArgs, temporaryPassword: v.string() },
  handler: async (ctx, args): Promise<Id<"users">> => {
    const actorId = await authUserIdOrThrow(ctx);
    await ctx.runQuery(internal.users.requireAdmin, { permission: "users:write" });
    const input = cleanUserInput(args);
    if (input.role === "nanny") throw new ConvexError(NANNY_ROLE_RETIRED);
    assertPasswordLength(args.temporaryPassword, "TEMP_PASSWORD_TOO_SHORT");

    if (await ctx.runQuery(internal.users.byEmail, { email: input.email })) {
      throw new ConvexError("EMAIL_TAKEN");
    }
    await ctx.runQuery(internal.users.assertRoleAndAssignments, {
      role: input.role,
      departmentId: input.departmentId,
      permissionGroupId: input.permissionGroupId,
      positionId: input.positionId,
    });

    const now = Date.now();
    let userId: Id<"users">;
    try {
      const created = await createAccount(ctx, {
        provider: "password",
        account: { id: input.email, secret: args.temporaryPassword },
        profile: {
          email: input.email,
          name: input.name,
          role: input.role,
          departmentId: input.departmentId,
          permissionGroupId: input.permissionGroupId,
          positionId: input.positionId,
          gender: input.gender,
          status: "active",
          mustChangePassword: true,
          createdBy: actorId,
          updatedBy: actorId,
          createdAt: now,
          updatedAt: now,
        },
      });
      userId = created.user._id;
    } catch (error) {
      const message = String((error as Error)?.message ?? error);
      if (message.includes("already exists") || message.includes("Account already")) {
        await auditBestEffort(ctx, {
          actorUserId: actorId,
          action: "user.create_failed",
          targetEmail: input.email,
          details: JSON.stringify({ reason: "account_exists" }),
        });
        throw new ConvexError("EMAIL_TAKEN");
      }
      await auditBestEffort(ctx, {
        actorUserId: actorId,
        action: "user.create_failed",
        targetEmail: input.email,
      });
      throw new Error("USER_CREATE_FAILED");
    }

    await auditBestEffort(ctx, {
      actorUserId: actorId,
      action: "user.create",
      targetUserId: userId,
      targetEmail: input.email,
      details: JSON.stringify({
        role: input.role,
        departmentId: input.departmentId,
        permissionGroupId: input.permissionGroupId,
        positionId: input.positionId,
      }),
    });
    if (args.units?.length) await saveUserUnits(ctx, userId, args.units);
    return userId;
  },
});

export const update = action({
  args: { id: v.id("users"), ...userArgs },
  handler: async (ctx, args) => {
    const actorId = await authUserIdOrThrow(ctx);
    await ctx.runQuery(internal.users.requireAdmin, { permission: "users:write" });
    const target = await ctx.runQuery(internal.users.byId, { id: args.id });
    if (!target) throw new Error("USER_NOT_FOUND");
    const input = cleanUserInput(args);
    // Only a legacy Bảo mẫu account may keep the role; nobody new becomes one.
    if (input.role === "nanny" && target.role !== "nanny") throw new ConvexError(NANNY_ROLE_RETIRED);

    const duplicateEmail = await ctx.runQuery(internal.users.byEmail, { email: input.email });
    if (duplicateEmail && duplicateEmail._id !== target._id) throw new ConvexError("EMAIL_TAKEN");

    // Password account id is the original email. Renaming email identity is not supported
    // without a dedicated account-migration path; reject rather than leave credentials orphaned.
    if (target.email && normalizeEmail(target.email) !== input.email) {
      throw new Error("EMAIL_CHANGE_UNSUPPORTED");
    }

    if (target.role === "admin" && input.role !== "admin") {
      await ctx.runQuery(internal.users.assertNotLastActiveAdmin, { userId: args.id });
    }

    await ctx.runQuery(internal.users.assertRoleAndAssignments, {
      role: input.role,
      departmentId: input.departmentId,
      permissionGroupId: input.permissionGroupId,
      positionId: input.positionId,
    });

    try {
      await ctx.runMutation(internal.users.patchById, {
        id: args.id,
        actorUserId: actorId,
        name: input.name,
        email: input.email,
        role: input.role,
        departmentId: input.departmentId ?? null,
        permissionGroupId: input.permissionGroupId ?? null,
        positionId: input.positionId ?? null,
        gender: input.gender,
      });
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      await auditBestEffort(ctx, {
        actorUserId: actorId,
        action: "user.update_sync_pending",
        targetUserId: target._id,
        targetEmail: input.email,
      });
      throw new Error("USER_UPDATE_FAILED");
    }
    await auditBestEffort(ctx, {
      actorUserId: actorId,
      action: "user.update",
      targetUserId: target._id,
      targetEmail: input.email,
    });
    if ((input.gender && input.gender !== target.gender) || input.name !== target.name) {
      await ctx.runMutation(internal.boardingMeals.refreshClassNames, { userId: String(args.id) });
    }
    if (args.units) await saveUserUnits(ctx, args.id, args.units);
  },
});

/** One tap in the user list for accounts without giới tính (Administrator). */
export const setGender = mutation({
  args: { id: v.id("users"), gender: v.string() },
  handler: async (ctx, args) => {
    const { user: actor } = await adminPermissionOrThrow(ctx, "users:write");
    if (!isGender(args.gender)) throw new ConvexError("INVALID_GENDER");
    const target = await ctx.db.get(args.id);
    if (!target) throw new Error("USER_NOT_FOUND");
    await assertGenderFitsClasses(ctx, String(args.id), args.gender);
    const now = Date.now();
    await ctx.db.patch(args.id, { gender: args.gender, updatedBy: String(actor._id), updatedAt: now });
    await ctx.db.insert("auditLogs", {
      actorUserId: String(actor._id),
      action: "user.set_gender",
      targetUserId: args.id,
      targetEmail: target.email,
      details: JSON.stringify({ from: target.gender || null, to: args.gender }),
      at: now,
    });
    await ctx.scheduler.runAfter(0, internal.boardingMeals.refreshClassNames, { userId: String(args.id) });
  },
});

export const setDisabled = action({
  args: { id: v.id("users"), disabled: v.boolean() },
  handler: async (ctx, args) => {
    const actorId = await authUserIdOrThrow(ctx);
    await ctx.runQuery(internal.users.requireAdmin, { permission: "users:disable" });
    const target = await ctx.runQuery(internal.users.byId, { id: args.id });
    if (!target) throw new Error("USER_NOT_FOUND");
    if (args.disabled && target._id === actorId && target.status === "active") {
      throw new Error("CANNOT_DISABLE_OWN_ACTIVE_ACCOUNT");
    }
    if (args.disabled && target.role === "admin" && target.status === "active") {
      await ctx.runQuery(internal.users.assertNotLastActiveAdmin, { userId: args.id });
    }

    if (args.disabled) {
      await ctx.runMutation(internal.users.patchById, {
        id: args.id,
        actorUserId: actorId,
        status: "disabled",
      });
      try {
        await invalidateSessions(ctx, { userId: args.id });
        await ctx.runMutation(internal.push.removeAllForUser, { userId: String(args.id) });
        await ctx.runMutation(internal.sessions.removeAllMetadataForUser, { userId: args.id });
        await ctx.runMutation(internal.deviceAuth.revokeAllForUser, { userId: String(args.id), reason: "account_disabled" });
      } catch {
        await auditBestEffort(ctx, {
          actorUserId: actorId,
          action: "user.disable_session_revoke_failed",
          targetUserId: target._id,
          targetEmail: target.email,
        });
        throw new Error("USER_DISABLED_SESSION_REVOKE_PENDING");
      }
    } else {
      await ctx.runMutation(internal.users.patchById, {
        id: args.id,
        actorUserId: actorId,
        status: "active",
      });
      // Enabling also clears failed-login lock so admin "Mở khóa" recovers both cases.
      await ctx.runMutation(internal.users.clearLoginLock, { id: args.id, actorUserId: actorId });
    }

    await auditBestEffort(ctx, {
      actorUserId: actorId,
      action: args.disabled ? "user.disable" : "user.enable",
      targetUserId: target._id,
      targetEmail: target.email,
    });
  },
});

export const remove = action({
  args: { id: v.id("users") },
  handler: async (ctx, args) => {
    const actorId = await authUserIdOrThrow(ctx);
    await ctx.runQuery(internal.users.requireAdmin, { permission: "users:delete" });
    const target = await ctx.runQuery(internal.users.byId, { id: args.id });
    if (!target) throw new Error("USER_NOT_FOUND");
    if (target._id === actorId && target.status === "active") {
      throw new Error("CANNOT_DELETE_OWN_ACTIVE_ACCOUNT");
    }
    if (target.role === "admin" && target.status === "active") {
      await ctx.runQuery(internal.users.assertNotLastActiveAdmin, { userId: args.id });
    }

    // Convex Auth has no documented account-delete helper. Keep the user row and
    // auth account intact, but perform a safe soft-delete: disable + revoke all
    // sessions. Direct writes to authTables are intentionally forbidden.
    try {
      await ctx.runMutation(internal.users.patchById, {
        id: args.id,
        actorUserId: actorId,
        status: "disabled",
      });
      await invalidateSessions(ctx, { userId: args.id });
      await ctx.runMutation(internal.push.removeAllForUser, { userId: String(args.id) });
      await ctx.runMutation(internal.sessions.removeAllMetadataForUser, { userId: args.id });
      await ctx.runMutation(internal.deviceAuth.revokeAllForUser, { userId: String(args.id), reason: "account_removed" });
    } catch {
      await auditBestEffort(ctx, {
        actorUserId: actorId,
        action: "user.remove_failed",
        targetUserId: target._id,
        targetEmail: target.email,
      });
      throw new Error("USER_REMOVE_FAILED");
    }
    await auditBestEffort(ctx, {
      actorUserId: actorId,
      action: "user.remove",
      targetUserId: target._id,
      targetEmail: target.email,
      details: JSON.stringify({ mode: "soft_delete" }),
    });
  },
});

export const resetPassword = action({
  args: { id: v.id("users"), temporaryPassword: v.string() },
  handler: async (ctx, args) => {
    const actorId = await authUserIdOrThrow(ctx);
    await ctx.runQuery(internal.users.requireAdmin, { permission: "users:password" });
    assertPasswordLength(args.temporaryPassword, "TEMP_PASSWORD_TOO_SHORT");
    const target = await ctx.runQuery(internal.users.byId, { id: args.id });
    if (!target) throw new Error("USER_NOT_FOUND");
    if (!target.email) throw new Error("USER_EMAIL_MISSING");

    // Flag locally first: a failed credential update leaves the account blocked rather than falsely cleared.
    await ctx.runMutation(internal.users.patchById, {
      id: args.id,
      actorUserId: actorId,
      mustChangePassword: true,
      lastPasswordResetAt: Date.now(),
    });

    try {
      await modifyAccountCredentials(ctx, {
        provider: "password",
        account: { id: normalizeEmail(target.email), secret: args.temporaryPassword },
      });
      await invalidateSessions(ctx, { userId: args.id });
      await ctx.runMutation(internal.push.removeAllForUser, { userId: String(args.id) });
      await ctx.runMutation(internal.sessions.removeAllMetadataForUser, { userId: args.id });
      await ctx.runMutation(internal.deviceAuth.revokeAllForUser, { userId: String(args.id), reason: "password_reset" });
      await ctx.runMutation(internal.users.clearLoginLock, { id: args.id, actorUserId: actorId });
    } catch {
      await auditBestEffort(ctx, {
        actorUserId: actorId,
        action: "user.password_reset_failed",
        targetUserId: target._id,
        targetEmail: target.email,
      });
      throw new Error("PASSWORD_RESET_FAILED");
    }

    await auditBestEffort(ctx, {
      actorUserId: actorId,
      action: "user.password_reset",
      targetUserId: target._id,
      targetEmail: target.email,
    });
  },
});

/**
 * Public forgot-password for web / Android / future iOS.
 * Always returns { ok: true } when the email looks valid (no account enumeration).
 * Email is sent before credentials rotate so a mail failure cannot lock the account
 * with an unknown password.
 */
export const requestPasswordReset = action({
  args: { email: v.string() },
  handler: async (ctx, args): Promise<{ ok: true }> => {
    const email = normalizeEmail(args.email);
    // Tên đăng nhập accounts (Bảo mẫu) have no mailbox: the administrator resets them.
    if (isLoginUsername(email)) throw new ConvexError("PASSWORD_RESET_USERNAME");
    if (!email || !/^\S+@\S+\.\S+$/.test(email) || email.length > 254) {
      throw new Error("INVALID_EMAIL");
    }

    const user = await ctx.runQuery(internal.users.byEmail, { email });
    // Locked accounts must contact admin; do not rotate credentials via forgot-password.
    if (!user || user.status !== "active" || !user.email || user.loginLockedAt) {
      return { ok: true };
    }

    const lastReset = user.lastPasswordResetAt ?? 0;
    if (Date.now() - lastReset < FORGOT_PASSWORD_COOLDOWN_MS) {
      return { ok: true };
    }

    const temporaryPassword = randomTemporaryPassword(12);

    try {
      await ctx.runAction(internal.mail.sendPasswordResetEmail, {
        to: email,
        temporaryPassword,
        recipientName: user.name,
      });
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      const code =
        ["MAIL_NOT_CONFIGURED", "MAIL_AUTH_FAILED", "PASSWORD_RESET_EMAIL_FAILED"].find((item) =>
          raw.includes(item),
        ) ?? "PASSWORD_RESET_EMAIL_FAILED";
      await auditBestEffort(ctx, {
        actorUserId: "system:requestPasswordReset",
        action: "user.password_forgot_reset_failed",
        targetUserId: user._id,
        targetEmail: email,
        details: JSON.stringify({ stage: "email", code }),
      });
      throw new Error(code);
    }

    try {
      await modifyAccountCredentials(ctx, {
        provider: "password",
        account: { id: email, secret: temporaryPassword },
      });
      await invalidateSessions(ctx, { userId: user._id });
      await ctx.runMutation(internal.push.removeAllForUser, { userId: String(user._id) });
      await ctx.runMutation(internal.sessions.removeAllMetadataForUser, { userId: user._id });
      await ctx.runMutation(internal.deviceAuth.revokeAllForUser, { userId: String(user._id), reason: "password_reset" });
      await ctx.runMutation(internal.users.patchById, {
        id: user._id,
        actorUserId: "system:requestPasswordReset",
        mustChangePassword: true,
        lastPasswordResetAt: Date.now(),
      });
    } catch {
      await auditBestEffort(ctx, {
        actorUserId: "system:requestPasswordReset",
        action: "user.password_forgot_reset_failed",
        targetUserId: user._id,
        targetEmail: email,
        details: JSON.stringify({ stage: "credentials" }),
      });
      throw new Error("PASSWORD_RESET_FAILED");
    }

    await auditBestEffort(ctx, {
      actorUserId: "system:requestPasswordReset",
      action: "user.password_forgot_reset",
      targetUserId: user._id,
      targetEmail: email,
    });
    return { ok: true };
  },
});

export const changeOwnPassword = action({
  args: { newPassword: v.string(), currentPassword: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const userId = await authUserIdOrThrow(ctx);
    assertPasswordLength(args.newPassword, "PASSWORD_TOO_SHORT");
    const user = await ctx.runQuery(internal.users.currentForPasswordChange, { userId });
    if (!user || user.status !== "active") throw new Error("USER_NOT_ACTIVE");
    if (user.loginLockedAt) throw new Error("ACCOUNT_LOCKED");
    if (!user.email) throw new Error("USER_EMAIL_MISSING");
    if (!user.mustChangePassword) {
      if (!args.currentPassword) throw new Error("CURRENT_PASSWORD_REQUIRED");
      await assertCurrentPassword(ctx, user.email, args.currentPassword);
    }

    try {
      await modifyAccountCredentials(ctx, {
        provider: "password",
        account: { id: normalizeEmail(user.email), secret: args.newPassword },
      });
      const sessionId = await getAuthSessionId(ctx);
      await invalidateSessions(ctx, {
        userId,
        except: sessionId ? [sessionId] : undefined,
      });
      if (sessionId) {
        const all: Id<"authSessions">[] = await ctx.runQuery(internal.sessions.authSessionIdsForUser, {
          userId,
        });
        const revoked = all.filter((id) => id !== sessionId);
        if (revoked.length) {
          await ctx.runMutation(internal.sessions.cleanupAfterRevoke, {
            userId,
            sessionIds: revoked,
          });
        }
      } else {
        await ctx.runMutation(internal.push.removeAllForUser, { userId: String(userId) });
        await ctx.runMutation(internal.sessions.removeAllMetadataForUser, { userId });
      }
    } catch {
      await auditBestEffort(ctx, {
        actorUserId: userId,
        action: "user.password_change_failed",
        targetUserId: userId,
        targetEmail: user.email,
      });
      throw new Error("PASSWORD_CHANGE_FAILED");
    }

    try {
      await ctx.runMutation(internal.users.patchById, {
        id: user._id,
        actorUserId: userId,
        mustChangePassword: false,
      });
    } catch {
      await auditBestEffort(ctx, {
        actorUserId: userId,
        action: "user.password_change_sync_pending",
        targetUserId: userId,
        targetEmail: user.email,
      });
      throw new Error("PASSWORD_CHANGED_SYNC_PENDING");
    }

    await auditBestEffort(ctx, {
      actorUserId: userId,
      action: "user.password_change",
      targetUserId: userId,
      targetEmail: user.email,
    });
  },
});

/**
 * Operator-only first-admin bootstrap.
 *
 * Callable only as an internal function (Convex dashboard / CLI with deployment admin key).
 * Refuses if any active admin already exists. Does not expose a public HTTP/bootstrap endpoint.
 * Temporary password must be rotated on first sign-in (mustChangePassword=true).
 *
 * Example (self-hosted, after env is loaded):
 *   npx convex run internal.users.provisionFirstAdmin \
 *     '{"email":"admin@example.school","name":"Quản trị","temporaryPassword":"<temp-8+>"}'
 */
export const provisionFirstAdmin = internalAction({
  args: {
    email: v.string(),
    name: v.string(),
    temporaryPassword: v.string(),
  },
  handler: async (ctx, args): Promise<Id<"users">> => {
    if (await ctx.runQuery(internal.users.hasActiveAdmin, {})) {
      throw new Error("ADMIN_ALREADY_EXISTS");
    }
    const input = cleanUserInput({
      email: args.email,
      name: args.name,
      role: "admin",
    });
    assertPasswordLength(args.temporaryPassword, "TEMP_PASSWORD_TOO_SHORT");

    if (await ctx.runQuery(internal.users.byEmail, { email: input.email })) {
      throw new ConvexError("EMAIL_TAKEN");
    }
    const now = Date.now();
    const created = await createAccount(ctx, {
      provider: "password",
      account: { id: input.email, secret: args.temporaryPassword },
      profile: {
        email: input.email,
        name: input.name,
        role: "admin",
        status: "active",
        mustChangePassword: true,
        createdBy: "operator:provisionFirstAdmin",
        updatedBy: "operator:provisionFirstAdmin",
        createdAt: now,
        updatedAt: now,
      },
    });

    await auditBestEffort(ctx, {
      actorUserId: "operator:provisionFirstAdmin",
      action: "user.provision_first_admin",
      targetUserId: created.user._id,
      targetEmail: input.email,
    });
    return created.user._id;
  },
});

/**
 * Operator-only password reset for an existing account.
 * This is intentionally internal-only; normal admin resets use resetPassword.
 */
export const operatorResetPassword = internalAction({
  args: {
    email: v.string(),
    newPassword: v.string(),
  },
  handler: async (ctx, args): Promise<Id<"users">> => {
    assertPasswordLength(args.newPassword, "PASSWORD_TOO_SHORT");
    const email = normalizeEmail(args.email);
    const user = await ctx.runQuery(internal.users.byEmail, { email });
    if (!user || user.status !== "active") throw new Error("USER_NOT_FOUND");

    await modifyAccountCredentials(ctx, {
      provider: "password",
      account: { id: email, secret: args.newPassword },
    });
    await invalidateSessions(ctx, { userId: user._id });
    await ctx.runMutation(internal.users.patchById, {
      id: user._id,
      actorUserId: "operator:operatorResetPassword",
      mustChangePassword: false,
    });
    await auditBestEffort(ctx, {
      actorUserId: "operator:operatorResetPassword",
      action: "user.operator_password_reset",
      targetUserId: user._id,
      targetEmail: email,
    });
    return user._id;
  },
});

// Gate normal CRM operations for authenticated callers that must change password.
export const assertOperational = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await currentUserOrThrow(ctx);
    if (user.status !== "active") throw new Error("USER_NOT_ACTIVE");
    if (user.mustChangePassword) throw new Error("PASSWORD_CHANGE_REQUIRED");
    return user._id;
  },
});
