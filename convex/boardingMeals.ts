/**
 * Bán trú — lớp bán trú, students, chay calendars, the day's meal list (đợt 1, owner 2026-12-11).
 *
 * Quản lý bán trú (or admin/mod): every lớp bán trú; create/edit/delete lớp, assign Nghiệp vụ users,
 * add/move/remove students, import the school's Excel, set the Phật giáo / Công giáo chay calendars.
 * Nghiệp vụ bán trú: only the lớp assigned to them; edit each student's meal (diet, manual chay
 * days, allergy note). Every function re-checks this here; the UI only hides buttons.
 * Regular classes (Lớp học) are never listed: the student picker shows the whole-school student list.
 */
import { v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { currentUserOrThrow, getStringSystemSetting, resolveUserMenuAccess, type DbCtx } from "./lib";
import { writeAudit } from "./homeroomContext";
import { vietnamDateFromUtcMs } from "./homeroomTime";
import { pickSchoolYearForDate } from "./supervisorAttendancePolicy";
import {
  BOARDING_CLASS_DUPLICATE,
  BOARDING_CLASS_HAS_STUDENTS,
  BOARDING_CLASS_NOT_FOUND,
  BOARDING_DATE_INVALID,
  BOARDING_DIET_INVALID,
  BOARDING_FORBIDDEN,
  BOARDING_MANAGER_REQUIRED,
  BOARDING_STAFF_INVALID,
  BOARDING_STAFF_REQUIRED,
  boardingStaffKind,
  BOARDING_STUDENT_ALREADY,
  BOARDING_STUDENT_INVALID,
  BOARDING_YEAR_NOT_FOUND,
  boardingRoleFor,
  canWorkOnClass,
  cleanAllergyNote,
  cleanClassInput,
  cleanDates,
  isDiet,
  isReligion,
  matchClassName,
  matchName,
  foldedName,
  mealMenuOn,
  addDays,
  BOARDING_ATTENDANCE_LOCKED,
  BOARDING_MEAL_LOCKED,
  DEFAULT_MEAL_CUTOFF,
  MEAL_CUTOFF_SETTING,
  canTakeAttendance,
  cleanCutoff,
  cleanMenuText,
  mealEditState,
  mondayOf,
  presentOn,
  type BoardingRole,
} from "./boardingPolicy";

/** Vietnam wall clock now: { today: YYYY-MM-DD, time: HH:mm }. */
function vietnamNow() {
  const iso = new Date(Date.now() + 7 * 3600 * 1000).toISOString();
  return { today: iso.slice(0, 10), time: iso.slice(11, 16) };
}

async function mealCutoff(ctx: DbCtx) {
  return await getStringSystemSetting(ctx, MEAL_CUTOFF_SETTING, DEFAULT_MEAL_CUTOFF);
}

async function classDayRow(ctx: DbCtx, classId: string, date: string) {
  return await ctx.db
    .query("boardingClassDays")
    .withIndex("by_class_date", (q) => q.eq("classId", classId).eq("date", date))
    .first();
}

type Actor = {
  user: any;
  userId: string;
  role: BoardingRole;
  assignedClassIds: Set<string>;
};

async function boardingActorOrThrow(ctx: DbCtx): Promise<Actor> {
  const user = await currentUserOrThrow(ctx);
  if (user.status !== "active") throw new Error("USER_NOT_ACTIVE");
  if (user.mustChangePassword) throw new Error("PASSWORD_CHANGE_REQUIRED");
  const access = await resolveUserMenuAccess(ctx, user);
  const role = boardingRoleFor(user.role, access.boarding);
  if (!role) throw new Error(BOARDING_FORBIDDEN);
  const assigned = await ctx.db
    .query("boardingClassStaff")
    .withIndex("by_user", (q) => q.eq("userId", String(user._id)))
    .collect();
  return {
    user,
    userId: String(user._id),
    role,
    assignedClassIds: new Set(assigned.map((row) => String(row.classId))),
  };
}

function assertManager(actor: Actor) {
  if (actor.role !== "manager") throw new Error(BOARDING_MANAGER_REQUIRED);
}

async function yearOrThrow(ctx: DbCtx, schoolYearId?: string) {
  const years = await ctx.db.query("schoolYears").collect();
  if (schoolYearId) {
    const year = years.find((row) => String(row._id) === schoolYearId);
    if (!year) throw new Error(BOARDING_YEAR_NOT_FOUND);
    return { year, years };
  }
  const today = vietnamDateFromUtcMs(Date.now());
  const year = pickSchoolYearForDate(years, today) || years.find((row) => row.active) || null;
  if (!year) throw new Error(BOARDING_YEAR_NOT_FOUND);
  return { year, years };
}

async function classOrThrow(ctx: DbCtx, classId: string) {
  const id = ctx.db.normalizeId("boardingClasses", classId);
  const row = id ? await ctx.db.get(id) : null;
  if (!row || !row.active) throw new Error(BOARDING_CLASS_NOT_FOUND);
  return row;
}

async function memberOrThrow(ctx: DbCtx, memberId: string) {
  const id = ctx.db.normalizeId("boardingMembers", memberId);
  const row = id ? await ctx.db.get(id) : null;
  if (!row || !row.active) throw new Error(BOARDING_STUDENT_INVALID);
  return row;
}

async function calendarsFor(ctx: DbCtx, schoolYearId: string) {
  const rows = await ctx.db
    .query("boardingFastingCalendars")
    .withIndex("by_year_religion", (q) => q.eq("schoolYearId", schoolYearId))
    .collect();
  const dates = (religion: string) => rows.find((row) => row.religion === religion)?.dates || [];
  return { buddhist: dates("buddhist"), catholic: dates("catholic") };
}

/** Main class name of each student in the year (active enrollment), for display only. */
async function mainClassNames(ctx: DbCtx, schoolYearId: string, studentIds: string[]) {
  const wanted = new Set(studentIds);
  const out = new Map<string, string>();
  if (!wanted.size) return out;
  const classes = await ctx.db
    .query("homeroomClasses")
    .withIndex("by_year", (q) => q.eq("schoolYearId", schoolYearId))
    .collect();
  const className = new Map(classes.map((row) => [String(row._id), row.name]));
  if (wanted.size > 80) {
    const enrollments = await ctx.db
      .query("classEnrollments")
      .withIndex("by_year_status", (q) => q.eq("schoolYearId", schoolYearId).eq("status", "active"))
      .collect();
    for (const row of enrollments) {
      if (wanted.has(String(row.studentId))) out.set(String(row.studentId), className.get(String(row.classId)) || "");
    }
    return out;
  }
  for (const studentId of wanted) {
    const rows = await ctx.db
      .query("classEnrollments")
      .withIndex("by_student_year", (q) => q.eq("studentId", studentId).eq("schoolYearId", schoolYearId))
      .collect();
    const active = rows.find((row) => row.status === "active") || rows[rows.length - 1];
    if (active) out.set(studentId, className.get(String(active.classId)) || "");
  }
  return out;
}

/** Name and Phân công slot (giáo viên phụ trách / bảo mẫu) of each assigned person. */
async function staffPeople(ctx: DbCtx, userIds: string[]) {
  const out = new Map<string, { name: string; kind: "nanny" | "teacher" }>();
  for (const userId of new Set(userIds)) {
    const id = ctx.db.normalizeId("users", userId);
    const user = id ? await ctx.db.get(id) : null;
    if (user) out.set(userId, { name: user.name || user.email || "", kind: boardingStaffKind(user.role) });
  }
  return out;
}

async function userNames(ctx: DbCtx, userIds: string[]) {
  const out = new Map<string, string>();
  for (const userId of new Set(userIds)) {
    const id = ctx.db.normalizeId("users", userId);
    const user = id ? await ctx.db.get(id) : null;
    if (user) out.set(userId, user.name || user.email || "");
  }
  return out;
}

/**
 * Users who may be assigned to a lớp bán trú: active, with Nghiệp vụ or Quản lý bán trú (or admin/mod) as
 * giáo viên phụ trách bán trú, and every active Bảo mẫu account (fixed Nghiệp vụ bán trú) as bảo mẫu.
 */
async function staffCandidates(ctx: DbCtx) {
  const [users, groups] = await Promise.all([
    ctx.db.query("users").withIndex("by_status", (q) => q.eq("status", "active")).collect(),
    ctx.db.query("permissionGroups").collect(),
  ]);
  const boardingLevel = new Map(
    groups
      .filter((group) => group.active)
      .map((group) => [String(group._id), (group.menuAccess || []).find((entry) => entry.menu === "boarding")?.access]),
  );
  return users
    .filter((user) => {
      if (user.role === "admin" || user.role === "moderator" || user.role === "nanny") return true;
      if (user.role !== "user") return false;
      const level = user.permissionGroupId ? boardingLevel.get(String(user.permissionGroupId)) : undefined;
      return level === "boarding_staff" || level === "boarding_manager";
    })
    .map((user) => ({ _id: String(user._id), name: user.name || user.email || "", email: user.email || "", kind: boardingStaffKind(user.role) }))
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

/* --------------------------------- queries --------------------------------- */

/** The actor's Bán trú role (null = no access to lớp bán trú; the old Kỳ bán trú list may still show). */
export const myRole = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUserOrThrow(ctx);
    if (user.status !== "active" || user.mustChangePassword) return null;
    const access = await resolveUserMenuAccess(ctx, user);
    return boardingRoleFor(user.role, access.boarding);
  },
});

