/**
 * Đánh giá bảo mẫu (Bán trú → Đánh giá), owner 2026-12-11.
 * Quản lý bán trú (and admin/mod) record violations, keep the criteria list, write a comment and
 * decide by hand "Tiếp tục / Ngưng hợp tác" (no automatic threshold). Users with Bán trú at
 * "Xem tối cao" (Ban Giám hiệu) read everything and export. Nghiệp vụ bán trú (the bảo mẫu
 * themselves) have no access, not even to their own score. Enforced here.
 */
import { v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { currentUserOrThrow, isNannyRole, resolveUserMenuAccess, type DbCtx } from "./lib";
import { writeAudit } from "./homeroomContext";
import {
  claimDriveUploadCleanup,
  commitDriveUploadStage,
  completeDriveUploadCleanup,
  finalizeDriveUploadStage,
  registerDriveUploadStage,
  releaseDriveUploadCleanup,
} from "./driveUploadStages";
import { acceptedUploadFileName } from "./fileObjects";
import { pickSchoolYearForDate } from "./supervisorAttendancePolicy";
import {
  BOARDING_DATE_INVALID,
  BOARDING_EVAL_FORBIDDEN,
  BOARDING_EVAL_INVALID,
  BOARDING_NOTE_TOO_LONG,
  BOARDING_YEAR_NOT_FOUND,
  DEFAULT_EVAL_CRITERIA,
  EVAL_BASE_SCORE,
  EVAL_DECISIONS,
  cleanCriterion,
  evalAccess,
  evalScore,
} from "./boardingPolicy";

const YMD = /^\d{4}-\d{2}-\d{2}$/;

async function evalActorOrThrow(ctx: DbCtx, needEdit = false) {
  const user = await currentUserOrThrow(ctx);
  if (user.status !== "active") throw new Error("USER_NOT_ACTIVE");
  if (user.mustChangePassword) throw new Error("PASSWORD_CHANGE_REQUIRED");
  const access = evalAccess(user.role, (await resolveUserMenuAccess(ctx, user)).boarding);
  if (!access.canView || (needEdit && !access.canEdit)) throw new Error(BOARDING_EVAL_FORBIDDEN);
  return { user, userId: String(user._id), ...access };
}

async function yearOrThrow(ctx: DbCtx, schoolYearId?: string) {
  const years = await ctx.db.query("schoolYears").collect();
  const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const year = schoolYearId
    ? years.find((row) => String(row._id) === schoolYearId)
    : pickSchoolYearForDate(years, today) || years.find((row) => row.active);
  if (!year) throw new Error(BOARDING_YEAR_NOT_FOUND);
  return { year, years };
}

async function activeCriteria(ctx: DbCtx) {
  return await ctx.db
    .query("boardingEvalCriteria")
    .withIndex("by_active_order", (q) => q.eq("active", true))
    .collect();
}

/** Access flags for the Bán trú page (no throw: the tab is just hidden). */
/**
 * Who can be scored in a school year (góp ý tập huấn 2026-12-21): every active Bảo mẫu account plus
 * everyone in a lớp bán trú's Phân công that year — giáo viên phụ trách included.
 */
async function assignedStaffIds(ctx: DbCtx, yearId: string) {
  const classes = await ctx.db
    .query("boardingClasses")
    .withIndex("by_year_active", (q) => q.eq("schoolYearId", yearId).eq("active", true))
    .collect();
  const rows = (
    await Promise.all(classes.map((row) => ctx.db.query("boardingClassStaff").withIndex("by_class", (q) => q.eq("classId", String(row._id))).collect()))
  ).flat();
  return new Set(rows.map((row) => String(row.userId)));
}

async function isEvalTarget(ctx: DbCtx, user: any, yearId: string) {
  if (!user || user.status !== "active") return false;
  return isNannyRole(user.role) || (await assignedStaffIds(ctx, yearId)).has(String(user._id));
}

export const access = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUserOrThrow(ctx);
    if (user.status !== "active" || user.mustChangePassword) return { canView: false, canEdit: false };
    return evalAccess(user.role, (await resolveUserMenuAccess(ctx, user)).boarding);
  },
});

