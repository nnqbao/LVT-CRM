import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ConvexHttpClient } from 'convex/browser';
import { anyApi } from 'convex/server';
import { DriveUploadStages } from './lib/drive-upload-stages.mjs';
import { AsyncSemaphore, DriveFileCache, DRIVE_CACHE_TTL_MS, workFileCacheIdentity, workFileVersion } from './lib/drive-file-cache.mjs';
import { retryDriveDownload } from './lib/drive-download-retry.mjs';
import { convexLocalPorts } from './lib/convex-local-ports.mjs';
import {
  convexSiteUrl,
  isConvexObjectKey,
  readConvexObject,
  restoreConvexObject,
  storeConvexObject,
} from './lib/convex-file-objects.mjs';
import { archiveConfig, readArchivedFile } from './lib/file-archive.mjs';
import { PreviewError, canDrawPages, drawPage, openDocument } from './lib/document-pages.mjs';
import { downloadContentPolicy } from './lib/file-content-policy.mjs';
import { FileHttpError, classifyFileError } from './lib/file-http-errors.mjs';
import { matchAvatarFileRoute, matchDriveMutationRoute } from './lib/file-route-policy.mjs';
import { staticFrameHeaders } from './lib/static-frame-policy.mjs';
import { parseByteRange, staticEtag } from './lib/static-range.mjs';
import { wellKnownResponse } from './lib/well-known.mjs';
import {
  buildAuthorizedSharedSchedulePdf,
  parseSharedScheduleQuery,
} from './lib/shared-duty-schedule-pdf.mjs';
import {
  assertStagedUploadOwner,
  settleClaimedUpload,
} from './lib/staged-upload-cleanup.mjs';
import { authorizeUpload, uploadApiForPurpose } from './lib/upload-authorization.mjs';
import { EXTRACT_EXTENSIONS, extractDocumentText } from './lib/document-extract.mjs';
import { parseDocumentFields } from './lib/document-fields.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distRoot = path.join(projectRoot, 'dist');
// Kept outside dist/ so it is never served as a public static file.
const designLibraryFile = path.join(projectRoot, 'design', 'component-library', 'index.html');
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3007);
// Both LaunchAgents set CONVEX_URL (Convex Cloud). The only fallback is this checkout's own
// self-hosted reservation (untracked infra/convex-local/.env); never guess a port, since other
// projects' backends listen on this machine.
const convexUrl = process.env.CONVEX_URL
  || process.env.CONVEX_SELF_HOSTED_URL
  || convexLocalPorts()?.backend;
if (!convexUrl) {
  console.error('CONVEX_URL is not set (and infra/convex-local/.env has no reservation).');
  process.exit(78);
}
const localConvex = convexLocalPorts();
const convexSite = convexSiteUrl(
  convexUrl,
  process.env.CONVEX_SITE_URL || (localConvex && convexUrl === localConvex.backend ? localConvex.site : ''),
);
// Legacy Drive objects (uploaded before files moved to Convex Storage) are still read/deleted via gog.
const driveAccount = process.env.LVT_DRIVE_ACCOUNT || 'bemiagent@gmail.com';
const maxFileSize = 20 * 1024 * 1024;
const acceptedExtensions = new Set(['pdf', 'docx', 'xlsx', 'xls', 'png', 'jpg', 'jpeg', 'webp']);
const execFileAsync = promisify(execFile);
const driveFileCache = new DriveFileCache({
  directory: process.env.LVT_DRIVE_CACHE_PATH || path.join(projectRoot, '.runtime', 'drive-file-cache'),
  ttlMs: Number(process.env.LVT_DRIVE_CACHE_TTL_MS) || DRIVE_CACHE_TTL_MS,
  maxBytes: Number(process.env.LVT_DRIVE_CACHE_MAX_BYTES) || 10 * 1024 ** 3,
});
const driveDownloadSemaphore = new AsyncSemaphore(
  Number(process.env.LVT_DRIVE_DOWNLOAD_CONCURRENCY) || 8,
  Number(process.env.LVT_DRIVE_DOWNLOAD_QUEUE_MAX) || 500,
);
const uploadStages = new DriveUploadStages(
  process.env.LVT_DRIVE_UPLOAD_STATE_PATH
    || path.join(projectRoot, '.runtime', 'drive-upload-stages.json'),
);

const contentTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.mp4', 'video/mp4'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.webp', 'image/webp'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
]);

function applySecurityHeaders(response) {
  response.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=()');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
}

