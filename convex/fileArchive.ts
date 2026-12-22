/**
 * Lưu trữ file công việc cũ (owner 2026-12-22). A work file or file bằng chứng nobody opened for 30 days is
 * moved by the nightly scripts/archive-work-files.mjs to the school's My Cloud and a second copy on Google
 * Drive (both encrypted), then its Convex object is deleted. Records keep the same `cvx_` key: `fileArchive`
 * says where the bytes are now. Opening an archived file goes through the same authorization
 * (convex/fileHttp.ts); the gateway reads the copy and puts the bytes back (`/lvt-files/restore`).
 */
import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { ARCHIVE_TOUCH_MS, archiveDue } from "./fileArchivePolicy";
import { sha256Hex, storageIdFromObjectKey } from "./fileObjects";

export async function archiveRow(ctx: any, key: string) {
  return await ctx.db.query("fileArchive").withIndex("by_key", (q: any) => q.eq("key", key)).unique();
}

/** Storage id holding the bytes of a `cvx_` key now; null while archived. */
function liveStorageId(key: string, row: any) {
  if (row && row.status !== "hot") return null;
  return row?.storageId || storageIdFromObjectKey(key);
}

export const locate = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const row = await archiveRow(ctx, args.key);
    return {
      storageId: liveStorageId(args.key, row),
      archived: row?.status === "archived",
      sha256: row?.sha256 || null,
      driveCopyId: row?.driveCopyId || null,
      touch: !row || Date.now() - row.lastOpenedAt > ARCHIVE_TOUCH_MS,
    };
  },
});

/** Someone opened the file: its 30 days start again. */
export const touch = internalMutation({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const row = await archiveRow(ctx, args.key);
    if (row) await ctx.db.patch(row._id, { lastOpenedAt: Date.now() });
    else await ctx.db.insert("fileArchive", { key: args.key, status: "hot", lastOpenedAt: Date.now() });
  },
});

/** Bytes read from a copy, already checked against sha256 by the HTTP action. False = someone restored it first. */
export const markRestored = internalMutation({
  args: { key: v.string(), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const row = await archiveRow(ctx, args.key);
    const object = await ctx.db.system.get("_storage", args.storageId);
    if (row?.status !== "archived" || !object || sha256Hex(object.sha256) !== row.sha256) return false;
    await ctx.db.patch(row._id, { status: "hot", storageId: args.storageId, lastOpenedAt: Date.now() });
    return true;
  },
});

/* ------------------------------------------------------------ nightly job (deploy key only) */

/** Work files and evidence not opened for `days`; `only` limits a test run to one key. */
export const due = internalQuery({
  args: { days: v.number(), limit: v.number(), only: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const keys = new Set<string>();
    const add = (key: unknown) => {
      if (typeof key === "string" && storageIdFromObjectKey(key)) keys.add(key);
    };
    for (const row of await ctx.db.query("officeDocuments").collect()) add(row.driveFileId);
    for (const table of ["workItems", "personalTasks"] as const) {
      for (const row of await ctx.db.query(table).collect()) for (const done of row.completions || []) add(done.driveFileId);
    }
    const now = Date.now();
    const files = [];
    for (const key of keys) {
      if (args.only && key !== args.only) continue;
      const row = await archiveRow(ctx, key);
      const storageId = liveStorageId(key, row);
      const object = storageId ? await ctx.db.system.get("_storage", storageId as any).catch(() => null) : null;
      if (!object || !archiveDue({ lastOpenedAt: row?.lastOpenedAt, storedAt: object._creationTime, now, days: args.days })) continue;
      files.push({ key, size: object.size, sha256: sha256Hex(object.sha256), driveCopyId: row?.driveCopyId || null });
      if (files.length >= args.limit) break;
    }
    return files;
  },
});

export const sourceUrl = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const storageId = liveStorageId(args.key, await archiveRow(ctx, args.key));
    return storageId ? await ctx.storage.getUrl(storageId as any) : null;
  },
});

/**
 * Both copies were read back and match: delete the object here. Refused (false) when the file was opened or
 * changed meanwhile, or the checksum differs.
 */
export const markArchived = internalMutation({
  args: { key: v.string(), sha256: v.string(), driveCopyId: v.string(), days: v.number() },
  handler: async (ctx, args) => {
    const row = await archiveRow(ctx, args.key);
    const storageId = liveStorageId(args.key, row);
    const object = storageId ? await ctx.db.system.get("_storage", storageId as any).catch(() => null) : null;
    const now = Date.now();
    if (!object || !args.driveCopyId || sha256Hex(object.sha256) !== args.sha256) return false;
    if (!archiveDue({ lastOpenedAt: row?.lastOpenedAt, storedAt: object._creationTime, now, days: args.days })) return false;
    const next = { status: "archived", storageId: undefined, sha256: args.sha256, size: object.size, driveCopyId: args.driveCopyId, archivedAt: now };
    if (row) await ctx.db.patch(row._id, next);
    else await ctx.db.insert("fileArchive", { key: args.key, lastOpenedAt: object._creationTime, ...next });
    await ctx.storage.delete(storageId as any);
    return true;
  },
});

/** Copies of files whose record was deleted or replaced: the nightly job removes them, then the row. */
export const deletedCopies = internalQuery({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query("fileArchive").withIndex("by_status", (q) => q.eq("status", "deleted")).take(200)).map((row) => ({ key: row.key, driveCopyId: row.driveCopyId || null })),
});

export const forget = internalMutation({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const row = await archiveRow(ctx, args.key);
    if (row?.status === "deleted") await ctx.db.delete(row._id);
  },
});
