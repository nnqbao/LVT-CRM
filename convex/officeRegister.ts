/**
 * Sổ văn bản đến / đi (owner 2026-12-16). Rules: convex/officeRegisterPolicy.ts.
 * Văn thư (admin/mod) write; Ban giám hiệu (4–5★) read; "Công khai" publishes an entry to Hồ sơ công khai.
 * Files are private Convex objects staged by the gateway (purpose "register"); downloads go through
 * /api/register/files/:entryId → /lvt-files/object?purpose=register, which re-runs authorizeFileDownload.
 */
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { activePositionLevel, type DbCtx } from "./lib";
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
  canReadRegister,
  canWriteRegister,
  cleanRegisterInput,
  isRegisterDirection,
  nextRegisterSeq,
  REGISTER_FORBIDDEN,
  REGISTER_INVALID,
  REGISTER_NOT_FOUND,
} from "./officeRegisterPolicy";

async function actorOf(ctx: DbCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  const user = await ctx.db.get(userId);
  if (!user) return null;
  const positions = await ctx.db.query("positions").collect();
  return {
    user,
    userId: String(user._id),
    role: user.role,
    status: user.status,
    mustChangePassword: user.mustChangePassword,
    level: activePositionLevel(user as any, positions as any),
  };
}

async function readerOrThrow(ctx: DbCtx) {
  const actor = await actorOf(ctx);
  if (!canReadRegister(actor)) throw new Error(REGISTER_FORBIDDEN);
  return actor!;
}

async function writerOrThrow(ctx: DbCtx) {
  const actor = await actorOf(ctx);
  if (!canWriteRegister(actor)) throw new Error(REGISTER_FORBIDDEN);
  return actor!;
}

async function entryOrThrow(ctx: DbCtx, entryId: string) {
  const id = ctx.db.normalizeId("registerEntries", entryId);
  const row = id ? await ctx.db.get(id) : null;
  if (!row || !row.active) throw new Error(REGISTER_NOT_FOUND);
  return row;
}

async function bookRows(ctx: DbCtx, direction: string, year: number) {
  return await ctx.db
    .query("registerEntries")
    .withIndex("by_direction_year_seq", (q) => q.eq("direction", direction).eq("year", year))
    .collect();
}

function publicRow(row: any, names: Map<string, string>) {
  return {
    _id: String(row._id),
    direction: row.direction,
    year: row.year,
    seq: row.seq,
    registerDate: row.registerDate,
    numberCode: row.numberCode,
    issuedDate: row.issuedDate,
    issuer: row.issuer,
    docTypeName: row.docTypeName,
    summary: row.summary,
    signer: row.signer,
    signerTitle: row.signerTitle || "",
    recipient: row.recipient,
    copies: row.copies ?? null,
    note: row.note,
    hasFile: Boolean(row.driveFileId),
    fileName: row.fileName || "",
    fileSize: row.fileSize || 0,
    extractedBy: row.extractedBy || "",
    isPublic: row.isPublic,
    createdByName: names.get(String(row.createdBy)) || "",
    createdAt: row.createdAt,
    updatedAt: row.updatedAt || row.createdAt,
  };
}

/* ------------------------------------------------------------------ reads */

export const access = query({
  args: {},
  handler: async (ctx) => {
    const actor = await actorOf(ctx);
    return { canRead: canReadRegister(actor), canWrite: canWriteRegister(actor) };
  },
});

/** One book (đến / đi) of one year, newest number first, with the next số for the văn thư. */
export const list = query({
  args: { direction: v.string(), year: v.number() },
  handler: async (ctx, args) => {
    const actor = await readerOrThrow(ctx);
    if (!isRegisterDirection(args.direction) || !Number.isInteger(args.year)) throw new Error(REGISTER_INVALID);
    const rows = await bookRows(ctx, args.direction, args.year);
    const names = new Map<string, string>();
    for (const id of new Set(rows.map((row) => String(row.createdBy)))) {
      const nid = ctx.db.normalizeId("users", id);
      const user = nid ? await ctx.db.get(nid) : null;
      names.set(id, user?.name || "");
    }
    const years = new Set<number>([args.year, new Date().getUTCFullYear()]);
    for (const direction of ["in", "out"]) {
      const first = await ctx.db.query("registerEntries").withIndex("by_direction_year_seq", (q) => q.eq("direction", direction)).first();
      if (first) for (let y = first.year; y <= new Date().getUTCFullYear(); y += 1) years.add(y);
    }
    return {
      canWrite: canWriteRegister(actor),
      nextSeq: nextRegisterSeq(rows),
      years: [...years].sort((a, b) => b - a),
      entries: rows
        .filter((row) => row.active)
        .sort((a, b) => b.seq - a.seq)
        .map((row) => publicRow(row, names)),
    };
  },
});

/* ------------------------------------------------------------------ writes */

const entryArgs = {
  direction: v.string(),
  registerDate: v.string(),
  numberCode: v.optional(v.string()),
  issuedDate: v.optional(v.string()),
  issuer: v.optional(v.string()),
  docTypeName: v.optional(v.string()),
  summary: v.string(),
  signer: v.optional(v.string()),
  signerTitle: v.optional(v.string()),
  recipient: v.optional(v.string()),
  copies: v.optional(v.number()),
  note: v.optional(v.string()),
};

const fileArgs = {
  cleanupToken: v.optional(v.string()),
  driveFileId: v.optional(v.string()),
  fileName: v.optional(v.string()),
  fileSize: v.optional(v.number()),
  driveChecksum: v.optional(v.string()),
  extractedBy: v.optional(v.string()),
};