/** Menu Bán trú landing: the actor's role and the lớp bán trú they can open. */
export const overview = query({
  args: { schoolYearId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    const { year, years } = await yearOrThrow(ctx, args.schoolYearId);
    const yearId = String(year._id);
    const classes = (
      await ctx.db
        .query("boardingClasses")
        .withIndex("by_year_active", (q) => q.eq("schoolYearId", yearId).eq("active", true))
        .collect()
    ).filter((row) => canWorkOnClass(actor.role, actor.assignedClassIds, String(row._id)));
    const staffRows = (
      await Promise.all(
        classes.map((row) =>
          ctx.db.query("boardingClassStaff").withIndex("by_class", (q) => q.eq("classId", String(row._id))).collect(),
        ),
      )
    ).flat();
    const people = await staffPeople(ctx, staffRows.map((row) => String(row.userId)));
    const members =
      actor.role === "manager"
        ? await ctx.db
            .query("boardingMembers")
            .withIndex("by_year_active", (q) => q.eq("schoolYearId", yearId).eq("active", true))
            .collect()
        : (
            await Promise.all(
              classes.map((row) =>
                ctx.db
                  .query("boardingMembers")
                  .withIndex("by_class_active", (q) => q.eq("classId", String(row._id)).eq("active", true))
                  .collect(),
              ),
            )
          ).flat();
    const counts = new Map<string, { total: number; chay: number; allergy: number }>();
    const { today } = vietnamNow();
    for (const member of members) {
      if (!presentOn(member, today)) continue;
      const entry = counts.get(String(member.classId)) || { total: 0, chay: 0, allergy: 0 };
      entry.total += 1;
      if (member.diet !== "none") entry.chay += 1;
      if (member.allergyNote) entry.allergy += 1;
      counts.set(String(member.classId), entry);
    }
    return {
      role: actor.role,
      schoolYear: { _id: yearId, name: year.name, startDate: year.startDate, endDate: year.endDate },
      schoolYears:
        actor.role === "manager"
          ? years
              .map((row) => ({ _id: String(row._id), name: row.name, active: row.active }))
              .sort((a, b) => b.name.localeCompare(a.name))
          : [],
      classes: classes
        .map((row) => ({
          _id: String(row._id),
          name: row.name,
          room: row.room || "",
          gender: row.gender || "",
          note: row.note || "",
          counts: counts.get(String(row._id)) || { total: 0, chay: 0, allergy: 0 },
          staff: staffRows
            .filter((staff) => String(staff.classId) === String(row._id))
            .map((staff) => ({
              userId: String(staff.userId),
              name: people.get(String(staff.userId))?.name || "",
              kind: people.get(String(staff.userId))?.kind || "teacher",
            })),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "vi", { numeric: true })),
      staffCandidates: actor.role === "manager" ? await staffCandidates(ctx) : [],
    };
  },
});

/** One lớp bán trú with its students and how each eats on `date` (default today). */
export const classDetail = query({
  args: { classId: v.string(), date: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    const row = await classOrThrow(ctx, args.classId);
    if (!canWorkOnClass(actor.role, actor.assignedClassIds, String(row._id))) throw new Error(BOARDING_FORBIDDEN);
    const date = args.date || vietnamDateFromUtcMs(Date.now());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(BOARDING_DATE_INVALID);
    const members = (
      await ctx.db
        .query("boardingMembers")
        .withIndex("by_class_active", (q) => q.eq("classId", String(row._id)).eq("active", true))
        .collect()
    ).filter((member) => presentOn(member, date));
    const calendars = await calendarsFor(ctx, row.schoolYearId);
    const now = vietnamNow();
    const cutoff = await mealCutoff(ctx);
    const dayRow = await classDayRow(ctx, String(row._id), date);
    const attendanceByName = dayRow?.attendanceBy ? (await userNames(ctx, [dayRow.attendanceBy])).get(dayRow.attendanceBy) || "" : "";
    const sets = { buddhist: new Set(calendars.buddhist), catholic: new Set(calendars.catholic) };
    const mainClass = await mainClassNames(ctx, row.schoolYearId, members.map((m) => String(m.studentId)));
    const students = await Promise.all(
      members.map(async (member) => {
        const id = ctx.db.normalizeId("students", String(member.studentId));
        return [String(member.studentId), id ? await ctx.db.get(id) : null] as const;
      }),
    );
    const studentMap = new Map(students);
    return {
      date,
      canManage: actor.role === "manager",
      day: {
        cutoff,
        mealState: mealEditState(actor.role, date, now.today, now.time, cutoff),
        canAttend: canTakeAttendance(actor.role, date, now.today),
        cancelledStudentIds: dayRow?.cancelledStudentIds || [],
        absentStudentIds: dayRow?.absentStudentIds || [],
        attendanceAt: dayRow?.attendanceAt || null,
        attendanceByName,
      },
      class: { _id: String(row._id), name: row.name, room: row.room || "", gender: row.gender || "", note: row.note || "" },
      members: members
        .map((member) => {
          const student = studentMap.get(String(member.studentId));
          return {
            _id: String(member._id),
            studentId: String(member.studentId),
            fullName: student?.fullName || "(học sinh không còn trong hệ thống)",
            dateOfBirth: student?.dateOfBirth || "",
            gender: student?.gender || "",
            mainClass: mainClass.get(String(member.studentId)) || "",
            diet: member.diet,
            allergyNote: member.allergyNote || "",
            extraChayDates: member.extraChayDates || [],
            noChayDates: member.noChayDates || [],
            menuToday: mealMenuOn(member, date, sets),
          };
        })
        .sort(
          (a, b) =>
            a.mainClass.localeCompare(b.mainClass, "vi", { numeric: true }) ||
            a.fullName.split(" ").slice(-1)[0].localeCompare(b.fullName.split(" ").slice(-1)[0], "vi") ||
            a.fullName.localeCompare(b.fullName, "vi"),
        ),
    };
  },
});

/** Whole-school student list for "Thêm học sinh" (managers): name, birth date, main class, current lớp bán trú. */
export const studentPicker = query({
  args: { schoolYearId: v.string() },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    const { year } = await yearOrThrow(ctx, args.schoolYearId);
    const yearId = String(year._id);
    const [enrollments, classes, members, boardingClasses] = await Promise.all([
      ctx.db
        .query("classEnrollments")
        .withIndex("by_year_status", (q) => q.eq("schoolYearId", yearId).eq("status", "active"))
        .collect(),
      ctx.db.query("homeroomClasses").withIndex("by_year", (q) => q.eq("schoolYearId", yearId)).collect(),
      ctx.db
        .query("boardingMembers")
        .withIndex("by_year_active", (q) => q.eq("schoolYearId", yearId).eq("active", true))
        .collect(),
      ctx.db
        .query("boardingClasses")
        .withIndex("by_year_active", (q) => q.eq("schoolYearId", yearId).eq("active", true))
        .collect(),
    ]);
    const activeStudents = await ctx.db.query("students").withIndex("by_status", (q) => q.eq("status", "active")).collect();
    const studentById = new Map(activeStudents.map((row) => [String(row._id), row]));
    const className = new Map(classes.map((row) => [String(row._id), row.name]));
    const boardingName = new Map(boardingClasses.map((row) => [String(row._id), row.name]));
    const memberClass = new Map(members.map((row) => [String(row.studentId), String(row.classId)]));
    const out = [];
    for (const enrollment of enrollments) {
      const student = studentById.get(String(enrollment.studentId));
      if (!student) continue;
      const boardingClassId = memberClass.get(String(enrollment.studentId)) || "";
      out.push({
        _id: String(enrollment.studentId),
        fullName: student.fullName,
        dateOfBirth: student.dateOfBirth || "",
        mainClass: className.get(String(enrollment.classId)) || "",
        boardingClassId,
        boardingClassName: boardingClassId ? boardingName.get(boardingClassId) || "" : "",
      });
    }
    return out.sort(
      (a, b) =>
        a.mainClass.localeCompare(b.mainClass, "vi", { numeric: true }) || a.fullName.localeCompare(b.fullName, "vi"),
    );
  },
});