/**
 * Bảng điểm: every active Bảo mẫu account (role "nanny", owner 2026-12-11 — giáo viên phụ trách bán trú
 * are not evaluated here), plus anyone already scored that year so history stays visible, counts per criterion, deduction, score and the manager's decision. `month` (YYYY-MM)
 * narrows the events to that month.
 */
export const summary = query({
  args: { schoolYearId: v.optional(v.string()), month: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await evalActorOrThrow(ctx);
    const { year, years } = await yearOrThrow(ctx, args.schoolYearId);
    const yearId = String(year._id);
    if (args.month && !/^\d{4}-\d{2}$/.test(args.month)) throw new Error(BOARDING_DATE_INVALID);
    const [criteria, events, reviews, classes] = await Promise.all([
      activeCriteria(ctx),
      ctx.db.query("boardingEvalEvents").withIndex("by_year_active", (q) => q.eq("schoolYearId", yearId).eq("active", true)).collect(),
      ctx.db.query("boardingEvalReviews").collect().then((rows) => rows.filter((row) => row.schoolYearId === yearId)),
      ctx.db.query("boardingClasses").withIndex("by_year_active", (q) => q.eq("schoolYearId", yearId).eq("active", true)).collect(),
    ]);
    const staff = (
      await Promise.all(
        classes.map((row) => ctx.db.query("boardingClassStaff").withIndex("by_class", (q) => q.eq("classId", String(row._id))).collect()),
      )
    ).flat();
    const classNames = new Map(classes.map((row) => [String(row._id), row.name]));
    const inPeriod = events.filter((event) => !args.month || event.date.startsWith(args.month));
    const nannies = (await ctx.db.query("users").withIndex("by_status", (q) => q.eq("status", "active")).collect()).filter((user) => isNannyRole(user.role));
    // Anyone already scored or reviewed that year stays listed (history), even if not a Bảo mẫu (any more).
    const userIds = new Set<string>([
      ...nannies.map((user) => String(user._id)),
      ...staff.map((row) => String(row.userId)),
      ...events.map((row) => row.userId),
      ...reviews.map((row) => row.userId),
    ]);
    const people = [];
    for (const userId of userIds) {
      const id = ctx.db.normalizeId("users", userId);
      const user = id ? await ctx.db.get(id) : null;
      if (!user) continue;
      const mine = inPeriod.filter((event) => event.userId === userId);
      const counts: Record<string, number> = {};
      for (const event of mine) counts[event.criterionId] = (counts[event.criterionId] || 0) + event.count;
      const review = reviews.find((row) => row.userId === userId);
      people.push({
        userId,
        name: user.name || user.email || "",
        active: user.status === "active",
        isNanny: isNannyRole(user.role),
        // Can receive a new violation now: active Bảo mẫu or someone in this year's Phân công.
        canScore: user.status === "active" && (isNannyRole(user.role) || staff.some((row) => String(row.userId) === userId)),
        // Phân công slot(s) this year (row kind; older rows from the role): teacher, nanny or both.
        staffKind: (() => {
          const kinds = new Set(
            staff.filter((row) => String(row.userId) === userId).map((row) => (row.kind === "nanny" || (!row.kind && isNannyRole(user.role)) ? "nanny" : "teacher")),
          );
          if (kinds.size === 2) return "both";
          if (kinds.size === 1) return [...kinds][0];
          return isNannyRole(user.role) ? "nanny" : "";
        })(),
        classes: staff.filter((row) => String(row.userId) === userId).map((row) => classNames.get(String(row.classId)) || "").filter(Boolean),
        counts,
        events: mine.length,
        ...evalScore(mine),
        decision: review?.decision || "",
        comment: review?.comment || "",
      });
    }
    people.sort((a, b) => a.name.localeCompare(b.name, "vi"));
    return {
      canEdit: actor.canEdit,
      baseScore: EVAL_BASE_SCORE,
      schoolYear: { _id: yearId, name: year.name, startDate: year.startDate, endDate: year.endDate },
      schoolYears: years.map((row) => ({ _id: String(row._id), name: row.name })).sort((a, b) => b.name.localeCompare(a.name)),
      month: args.month || "",
      criteria: criteria
        .sort((a, b) => a.order - b.order)
        .map((row) => ({ _id: String(row._id), group: row.group, label: row.label, points: row.points })),
      // Criteria retired after being used still show as columns, so old counts stay visible.
      retired: [...new Map(inPeriod.filter((e) => !criteria.some((c) => String(c._id) === e.criterionId)).map((e) => [e.criterionId, { _id: e.criterionId, group: e.criterionGroup, label: e.criterionLabel, points: e.points }])).values()],
      people,
    };
  },
});