function bearerToken(request) {
  const header = String(request.headers.authorization || '');
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

function safeFileName(request) {
  try {
    const name = decodeURIComponent(String(request.headers['x-file-name'] || '')).trim();
    const extension = name.toLowerCase().split('.').pop() || '';
    if (!name || name.length > 255 || name.includes('/') || name.includes('\\')) return null;
    return acceptedExtensions.has(extension) ? name : null;
  } catch {
    return null;
  }
}

function applyPrivateDownloadHeaders(response, fileName, size, etag, cacheStatus) {
  const policy = downloadContentPolicy(fileName);
  response.setHeader('Cache-Control', 'private, max-age=86400, must-revalidate');
  response.setHeader('Content-Disposition', `${policy.disposition}; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  if (Number.isFinite(size)) response.setHeader('Content-Length', size);
  response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  response.setHeader('Content-Type', policy.mimeType);
  response.setHeader('ETag', etag);
  response.setHeader('X-Cache', cacheStatus);
}

async function authorizedClient(request) {
  const token = bearerToken(request);
  if (!token) throw new Error('UNAUTHORIZED');
  const client = new ConvexHttpClient(convexUrl);
  client.setAuth(token);
  return client;
}

function uploadApi(stage, name) {
  return uploadApiForPurpose(stage.purpose)[name];
}

async function deleteDriveFile(driveFileId) {
  if (!driveFileId || !/^[a-zA-Z0-9_-]+$/.test(driveFileId)) {
    throw new FileHttpError(400, 'INVALID_FILE');
  }
  if (isConvexObjectKey(driveFileId)) {
    // Convex deletes the object itself inside the authorized cleanup mutation that follows.
    await driveFileCache.invalidateDriveFile(driveFileId);
    return;
  }
  try {
    await execFileAsync(
      '/opt/homebrew/bin/gog',
      ['drive', 'delete', driveFileId, '--account', driveAccount, '--no-input'],
      { maxBuffer: 1024 * 1024 },
    );
    await driveFileCache.invalidateDriveFile(driveFileId);
  } catch (error) {
    const detail = `${error?.stderr || ''} ${error?.message || ''}`;
    if (/not found|does not exist|404/i.test(detail)) {
      await driveFileCache.invalidateDriveFile(driveFileId);
      return;
    }
    throw new FileHttpError(502, 'DRIVE_DELETE_FAILED', error);
  }
}

async function settleClaimedStage(client, cleanupToken, stage) {
  const claimId = randomUUID();
  const claim = await client.mutation(uploadApi(stage, 'claimStagedUploadCleanup'), {
    cleanupToken,
    claimId,
  });
  try {
    await settleClaimedUpload({ claim, deleteDriveFile });
    if (claim.action === 'delete') {
      await client.mutation(uploadApi(stage, 'completeStagedUploadCleanup'), {
        cleanupToken,
        claimId,
      });
    }
  } catch (error) {
    if (claim.action === 'delete') {
      try {
        await client.mutation(uploadApi(stage, 'releaseStagedUploadCleanup'), {
          cleanupToken,
          claimId,
        });
      } catch (releaseError) {
        console.error('LVT upload cleanup claim release failed', {
          cleanupToken,
          code: releaseError instanceof Error ? releaseError.message : 'UNKNOWN',
        });
      }
    }
    throw error;
  }
}

async function collectStaleUploads(client, actorUserId) {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [cleanupToken, stage] of await uploadStages.entries()) {
    if (stage.userId !== String(actorUserId) || stage.createdAt > cutoff) continue;
    try {
      await settleClaimedStage(client, cleanupToken, stage);
      await uploadStages.remove(cleanupToken);
    } catch (error) {
      console.error('LVT stale upload cleanup failed', {
        cleanupToken,
        code: error instanceof Error ? error.message : 'UNKNOWN',
      });
    }
  }
}

async function handleStagedUpload(request, response, cleanupToken, finalizeOnly) {
  if (!/^[0-9a-f-]{36}$/i.test(cleanupToken)) throw new FileHttpError(400, 'INVALID_UPLOAD');
  const stage = await uploadStages.get(cleanupToken);
  if (!stage) throw new FileHttpError(404, 'FILE_NOT_FOUND');
  const client = await authorizedClient(request);
  const actor = await authorizeUpload(client, stage.purpose);
  assertStagedUploadOwner(stage, actor?.userId);
  if (finalizeOnly) {
    try {
      await client.mutation(uploadApi(stage, 'finalizeStagedUpload'), { cleanupToken });
    } catch (error) {
      if (classifyFileError(error).code !== 'FILE_SERVER_ERROR') throw error;
      throw new FileHttpError(502, 'UPLOAD_FINALIZATION_FAILED', error);
    }
  } else {
    await settleClaimedStage(client, cleanupToken, stage);
  }
  await uploadStages.remove(cleanupToken);
  response.writeHead(204);
  response.end();
}

async function handleCleanupJob(request, response, cleanupJobId, purpose) {
  const client = await authorizedClient(request);
  const api = purpose === 'work' ? anyApi.work : anyApi.peopleReview;
  const job = await client.query(api.authorizeDriveCleanupJob, { cleanupJobId });
  await deleteDriveFile(job.driveFileId);
  await client.mutation(api.completeDriveCleanupJob, { cleanupJobId });
  response.writeHead(204);
  response.end();
}

async function uploadPrivateFile(request, response) {
  const fileName = safeFileName(request);
  const declaredSize = Number(request.headers['content-length'] || 0);
  // Content-Length can be absent when proxies use chunked transfer; allow and count bytes instead.
  if (!fileName) {
    console.error('LVT upload rejected before stream', {
      fileName,
      declaredSize,
      hasNameHeader: Boolean(request.headers['x-file-name']),
    });
    response.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end('{"error":"INVALID_FILE"}\n');
    return;
  }
  if (declaredSize > maxFileSize) {
    response.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end('{"error":"FILE_TOO_LARGE"}\n');
    return;
  }

  const client = await authorizedClient(request);
  const requestedPurpose = String(request.headers['x-lvt-upload-purpose'] || '').trim();
  const purpose = ['people-review', 'register', 'records', 'boarding-eval', 'tech-report'].includes(requestedPurpose) ? requestedPurpose : 'work';
  const actor = await authorizeUpload(client, purpose);

  const temporaryDirectory = await mkdtemp(path.join(tmpdir(), 'lvt-file-upload-'));
  const temporaryFile = path.join(temporaryDirectory, 'upload.bin');
  const hash = createHash('sha256');
  let received = 0;
  const limiter = new Transform({
    transform(chunk, encoding, callback) {
      received += chunk.length;
      if (received > maxFileSize) {
        callback(new Error('WORK_FILE_TOO_LARGE'));
        return;
      }
      hash.update(chunk);
      callback(null, chunk);
    },
  });

  try {
    await pipeline(request, limiter, createWriteStream(temporaryFile, { mode: 0o600 }));
    if (received <= 0) throw new Error('INVALID_FILE');
    if (declaredSize > 0 && received !== declaredSize) throw new Error('WORK_FILE_SIZE_MISMATCH');
    const driveChecksum = hash.digest('hex');

    // Convex stores the object and registers its staged-upload row (owner = this user) atomically
    // per request; a failed registration discards the object there.
    const uploaded = await storeConvexObject({
      siteUrl: convexSite,
      token: bearerToken(request),
      filePath: temporaryFile,
      fileName,
      purpose,
      checksum: driveChecksum,
    });
    const { cleanupToken } = uploaded;
    const stage = {
      driveFileId: uploaded.driveFileId,
      purpose,
      userId: String(actor?.userId || ''),
      createdAt: Date.now(),
      driveChecksum,
    };
    await uploadStages.add(cleanupToken, stage);

    response.writeHead(201, {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    });
    response.end(`${JSON.stringify({
      driveFileId: uploaded.driveFileId,
      cleanupToken,
      driveChecksum,
      fileSize: received,
    })}\n`);
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }

  // Optional maintenance: never a prerequisite for (or a delay before) the upload itself.
  collectStaleUploads(client, actor?.userId).catch((error) => {
    console.error('LVT stale upload sweep failed', {
      code: error instanceof Error ? error.message : 'UNKNOWN',
    });
  });
}

async function downloadDriveFile(destination, file, requestLabel) {
  await driveDownloadSemaphore.run(() => retryDriveDownload(
    async () => {
      await rm(destination, { force: true });
      await execFileAsync(
        '/opt/homebrew/bin/gog',
        [
          'drive',
          'download',
          file.driveFileId,
          '--account',
          driveAccount,
          '--out',
          destination,
          '--no-input',
        ],
        { maxBuffer: 1024 * 1024, timeout: 90_000 },
      );
    },
    {
      onRetry: (error, attempt) => console.warn('LVT Drive download transient failure; retrying', {
        requestLabel,
        attempt,
        code: error instanceof Error ? error.message.split('\n')[0] : 'UNKNOWN',
      }),
    },
  ));
}

async function readLegacyStorageFile(file) {
  if (!file.storageUrl) throw new Error('WORK_FILE_NOT_FOUND');
  const response = await fetch(file.storageUrl);
  if (!response.ok) throw new Error('WORK_FILE_NOT_FOUND');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length) throw new Error('EMPTY_FILE');
  return bytes;
}

const archiveReads = new Map();

/**
 * Reads a Convex file. An old work file may be archived (convex/fileArchive.ts): Convex has just authorized the
 * caller and names the copies; the bytes come from My Cloud, else Drive, and go back to Convex in the background.
 */
async function readConvexFile(request, file, query) {
  const token = bearerToken(request);
  try {
    return await readConvexObject({ siteUrl: convexSite, token, query, expectedChecksum: file.driveChecksum || null });
  } catch (error) {
    const archived = error instanceof FileHttpError ? error.archived : null;
    if (!archived) throw error;
    const config = archiveConfig();
    if (!config) throw new FileHttpError(503, 'FILE_ARCHIVE_UNAVAILABLE', error);
    // Several people opening the same old file share one read.
    let reading = archiveReads.get(archived.key);
    if (!reading) {
      reading = readArchivedFile(config, archived).finally(() => archiveReads.delete(archived.key));
      archiveReads.set(archived.key, reading);
    }
    const { bytes, from } = await reading.catch((cause) => {
      throw new FileHttpError(503, 'FILE_ARCHIVE_UNAVAILABLE', cause);
    });
    console.log('LVT archived file opened', { from, bytes: bytes.length });
    restoreConvexObject({ siteUrl: convexSite, token, query, bytes }).catch((cause) => {
      console.error('LVT archived file restore failed', { code: cause instanceof Error ? cause.message : 'UNKNOWN' });
    });
    return bytes;
  }
}

/**
 * Files stored in Convex (`cvx_` objects and legacy `fileId` rows) pass through memory only: the
 * gateway never writes school files to its disk. Legacy Drive objects keep the 24-hour disk cache
 * because `gog` downloads to a file.
 */
async function serveAuthorizedDriveFile(request, response, file, requestLabel, convexQuery) {
  const sourceIdentity = workFileCacheIdentity(file);
  if (!file.driveFileId || isConvexObjectKey(file.driveFileId)) {
    // Same ETag as the former cache entry, so browser/app copies stay valid.
    const etag = `"${driveFileCache.keyFor(sourceIdentity)}"`;
    response.setHeader('Vary', 'Authorization');
    if (request.headers['if-none-match'] === etag) {
      applyPrivateDownloadHeaders(response, file.fileName, undefined, etag, 'REVALIDATED');
      response.writeHead(304);
      response.end();
      return;
    }
    const bytes = await driveDownloadSemaphore.run(() => (file.driveFileId
      ? readConvexFile(request, file, convexQuery)
      : readLegacyStorageFile(file)));
    applyPrivateDownloadHeaders(response, file.fileName, bytes.length, etag, 'BYPASS');
    response.writeHead(200);
    response.end(bytes);
    return;
  }
  const entry = await driveFileCache.getOrCreate(
    sourceIdentity,
    (destination) => downloadDriveFile(destination, file, requestLabel),
  );
  applyPrivateDownloadHeaders(response, file.fileName, entry.size, entry.etag, entry.cacheStatus);
  response.setHeader('Vary', 'Authorization');
  if (request.headers['if-none-match'] === entry.etag) {
    response.removeHeader('Content-Length');
    response.writeHead(304);
    response.end();
    return;
  }
  response.writeHead(200);
  await pipeline(createReadStream(entry.path), response);
}

/**
 * GET …/pages → { ratios } (height ÷ width per page), GET …/pages/:n → that page as WebP. `file` comes from the
 * same authorization query as the download, run for every request; pictures live in memory only.
 */
async function servePages(request, response, file, convexQuery, page) {
  if (!canDrawPages(file.fileName) || !isConvexObjectKey(file.driveFileId)) throw new FileHttpError(422, 'PREVIEW_UNSUPPORTED');
  const version = String(workFileVersion(file));
  try {
    const document = await openDocument({
      version,
      fileName: file.fileName,
      load: () => driveDownloadSemaphore.run(() => readConvexFile(request, file, convexQuery)),
    });
    if (!page) {
      response.writeHead(200, { 'Cache-Control': 'private, no-store', 'Content-Type': 'application/json; charset=utf-8' });
      response.end(`${JSON.stringify({ ratios: document.ratios })}\n`);
      return;
    }
    const image = await drawPage(version, document, page);
    response.writeHead(200, { 'Cache-Control': 'private, no-store', 'Content-Length': image.length, 'Content-Type': 'image/webp' });
    response.end(image);
  } catch (error) {
    if (error instanceof PreviewError) throw new FileHttpError(422, 'PREVIEW_FAILED', error);
    throw error;
  }
}

/** `/pages` routes: work files, file bằng chứng, Sổ văn bản / Hồ sơ công khai. */
async function serveDocumentPages(request, response, pathname) {
  const match = pathname.match(/^\/api\/(files|register\/files|work-evidence)\/([a-zA-Z0-9]{10,64})(?:\/([a-z0-9]{10,64}))?\/pages(?:\/([1-9]\d{0,2}))?$/);
  if (request.method !== 'GET' || !match || Boolean(match[3]) !== (match[1] === 'work-evidence')) return false;
  const [, kind, id, userId, page] = match;
  const client = await authorizedClient(request);
  let file;
  let query;
  try {
    if (kind === 'files') {
      query = { purpose: 'work', documentId: id };
      file = await client.query(anyApi.work.authorizeFileDownload, { documentId: id });
    } else if (kind === 'work-evidence') {
      query = { purpose: 'work-evidence', workItemId: id, userId };
      file = await client.query(anyApi.work.authorizeEvidenceDownload, { workItemId: id, userId });
    } else {
      query = { purpose: 'register', entryId: id };
      file = await client.query(anyApi.officeRegister.authorizeFileDownload, { entryId: id });
    }
  } catch (error) {
    // Self-hosted Convex masks the code; a refusal must not look like an outage.
    const known = classifyFileError(error);
    throw known.status === 500 ? new FileHttpError(403, 'FILE_ACCESS_DENIED', error) : known;
  }
  await servePages(request, response, file, query, Number(page || 0));
  return true;
}

async function downloadPeopleReviewFile(request, response, kind, fileId) {
  const client = await authorizedClient(request);
  const file = await client.query(anyApi.peopleReview.authorizeFileDownload, { kind, fileId });
  await serveAuthorizedDriveFile(request, response, file, `people-review:${kind}:${fileId}`, {
    purpose: 'people-review',
    kind,
    fileId,
  });
}

/** Sổ văn bản: file of a register entry (văn thư, BGH; everyone else only while it is Công khai). */
async function downloadRegisterFile(request, response, entryId) {
  const client = await authorizedClient(request);
  const file = await client.query(anyApi.officeRegister.authorizeFileDownload, { entryId });
  await serveAuthorizedDriveFile(request, response, file, `register:${entryId}`, {
    purpose: 'register',
    entryId,
  });
}

/** Hồ sơ công khai: minh chứng of a record (every staff member except Bảo mẫu). */
async function downloadRecordFile(request, response, recordId) {
  const client = await authorizedClient(request);
  const file = await client.query(anyApi.publicRecords.authorizeFileDownload, { recordId });
  await serveAuthorizedDriveFile(request, response, file, `records:${recordId}`, {
    purpose: 'records',
    recordId,
  });
}

/** Đánh giá bán trú: hình minh chứng of a violation (people who can read the evaluations). */
async function downloadBoardingEvalFile(request, response, eventId) {
  const client = await authorizedClient(request);
  const file = await client.query(anyApi.boardingEval.authorizeFileDownload, { eventId });
  await serveAuthorizedDriveFile(request, response, file, `boarding-eval:${eventId}`, {
    purpose: 'boarding-eval',
    eventId,
  });
}

/** Góp ý kỹ thuật: the screenshot of a report (Super Admin only). */
async function downloadTechReportFile(request, response, reportId) {
  const client = await authorizedClient(request);
  const file = await client.query(anyApi.techReports.authorizeFileDownload, { reportId });
  await serveAuthorizedDriveFile(request, response, file, `tech-report:${reportId}`, {
    purpose: 'tech-report',
    reportId,
  });
}

/**
 * POST /api/register/extract — văn thư only. Reads the document's fields on this server (pdftotext /
 * Tesseract, scripts/lib/document-extract.mjs) and returns suggestions; nothing is stored and the bytes
 * stay in memory.
 */
async function extractRegisterFields(request, response) {
  const fileName = safeFileName(request);
  const extension = String(fileName || '').toLowerCase().split('.').pop();
  if (!fileName || !EXTRACT_EXTENSIONS.has(extension)) throw new FileHttpError(400, 'EXTRACT_UNSUPPORTED');
  if (Number(request.headers['content-length'] || 0) > maxFileSize) throw new FileHttpError(413, 'FILE_TOO_LARGE');
  const client = await authorizedClient(request);
  try {
    await client.query(anyApi.officeRegister.authorizeFileUpload, {});
  } catch (error) {
    throw new FileHttpError(403, 'FILE_ACCESS_DENIED', error);
  }
  const chunks = [];
  let received = 0;
  for await (const chunk of request) {
    received += chunk.length;
    if (received > maxFileSize) throw new FileHttpError(413, 'FILE_TOO_LARGE');
    chunks.push(chunk);
  }
  if (!received) throw new FileHttpError(400, 'INVALID_FILE');
  let extracted;
  try {
    extracted = await extractDocumentText(Buffer.concat(chunks), fileName);
  } catch (error) {
    throw new FileHttpError(422, 'EXTRACT_FAILED', error);
  }
  const fields = parseDocumentFields(extracted.text);
  response.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' });
  response.end(`${JSON.stringify({ method: extracted.method, fields })}\n`);
}

/**
 * POST /api/register/summarize/:entryId — văn thư only (góp ý tập huấn 2026-12-21). Reads the stored file of a
 * Sổ văn bản entry on this server (authorized download, bytes in memory only), extracts its text and asks
 * Convex to write the ~100-word AI summary (officeRegister.summarizeFromText re-checks the văn thư and the
 * monthly AI limit). Nothing is stored here.
 */
async function summarizeRegisterEntry(request, response, entryId) {
  const client = await authorizedClient(request);
  try {
    await client.query(anyApi.officeRegister.authorizeFileUpload, {});
  } catch (error) {
    throw new FileHttpError(403, 'FILE_ACCESS_DENIED', error);
  }
  const file = await client.query(anyApi.officeRegister.authorizeFileDownload, { entryId });
  if (!file?.driveFileId || !isConvexObjectKey(file.driveFileId)) throw new FileHttpError(404, 'FILE_NOT_FOUND');
  const bytes = await readConvexObject({
    siteUrl: convexSite,
    token: bearerToken(request),
    query: { purpose: 'register', entryId },
    expectedChecksum: file.driveChecksum || null,
  });
  let extracted;
  try {
    extracted = await extractDocumentText(bytes, file.fileName);
  } catch (error) {
    throw new FileHttpError(422, 'EXTRACT_FAILED', error);
  }
  const text = String(extracted.text || '').replace(/\s+\n/g, '\n').trim();
  if (text.length < 40) throw new FileHttpError(422, 'EXTRACT_EMPTY');
  let result;
  try {
    result = await client.action(anyApi.officeRegister.summarizeFromText, { entryId, text: text.slice(0, 24000) });
  } catch (error) {
    // AI_BUDGET_EXCEEDED / AI_NOT_CONFIGURED / AI_CALL_FAILED come back as ConvexError data.
    const code = typeof error?.data === 'string' ? error.data : '';
    if (/^AI_[A-Z_]+$/.test(code)) throw new FileHttpError(409, code, error);
    throw error;
  }
  response.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' });
  response.end(`${JSON.stringify({ summary: result.summary })}\n`);
}

/** Sổ văn bản / Hồ sơ công khai preview: authorizes and names the file version, like the work-file metadata. */
async function registerFileMetadata(request, response, entryId) {
  const client = await authorizedClient(request);
  const file = await client.query(anyApi.officeRegister.authorizeFileDownload, { entryId });
  response.writeHead(200, { 'Cache-Control': 'private, no-store', 'Content-Type': 'application/json; charset=utf-8' });
  response.end(`${JSON.stringify({ fileName: file.fileName, fileSize: file.fileSize, fileVersion: workFileVersion(file) })}\n`);
}

async function workFileMetadata(request, response, documentId) {
  const client = await authorizedClient(request);
  const file = await client.query(anyApi.work.authorizeFileDownload, { documentId });
  response.writeHead(200, {
    'Cache-Control': 'private, no-store',
    'Content-Type': 'application/json; charset=utf-8',
  });
  response.end(`${JSON.stringify({
    fileName: file.fileName,
    fileSize: file.fileSize,
    fileVersion: workFileVersion(file),
  })}\n`);
}

async function downloadFromDrive(request, response, documentId) {
  const client = await authorizedClient(request);
  const file = await client.query(anyApi.work.authorizeFileDownload, { documentId });
  await serveAuthorizedDriveFile(request, response, file, `work:${documentId}`, {
    purpose: 'work',
    documentId,
  });
}

/** File bằng chứng of a work submission: the submitter and the people who may approve it (convex/work.ts). */
async function serveWorkEvidence(request, response, workItemId, userId, metadataOnly) {
  const client = await authorizedClient(request);
  let file;
  try {
    file = await client.query(anyApi.work.authorizeEvidenceDownload, { workItemId, userId });
  } catch (error) {
    // Self-hosted Convex masks the code ("Server Error"); a refusal must not look like an outage.
    throw new FileHttpError(403, 'FILE_ACCESS_DENIED', error);
  }
  if (metadataOnly) {
    response.writeHead(200, { 'Cache-Control': 'private, no-store', 'Content-Type': 'application/json; charset=utf-8' });
    response.end(`${JSON.stringify({ fileName: file.fileName, fileSize: file.fileSize, fileVersion: workFileVersion(file) })}\n`);
    return;
  }
  await serveAuthorizedDriveFile(request, response, file, `work-evidence:${workItemId}:${userId}`, {
    purpose: 'work-evidence',
    workItemId,
    userId,
  });
}

async function avatarFileMetadata(request, response) {
  const client = await authorizedClient(request);
  const file = await client.query(anyApi.userAvatar.authorizeAvatarDownload, {});
  response.writeHead(200, {
    'Cache-Control': 'private, no-store',
    'Content-Type': 'application/json; charset=utf-8',
  });
  response.end(`${JSON.stringify({
    fileName: file.fileName,
    fileSize: file.fileSize,
    fileVersion: file.fileVersion,
  })}\n`);
}

async function downloadAvatar(request, response) {
  const client = await authorizedClient(request);
  const file = await client.query(anyApi.userAvatar.authorizeAvatarDownload, {});
  if (!file.storageUrl) throw new Error('AVATAR_NOT_FOUND');
  const etag = `"${String(file.fileVersion || file.fileSize)}"`;
  if (request.headers['if-none-match'] === etag) {
    applyPrivateDownloadHeaders(response, file.fileName, file.fileSize, etag, 'REVALIDATED');
    response.removeHeader('Content-Length');
    response.writeHead(304);
    response.end();
    return;
  }
  const upstream = await fetch(file.storageUrl);
  if (!upstream.ok) throw new Error('AVATAR_NOT_FOUND');
  const bytes = Buffer.from(await upstream.arrayBuffer());
  if (!bytes.length) throw new Error('AVATAR_NOT_FOUND');
  applyPrivateDownloadHeaders(response, file.fileName, bytes.length, etag, 'MISS');
  response.writeHead(200);
  response.end(bytes);
}

async function downloadSharedDutySchedulePdf(request, response) {
  const url = new URL(request.url || '/', 'http://localhost');
  const { mode, anchor } = parseSharedScheduleQuery(url.searchParams);
  const client = await authorizedClient(request);
  const built = await buildAuthorizedSharedSchedulePdf(client, mode, anchor);
  const bytes = Buffer.from(built.bytes);
  const fileName = built.filename || 'LCT.pdf';
  response.setHeader('Cache-Control', 'private, no-store');
  response.setHeader('Content-Type', 'application/pdf');
  response.setHeader(
    'Content-Disposition',
    `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
  );
  response.setHeader('Content-Length', bytes.length);
  response.setHeader('Vary', 'Authorization');
  response.writeHead(200);
  response.end(bytes);
}

async function serveDesignLibrary(request, response) {
  const client = await authorizedClient(request);
  try {
    await client.query(anyApi.designLibrary.authorizeView, {});
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/ACCOUNT_LOCKED|USER_NOT_ACTIVE|PASSWORD_CHANGE_REQUIRED/.test(message)) {
      throw new FileHttpError(403, 'FILE_ACCESS_DENIED', error);
    }
    throw error;
  }
  const html = await readFile(designLibraryFile);
  response.setHeader('Cache-Control', 'private, no-store');
  response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Content-Length', html.length);
  response.setHeader('Vary', 'Authorization');
  response.writeHead(200);
  response.end(html);
}

