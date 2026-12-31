import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { assertEntityCode } from "./entityCodes";
import { adminPermissionOrThrow, hasActiveNameConflict, isStaffDirectoryUser, NANNY_NOT_ALLOWED } from "./lib";
import { syncDutiesForUnit } from "./unitRoster";

/**
 * Phòng ban: admin-managed membership groups with no permissions. A user may
 * belong to several units; Tổ chuyên môn (`departments`) stays one per user.
 */

function cleanUnit(args: { name: string; code: string }) {
  const name = args.name.trim();
  const code = assertEntityCode(args.code);
  if (!name || name.length > 120) throw new Error("INVALID_NAME");
  return { name, code };
}

async function assertUnitNameAvailable(ctx: { db: any }, name: string, excludeId?: string) {
  const units = await ctx.db.query("units").collect();
  if (hasActiveNameConflict(units, name, excludeId)) {
    throw new Error("UNIT_NAME_TAKEN");
  }
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    await adminPermissionOrThrow(ctx, "units:write");
    const [units, members, users] = await Promise.all([
      ctx.db.query("units").collect(),
      ctx.db.query("unitMembers").collect(),
      ctx.db.query("users").collect(),
    ]);
    const memberIdsByUnit = new Map<string, string[]>();
    for (const row of members) {
      const list = memberIdsByUnit.get(String(row.unitId)) || [];
      list.push(String(row.userId));
      memberIdsByUnit.set(String(row.unitId), list);
    }
    return {
      units: units
        .sort((a, b) => a.name.localeCompare(b.name, "vi"))
        .map((unit) => ({ ...unit, memberUserIds: memberIdsByUnit.get(String(unit._id)) || [] })),
      // Bảo mẫu never belong to a Phòng ban: not offered for member-add.
      users: users.filter(isStaffDirectoryUser).map((u) => ({
        _id: u._id,
        name: u.name,
        email: u.email,
        status: u.status,
        departmentId: u.departmentId,
        role: u.role,
      })),
    };
  },
});

export const create = mutation({
  args: { name: v.string(), code: v.string() },
  handler: async (ctx, args) => {
    const actor = await adminPermissionOrThrow(ctx, "units:write");
    const input = cleanUnit(args);
    const existing = await ctx.db
      .query("units")
      .withIndex("by_code", (q) => q.eq("code", input.code))
      .unique();
    await assertUnitNameAvailable(ctx, input.name, existing && !existing.active ? existing._id : undefined);
    const now = Date.now();
    if (existing) {
      if (existing.active) throw new Error("CODE_TAKEN");
      // Soft-deleted code match → reactivate.
      await ctx.db.patch(existing._id, { ...input, active: true, updatedAt: now });
      await ctx.db.insert("auditLogs", {
        actorUserId: actor.user._id,
        action: "unit.reactivate",
        details: JSON.stringify({ id: existing._id, ...input }),
        at: now,
      });
      return existing._id;
    }
    const id = await ctx.db.insert("units", { ...input, active: true, createdAt: now, updatedAt: now });
    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      action: "unit.create",
      details: JSON.stringify({ id, ...input }),
      at: now,
    });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id("units"), name: v.string(), code: v.string() },
  handler: async (ctx, args) => {
    const actor = await adminPermissionOrThrow(ctx, "units:write");
    const current = await ctx.db.get(args.id);
    if (!current) throw new Error("UNIT_NOT_FOUND");
    const input = cleanUnit(args);
    const duplicate = await ctx.db
      .query("units")
      .withIndex("by_code", (q) => q.eq("code", input.code))
      .unique();
    if (duplicate && duplicate._id !== args.id) throw new Error("CODE_TAKEN");
    await assertUnitNameAvailable(ctx, input.name, args.id);
    const now = Date.now();
    await ctx.db.patch(args.id, { ...input, updatedAt: now });
    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      action: "unit.update",
      details: JSON.stringify({ id: args.id, ...input }),
      at: now,
    });
  },
});