export const fastingCalendars = query({
  args: { schoolYearId: v.string() },
  handler: async (ctx, args) => {
    await boardingActorOrThrow(ctx);
    const { year } = await yearOrThrow(ctx, args.schoolYearId);
    return { schoolYearId: String(year._id), startDate: year.startDate, endDate: year.endDate, ...(await calendarsFor(ctx, String(year._id))) };
  },
});

/**
 * Students eating bán trú on `date` (the Excel the school prints), limited to the lớp the actor
 * can open. Đợt 2 adds attendance; for now every active student counts.
 */
export const dayList = query({
  args: { date: v.string(), classId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) throw new Error(BOARDING_DATE_INVALID);
    const years = await ctx.db.query("schoolYears").collect();
    const year = pickSchoolYearForDate(years, args.date);
    if (!year) return { date: args.date, rows: [], totals: { total: 0, normal: 0, buddhist: 0, catholic: 0 } };
    const yearId = String(year._id);
    const classes = (
      await ctx.db
        .query("boardingClasses")
        .withIndex("by_year_active", (q) => q.eq("schoolYearId", yearId).eq("active", true))
        .collect()
    ).filter(
      (row) =>
        canWorkOnClass(actor.role, actor.assignedClassIds, String(row._id)) &&
        (!args.classId || String(row._id) === args.classId),
    );
    const classIds = new Set(classes.map((row) => String(row._id)));
    const members = (
      await ctx.db
        .query("boardingMembers")
        .withIndex("by_year_active", (q) => q.eq("schoolYearId", yearId).eq("active", true))
        .collect()
    ).filter((member) => classIds.has(String(member.classId)) && presentOn(member, args.date));
    const dayRows = await ctx.db
      .query("boardingClassDays")
      .withIndex("by_year_date", (q) => q.eq("schoolYearId", yearId).eq("date", args.date))
      .collect();
    const dayByClass = new Map(dayRows.map((row) => [String(row.classId), row]));
    const menu = await ctx.db.query("boardingMenus").withIndex("by_date", (q) => q.eq("date", args.date)).first();
    const now = vietnamNow();
    const cutoff = await mealCutoff(ctx);
    const calendars = await calendarsFor(ctx, yearId);
    const sets = { buddhist: new Set(calendars.buddhist), catholic: new Set(calendars.catholic) };
    const mainClass = await mainClassNames(ctx, yearId, members.map((m) => String(m.studentId)));
    const classById = new Map(classes.map((row) => [String(row._id), row]));
    const totals = { members: 0, cancelled: 0, absent: 0, total: 0, normal: 0, buddhist: 0, catholic: 0 };
    const rows: {
      cancelled: boolean;
      absent: boolean;
      className: string;
      room: string;
      fullName: string;
      dateOfBirth: string;
      gender: string;
      mainClass: string;
      diet: string;
      menu: "normal" | "buddhist" | "catholic";
      allergyNote: string;
    }[] = [];
    for (const member of members) {
      const student = await ctx.db.get(member.studentId as any);
      if (!student) continue;
      const menu = mealMenuOn(member, args.date, sets);
      const day = dayByClass.get(String(member.classId));
      const cancelled = Boolean(day?.cancelledStudentIds.includes(String(member.studentId)));
      const absent = Boolean(day?.absentStudentIds.includes(String(member.studentId)));
      totals.members += 1;
      if (cancelled) totals.cancelled += 1;
      else {
        totals.total += 1;
        totals[menu] += 1;
      }
      if (absent) totals.absent += 1;
      const boardingClass = classById.get(String(member.classId))!;
      rows.push({
        cancelled,
        absent,
        className: boardingClass.name,
        room: boardingClass.room || "",
        fullName: (student as any).fullName,
        dateOfBirth: (student as any).dateOfBirth || "",
        gender: (student as any).gender || "",
        mainClass: mainClass.get(String(member.studentId)) || "",
        diet: member.diet,
        menu,
        allergyNote: member.allergyNote || "",
      });
    }
    rows.sort(
      (a, b) =>
        a.className.localeCompare(b.className, "vi", { numeric: true }) ||
        a.mainClass.localeCompare(b.mainClass, "vi", { numeric: true }) ||
        a.fullName.localeCompare(b.fullName, "vi"),
    );
    // Kitchen summary per lớp bán trú (room + people in charge), absences from điểm danh cuối buổi.
    const staffRows = (
      await Promise.all(
        classes.map((row) =>
          ctx.db.query("boardingClassStaff").withIndex("by_class", (q) => q.eq("classId", String(row._id))).collect(),
        ),
      )
    ).flat();
    const staffNames = await userNames(ctx, staffRows.map((row) => String(row.userId)));
    const byClass = classes
      .map((row) => {
        const list = rows.filter((r) => r.className === row.name);
        const day = dayByClass.get(String(row._id));
        const eating = list.filter((r) => !r.cancelled);
        return {
          classId: String(row._id),
          className: row.name,
          room: row.room || "",
          staff: staffRows
            .filter((staff) => String(staff.classId) === String(row._id))
            .map((staff) => staffNames.get(String(staff.userId)) || "")
            .filter(Boolean),
          members: list.length,
          cancelled: list.length - eating.length,
          total: eating.length,
          normal: eating.filter((r) => r.menu === "normal").length,
          buddhist: eating.filter((r) => r.menu === "buddhist").length,
          catholic: eating.filter((r) => r.menu === "catholic").length,
          absent: list.filter((r) => r.absent).length,
          attendanceTaken: Boolean(day?.attendanceAt),
        };
      })
      .sort((a, b) => a.room.localeCompare(b.room, "vi", { numeric: true }) || a.className.localeCompare(b.className, "vi"));
    return {
      date: args.date,
      rows,
      totals,
      byClass,
      cutoff,
      locked: args.date < now.today || (args.date === now.today && now.time >= cutoff),
      canManage: actor.role === "manager",
      menu: menu
        ? { normal: menu.normal || "", buddhist: menu.buddhist || "", catholic: menu.catholic || "", dessert: menu.dessert || "" }
        : null,
    };
  },
});

