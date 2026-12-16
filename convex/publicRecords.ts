/**
 * Hồ sơ công khai (owner 2026-12-16). Rules: convex/publicRecordsPolicy.ts.
 * Văn thư (admin/mod) write the records; every staff member except Bảo mẫu reads them and the Sổ văn bản
 * entries marked Công khai. Minh chứng files go through the gateway (purpose "records",
 * /api/records/files/:recordId → /lvt-files/object?purpose=records, re-running authorizeFileDownload).
 */
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { DbCtx } from "./lib";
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
import {
  canReadRecords,
  canWriteRecords,
  cleanRecordInput,
  isRecordCategory,
  isSchoolYearLabel,
  RECORDS_FORBIDDEN,
  RECORDS_INVALID,
  RECORDS_NOT_FOUND,
  schoolYearOf,
} from "./publicRecordsPolicy";

async function actorOf(ctx: DbCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  const user = await ctx.db.get(userId);
  if (!user) return null;
  return { user, userId: String(user._id), role: user.role, status: user.status, mustChangePassword: user.mustChangePassword };
}

async function readerOrThrow(ctx: DbCtx) {
  const actor = await actorOf(ctx);
  if (!canReadRecords(actor)) throw new Error(RECORDS_FORBIDDEN);
  return actor!;
}

async function writerOrThrow(ctx: DbCtx) {
  const actor = await actorOf(ctx);
  if (!canWriteRecords(actor)) throw new Error(RECORDS_FORBIDDEN);
  return actor!;
}

async function recordOrThrow(ctx: DbCtx, recordId: string) {
  const id = ctx.db.normalizeId("publicRecords", recordId);
  const row = id ? await ctx.db.get(id) : null;
  if (!row || !row.active) throw new Error(RECORDS_NOT_FOUND);
  return row;
}

/** One tab (category) of one school year; "documents" = Sổ văn bản entries marked Công khai. */
export const list = query({
  args: { category: v.string(), schoolYear: v.string() },
  handler: async (ctx, args) => {
    const actor = await readerOrThrow(ctx);
    if (!isSchoolYearLabel(args.schoolYear)) throw new Error(RECORDS_INVALID);
    const canWrite = canWriteRecords(actor);
    if (args.category === "documents") {
      const rows = (await ctx.db.query("registerEntries").withIndex("by_public", (q) => q.eq("isPublic", true).eq("active", true)).collect())
        .filter((row) => schoolYearOf(row.registerDate) === args.schoolYear)
        .sort((a, b) => (b.issuedDate || b.registerDate).localeCompare(a.issuedDate || a.registerDate));
      return {
        canWrite,
        records: rows.map((row) => ({
          _id: String(row._id),
          source: "register" as const,
          title: [row.docTypeName, row.summary].filter(Boolean).join(": "),
          decisionNumber: row.numberCode,
          decisionDate: row.issuedDate || row.registerDate,
          signer: [row.signer, row.signerTitle].filter(Boolean).join(" – "),
          awardLevel: "",
          recipient: row.direction === "in" ? row.issuer : "",
          note: "",
          hasFile: Boolean(row.driveFileId),
          fileName: row.fileName || "",
        })),
      };
    }
    if (!isRecordCategory(args.category)) throw new Error(RECORDS_INVALID);
    const rows = await ctx.db
      .query("publicRecords")
      .withIndex("by_category_year", (q) => q.eq("category", args.category).eq("schoolYear", args.schoolYear).eq("active", true))
      .collect();
    rows.sort((a, b) => (b.decisionDate || "").localeCompare(a.decisionDate || "") || b.createdAt - a.createdAt);
    return {
      canWrite,
      records: rows.map((row) => ({
        _id: String(row._id),
        source: "record" as const,
        title: row.title,
        decisionNumber: row.decisionNumber,
        decisionDate: row.decisionDate,
        signer: row.signer,
        awardLevel: row.awardLevel,
        recipient: row.recipient,
        note: row.note,
        hasFile: Boolean(row.driveFileId),
        fileName: row.fileName || "",
      })),
    };
  },
});

/** School years that have records (plus the current one), newest first. */
export const years = query({
  args: {},
  handler: async (ctx) => {
    await readerOrThrow(ctx);
    const now = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    const set = new Set<string>([schoolYearOf(now)]);
    for (const row of await ctx.db.query("publicRecords").collect()) if (row.active) set.add(row.schoolYear);
    for (const row of await ctx.db.query("registerEntries").withIndex("by_public", (q) => q.eq("isPublic", true).eq("active", true)).collect()) {
      set.add(schoolYearOf(row.registerDate));
    }
    return { current: schoolYearOf(now), years: [...set].sort().reverse() };
  },
});