async function attachFile(ctx: MutationCtx, actorId: string, args: any) {
  if (!args.cleanupToken && !args.driveFileId) return {};
  if (!args.cleanupToken || !args.driveFileId) throw new Error(REGISTER_INVALID);
  const fileName = acceptedUploadFileName(encodeURIComponent(String(args.fileName || "")));
  if (!fileName) throw new Error(REGISTER_INVALID);
  const fileSize = Number(args.fileSize);
  if (!Number.isInteger(fileSize) || fileSize <= 0) throw new Error(REGISTER_INVALID);
  await commitDriveUploadStage(ctx, { cleanupToken: args.cleanupToken, driveFileId: args.driveFileId }, actorId, "register");
  const extractedBy = ["text", "ocr", "docx"].includes(String(args.extractedBy)) ? String(args.extractedBy) : undefined;
  return {
    driveFileId: args.driveFileId as string,
    fileName,
    fileSize,
    driveChecksum: /^[0-9a-f]{64}$/.test(String(args.driveChecksum || "")) ? String(args.driveChecksum) : undefined,
    extractedBy,
  };
}

export const create = mutation({
  args: { ...entryArgs, ...fileArgs },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    const input = cleanRegisterInput(args);
    const file = await attachFile(ctx, actor.userId, args);
    const seq = nextRegisterSeq(await bookRows(ctx, input.direction, input.year));
    const now = Date.now();
    const id = await ctx.db.insert("registerEntries", {
      ...input,
      seq,
      ...file,
      isPublic: false,
      active: true,
      createdBy: actor.userId,
      createdAt: now,
    });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "register.created", details: JSON.stringify({ entryId: id, direction: input.direction, year: input.year, seq }) });
    return { entryId: String(id), seq, year: input.year };
  },
});

/** Edit the fields (the số trong sổ and the year stay). A file can be added when the entry has none. */
export const update = mutation({
  args: { entryId: v.string(), ...entryArgs, ...fileArgs },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    const row = await entryOrThrow(ctx, args.entryId);
    const input = cleanRegisterInput({ ...args, direction: row.direction });
    if (input.year !== row.year) throw new Error(REGISTER_INVALID);
    if (row.driveFileId && args.cleanupToken) throw new Error(REGISTER_INVALID);
    const file = await attachFile(ctx, actor.userId, args);
    const { direction: _direction, year: _year, ...fields } = input;
    await ctx.db.patch(row._id, { ...fields, ...file, updatedBy: actor.userId, updatedAt: Date.now() });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "register.updated", details: JSON.stringify({ entryId: row._id }) });
  },
});

/** Soft delete: the số stays used (never reassigned); the file stays until a later cleanup. */
export const remove = mutation({
  args: { entryId: v.string() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    const row = await entryOrThrow(ctx, args.entryId);
    await ctx.db.patch(row._id, { active: false, isPublic: false, updatedBy: actor.userId, updatedAt: Date.now() });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "register.removed", details: JSON.stringify({ entryId: row._id, seq: row.seq }) });
  },
});

/** "Công khai": show (or stop showing) the entry in Hồ sơ công khai. */
export const setPublic = mutation({
  args: { entryId: v.string(), isPublic: v.boolean() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    const row = await entryOrThrow(ctx, args.entryId);
    await ctx.db.patch(row._id, args.isPublic ? { isPublic: true, publicBy: actor.userId, publicAt: Date.now() } : { isPublic: false });
    await writeAudit(ctx, { actorUserId: actor.userId, action: args.isPublic ? "register.published" : "register.unpublished", details: JSON.stringify({ entryId: row._id }) });
  },
});

/* ------------------------------------------------------------------ files (gateway) */

/** Gateway: may this user upload / extract a register file? */
export const authorizeFileUpload = query({
  args: {},
  handler: async (ctx) => {
    const actor = await writerOrThrow(ctx);
    return { userId: actor.userId };
  },
});

/**
 * Who may download the file of an entry: văn thư + BGH always; every other active staff member only
 * while the entry is Công khai (Hồ sơ công khai), never Bảo mẫu.
 */
export const authorizeFileDownload = query({
  args: { entryId: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorOf(ctx);
    if (!actor || actor.status !== "active" || actor.mustChangePassword) throw new Error(REGISTER_FORBIDDEN);
    const row = await entryOrThrow(ctx, args.entryId);
    const allowed = canReadRegister(actor) || (row.isPublic && actor.role !== "nanny");
    if (!allowed) throw new Error(REGISTER_FORBIDDEN);
    if (!row.driveFileId) throw new Error(REGISTER_NOT_FOUND);
    return { driveFileId: row.driveFileId, fileName: row.fileName || "van-ban", fileSize: row.fileSize || 0, driveChecksum: row.driveChecksum || null };
  },
});

export const registerDriveUpload = mutation({
  args: { cleanupToken: v.string(), driveFileId: v.string() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    await registerDriveUploadStage(ctx, args, actor.userId, "register");
  },
});

export const claimStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    return await claimDriveUploadCleanup(ctx, args, actor.userId, "register");
  },
});

export const finalizeStagedUpload = mutation({
  args: { cleanupToken: v.string() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    await finalizeDriveUploadStage(ctx, args.cleanupToken, actor.userId, "register");
  },
});

export const completeStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    await completeDriveUploadCleanup(ctx, args, actor.userId, "register");
  },
});

export const releaseStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => {
    const actor = await writerOrThrow(ctx);
    await releaseDriveUploadCleanup(ctx, args, actor.userId, "register");
  },
});