/* -------------------------------- mutations -------------------------------- */

async function assertUniqueClassName(ctx: DbCtx, schoolYearId: string, name: string, excludeId?: string) {
  const rows = await ctx.db
    .query("boardingClasses")
    .withIndex("by_year_active", (q) => q.eq("schoolYearId", schoolYearId).eq("active", true))
    .collect();
  if (rows.some((row) => matchName(row.name) === matchName(name) && String(row._id) !== String(excludeId || ""))) {
    throw new Error(BOARDING_CLASS_DUPLICATE);
  }
}

export const createClass = mutation({
  args: { schoolYearId: v.string(), name: v.string(), room: v.optional(v.string()), gender: v.optional(v.string()), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    const { year } = await yearOrThrow(ctx, args.schoolYearId);
    const clean = cleanClassInput(args);
    await assertUniqueClassName(ctx, String(year._id), clean.name);
    const now = Date.now();
    const id = await ctx.db.insert("boardingClasses", {
      schoolYearId: String(year._id),
      ...clean,
      active: true,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "boarding.class_created", details: JSON.stringify({ classId: id, name: clean.name }) });
    return id;
  },
});

export const updateClass = mutation({
  args: { classId: v.string(), name: v.string(), room: v.optional(v.string()), gender: v.optional(v.string()), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    const row = await classOrThrow(ctx, args.classId);
    const clean = cleanClassInput(args);
    await assertUniqueClassName(ctx, row.schoolYearId, clean.name, String(row._id));
    await ctx.db.patch(row._id, { ...clean, updatedBy: actor.userId, updatedAt: Date.now() });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "boarding.class_updated", details: JSON.stringify({ classId: row._id, name: clean.name }) });
  },
});

export const removeClass = mutation({
  args: { classId: v.string() },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    const row = await classOrThrow(ctx, args.classId);
    const member = await ctx.db
      .query("boardingMembers")
      .withIndex("by_class_active", (q) => q.eq("classId", String(row._id)).eq("active", true))
      .first();
    if (member) throw new Error(BOARDING_CLASS_HAS_STUDENTS);
    await ctx.db.patch(row._id, { active: false, updatedBy: actor.userId, updatedAt: Date.now() });
    for (const staff of await ctx.db.query("boardingClassStaff").withIndex("by_class", (q) => q.eq("classId", String(row._id))).collect()) {
      await ctx.db.delete(staff._id);
    }
    await writeAudit(ctx, { actorUserId: actor.userId, action: "boarding.class_removed", details: JSON.stringify({ classId: row._id, name: row.name }) });
  },
});