/**
 * Guide videos live in Convex File Storage (convex/guideVideos.ts, public fictional content):
 * /huong-dan/video/<id>.mp4|webp redirects to the published object, which answers byte ranges.
 * Lookups are cached briefly; an unpublished id falls back to a local dist/ file (sandbox).
 */
const GUIDE_MEDIA_ROUTE = /^\/huong-dan\/video\/([a-z0-9-]{2,60})\.(mp4|webp)$/;
const guideMediaCache = new Map();
const GUIDE_MEDIA_TTL_MS = 5 * 60 * 1000;

async function guideMediaUrl(videoId, kind) {
  const key = `${videoId}:${kind}`;
  const hit = guideMediaCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.url;
  let url = null;
  try {
    url = await new ConvexHttpClient(convexUrl).query(anyApi.guideVideos.url, { videoId, kind });
  } catch (error) {
    console.error('LVT guide video lookup failed', { videoId, kind, code: error instanceof Error ? error.message.split('\n')[0] : 'UNKNOWN' });
    return hit?.url || null;
  }
  guideMediaCache.set(key, { url, expires: Date.now() + (url ? GUIDE_MEDIA_TTL_MS : 60 * 1000) });
  return url;
}

/** Guide videos: ETag revalidation and single byte ranges (Safari / iOS need 206 to play MP4). */
async function serveStaticMedia(request, response, filePath) {
  const info = await stat(filePath);
  const etag = staticEtag(info);
  response.setHeader('Accept-Ranges', 'bytes');
  response.setHeader('ETag', etag);
  if (request.headers['if-none-match'] === etag) {
    response.writeHead(304);
    response.end();
    return;
  }
  const ifRange = request.headers['if-range'];
  const range = ifRange && ifRange !== etag ? null : parseByteRange(request.headers.range, info.size);
  if (range?.unsatisfiable) {
    response.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
    response.end();
    return;
  }
  const start = range ? range.start : 0;
  const end = range ? range.end : info.size - 1;
  response.setHeader('Content-Length', end - start + 1);
  if (range) response.setHeader('Content-Range', `bytes ${start}-${end}/${info.size}`);
  response.writeHead(range ? 206 : 200);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  try {
    await pipeline(createReadStream(filePath, { start, end }), response);
  } catch (error) {
    // Players routinely abort a range request when the viewer seeks; that is not a server error.
    if (response.destroyed || error?.code === 'ERR_STREAM_PREMATURE_CLOSE') return;
    throw error;
  }
}

