/**
 * Góp ý kỹ thuật (owner 2026-12-22): every signed-in person sends a bug or an idea from the header bug icon,
 * optionally with a screenshot; the browser also logs system errors here (one row per distinct error).
 * Only the Super Admin emails (LVT_AI_SUPER_ADMINS, as Thiết lập AI) read them. Unlike Góp ý (anonymous, for
 * Ban giám hiệu) these carry the sender's name, and the form says so.
 */
import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { canSeeAiSettings } from "./ai";
import { currentUserOrThrow } from "./lib";
import {
  claimDriveUploadCleanup,
  commitDriveUploadStage,
  completeDriveUploadCleanup,
  finalizeDriveUploadStage,
  registerDriveUploadStage,
  releaseDriveUploadCleanup,
} from "./driveUploadStages";
import { acceptedUploadFileName } from "./fileObjects";
import {
  ERROR_SOURCES,
  TECH_FORBIDDEN,
  TECH_INVALID,
  TECH_MESSAGE_MAX,
  TECH_NEW_ERRORS_PER_DAY,
  TECH_NOTE_MAX,
  TECH_REPORTS_PER_DAY,
  TECH_TOO_MANY,
  cleanErrorPath,
  cleanErrorText,
  deviceLabel,
  errorFingerprint,
  isTechKind,
  isTechStatus,
} from "./techReportPolicy";

const PURPOSE = "tech-report";
const DAY_MS = 24 * 60 * 60 * 1000;
const LIST_MAX = 200;
const BELL_DAYS = 30;
const PHOTO = /\.(jpe?g|png|webp)$/i;

async function senderOrThrow(ctx: any) {
  const user = await currentUserOrThrow(ctx);
  if (user.status !== "active" || user.mustChangePassword) throw new Error(TECH_FORBIDDEN);
  return user;
}

async function readerOrThrow(ctx: any) {
  const user = await currentUserOrThrow(ctx);
  if (!canSeeAiSettings(user)) throw new Error(TECH_FORBIDDEN);
  return user;
}

export const submit = mutation({
  args: {
    kind: v.string(),
    message: v.string(),
    path: v.string(),
    pageTitle: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    screen: v.optional(v.string()),
    cleanupToken: v.optional(v.string()),
    driveFileId: v.optional(v.string()),
    driveChecksum: v.optional(v.string()),
    fileName: v.optional(v.string()),
    fileSize: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await senderOrThrow(ctx);
    const message = args.message.trim();
    if (!isTechKind(args.kind) || !message || message.length > TECH_MESSAGE_MAX) throw new ConvexError(TECH_INVALID);
    const now = Date.now();
    const recent = await ctx.db
      .query("techReports")
      .withIndex("by_user_created", (q) => q.eq("userId", String(user._id)).gte("createdAt", now - DAY_MS))
      .take(TECH_REPORTS_PER_DAY);
    if (recent.length >= TECH_REPORTS_PER_DAY) throw new ConvexError(TECH_TOO_MANY);
    let photo = {};
    if (args.cleanupToken || args.driveFileId) {
      const fileName = acceptedUploadFileName(encodeURIComponent(String(args.fileName || "")));
      const fileSize = Number(args.fileSize);
      if (!args.cleanupToken || !args.driveFileId || !fileName || !PHOTO.test(fileName) || !Number.isInteger(fileSize) || fileSize <= 0) {
        throw new ConvexError(TECH_INVALID);
      }
      await commitDriveUploadStage(ctx, { cleanupToken: args.cleanupToken, driveFileId: args.driveFileId }, String(user._id), PURPOSE);
      photo = {
        driveFileId: args.driveFileId,
        fileName,
        fileSize,
        driveChecksum: /^[0-9a-f]{64}$/.test(String(args.driveChecksum || "")) ? String(args.driveChecksum) : undefined,
      };
    }
    const id = await ctx.db.insert("techReports", {
      userId: String(user._id),
      kind: args.kind,
      message,
      path: cleanErrorPath(args.path),
      pageTitle: String(args.pageTitle || "").slice(0, 80),
      device: deviceLabel(args.userAgent),
      screen: String(args.screen || "").slice(0, 60),
      ...photo,
      status: "new",
      createdAt: now,
      updatedAt: now,
    });
    const readers = (await ctx.db.query("users").collect()).filter((row) => canSeeAiSettings(row) && String(row._id) !== String(user._id));
    if (readers.length) {
      // Lock screens show this: who and what kind, never the text.
      await ctx.scheduler.runAfter(0, internal.pushActions.sendToUsers, {
        userIds: readers.map((row) => String(row._id)),
        title: args.kind === "bug" ? "Báo lỗi mới" : "Góp ý kỹ thuật mới",
        body: `${user.name || "Một người dùng"} vừa gửi. Mở menu Góp ý kỹ thuật để xem.`,
        kind: "tech",
        sourceType: "tech_report",
        sourceId: String(id),
      });
    }
    return { id };
  },
});