/** Replace the people assigned to a lớp (giáo viên phụ trách and/or bảo mẫu, at least one). */
export const setClassStaff = mutation({
  args: { classId: v.string(), userIds: v.array(v.string()) },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    const row = await classOrThrow(ctx, args.classId);
    const wanted = [...new Set(args.userIds.map((id) => id.trim()).filter(Boolean))];
    if (!wanted.length) throw new Error(BOARDING_STAFF_REQUIRED);
    if (wanted.length > 10) throw new Error(BOARDING_STAFF_INVALID);
    const allowed = new Set((await staffCandidates(ctx)).map((user) => user._id));
    if (wanted.some((id) => !allowed.has(id))) throw new Error(BOARDING_STAFF_INVALID);
    const current = await ctx.db.query("boardingClassStaff").withIndex("by_class", (q) => q.eq("classId", String(row._id))).collect();
    for (const staff of current) if (!wanted.includes(String(staff.userId))) await ctx.db.delete(staff._id);
    const now = Date.now();
    for (const userId of wanted) {
      if (!current.some((staff) => String(staff.userId) === userId)) {
        await ctx.db.insert("boardingClassStaff", { classId: String(row._id), userId, createdBy: actor.userId, createdAt: now });
      }
    }
    await writeAudit(ctx, { actorUserId: actor.userId, action: "boarding.class_staff_set", details: JSON.stringify({ classId: row._id, userIds: wanted }) });
  },
});

async function activeMembershipForStudent(ctx: DbCtx, studentId: string, schoolYearId: string) {
  const rows = await ctx.db
    .query("boardingMembers")
    .withIndex("by_student_year", (q) => q.eq("studentId", studentId).eq("schoolYearId", schoolYearId))
    .collect();
  return rows.find((row) => row.active) || null;
}

async function insertMember(
  ctx: MutationCtx,
  actor: Actor,
  classRow: any,
  studentId: string,
  extra: { diet?: string; allergyNote?: string } = {},
) {
  const sid = ctx.db.normalizeId("students", studentId);
  const student = sid ? await ctx.db.get(sid) : null;
  if (!student || student.status !== "active") throw new Error(BOARDING_STUDENT_INVALID);
  const existing = await activeMembershipForStudent(ctx, String(student._id), classRow.schoolYearId);
  if (existing) throw new Error(BOARDING_STUDENT_ALREADY);
  const now = Date.now();
  return await ctx.db.insert("boardingMembers", {
    classId: String(classRow._id),
    schoolYearId: classRow.schoolYearId,
    studentId: String(student._id),
    diet: extra.diet && isDiet(extra.diet) ? extra.diet : "none",
    allergyNote: cleanAllergyNote(extra.allergyNote),
    active: true,
    createdBy: actor.userId,
    createdAt: now,
    updatedAt: now,
  });
}

/** Add students to a lớp bán trú. A student already in another lớp is reported, not moved. */
export const addMembers = mutation({
  args: { classId: v.string(), studentIds: v.array(v.string()) },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    const row = await classOrThrow(ctx, args.classId);
    if (args.studentIds.length > 200) throw new Error(BOARDING_STUDENT_INVALID);
    const added: string[] = [];
    const skipped: { studentId: string; reason: string }[] = [];
    for (const studentId of [...new Set(args.studentIds)]) {
      try {
        await insertMember(ctx, actor, row, studentId);
        added.push(studentId);
      } catch (error) {
        skipped.push({ studentId, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    if (added.length) {
      await writeAudit(ctx, { actorUserId: actor.userId, action: "boarding.members_added", details: JSON.stringify({ classId: row._id, count: added.length }) });
    }
    return { added: added.length, skipped };
  },
});

export const removeMember = mutation({
  args: { memberId: v.string() },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    const member = await memberOrThrow(ctx, args.memberId);
    const now = Date.now();
    await ctx.db.patch(member._id, { active: false, leftAt: now, leftReason: "removed", updatedBy: actor.userId, updatedAt: now });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "boarding.member_removed", details: JSON.stringify({ memberId: member._id, classId: member.classId }) });
  },
});

export const moveMember = mutation({
  args: { memberId: v.string(), classId: v.string() },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    const member = await memberOrThrow(ctx, args.memberId);
    const target = await classOrThrow(ctx, args.classId);
    if (target.schoolYearId !== member.schoolYearId) throw new Error(BOARDING_CLASS_NOT_FOUND);
    await ctx.db.patch(member._id, { classId: String(target._id), updatedBy: actor.userId, updatedAt: Date.now() });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "boarding.member_moved", details: JSON.stringify({ memberId: member._id, from: member.classId, to: target._id }) });
  },
});

/** Meal settings of one student: diet, manual chay / không chay days, allergy note. */
export const updateMember = mutation({
  args: {
    memberId: v.string(),
    diet: v.string(),
    allergyNote: v.optional(v.string()),
    extraChayDates: v.optional(v.array(v.string())),
    noChayDates: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    const member = await memberOrThrow(ctx, args.memberId);
    if (!canWorkOnClass(actor.role, actor.assignedClassIds, String(member.classId))) throw new Error(BOARDING_FORBIDDEN);
    if (!isDiet(args.diet)) throw new Error(BOARDING_DIET_INVALID);
    const extraChayDates = cleanDates(args.extraChayDates);
    const noChayDates = cleanDates(args.noChayDates).filter((date) => !extraChayDates.includes(date));
    await ctx.db.patch(member._id, {
      diet: args.diet,
      allergyNote: cleanAllergyNote(args.allergyNote),
      extraChayDates,
      noChayDates,
      updatedBy: actor.userId,
      updatedAt: Date.now(),
    });
  },
});

export const setFastingCalendar = mutation({
  args: { schoolYearId: v.string(), religion: v.string(), dates: v.array(v.string()) },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    if (!isReligion(args.religion)) throw new Error(BOARDING_DIET_INVALID);
    const { year } = await yearOrThrow(ctx, args.schoolYearId);
    const dates = cleanDates(args.dates);
    if (dates.some((date) => date < year.startDate || date > year.endDate)) throw new Error(BOARDING_DATE_INVALID);
    const existing = await ctx.db
      .query("boardingFastingCalendars")
      .withIndex("by_year_religion", (q) => q.eq("schoolYearId", String(year._id)).eq("religion", args.religion))
      .first();
    const now = Date.now();
    if (existing) await ctx.db.patch(existing._id, { dates, updatedBy: actor.userId, updatedAt: now });
    else {
      await ctx.db.insert("boardingFastingCalendars", {
        schoolYearId: String(year._id),
        religion: args.religion,
        dates,
        updatedBy: actor.userId,
        updatedAt: now,
      });
    }
    await writeAudit(ctx, {
      actorUserId: actor.userId,
      action: "boarding.fasting_calendar_set",
      details: JSON.stringify({ schoolYearId: year._id, religion: args.religion, count: dates.length }),
    });
  },
});

