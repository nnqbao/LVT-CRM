import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { BOARDING_TEACHER_GROUP_CODE, keepsMenuAccess } from "./boardingPolicy";
import { normalizeMenuAccess } from "./menuAccess";
import {
  currentUserOrThrow,
  isOperationalManagerRole,
  isStaffDirectoryUser,
  NANNY_NOT_ALLOWED,
  operationalManagerPermissionOrThrow,
  resolveUserMenuAccess,
} from "./lib";

const SCHOOL_YEAR_RE = /^(\d{4})-(\d{4})$/;

function cleanInput(args: {
  semester: number;
  schoolYear: string;
  participantUserIds: string[];
}) {
  if (args.semester !== 1 && args.semester !== 2) {
    throw new Error("INVALID_SEMESTER");
  }
  const schoolYear = args.schoolYear.trim();
  const match = schoolYear.match(SCHOOL_YEAR_RE);
  if (!match || Number(match[2]) !== Number(match[1]) + 1) {
    throw new Error("INVALID_SCHOOL_YEAR");
  }
  const participantUserIds = [
    ...new Set(
      (args.participantUserIds || [])
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ];
  if (!participantUserIds.length) throw new Error("BOARDING_TEACHERS_REQUIRED");
  return { semester: args.semester, schoolYear, participantUserIds };
}

async function assertParticipants(ctx: { db: any }, userIds: string[]) {
  for (const userId of userIds) {
    const user = await ctx.db.get(userId);
    if (!user || user.status !== "active") {
      throw new Error("INVALID_BOARDING_TEACHER");
    }
    // Kỳ bán trú lists giáo viên tham gia; Bảo mẫu accounts never take part (owner 2026-12-11).
    if (!isStaffDirectoryUser(user)) throw new Error(NANNY_NOT_ALLOWED);
  }
}

/**
 * Teachers newly added to a kỳ move to nhóm quyền "Giáo viên phụ trách bán trú", so the Bán trú menu opens for
 * them. Only that one group, only ordinary accounts, and never when it would take a menu level away: those
 * people keep their group and are named in the result. Removing someone from a kỳ changes no group.
 */
async function giveBoardingTeacherGroup(ctx: { db: any }, actorId: string, userIds: string[], now: number) {
  const result = { moved: [] as string[], kept: [] as string[], groupMissing: false };
  if (!userIds.length) return result;
  const groups = await ctx.db.query("permissionGroups").collect();
  const target = groups.find((group: any) => group.active && group.code === BOARDING_TEACHER_GROUP_CODE);
  if (!target) return { ...result, groupMissing: true };
  const targetAccess = normalizeMenuAccess(target.menuAccess);
  for (const userId of userIds) {
    const user = await ctx.db.get(userId);
    if (!user || user.role !== "user" || String(user.permissionGroupId || "") === String(target._id)) continue;
    const name = user.name || user.email || "";
    const current = groups.find((group: any) => group.active && String(group._id) === String(user.permissionGroupId || ""));
    if (current && !keepsMenuAccess(normalizeMenuAccess(current.menuAccess), targetAccess)) {
      result.kept.push(name);
      continue;
    }
    await ctx.db.patch(user._id, { permissionGroupId: target._id, updatedAt: now });
    await ctx.db.insert("auditLogs", {
      actorUserId: actorId,
      action: "user.boarding_teacher_group",
      targetUserId: user._id,
      details: JSON.stringify({ from: user.permissionGroupId || null, to: target._id }),
      at: now,
    });
    result.moved.push(name);
  }
  return result;
}

async function assertUniquePeriod(
  ctx: { db: any },
  schoolYear: string,
  semester: number,
  excludeId?: string,
) {
  const matches = await ctx.db
    .query("boardingPeriods")
    .withIndex("by_school_year_semester", (q: any) =>
      q.eq("schoolYear", schoolYear).eq("semester", semester),
    )
    .collect();
  if (
    matches.some(
      (period: any) =>
        period.active && String(period._id) !== String(excludeId || ""),
    )
  ) {
    throw new Error("BOARDING_PERIOD_EXISTS");
  }
}

export const listAdmin = query({
  args: {},
  handler: async (ctx) => {
    await operationalManagerPermissionOrThrow(ctx, "boarding:write");
    const [periods, users, departments, positions] = await Promise.all([
      ctx.db.query("boardingPeriods").collect(),
      ctx.db.query("users").collect(),
      ctx.db.query("departments").collect(),
      ctx.db.query("positions").collect(),
    ]);
    const departmentMap = new Map(
      departments.map((department) => [String(department._id), department.name]),
    );
    const positionMap = new Map(
      positions.map((position) => [String(position._id), position.name]),
    );
    const activeUsers = users
      .filter((user) => user.status === "active" && isStaffDirectoryUser(user))
      .map((user) => ({
        _id: user._id,
        name: user.name || user.email || "Chưa đặt tên",
        email: user.email || "",
        departmentName: user.departmentId
          ? departmentMap.get(String(user.departmentId)) || ""
          : "",
        positionName: user.positionId
          ? positionMap.get(String(user.positionId)) || ""
          : "",
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "vi"));
    const userMap = new Map(
      activeUsers.map((user) => [String(user._id), user]),
    );

    return {
      users: activeUsers,
      periods: periods
        .filter((period) => period.active)
        .map((period) => ({
          ...period,
          participants: period.participantUserIds
            .map((userId) => userMap.get(String(userId)))
            .filter(Boolean),
        }))
        .sort(
          (a, b) =>
            b.schoolYear.localeCompare(a.schoolYear) ||
            b.semester - a.semester,
        ),
    };
  },
});

export const create = mutation({
  args: {
    semester: v.number(),
    schoolYear: v.string(),
    participantUserIds: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await operationalManagerPermissionOrThrow(ctx, "boarding:write");
    const input = cleanInput(args);
    await assertParticipants(ctx, input.participantUserIds);
    await assertUniquePeriod(ctx, input.schoolYear, input.semester);
    const now = Date.now();
    const id = await ctx.db.insert("boardingPeriods", {
      ...input,
      active: true,
      createdBy: actor.user._id,
      updatedBy: actor.user._id,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      action: "boarding_period.create",
      details: JSON.stringify({
        id,
        semester: input.semester,
        schoolYear: input.schoolYear,
        participantCount: input.participantUserIds.length,
      }),
      at: now,
    });
    return { id, groups: await giveBoardingTeacherGroup(ctx, actor.user._id, input.participantUserIds, now) };
  },
});

export const update = mutation({
  args: {
    id: v.id("boardingPeriods"),
    semester: v.number(),
    schoolYear: v.string(),
    participantUserIds: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await operationalManagerPermissionOrThrow(ctx, "boarding:write");
    const current = await ctx.db.get(args.id);
    if (!current?.active) throw new Error("BOARDING_PERIOD_NOT_FOUND");
    const input = cleanInput(args);
    await assertParticipants(ctx, input.participantUserIds);
    await assertUniquePeriod(
      ctx,
      input.schoolYear,
      input.semester,
      args.id,
    );
    const now = Date.now();
    await ctx.db.patch(args.id, {
      ...input,
      updatedBy: actor.user._id,
      updatedAt: now,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      action: "boarding_period.update",
      details: JSON.stringify({
        id: args.id,
        semester: input.semester,
        schoolYear: input.schoolYear,
        participantCount: input.participantUserIds.length,
      }),
      at: now,
    });
    const before = new Set(current.participantUserIds.map(String));
    const added = input.participantUserIds.filter((userId) => !before.has(String(userId)));
    return { id: args.id, groups: await giveBoardingTeacherGroup(ctx, actor.user._id, added, now) };
  },
});

export const remove = mutation({
  args: { id: v.id("boardingPeriods") },
  handler: async (ctx, args) => {
    const actor = await operationalManagerPermissionOrThrow(ctx, "boarding:write");
    const current = await ctx.db.get(args.id);
    if (!current?.active) throw new Error("BOARDING_PERIOD_NOT_FOUND");
    const now = Date.now();
    await ctx.db.patch(args.id, {
      active: false,
      updatedBy: actor.user._id,
      updatedAt: now,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      action: "boarding_period.remove",
      details: JSON.stringify({ id: args.id }),
      at: now,
    });
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUserOrThrow(ctx);
    if (user.status !== "active") throw new Error("USER_NOT_ACTIVE");
    if (user.mustChangePassword) throw new Error("PASSWORD_CHANGE_REQUIRED");
    const menuAccess = await resolveUserMenuAccess(ctx, user);
    if (!isOperationalManagerRole(user.role) && menuAccess.boarding === "hidden") {
      throw new Error("FORBIDDEN: boarding menu hidden");
    }
    const periods = await ctx.db.query("boardingPeriods").collect();
    return periods
      .filter(
        (period) =>
          period.active &&
          period.participantUserIds.some(
            (userId) => String(userId) === String(user._id),
          ),
      )
      .map((period) => ({
        _id: period._id,
        semester: period.semester,
        schoolYear: period.schoolYear,
        participantCount: period.participantUserIds.length,
      }))
      .sort(
        (a, b) =>
          b.schoolYear.localeCompare(a.schoolYear) ||
          b.semester - a.semester,
      );
  },
});

export const report = query({
  args: { periodId: v.optional(v.id("boardingPeriods")) },
  handler: async (ctx, args) => {
    const actor = await currentUserOrThrow(ctx);
    if (actor.status !== "active") throw new Error("USER_NOT_ACTIVE");
    if (actor.mustChangePassword) throw new Error("PASSWORD_CHANGE_REQUIRED");
    const menuAccess = await resolveUserMenuAccess(ctx, actor);
    if (!isOperationalManagerRole(actor.role) && menuAccess.boarding === "hidden") {
      throw new Error("FORBIDDEN: boarding menu hidden");
    }

    const [periods, users, departments, positions] = await Promise.all([
      ctx.db.query("boardingPeriods").collect(),
      ctx.db.query("users").collect(),
      ctx.db.query("departments").collect(),
      ctx.db.query("positions").collect(),
    ]);
    const canViewAll =
      isOperationalManagerRole(actor.role) || menuAccess.boarding === "view_all";
    const activePeriods = periods
      .filter((period) => period.active)
      .sort(
        (a, b) =>
          b.schoolYear.localeCompare(a.schoolYear) ||
          b.semester - a.semester,
      );
    const visibleUsers = users.filter(
      (user) =>
        user.status === "active" &&
        isStaffDirectoryUser(user) &&
        (canViewAll || (actor.departmentId && user.departmentId === actor.departmentId)),
    );
    const visiblePeriodRows = activePeriods.filter((period) =>
      period.participantUserIds.some((userId) =>
        visibleUsers.some((user) => String(user._id) === String(userId)),
      ),
    );
    const selectedPeriodId = String(args.periodId || visiblePeriodRows[0]?._id || "");
    const selectedPeriod = visiblePeriodRows.find(
      (period) => String(period._id) === selectedPeriodId,
    );
    if (args.periodId && !selectedPeriod) throw new Error("BOARDING_PERIOD_FORBIDDEN");

    const departmentMap = new Map(
      departments.map((department) => [String(department._id), department.name]),
    );
    const positionMap = new Map(
      positions.map((position) => [String(position._id), position.name]),
    );
    const participantIds = new Set(
      (selectedPeriod?.participantUserIds || []).map((id) => String(id)),
    );
    const participants = visibleUsers
      .filter((user) => participantIds.has(String(user._id)))
      .map((user) => ({
        _id: user._id,
        name: user.name || user.email || "Chưa đặt tên",
        email: user.email || "",
        departmentName: user.departmentId
          ? departmentMap.get(String(user.departmentId)) || "Chưa gán tổ chuyên môn"
          : "Chưa gán tổ chuyên môn",
        positionName: user.positionId
          ? positionMap.get(String(user.positionId)) || "Chưa gán chức vụ"
          : "Chưa gán chức vụ",
      }))
      .sort(
        (a, b) =>
          a.departmentName.localeCompare(b.departmentName, "vi") ||
          a.name.localeCompare(b.name, "vi"),
      );

    const groupsByDepartment = new Map<string, typeof participants>();
    for (const participant of participants) {
      const list = groupsByDepartment.get(participant.departmentName) || [];
      list.push(participant);
      groupsByDepartment.set(participant.departmentName, list);
    }
    const groups = [...groupsByDepartment.entries()]
      .map(([departmentName, departmentParticipants]) => ({
        departmentName,
        participants: departmentParticipants,
        participantCount: departmentParticipants.length,
      }))
      .sort((a, b) => a.departmentName.localeCompare(b.departmentName, "vi"));

    return {
      visibilityScope: canViewAll ? "all" : "department",
      periods: visiblePeriodRows.map((period) => ({
          _id: period._id,
          semester: period.semester,
          schoolYear: period.schoolYear,
          participantCount: period.participantUserIds.length,
        })),
      selectedPeriod: selectedPeriod
        ? {
            _id: selectedPeriod._id,
            semester: selectedPeriod.semester,
            schoolYear: selectedPeriod.schoolYear,
          }
        : null,
      groups,
      totalParticipants: participants.length,
    };
  },
});