/** A system error met by a signed-in browser. Never throws: logging must not cause a second error. */
export const logError = mutation({
  args: {
    source: v.string(),
    message: v.string(),
    where: v.optional(v.string()),
    path: v.optional(v.string()),
    stack: v.optional(v.string()),
    requestId: v.optional(v.string()),
    build: v.optional(v.string()),
    userAgent: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const user = userId ? await ctx.db.get(userId) : null;
    if (!user || user.status !== "active") return null;
    const message = cleanErrorText(args.message);
    if (!message || !(ERROR_SOURCES as readonly string[]).includes(args.source)) return null;
    const where = cleanErrorText(args.where, 120);
    const fingerprint = errorFingerprint({ source: args.source, where, message });
    const now = Date.now();
    const latest = {
      path: cleanErrorPath(args.path),
      stack: cleanErrorText(args.stack, 700),
      requestId: String(args.requestId || "").replace(/[^\w-]/g, "").slice(0, 40),
      build: String(args.build || "").replace(/[^\w.-]/g, "").slice(0, 60),
      device: deviceLabel(args.userAgent),
      lastUserId: String(user._id),
      lastAt: now,
    };
    const existing = await ctx.db.query("systemErrors").withIndex("by_fingerprint", (q) => q.eq("fingerprint", fingerprint)).first();
    if (existing) {
      // Met again after "Đã xử lý": back to the open list.
      await ctx.db.patch(existing._id, { ...latest, count: existing.count + 1, status: existing.status === "done" ? "new" : existing.status });
      return null;
    }
    const today = await ctx.db.query("systemErrors").withIndex("by_first", (q) => q.gte("firstAt", now - DAY_MS)).take(TECH_NEW_ERRORS_PER_DAY);
    if (today.length >= TECH_NEW_ERRORS_PER_DAY) return null;
    await ctx.db.insert("systemErrors", { fingerprint, source: args.source, message, where, ...latest, count: 1, status: "new", firstAt: now });
    return null;
  },
});

async function peopleOf(ctx: any, ids: string[]) {
  const names = new Map<string, { name: string; department: string }>();
  for (const raw of new Set(ids)) {
    const id = ctx.db.normalizeId("users", raw);
    const user = id ? await ctx.db.get(id) : null;
    const departmentId = user?.departmentId ? ctx.db.normalizeId("departments", user.departmentId) : null;
    const department = departmentId ? await ctx.db.get(departmentId) : null;
    names.set(raw, { name: user?.name || "—", department: department?.name || "" });
  }
  return names;
}

export const listReports = query({
  args: { status: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await readerOrThrow(ctx);
    const status = args.status && isTechStatus(args.status) ? args.status : null;
    const rows = status
      ? await ctx.db.query("techReports").withIndex("by_status_created", (q) => q.eq("status", status)).order("desc").take(LIST_MAX)
      : await ctx.db.query("techReports").withIndex("by_created").order("desc").take(LIST_MAX);
    const people = await peopleOf(ctx, rows.map((row) => row.userId));
    return rows.map((row) => ({
      _id: row._id,
      kind: row.kind,
      message: row.message,
      path: row.path,
      pageTitle: row.pageTitle || "",
      device: row.device,
      screen: row.screen || "",
      fileName: row.driveFileId ? row.fileName || "anh.jpg" : "",
      status: row.status,
      note: row.note || "",
      createdAt: row.createdAt,
      senderName: people.get(row.userId)?.name || "—",
      senderDepartment: people.get(row.userId)?.department || "",
    }));
  },
});

export const listErrors = query({
  args: { status: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await readerOrThrow(ctx);
    const status = args.status && isTechStatus(args.status) ? args.status : null;
    const rows = status
      ? await ctx.db.query("systemErrors").withIndex("by_status_last", (q) => q.eq("status", status)).order("desc").take(LIST_MAX)
      : await ctx.db.query("systemErrors").withIndex("by_last").order("desc").take(LIST_MAX);
    const people = await peopleOf(ctx, rows.map((row) => row.lastUserId));
    return rows.map(({ fingerprint: _fingerprint, lastUserId, ...row }) => ({ ...row, lastUserName: people.get(lastUserId)?.name || "—" }));
  },
});