/* --------------------------- Excel import (school file) --------------------------- */

const importRow = v.object({
  row: v.number(),
  className: v.string(),
  fullName: v.string(),
  dateOfBirth: v.string(),
  diet: v.string(),
  allergyNote: v.string(),
  review: v.boolean(),
});
const importSheet = v.object({
  sheet: v.string(),
  name: v.string(),
  room: v.string(),
  gender: v.string(),
  rows: v.array(importRow),
});

/**
 * The school's file (one sheet per lớp bán trú), parsed in the browser into rows, then matched here
 * against existing students by họ tên + lớp chính (+ ngày sinh when several match). Nothing is
 * created for an unknown student. `commit: false` only reports; `commit: true` creates missing
 * lớp (by name) and adds the matched students not yet in a lớp bán trú this year.
 */
export const importRoster = mutation({
  args: {
    schoolYearId: v.string(),
    sheets: v.array(importSheet),
    commit: v.boolean(),
    /** Write only these sheets (the browser commits the file a few sheets per call); all are still matched. */
    commitSheets: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    const { year } = await yearOrThrow(ctx, args.schoolYearId);
    const yearId = String(year._id);
    if (args.sheets.length > 80 || args.sheets.reduce((n, s) => n + s.rows.length, 0) > 4000) throw new Error(BOARDING_STUDENT_INVALID);

    const [classes, enrollments, members, boardingClasses, activeStudents] = await Promise.all([
      ctx.db.query("homeroomClasses").withIndex("by_year", (q) => q.eq("schoolYearId", yearId)).collect(),
      ctx.db
        .query("classEnrollments")
        .withIndex("by_year_status", (q) => q.eq("schoolYearId", yearId).eq("status", "active"))
        .collect(),
      ctx.db
        .query("boardingMembers")
        .withIndex("by_year_active", (q) => q.eq("schoolYearId", yearId).eq("active", true))
        .collect(),
      ctx.db
        .query("boardingClasses")
        .withIndex("by_year_active", (q) => q.eq("schoolYearId", yearId).eq("active", true))
        .collect(),
      ctx.db.query("students").withIndex("by_status", (q) => q.eq("status", "active")).collect(),
    ]);
    const studentById = new Map(activeStudents.map((row) => [String(row._id), row]));
    const classKey = new Map<string, string>();
    for (const row of classes) {
      classKey.set(String(row._id), matchClassName(row.name));
    }
    // (main class, name) → students
    const byKey = new Map<string, { studentId: string; dob: string }[]>();
    const byFolded = new Map<string, { studentId: string; dob: string }[]>();
    for (const enrollment of enrollments) {
      const student = studentById.get(String(enrollment.studentId));
      if (!student) continue;
      const key = `${classKey.get(String(enrollment.classId))}|${matchName(student.fullName)}`;
      const list = byKey.get(key) || [];
      list.push({ studentId: String(enrollment.studentId), dob: student.dateOfBirth || "" });
      byKey.set(key, list);
      const folded = `${classKey.get(String(enrollment.classId))}|${foldedName(student.fullName)}`;
      byFolded.set(folded, [...(byFolded.get(folded) || []), { studentId: String(enrollment.studentId), dob: student.dateOfBirth || "" }]);
    }
    const memberOf = new Map(members.map((row) => [String(row.studentId), String(row.classId)]));
    const boardingByName = new Map(boardingClasses.map((row) => [matchName(row.name), row]));
    const boardingNameById = new Map(boardingClasses.map((row) => [String(row._id), row.name]));

    const seen = new Map<string, string>(); // studentId → sheet
    const report = [];
    let created = 0;
    let added = 0;
    for (const sheet of args.sheets) {
      const name = cleanClassInput({ name: sheet.name, room: sheet.room, gender: sheet.gender }).name;
      let target: any = boardingByName.get(matchName(name)) || null;
      const rows = [];
      for (const row of sheet.rows) {
        const exact = byKey.get(`${matchClassName(row.className)}|${matchName(row.fullName)}`) || [];
        // Fallback for a mark typo in the file: same class, same name without accents, exactly one student.
        const fuzzy = exact.length ? [] : byFolded.get(`${matchClassName(row.className)}|${foldedName(row.fullName)}`) || [];
        const candidates = exact.length ? exact : fuzzy;
        const narrowed = candidates.length > 1 && row.dateOfBirth ? candidates.filter((c) => c.dob === row.dateOfBirth) : candidates;
        let status: string;
        let studentId = "";
        if (!narrowed.length) status = "not_found";
        else if (narrowed.length > 1) status = "ambiguous";
        else {
          studentId = narrowed[0].studentId;
          const inClass = memberOf.get(studentId);
          if (seen.has(studentId)) status = "duplicate";
          else if (inClass && (!target || inClass !== String(target._id))) status = "other_class";
          else if (inClass) status = "already";
          else status = "ok";
          if (!seen.has(studentId)) seen.set(studentId, sheet.sheet);
        }
        rows.push({
          row: row.row,
          status,
          fuzzy: !exact.length && Boolean(studentId),
          review: row.review,
          otherClass: status === "other_class" ? boardingNameById.get(memberOf.get(studentId) || "") || "" : status === "duplicate" ? seen.get(studentId) || "" : "",
          fullName: row.fullName,
          className: row.className,
          diet: row.diet,
          allergyNote: row.allergyNote,
          studentId,
        });
      }
      const writeThis = args.commit && (!args.commitSheets || args.commitSheets.includes(sheet.sheet));
      if (writeThis && rows.some((row) => row.status === "ok")) {
        if (!target) {
          const clean = cleanClassInput({ name, room: sheet.room, gender: sheet.gender });
          const now = Date.now();
          const id = await ctx.db.insert("boardingClasses", {
            schoolYearId: yearId,
            ...clean,
            active: true,
            createdBy: actor.userId,
            createdAt: now,
            updatedAt: now,
          });
          target = await ctx.db.get(id);
          boardingByName.set(matchName(name), target);
          boardingNameById.set(String(id), name);
          created += 1;
        }
        for (const row of rows) {
          if (row.status !== "ok") continue;
          await insertMember(ctx, actor, target, row.studentId, { diet: row.diet, allergyNote: row.allergyNote });
          memberOf.set(row.studentId, String(target._id));
          row.status = "added";
          added += 1;
        }
      }
      report.push({ sheet: sheet.sheet, name, room: sheet.room, exists: Boolean(boardingByName.get(matchName(name))), rows });
    }
    if (args.commit) {
      await writeAudit(ctx, {
        actorUserId: actor.userId,
        action: "boarding.roster_imported",
        details: JSON.stringify({ schoolYearId: yearId, sheets: args.sheets.length, classesCreated: created, studentsAdded: added }),
      });
    }
    return { sheets: report, created, added };
  },
});