/** Every recorded violation of one person in the year (newest first). */
export const personEvents = query({
  args: { schoolYearId: v.string(), userId: v.string() },
  handler: async (ctx, args) => {
    await evalActorOrThrow(ctx);
    const rows = await ctx.db
      .query("boardingEvalEvents")
      .withIndex("by_year_user", (q) => q.eq("schoolYearId", args.schoolYearId).eq("userId", args.userId).eq("active", true))
      .collect();
    const names = new Map<string, string>();
    for (const row of rows) {
      if (names.has(row.createdBy)) continue;
      const id = ctx.db.normalizeId("users", row.createdBy);
      const user = id ? await ctx.db.get(id) : null;
      names.set(row.createdBy, user?.name || user?.email || "");
    }
    return rows
      .map((row) => ({
        _id: String(row._id),
        date: row.date,
        group: row.criterionGroup,
        label: row.criterionLabel,
        points: row.points,
        count: row.count,
        note: row.note || "",
        hasPhoto: Boolean(row.driveFileId),
        fileName: row.fileName || "",
        createdByName: names.get(row.createdBy) || "",
      }))
      .sort((a, b) => b.date.localeCompare(a.date));
  },
});

/** Seed the school's 18 criteria the first time Đánh giá is opened by a Quản lý. */
export const ensureCriteria = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await evalActorOrThrow(ctx, true);
    if ((await ctx.db.query("boardingEvalCriteria").first()) !== null) return { seeded: 0 };
    const now = Date.now();
    for (const [order, row] of DEFAULT_EVAL_CRITERIA.entries()) {
      await ctx.db.insert("boardingEvalCriteria", { ...row, order, active: true, updatedBy: actor.userId, createdAt: now, updatedAt: now });
    }
    return { seeded: DEFAULT_EVAL_CRITERIA.length };
  },
});

export const saveCriterion = mutation({
  args: { criterionId: v.optional(v.string()), group: v.string(), label: v.string(), points: v.number() },
  handler: async (ctx, args) => {
    const actor = await evalActorOrThrow(ctx, true);
    const clean = cleanCriterion(args);
    const now = Date.now();
    if (args.criterionId) {
      const id = ctx.db.normalizeId("boardingEvalCriteria", args.criterionId);
      const row = id ? await ctx.db.get(id) : null;
      if (!row || !row.active) throw new Error(BOARDING_EVAL_INVALID);
      await ctx.db.patch(row._id, { ...clean, updatedBy: actor.userId, updatedAt: now });
    } else {
      const order = (await activeCriteria(ctx)).reduce((max, row) => Math.max(max, row.order), -1) + 1;
      await ctx.db.insert("boardingEvalCriteria", { ...clean, order, active: true, updatedBy: actor.userId, createdAt: now, updatedAt: now });
    }
    await writeAudit(ctx, { actorUserId: actor.userId, action: "boarding.eval_criterion_saved", details: JSON.stringify(clean) });
  },
});

/** Retire a criterion: recorded violations keep their own label and points. */
export const removeCriterion = mutation({
  args: { criterionId: v.string() },
  handler: async (ctx, args) => {
    const actor = await evalActorOrThrow(ctx, true);
    const id = ctx.db.normalizeId("boardingEvalCriteria", args.criterionId);
    const row = id ? await ctx.db.get(id) : null;
    if (!row || !row.active) throw new Error(BOARDING_EVAL_INVALID);
    await ctx.db.patch(row._id, { active: false, updatedBy: actor.userId, updatedAt: Date.now() });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "boarding.eval_criterion_removed", details: JSON.stringify({ label: row.label }) });
  },
});