export const setReport = mutation({
  args: { reportId: v.id("techReports"), status: v.string(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await readerOrThrow(ctx);
    const row = await ctx.db.get(args.reportId);
    const note = args.note?.trim();
    if (!row || !isTechStatus(args.status) || (note && note.length > TECH_NOTE_MAX)) throw new ConvexError(TECH_INVALID);
    await ctx.db.patch(row._id, { status: args.status, ...(note !== undefined ? { note } : {}), handledBy: String(user._id), updatedAt: Date.now() });
  },
});

export const setError = mutation({
  args: { errorId: v.id("systemErrors"), status: v.string() },
  handler: async (ctx, args) => {
    await readerOrThrow(ctx);
    const row = await ctx.db.get(args.errorId);
    if (!row || !isTechStatus(args.status)) throw new ConvexError(TECH_INVALID);
    await ctx.db.patch(row._id, { status: args.status });
  },
});

/** Web bell of the Super Admins (own query, like feedback:bell). Items name the sender, never the text. */
export const bell = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUserOrThrow(ctx);
    if (!canSeeAiSettings(user)) return { items: [], unreadCount: 0, newCount: 0, errorCount: 0 };
    const rows = await ctx.db
      .query("techReports")
      .withIndex("by_status_created", (q) => q.eq("status", "new").gte("createdAt", Date.now() - BELL_DAYS * DAY_MS))
      .order("desc")
      .take(100);
    const people = await peopleOf(ctx, rows.slice(0, 20).map((row) => row.userId));
    const items = [];
    let unreadCount = 0;
    for (const row of rows.slice(0, 20)) {
      const key = `tech:report:${String(row._id)}`;
      const read = await ctx.db
        .query("notificationReads")
        .withIndex("by_user_key", (q) => q.eq("userId", user._id).eq("notificationKey", key))
        .unique();
      if (!read) unreadCount += 1;
      items.push({
        key,
        kind: "tech",
        sourceType: "tech_report",
        sourceId: String(row._id),
        menu: "tech-reports",
        title: row.kind === "bug" ? "Báo lỗi mới" : "Góp ý kỹ thuật mới",
        description: `${people.get(row.userId)?.name || "—"}${row.pageTitle ? ` · trang ${row.pageTitle}` : ""}`,
        dueAt: row.createdAt,
        availableAt: row.createdAt,
        milestoneHours: 0,
        milestoneLabel: "Góp ý kỹ thuật",
        read: Boolean(read),
      });
    }
    const errors = await ctx.db.query("systemErrors").withIndex("by_status_last", (q) => q.eq("status", "new")).take(100);
    return { items, unreadCount, newCount: rows.length, errorCount: errors.length };
  },
});

/* ------------------------------------------------------------ ảnh chụp màn hình (gateway, purpose "tech-report") */

export const authorizeFileUpload = query({
  args: {},
  handler: async (ctx) => ({ userId: String((await senderOrThrow(ctx))._id) }),
});

export const authorizeFileDownload = query({
  args: { reportId: v.string() },
  handler: async (ctx, args) => {
    await readerOrThrow(ctx);
    const id = ctx.db.normalizeId("techReports", args.reportId);
    const row = id ? await ctx.db.get(id) : null;
    if (!row?.driveFileId) throw new Error(TECH_INVALID);
    return { driveFileId: row.driveFileId, fileName: row.fileName || "anh.jpg", fileSize: row.fileSize || 0, driveChecksum: row.driveChecksum || null };
  },
});

export const registerDriveUpload = mutation({
  args: { cleanupToken: v.string(), driveFileId: v.string() },
  handler: async (ctx, args) => await registerDriveUploadStage(ctx, args, String((await senderOrThrow(ctx))._id), PURPOSE),
});

export const claimStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => await claimDriveUploadCleanup(ctx, args, String((await senderOrThrow(ctx))._id), PURPOSE),
});

export const finalizeStagedUpload = mutation({
  args: { cleanupToken: v.string() },
  handler: async (ctx, args) => await finalizeDriveUploadStage(ctx, args.cleanupToken, String((await senderOrThrow(ctx))._id), PURPOSE),
});

export const completeStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => await completeDriveUploadCleanup(ctx, args, String((await senderOrThrow(ctx))._id), PURPOSE),
});

export const releaseStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => await releaseDriveUploadCleanup(ctx, args, String((await senderOrThrow(ctx))._id), PURPOSE),
});