/* ------------------------------ đợt 2: thực đơn, báo cơm, điểm danh ------------------------------ */

/** Thực đơn of the week starting on the Monday of `date` (everyone with a Bán trú role reads it). */
export const menuWeek = query({
  args: { date: v.string() },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) throw new Error(BOARDING_DATE_INVALID);
    const monday = mondayOf(args.date);
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      const date = addDays(monday, i);
      const row = await ctx.db.query("boardingMenus").withIndex("by_date", (q) => q.eq("date", date)).first();
      days.push({
        date,
        normal: row?.normal || "",
        buddhist: row?.buddhist || "",
        catholic: row?.catholic || "",
        dessert: row?.dessert || "",
      });
    }
    return { monday, days, canEdit: actor.role === "manager" };
  },
});

/** Quản lý enters / changes one day's menu (today or any other day). */
export const setMenu = mutation({
  args: {
    date: v.string(),
    normal: v.optional(v.string()),
    buddhist: v.optional(v.string()),
    catholic: v.optional(v.string()),
    dessert: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) throw new Error(BOARDING_DATE_INVALID);
    const patch = {
      normal: cleanMenuText(args.normal),
      buddhist: cleanMenuText(args.buddhist),
      catholic: cleanMenuText(args.catholic),
      dessert: cleanMenuText(args.dessert),
      updatedBy: actor.userId,
      updatedAt: Date.now(),
    };
    const existing = await ctx.db.query("boardingMenus").withIndex("by_date", (q) => q.eq("date", args.date)).first();
    if (existing) await ctx.db.patch(existing._id, patch);
    else await ctx.db.insert("boardingMenus", { date: args.date, ...patch });
  },
});

/** Copy a whole week's menu onto another week (Monday → Monday), overwriting the target days. */
export const copyMenuWeek = mutation({
  args: { fromDate: v.string(), toDate: v.string() },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    const from = mondayOf(args.fromDate);
    const to = mondayOf(args.toDate);
    if (from === to) return { copied: 0 };
    let copied = 0;
    for (let i = 0; i < 7; i += 1) {
      const source = await ctx.db.query("boardingMenus").withIndex("by_date", (q) => q.eq("date", addDays(from, i))).first();
      if (!source) continue;
      const date = addDays(to, i);
      const patch = { normal: source.normal, buddhist: source.buddhist, catholic: source.catholic, dessert: source.dessert, updatedBy: actor.userId, updatedAt: Date.now() };
      const existing = await ctx.db.query("boardingMenus").withIndex("by_date", (q) => q.eq("date", date)).first();
      if (existing) await ctx.db.patch(existing._id, patch);
      else await ctx.db.insert("boardingMenus", { date, ...patch });
      copied += 1;
    }
    return { copied };
  },
});

async function writeClassDay(
  ctx: MutationCtx,
  actor: Actor,
  classRow: any,
  date: string,
  patch: { cancelledStudentIds?: string[]; absentStudentIds?: string[]; attendanceAt?: number; attendanceBy?: string },
) {
  const existing = await classDayRow(ctx, String(classRow._id), date);
  const now = Date.now();
  if (existing) await ctx.db.patch(existing._id, { ...patch, updatedBy: actor.userId, updatedAt: now });
  else {
    await ctx.db.insert("boardingClassDays", {
      classId: String(classRow._id),
      schoolYearId: classRow.schoolYearId,
      date,
      cancelledStudentIds: patch.cancelledStudentIds || [],
      absentStudentIds: patch.absentStudentIds || [],
      attendanceAt: patch.attendanceAt,
      attendanceBy: patch.attendanceBy,
      updatedBy: actor.userId,
      updatedAt: now,
    });
  }
}

async function classStudentIds(ctx: DbCtx, classId: string, date: string) {
  const members = await ctx.db
    .query("boardingMembers")
    .withIndex("by_class_active", (q) => q.eq("classId", classId).eq("active", true))
    .collect();
  return new Set(members.filter((m) => presentOn(m, date)).map((m) => String(m.studentId)));
}

/** Báo cơm: cancel (or restore) the meal of some students on `date`. After the cut-off only Quản lý. */
export const setMealCancelled = mutation({
  args: { classId: v.string(), date: v.string(), studentIds: v.array(v.string()), cancelled: v.boolean() },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    const row = await classOrThrow(ctx, args.classId);
    if (!canWorkOnClass(actor.role, actor.assignedClassIds, String(row._id))) throw new Error(BOARDING_FORBIDDEN);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) throw new Error(BOARDING_DATE_INVALID);
    const now = vietnamNow();
    if (mealEditState(actor.role, args.date, now.today, now.time, await mealCutoff(ctx)) !== "open") {
      throw new Error(BOARDING_MEAL_LOCKED);
    }
    const inClass = await classStudentIds(ctx, String(row._id), args.date);
    if (args.studentIds.length > 200 || args.studentIds.some((id) => !inClass.has(id))) throw new Error(BOARDING_STUDENT_INVALID);
    const current = new Set((await classDayRow(ctx, String(row._id), args.date))?.cancelledStudentIds || []);
    for (const id of args.studentIds) {
      if (args.cancelled) current.add(id);
      else current.delete(id);
    }
    await writeClassDay(ctx, actor, row, args.date, { cancelledStudentIds: [...current] });
  },
});

/** Điểm danh cuối buổi bán trú: the absent students of the lớp on `date` (replaces the earlier save). */
export const saveAttendance = mutation({
  args: { classId: v.string(), date: v.string(), absentStudentIds: v.array(v.string()) },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    const row = await classOrThrow(ctx, args.classId);
    if (!canWorkOnClass(actor.role, actor.assignedClassIds, String(row._id))) throw new Error(BOARDING_FORBIDDEN);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) throw new Error(BOARDING_DATE_INVALID);
    if (!canTakeAttendance(actor.role, args.date, vietnamNow().today)) throw new Error(BOARDING_ATTENDANCE_LOCKED);
    const inClass = await classStudentIds(ctx, String(row._id), args.date);
    const absent = [...new Set(args.absentStudentIds)];
    if (absent.some((id) => !inClass.has(id))) throw new Error(BOARDING_STUDENT_INVALID);
    await writeClassDay(ctx, actor, row, args.date, { absentStudentIds: absent, attendanceAt: Date.now(), attendanceBy: actor.userId });
    await writeAudit(ctx, {
      actorUserId: actor.userId,
      action: "boarding.attendance_saved",
      details: JSON.stringify({ classId: row._id, date: args.date, absent: absent.length }),
    });
  },
});

