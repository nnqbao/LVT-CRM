/**
 * Private file transfer for the LVT file gateway (scripts/serve-production.mjs).
 * The gateway forwards the signed-in user's bearer token; every request re-runs the same
 * authorization queries/mutations as the rest of the app, inside Convex. No storage URL is
 * ever created or returned, so clients only reach file bytes through `/api/files/...`.
 */
import { v } from "convex/values";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction, internalQuery } from "./_generated/server";
import {
  MAX_PRIVATE_FILE_BYTES,
  acceptedUploadFileName,
  canonicalPrivateFileMime,
  convexObjectKey,
  fileErrorStatus,
  sha256Hex,
  storageIdFromObjectKey,
} from "./fileObjects";

function json(status: number, body: Record<string, unknown>) {
  return new Response(`${JSON.stringify(body)}\n`, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function failure(error: unknown) {
  const { status, code } = fileErrorStatus(error);
  return json(status, { error: code });
}

export const storedObject = internalQuery({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, args) => await ctx.db.system.get("_storage", args.storageId),
});

/**
 * POST /lvt-files/upload — body: the raw file; headers: X-File-Name (URI-encoded),
 * X-LVT-Upload-Purpose (work | people-review | register | records | boarding-eval | tech-report), optional X-LVT-Checksum (hex SHA-256).
 * Stores the object and registers its staged-upload row for the caller in one request.
 */
export const uploadPrivateFile = httpAction(async (ctx, request) => {
  const header = request.headers.get("X-LVT-Upload-Purpose");
  const purpose =
    header === "people-review" || header === "register" || header === "records" || header === "boarding-eval" || header === "tech-report" ? header : "work";
  const moduleApi: any =
    purpose === "register"
      ? api.officeRegister
      : purpose === "records"
        ? api.publicRecords
        : purpose === "boarding-eval"
          ? api.boardingEval
        : purpose === "tech-report"
          ? api.techReports
          : purpose === "work"
            ? api.work
            : api.peopleReview;
  const fileName = acceptedUploadFileName(request.headers.get("X-File-Name"));
  if (!fileName) return json(400, { error: "INVALID_FILE" });
  if (Number(request.headers.get("Content-Length") || 0) > MAX_PRIVATE_FILE_BYTES) {
    return json(413, { error: "FILE_TOO_LARGE" });
  }
  try {
    await ctx.runQuery(moduleApi.authorizeFileUpload, {});
  } catch (error) {
    return failure(error);
  }

  const bytes = await request.arrayBuffer();
  if (bytes.byteLength <= 0) return json(400, { error: "INVALID_FILE" });
  if (bytes.byteLength > MAX_PRIVATE_FILE_BYTES) return json(413, { error: "FILE_TOO_LARGE" });
  const storageId = await ctx.storage.store(new Blob([bytes], { type: canonicalPrivateFileMime(fileName) }));
  const discard = async () => {
    await ctx.storage.delete(storageId).catch(() => {});
  };

  const stored: any = await ctx.runQuery(internal.fileHttp.storedObject, { storageId });
  const checksum = sha256Hex(stored?.sha256);
  const expected = String(request.headers.get("X-LVT-Checksum") || "").trim().toLowerCase();
  if (!stored || !checksum || Number(stored.size) !== bytes.byteLength || (expected && expected !== checksum)) {
    await discard();
    return json(400, { error: "INVALID_FILE" });
  }

  const cleanupToken = crypto.randomUUID();
  const key = convexObjectKey(storageId);
  try {
    await ctx.runMutation(moduleApi.registerDriveUpload, { cleanupToken, driveFileId: key });
  } catch (error) {
    await discard();
    const failed = fileErrorStatus(error);
    return failed.status === 500
      ? json(502, { error: "UPLOAD_REGISTRATION_FAILED" })
      : json(failed.status, { error: failed.code });
  }
  return json(201, { driveFileId: key, cleanupToken, driveChecksum: checksum, fileSize: bytes.byteLength });
});

/** The record's file for the caller, with the same authorization as the rest of the app; a Response = refused. */
async function authorizedFile(ctx: any, params: URLSearchParams): Promise<any> {
  const purpose = params.get("purpose");
  let file: any;
  try {
    if (purpose === "work") {
      file = await ctx.runQuery(api.work.authorizeFileDownload, {
        documentId: String(params.get("documentId") || "") as Id<"officeDocuments">,
      });
    } else if (purpose === "work-evidence") {
      file = await ctx.runQuery(api.work.authorizeEvidenceDownload, {
        workItemId: String(params.get("workItemId") || ""),
        userId: String(params.get("userId") || ""),
      });
    } else if (purpose === "people-review") {
      const kind = params.get("kind");
      if (kind !== "fault" && kind !== "evaluation") return json(400, { error: "INVALID_FILE" });
      file = await ctx.runQuery(api.peopleReview.authorizeFileDownload, {
        kind,
        fileId: String(params.get("fileId") || ""),
      });
    } else if (purpose === "register") {
      file = await ctx.runQuery(api.officeRegister.authorizeFileDownload, { entryId: String(params.get("entryId") || "") });
    } else if (purpose === "records") {
      file = await ctx.runQuery(api.publicRecords.authorizeFileDownload, { recordId: String(params.get("recordId") || "") });
    } else if (purpose === "boarding-eval") {
      file = await ctx.runQuery(api.boardingEval.authorizeFileDownload, { eventId: String(params.get("eventId") || "") });
    } else if (purpose === "tech-report") {
      file = await ctx.runQuery(api.techReports.authorizeFileDownload, { reportId: String(params.get("reportId") || "") });
    } else {
      return json(400, { error: "INVALID_FILE" });
    }
  } catch (error) {
    return failure(error);
  }
  return file;
}

/**
 * GET /lvt-files/object?purpose=work&documentId=… | ?purpose=work-evidence&workItemId=…&userId=… | ?purpose=people-review&kind=fault|evaluation&fileId=…
 *   | ?purpose=register&entryId=… | ?purpose=records&recordId=… | ?purpose=boarding-eval&eventId=… | ?purpose=tech-report&reportId=…
 * Re-authorizes the caller for that record, then streams its Convex Storage object.
 */
export const downloadPrivateFile = httpAction(async (ctx, request) => {
  const file = await authorizedFile(ctx, new URL(request.url).searchParams);
  if (file instanceof Response) return file;
  if (!storageIdFromObjectKey(file?.driveFileId)) return json(404, { error: "FILE_NOT_FOUND" });
  const place = await ctx.runQuery(internal.fileArchive.locate, { key: file.driveFileId });
  // The gateway reads the copy (My Cloud / Drive) and sends it back through /lvt-files/restore.
  if (place.archived) return json(409, { error: "FILE_ARCHIVED", key: file.driveFileId, sha256: place.sha256, driveCopyId: place.driveCopyId });
  const storageId = place.storageId;
  if (!storageId) return json(404, { error: "FILE_NOT_FOUND" });
  const blob = await ctx.storage.get(storageId as Id<"_storage">);
  if (!blob || blob.size <= 0) return json(404, { error: "FILE_NOT_FOUND" });
  // Only bookkeeping for the 30-day archive: never a reason to refuse the file.
  if (place.touch) await ctx.runMutation(internal.fileArchive.touch, { key: file.driveFileId }).catch(() => {});
  return new Response(blob, {
    status: 200,
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Length": String(blob.size),
      "Content-Type": "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

/**
 * POST /lvt-files/restore?<same query as /object> — body: the raw file read from an archive copy. The caller must
 * be allowed to open that record, and the bytes must be exactly the archived ones (SHA-256).
 */
export const restorePrivateFile = httpAction(async (ctx, request) => {
  const file = await authorizedFile(ctx, new URL(request.url).searchParams);
  if (file instanceof Response) return file;
  const place = await ctx.runQuery(internal.fileArchive.locate, { key: String(file?.driveFileId || "") });
  if (!place.archived) return json(200, { restored: false });
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_PRIVATE_FILE_BYTES) return json(400, { error: "INVALID_FILE" });
  const storageId = await ctx.storage.store(new Blob([bytes], { type: canonicalPrivateFileMime(file.fileName || "") }));
  const restored = await ctx.runMutation(internal.fileArchive.markRestored, { key: file.driveFileId, storageId });
  if (!restored) await ctx.storage.delete(storageId).catch(() => {});
  return json(200, { restored });
});