export const addEvent = mutation({
  args: {
    schoolYearId: v.string(),
    userId: v.string(),
    criterionId: v.string(),
    date: v.string(),
    count: v.optional(v.number()),
    note: v.optional(v.string()),
    // Optional hình minh chứng, staged through the gateway (purpose "boarding-eval").
    cleanupToken: v.optional(v.string()),
    driveFileId: v.optional(v.string()),
    fileName: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    driveChecksum: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await evalActorOrThrow(ctx, true);
    const { year } = await yearOrThrow(ctx, args.schoolYearId);
    if (!YMD.test(args.date) || args.date < year.startDate || args.date > year.endDate) throw new Error(BOARDING_DATE_INVALID);
    const cid = ctx.db.normalizeId("boardingEvalCriteria", args.criterionId);
    const criterion = cid ? await ctx.db.get(cid) : null;
    if (!criterion || !criterion.active) throw new Error(BOARDING_EVAL_INVALID);
    const uid = ctx.db.normalizeId("users", args.userId);
    const target = uid ? await ctx.db.get(uid) : null;
    // Bảo mẫu and giáo viên phụ trách in this year's Phân công (góp ý tập huấn 2026-12-21).
    if (!target || !(await isEvalTarget(ctx, target, String(year._id)))) throw new Error(BOARDING_EVAL_INVALID);
    const count = args.count ?? 1;
    if (!Number.isInteger(count) || count < 1 || count > 20) throw new Error(BOARDING_EVAL_INVALID);
    const note = String(args.note || "").trim();
    if (note.length > 500) throw new Error(BOARDING_NOTE_TOO_LONG);
    const file = await attachEvalPhoto(ctx, actor.userId, args);
    const now = Date.now();
    await ctx.db.insert("boardingEvalEvents", {
      ...file,
      schoolYearId: String(year._id),
      userId: String(target._id),
      criterionId: String(criterion._id),
      criterionLabel: criterion.label,
      criterionGroup: criterion.group,
      points: criterion.points,
      count,
      date: args.date,
      note: note || undefined,
      active: true,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      actorUserId: actor.userId,
      targetUserId: String(target._id),
      action: "boarding.eval_event_added",
      details: JSON.stringify({ date: args.date, criterion: criterion.label, count }),
    });
  },
});

export const removeEvent = mutation({
  args: { eventId: v.string() },
  handler: async (ctx, args) => {
    const actor = await evalActorOrThrow(ctx, true);
    const id = ctx.db.normalizeId("boardingEvalEvents", args.eventId);
    const row = id ? await ctx.db.get(id) : null;
    if (!row || !row.active) throw new Error(BOARDING_EVAL_INVALID);
    await ctx.db.patch(row._id, { active: false, removedBy: actor.userId, updatedAt: Date.now() });
    await writeAudit(ctx, {
      actorUserId: actor.userId,
      targetUserId: row.userId,
      action: "boarding.eval_event_removed",
      details: JSON.stringify({ date: row.date, criterion: row.criterionLabel }),
    });
  },
});

/** Quản lý's comment and decision for the year (decided by hand, owner rule 4). */
export const setReview = mutation({
  args: { schoolYearId: v.string(), userId: v.string(), decision: v.string(), comment: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await evalActorOrThrow(ctx, true);
    const { year } = await yearOrThrow(ctx, args.schoolYearId);
    if (args.decision && !(EVAL_DECISIONS as readonly string[]).includes(args.decision)) throw new Error(BOARDING_EVAL_INVALID);
    const comment = String(args.comment || "").trim();
    if (comment.length > 2000) throw new Error(BOARDING_NOTE_TOO_LONG);
    const uid = ctx.db.normalizeId("users", args.userId);
    const target = uid ? await ctx.db.get(uid) : null;
    if (!target) throw new Error(BOARDING_EVAL_INVALID);
    if (!(await isEvalTarget(ctx, target, String(year._id)))) {
      // Someone no longer scored keeps a review only when already scored or reviewed that year.
      const scored = await ctx.db
        .query("boardingEvalEvents")
        .withIndex("by_year_user", (q) => q.eq("schoolYearId", String(year._id)).eq("userId", args.userId).eq("active", true))
        .first();
      const reviewed = await ctx.db
        .query("boardingEvalReviews")
        .withIndex("by_year_user", (q) => q.eq("schoolYearId", String(year._id)).eq("userId", args.userId))
        .first();
      if (!scored && !reviewed) throw new Error(BOARDING_EVAL_INVALID);
    }
    const existing = await ctx.db
      .query("boardingEvalReviews")
      .withIndex("by_year_user", (q) => q.eq("schoolYearId", String(year._id)).eq("userId", args.userId))
      .first();
    const now = Date.now();
    const patch = { decision: args.decision || undefined, comment: comment || undefined, updatedBy: actor.userId, updatedAt: now };
    if (existing) await ctx.db.patch(existing._id, patch);
    else await ctx.db.insert("boardingEvalReviews", { schoolYearId: String(year._id), userId: args.userId, ...patch, createdAt: now });
    await writeAudit(ctx, {
      actorUserId: actor.userId,
      targetUserId: args.userId,
      action: "boarding.eval_review_set",
      details: JSON.stringify({ schoolYearId: year._id, decision: args.decision || null }),
    });
  },
});