export const remove = mutation({
  args: { id: v.id("units") },
  handler: async (ctx, args) => {
    const actor = await adminPermissionOrThrow(ctx, "units:write");
    const current = await ctx.db.get(args.id);
    if (!current) throw new Error("UNIT_NOT_FOUND");
    const member = await ctx.db
      .query("unitMembers")
      .withIndex("by_unit", (q) => q.eq("unitId", args.id))
      .first();
    // Same rule as Tổ chuyên môn: remove the members first.
    if (member) throw new Error("HAS_ASSIGNED_USERS");
    const now = Date.now();
    await ctx.db.patch(args.id, { active: false, updatedAt: now });
    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      action: "unit.remove",
      details: JSON.stringify({ id: args.id, code: current.code }),
      at: now,
    });
  },
});

export const addMember = mutation({
  args: { unitId: v.id("units"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const actor = await adminPermissionOrThrow(ctx, "units:write");
    const unit = await ctx.db.get(args.unitId);
    if (!unit?.active) throw new Error("INVALID_UNIT");
    const user = await ctx.db.get(args.userId);
    if (!user) throw new Error("USER_NOT_FOUND");
    if (user.status !== "active") throw new Error("USER_NOT_ACTIVE");
    if (!isStaffDirectoryUser(user)) throw new Error(NANNY_NOT_ALLOWED);
    const existing = await ctx.db
      .query("unitMembers")
      .withIndex("by_unit_user", (q) => q.eq("unitId", args.unitId).eq("userId", args.userId))
      .first();
    if (existing) return;
    const now = Date.now();
    await ctx.db.insert("unitMembers", {
      unitId: args.unitId,
      userId: args.userId,
      createdBy: String(actor.user._id),
      createdAt: now,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      action: "unit.add_member",
      targetUserId: args.userId,
      targetEmail: user.email,
      details: JSON.stringify({ unitId: args.unitId }),
      at: now,
    });
    await syncDutiesForUnit(ctx, String(args.unitId), now);
  },
});

/**
 * Trưởng phòng (one) and Phó phòng (several) among the unit's current members.
 * Display only: they grant nothing beyond ordinary membership.
 */
export const setLeaders = mutation({
  args: { unitId: v.id("units"), headUserId: v.optional(v.string()), deputyUserIds: v.array(v.string()) },
  handler: async (ctx, args) => {
    const actor = await adminPermissionOrThrow(ctx, "units:write");
    const unit = await ctx.db.get(args.unitId);
    if (!unit?.active) throw new Error("INVALID_UNIT");
    const members = new Set(
      (await ctx.db.query("unitMembers").withIndex("by_unit", (q) => q.eq("unitId", args.unitId)).collect()).map((row) => String(row.userId)),
    );
    const headUserId = args.headUserId?.trim() || undefined;
    const deputyUserIds = [...new Set(args.deputyUserIds.map((id) => id.trim()).filter(Boolean))].filter((id) => id !== headUserId);
    if ((headUserId && !members.has(headUserId)) || deputyUserIds.some((id) => !members.has(id)) || deputyUserIds.length > 10) {
      throw new Error("UNIT_LEADER_INVALID");
    }
    const now = Date.now();
    await ctx.db.patch(args.unitId, { headUserId, deputyUserIds, updatedAt: now });
    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      action: "unit.set_leaders",
      details: JSON.stringify({ unitId: args.unitId, headUserId, deputyUserIds }),
      at: now,
    });
  },
});

/**
 * Thiết lập người dùng (owner 2026-12-22): every Phòng ban of one account with its chức vụ there, saved at once.
 * One Trưởng phòng per Phòng ban: naming a new one makes the previous one an ordinary member.
 */