async function existingFile(candidate) {
  try {
    const metadata = await stat(candidate);
    return metadata.isFile() ? candidate : null;
  } catch {
    return null;
  }
}

const server = createServer(async (request, response) => {
  try {
    applySecurityHeaders(response);

    if (request.url === '/healthz') {
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end('{"status":"ok"}\n');
      return;
    }

    if (request.method === 'POST' && request.url === '/api/files/upload') {
      await uploadPrivateFile(request, response);
      return;
    }

    const driveMutation = matchDriveMutationRoute(request.method, request.url);
    if (driveMutation?.kind === 'staged-upload') {
      await handleStagedUpload(request, response, driveMutation.id, driveMutation.finalize);
      return;
    }
    if (driveMutation?.kind === 'cleanup-job') {
      await handleCleanupJob(request, response, driveMutation.id, driveMutation.purpose);
      return;
    }

    if (request.method === 'POST' && request.url === '/api/register/extract') {
      await extractRegisterFields(request, response);
      return;
    }
    const registerSummary = request.method === 'POST'
      ? new URL(request.url || '/', 'http://localhost').pathname.match(/^\/api\/register\/summarize\/([a-z0-9]{10,64})$/)
      : null;
    if (registerSummary) {
      await summarizeRegisterEntry(request, response, registerSummary[1]);
      return;
    }
    if (await serveDocumentPages(request, response, new URL(request.url || '/', 'http://localhost').pathname)) return;
    const registerDownload = request.method === 'GET'
      ? new URL(request.url || '/', 'http://localhost').pathname.match(/^\/api\/register\/files\/([a-z0-9]{10,64})(\/metadata)?$/)
      : null;
    if (registerDownload?.[2]) {
      await registerFileMetadata(request, response, registerDownload[1]);
      return;
    }
    if (registerDownload) {
      await downloadRegisterFile(request, response, registerDownload[1]);
      return;
    }
    const recordDownload = request.method === 'GET'
      ? new URL(request.url || '/', 'http://localhost').pathname.match(/^\/api\/records\/files\/([a-z0-9]{10,64})$/)
      : null;
    if (recordDownload) {
      await downloadRecordFile(request, response, recordDownload[1]);
      return;
    }
    const techReportDownload = request.method === 'GET'
      ? new URL(request.url || '/', 'http://localhost').pathname.match(/^\/api\/tech-reports\/files\/([a-z0-9]{10,64})$/)
      : null;
    if (techReportDownload) {
      await downloadTechReportFile(request, response, techReportDownload[1]);
      return;
    }
    const boardingEvalDownload = request.method === 'GET'
      ? new URL(request.url || '/', 'http://localhost').pathname.match(/^\/api\/boarding-eval\/files\/([a-z0-9]{10,64})$/)
      : null;
    if (boardingEvalDownload) {
      await downloadBoardingEvalFile(request, response, boardingEvalDownload[1]);
      return;
    }

    const peopleReviewDownload = request.method === 'GET'
      ? new URL(request.url || '/', 'http://localhost').pathname.match(/^\/api\/people-review\/files\/(fault|evaluation)\/([^/]+)$/)
      : null;
    if (peopleReviewDownload) {
      await downloadPeopleReviewFile(request, response, peopleReviewDownload[1], peopleReviewDownload[2]);
      return;
    }

    const privatePath = request.method === 'GET'
      ? new URL(request.url || '/', 'http://localhost').pathname
      : '';
    const avatarRoute = matchAvatarFileRoute(request.method, request.url);
    if (avatarRoute?.kind === 'metadata') {
      await avatarFileMetadata(request, response);
      return;
    }
    if (avatarRoute?.kind === 'download') {
      await downloadAvatar(request, response);
      return;
    }
    const evidence = privatePath.match(/^\/api\/work-evidence\/([a-z0-9]{10,64})\/([a-z0-9]{10,64})(\/metadata)?$/);
    if (evidence) {
      await serveWorkEvidence(request, response, evidence[1], evidence[2], Boolean(evidence[3]));
      return;
    }
    const privateMetadata = privatePath.match(/^\/api\/files\/([^/]+)\/metadata$/);
    if (privateMetadata) {
      await workFileMetadata(request, response, privateMetadata[1]);
      return;
    }
    const privateDownload = privatePath.match(/^\/api\/files\/([^/]+)$/);
    if (privateDownload) {
      await downloadFromDrive(request, response, privateDownload[1]);
      return;
    }

    if (request.method === 'GET' && privatePath === '/api/design-library') {
      await serveDesignLibrary(request, response);
      return;
    }

    if (request.method === 'GET' && privatePath === '/api/duties/shared-schedule.pdf') {
      await downloadSharedDutySchedulePdf(request, response);
      return;
    }

    if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'DELETE' && request.method !== 'POST') {
      response.writeHead(405, { Allow: 'GET, HEAD, POST, DELETE' });
      response.end();
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname);
    } catch {
      response.writeHead(400);
      response.end();
      return;
    }
    const wellKnown = request.method === 'GET' || request.method === 'HEAD' ? wellKnownResponse(pathname) : null;
    if (wellKnown) {
      response.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(request.method === 'HEAD' ? undefined : wellKnown);
      return;
    }
    if (pathname.startsWith('/api/')) {
      response.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end('{"error":"FILE_NOT_FOUND"}\n');
      return;
    }

    const guideMedia = (request.method === 'GET' || request.method === 'HEAD') ? pathname.match(GUIDE_MEDIA_ROUTE) : null;
    if (guideMedia) {
      const target = await guideMediaUrl(guideMedia[1], guideMedia[2] === 'mp4' ? 'video' : 'poster');
      if (target) {
        // no-store: Cloudflare would otherwise keep the redirect for hours, pointing at an object a
        // republish already deleted. Viewers keep the media itself 24 h (public/huong-dan-sw.js).
        response.writeHead(302, { Location: target, 'Cache-Control': 'no-store' });
        response.end();
        return;
      }
      if (!(await existingFile(path.resolve(distRoot, `.${pathname}`)))) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        response.end('Video chưa được xuất bản.\n');
        return;
      }
    }

    const candidate = path.resolve(distRoot, `.${pathname}`);
    const isInsideDist = candidate === distRoot || candidate.startsWith(`${distRoot}${path.sep}`);
    if (!isInsideDist) {
      response.writeHead(403);
      response.end();
      return;
    }

    const filePath = (await existingFile(candidate)) || path.join(distRoot, 'index.html');
    const extension = path.extname(filePath).toLowerCase();
    const isHashedAsset = filePath.startsWith(`${path.join(distRoot, 'assets')}${path.sep}`);

    response.setHeader('Content-Type', contentTypes.get(extension) || 'application/octet-stream');
    const servedPath = `/${path.relative(distRoot, filePath).split(path.sep).join('/')}`;
    for (const header of staticFrameHeaders(servedPath)) response.setHeader(header.name, header.value);
    // The guide's service worker must reach viewers at once: Cloudflare keeps a no-cache .js for
    // 4 hours, so a worker fix would lag behind; no-store makes it bypass the edge.
    response.setHeader(
      'Cache-Control',
      isHashedAsset ? 'public, max-age=31536000, immutable' : servedPath === '/huong-dan-sw.js' ? 'no-store' : 'no-cache',
    );

    if (extension === '.mp4') {
      await serveStaticMedia(request, response, filePath);
      return;
    }

    if (request.method === 'HEAD') {
      response.writeHead(200);
      response.end();
      return;
    }

    createReadStream(filePath)
      .on('error', () => {
        if (!response.headersSent) response.writeHead(500);
        response.end();
      })
      .pipe(response);
  } catch (error) {
    const classified = classifyFileError(error);
    console.error('LVT private file request failed', {
      method: request.method,
      path: request.url,
      code: classified.code,
      cause: error?.cause instanceof Error
        ? error.cause.message
        : (error instanceof Error ? error.message : 'UNKNOWN'),
    });
    if (!response.headersSent) {
      response.writeHead(classified.status, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(`${JSON.stringify({ error: classified.code })}\n`);
    } else {
      response.end();
    }
  }
});

driveFileCache.prune().catch((error) => {
  console.error('LVT Drive cache startup prune failed', {
    code: error instanceof Error ? error.message : 'UNKNOWN',
  });
});

server.listen(port, host, () => {
  console.log(`THCS Lê Văn Tám DMS frontend listening on http://${host}:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