/* ------------------------------------------------------------ hình minh chứng (gateway) */

const PHOTO_EXTENSIONS = /\.(jpe?g|png)$/i;

async function attachEvalPhoto(ctx: MutationCtx, actorId: string, args: any) {
  if (!args.cleanupToken && !args.driveFileId) return {};
  if (!args.cleanupToken || !args.driveFileId) throw new Error(BOARDING_EVAL_INVALID);
  const fileName = acceptedUploadFileName(encodeURIComponent(String(args.fileName || "")));
  const fileSize = Number(args.fileSize);
  if (!fileName || !PHOTO_EXTENSIONS.test(fileName) || !Number.isInteger(fileSize) || fileSize <= 0) throw new Error(BOARDING_EVAL_INVALID);
  await commitDriveUploadStage(ctx, { cleanupToken: args.cleanupToken, driveFileId: args.driveFileId }, actorId, "boarding-eval");
  return {
    driveFileId: String(args.driveFileId),
    fileName,
    fileSize,
    driveChecksum: /^[0-9a-f]{64}$/.test(String(args.driveChecksum || "")) ? String(args.driveChecksum) : undefined,
  };
}

/** Only people who record violations (Quản lý bán trú, admin/mod) upload. */
export const authorizeFileUpload = query({
  args: {},
  handler: async (ctx) => {
    const actor = await evalActorOrThrow(ctx, true);
    return { userId: actor.userId };
  },
});

/** Everyone who can read the evaluations (never Nghiệp vụ / the evaluated person by that alone). */
export const authorizeFileDownload = query({
  args: { eventId: v.string() },
  handler: async (ctx, args) => {
    await evalActorOrThrow(ctx);
    const id = ctx.db.normalizeId("boardingEvalEvents", args.eventId);
    const row = id ? await ctx.db.get(id) : null;
    if (!row || !row.active || !row.driveFileId) throw new Error(BOARDING_EVAL_INVALID);
    return { driveFileId: row.driveFileId, fileName: row.fileName || "minh-chung.jpg", fileSize: row.fileSize || 0, driveChecksum: row.driveChecksum || null };
  },
});

export const registerDriveUpload = mutation({
  args: { cleanupToken: v.string(), driveFileId: v.string() },
  handler: async (ctx, args) => {
    const actor = await evalActorOrThrow(ctx, true);
    await registerDriveUploadStage(ctx, args, actor.userId, "boarding-eval");
  },
});

export const claimStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => {
    const actor = await evalActorOrThrow(ctx, true);
    return await claimDriveUploadCleanup(ctx, args, actor.userId, "boarding-eval");
  },
});

export const finalizeStagedUpload = mutation({
  args: { cleanupToken: v.string() },
  handler: async (ctx, args) => {
    const actor = await evalActorOrThrow(ctx, true);
    await finalizeDriveUploadStage(ctx, args.cleanupToken, actor.userId, "boarding-eval");
  },
});

export const completeStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => {
    const actor = await evalActorOrThrow(ctx, true);
    await completeDriveUploadCleanup(ctx, args, actor.userId, "boarding-eval");
  },
});

export const releaseStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => {
    const actor = await evalActorOrThrow(ctx, true);
    await releaseDriveUploadCleanup(ctx, args, actor.userId, "boarding-eval");
  },
});