export const setUserUnits = internalMutation({
  args: {
    userId: v.id("users"),
    units: v.array(v.object({ unitId: v.string(), role: v.union(v.literal("member"), v.literal("deputy"), v.literal("head")) })),
  },
  handler: async (ctx, args) => {
    const actor = await adminPermissionOrThrow(ctx, "units:write");
    const user = await ctx.db.get(args.userId);
    if (!user) throw new Error("USER_NOT_FOUND");
    const userId = String(args.userId);
    // Bảo mẫu never belong to a Phòng ban.
    const wanted = new Map(isStaffDirectoryUser(user) ? args.units.map((row) => [row.unitId, row.role]) : []);
    const now = Date.now();
    const units = await ctx.db.query("units").collect();
    for (const unitId of wanted.keys()) {
      if (!units.some((unit) => unit.active && String(unit._id) === unitId)) throw new ConvexError("INVALID_UNIT");
    }
    const rows = await ctx.db.query("unitMembers").withIndex("by_user", (q) => q.eq("userId", args.userId)).collect();
    for (const unit of units.filter((item) => item.active)) {
      const role = wanted.get(String(unit._id));
      const mine = rows.filter((row) => String(row.unitId) === String(unit._id));
      const deputies = (unit.deputyUserIds || []).filter((id) => id !== userId);
      const headUserId = role === "head" ? userId : unit.headUserId === userId ? undefined : unit.headUserId;
      const deputyUserIds = role === "deputy" ? [...deputies, userId] : deputies;
      const before = mine.length ? (unit.headUserId === userId ? "head" : (unit.deputyUserIds || []).includes(userId) ? "deputy" : "member") : undefined;
      if (before === role) continue;
      if (deputyUserIds.length > 10) throw new ConvexError("UNIT_LEADER_INVALID");
      if (role && !mine.length) {
        if (user.status !== "active") throw new ConvexError("USER_NOT_ACTIVE");
        await ctx.db.insert("unitMembers", { unitId: unit._id, userId: args.userId, createdBy: String(actor.user._id), createdAt: now });
      }
      if (!role) for (const row of mine) await ctx.db.delete(row._id);
      await ctx.db.patch(unit._id, { headUserId, deputyUserIds, updatedAt: now });
      await ctx.db.insert("auditLogs", {
        actorUserId: actor.user._id,
        action: "unit.set_user_role",
        targetUserId: args.userId,
        targetEmail: user.email,
        details: JSON.stringify({ unitId: unit._id, from: before || null, to: role || null, replacedHead: role === "head" ? unit.headUserId || null : null }),
        at: now,
      });
      if (Boolean(role) !== Boolean(mine.length)) await syncDutiesForUnit(ctx, String(unit._id), now);
    }
  },
});

export const removeMember = mutation({
  args: { unitId: v.id("units"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const actor = await adminPermissionOrThrow(ctx, "units:write");
    const rows = await ctx.db
      .query("unitMembers")
      .withIndex("by_unit_user", (q) => q.eq("unitId", args.unitId).eq("userId", args.userId))
      .collect();
    if (!rows.length) return;
    for (const row of rows) await ctx.db.delete(row._id);
    // A leader who leaves the unit is no longer its Trưởng / Phó phòng.
    const unit = await ctx.db.get(args.unitId);
    if (unit && (unit.headUserId === String(args.userId) || (unit.deputyUserIds || []).includes(String(args.userId)))) {
      await ctx.db.patch(args.unitId, {
        headUserId: unit.headUserId === String(args.userId) ? undefined : unit.headUserId,
        deputyUserIds: (unit.deputyUserIds || []).filter((id) => id !== String(args.userId)),
      });
    }
    const user = await ctx.db.get(args.userId);
    const now = Date.now();
    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      action: "unit.remove_member",
      targetUserId: args.userId,
      targetEmail: user?.email,
      details: JSON.stringify({ unitId: args.unitId }),
      at: now,
    });
    await syncDutiesForUnit(ctx, String(args.unitId), now);
  },
});