export const setMealCutoff = mutation({
  args: { time: v.string() },
  handler: async (ctx, args) => {
    const actor = await boardingActorOrThrow(ctx);
    assertManager(actor);
    const time = cleanCutoff(args.time);
    const existing = await ctx.db.query("systemSettings").withIndex("by_key", (q) => q.eq("key", MEAL_CUTOFF_SETTING)).unique();
    const now = Date.now();
    if (existing) await ctx.db.patch(existing._id, { stringValue: time, updatedBy: actor.userId, updatedAt: now });
    else await ctx.db.insert("systemSettings", { key: MEAL_CUTOFF_SETTING, stringValue: time, updatedBy: actor.userId, createdAt: now, updatedAt: now });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "boarding.meal_cutoff_set", details: JSON.stringify({ time }) });
  },
});

/** Students who left a lớp bán trú in the last 14 days because they stopped school (for the page banner). */
export const recentLeavers = query({
  args: {},
  handler: async (ctx) => {
    const actor = await boardingActorOrThrow(ctx);
    return await recentLeaverRows(ctx, actor.role, actor.assignedClassIds);
  },
});

export const LEAVER_NOTICE_MS = 14 * 24 * 3600 * 1000;

async function recentLeaverRows(ctx: DbCtx, role: BoardingRole | null, assignedClassIds: Set<string>) {
  const now = Date.now();
  const years = await ctx.db.query("schoolYears").collect();
  const year = pickSchoolYearForDate(years, vietnamNow().today);
  if (!year || !role) return [];
  const rows = await ctx.db
    .query("boardingMembers")
    .withIndex("by_year_left", (q) => q.eq("schoolYearId", String(year._id)).gt("leftAt", now - LEAVER_NOTICE_MS))
    .collect();
  const out = [];
  for (const member of rows) {
    if (member.leftReason !== "withdrawn") continue;
    if (!canWorkOnClass(role, assignedClassIds, String(member.classId))) continue;
    const student = await ctx.db.get(member.studentId as any);
    const boardingClass = await ctx.db.get(member.classId as any);
    out.push({
      memberId: String(member._id),
      fullName: (student as any)?.fullName || "",
      className: (boardingClass as any)?.name || "",
      lastDay: member.endDate || "",
      leftAt: member.leftAt || 0,
    });
  }
  return out.sort((a, b) => b.leftAt - a.leftAt);
}

/**
 * Bell items for Quản lý / Nghiệp vụ bán trú: a student of their lớp bán trú stopped school (nghỉ
 * học in Lớp học) and was taken out of bán trú. The text never carries the student's name (Android
 * shows feed text on the lock screen); the Bán trú page lists the names.
 */
export async function boardingNotificationItems(ctx: DbCtx, user: any, boardingAccess: string | undefined) {
  const role = boardingRoleFor(user.role, boardingAccess);
  if (!role) return [];
  const assigned = await ctx.db
    .query("boardingClassStaff")
    .withIndex("by_user", (q) => q.eq("userId", String(user._id)))
    .collect();
  const rows = await recentLeaverRows(ctx, role, new Set(assigned.map((row) => String(row.classId))));
  return rows.map((row) => ({
    key: `boarding:student_left:${row.memberId}`,
    kind: "boarding" as const,
    sourceType: "boarding_student_left" as const,
    sourceId: row.memberId,
    menu: "boarding",
    title: "Học sinh rời lớp bán trú",
    description: `Một học sinh lớp bán trú ${row.className} đã nghỉ học${row.lastDay ? `, ăn bán trú đến hết ngày ${row.lastDay.split("-").reverse().join("/")}` : ""}.`,
    dueAt: row.leftAt,
    milestoneHours: 0,
    milestoneLabel: "Bán trú",
    availableAt: row.leftAt,
  }));
}

/**
 * Called by homeroomClasses.withdrawStudent: the student stops school from `date`, so they leave
 * their lớp bán trú (last meal the day before) and the people in charge are told (owner rule 8).
 */
export async function leaveBoardingOnWithdraw(
  ctx: MutationCtx,
  args: { studentId: string; schoolYearId: string; date: string; actorUserId: string },
) {
  const rows = await ctx.db
    .query("boardingMembers")
    .withIndex("by_student_year", (q) => q.eq("studentId", args.studentId).eq("schoolYearId", args.schoolYearId))
    .collect();
  const member = rows.find((row) => row.active);
  if (!member) return;
  const lastDay = addDays(args.date, -1);
  const now = Date.now();
  await ctx.db.patch(member._id, {
    endDate: lastDay,
    active: lastDay >= vietnamNow().today,
    leftAt: now,
    leftReason: "withdrawn",
    updatedBy: args.actorUserId,
    updatedAt: now,
  });
  const staff = await ctx.db.query("boardingClassStaff").withIndex("by_class", (q) => q.eq("classId", String(member.classId))).collect();
  const groups = await ctx.db.query("permissionGroups").collect();
  const managerGroups = new Set(
    groups
      .filter((group) => group.active && (group.menuAccess || []).some((entry) => entry.menu === "boarding" && entry.access === "boarding_manager"))
      .map((group) => String(group._id)),
  );
  const users = await ctx.db.query("users").withIndex("by_status", (q) => q.eq("status", "active")).collect();
  const recipients = new Set<string>(staff.map((row) => String(row.userId)));
  for (const user of users) if (user.permissionGroupId && managerGroups.has(String(user.permissionGroupId))) recipients.add(String(user._id));
  recipients.delete(args.actorUserId);
  const boardingClass = await ctx.db.get(member.classId as any);
  if (recipients.size) {
    await ctx.scheduler.runAfter(0, internal.pushActions.sendToUsers, {
      userIds: [...recipients],
      title: "Học sinh rời lớp bán trú",
      body: `Một học sinh lớp bán trú ${(boardingClass as any)?.name || ""} đã nghỉ học. Mở Bán trú để xem.`,
      kind: "boarding",
      sourceType: "boarding_student_left",
      sourceId: String(member._id),
    });
  }
}