const recordArgs = {
  category: v.string(),
  schoolYear: v.string(),
  title: v.string(),
  decisionNumber: v.optional(v.string()),
  decisionDate: v.optional(v.string()),
  signer: v.optional(v.string()),
  awardLevel: v.optional(v.string()),
  recipient: v.optional(v.string()),
  note: v.optional(v.string()),
  cleanupToken: v.optional(v.string()),
  driveFileId: v.optional(v.string()),
  fileName: v.optional(v.string()),
  fileSize: v.optional(v.number()),
  driveChecksum: v.optional(v.string()),
};

async function attachFile(ctx: MutationCtx, actorId: string, args: any) {
  if (!args.cleanupToken && !args.driveFileId) return {};
  if (!args.cleanupToken || !args.driveFileId) throw new Error(RECORDS_INVALID);
  const fileName = acceptedUploadFileName(encodeURIComponent(String(args.fileName || "")));
  const fileSize = Number(args.fileSize);
  if (!fileName || !Number.isInteger(fileSize) || fileSize <= 0) throw new Error(RECORDS_INVALID);
  await commitDriveUploadStage(ctx, { cleanupToken: args.cleanupToken, driveFileId: args.driveFileId }, actorId, "records");
  return {
    driveFileId: args.driveFileId as string,
    fileName,
    fileSize,
    driveChecksum: /^[0-9a-f]{64}$/.test(String(args.driveChecksum || "")) ? String(args.driveChecksum) : undefined,
  };
}

export const create = mutation({
  args: recordArgs,
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    const input = cleanRecordInput(args);
    const file = await attachFile(ctx, actor.userId, args);
    const id = await ctx.db.insert("publicRecords", { ...input, ...file, active: true, createdBy: actor.userId, createdAt: Date.now() });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "records.created", details: JSON.stringify({ recordId: id, category: input.category }) });
    return String(id);
  },
});

/** Edit; a minh chứng can be added when the record has none. */
export const update = mutation({
  args: { recordId: v.string(), ...recordArgs },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    const row = await recordOrThrow(ctx, args.recordId);
    const input = cleanRecordInput(args);
    if (row.driveFileId && args.cleanupToken) throw new Error(RECORDS_INVALID);
    const file = await attachFile(ctx, actor.userId, args);
    await ctx.db.patch(row._id, { ...input, ...file, updatedBy: actor.userId, updatedAt: Date.now() });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "records.updated", details: JSON.stringify({ recordId: row._id }) });
  },
});

export const remove = mutation({
  args: { recordId: v.string() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    const row = await recordOrThrow(ctx, args.recordId);
    await ctx.db.patch(row._id, { active: false, updatedBy: actor.userId, updatedAt: Date.now() });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "records.removed", details: JSON.stringify({ recordId: row._id }) });
  },
});

/* ------------------------------------------------------------------ files (gateway) */

export const authorizeFileUpload = query({
  args: {},
  handler: async (ctx) => {
    const actor = await writerOrThrow(ctx);
    return { userId: actor.userId };
  },
});

export const authorizeFileDownload = query({
  args: { recordId: v.string() },
  handler: async (ctx, args) => {
    await readerOrThrow(ctx);
    const row = await recordOrThrow(ctx, args.recordId);
    if (!row.driveFileId) throw new Error(RECORDS_NOT_FOUND);
    return { driveFileId: row.driveFileId, fileName: row.fileName || "minh-chung", fileSize: row.fileSize || 0, driveChecksum: row.driveChecksum || null };
  },
});

export const registerDriveUpload = mutation({
  args: { cleanupToken: v.string(), driveFileId: v.string() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    await registerDriveUploadStage(ctx, args, actor.userId, "records");
  },
});

export const claimStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    return await claimDriveUploadCleanup(ctx, args, actor.userId, "records");
  },
});

export const finalizeStagedUpload = mutation({
  args: { cleanupToken: v.string() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    await finalizeDriveUploadStage(ctx, args.cleanupToken, actor.userId, "records");
  },
});

export const completeStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    await completeDriveUploadCleanup(ctx, args, actor.userId, "records");
  },
});

export const releaseStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    await releaseDriveUploadCleanup(ctx, args, actor.userId, "records");
  },
});
