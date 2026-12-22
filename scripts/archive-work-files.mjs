#!/usr/bin/env node
/**
 * Nightly: move work files nobody opened for 30 days off this Mac (convex/fileArchive.ts).
 *   LVT_CONVEX_CONFIRM_PROD=local-prod ./scripts/lvt-convex-local-env.sh prod node scripts/archive-work-files.mjs
 *   options: --dry-run · --days <n> (sandbox only below 30) · --only <cvx_key>
 * A file leaves Convex only after BOTH copies (My Cloud, Google Drive) were read back and decrypted to the same
 * SHA-256. Any failure keeps the file where it is and is tried again the next night.
 */
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import {
  archiveConfig, decryptBytes, driveDelete, driveRead, driveWrite, encryptBytes, nasDelete, nasRead, nasWrite, sha256,
} from './lib/file-archive.mjs';

const option = (name) => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : undefined; };
const dryRun = process.argv.includes('--dry-run');
const only = option('--only');
const days = Number(option('--days') ?? 30);
const url = process.env.CONVEX_SELF_HOSTED_URL;
const adminKey = process.env.CONVEX_SELF_HOSTED_ADMIN_KEY;
const log = (text) => console.log(`${new Date().toISOString()} ${text}`);

if (!url || !adminKey) throw new Error('Run through scripts/lvt-convex-local-env.sh');
if (!Number.isFinite(days) || days < 0 || (days < 30 && process.env.LVT_CONVEX_CONFIRM_PROD)) throw new Error('--days below 30 is for the sandbox');
const config = archiveConfig();
if (!config) {
  log('skip: LVT_ARCHIVE_* missing in infra/convex-local/.env');
  process.exit(0);
}
const client = new ConvexHttpClient(url);
client.setAdminAuth(adminKey);
const query = (name, args = {}) => client.query(makeFunctionReference(`fileArchive:${name}`), args);
const mutation = (name, args = {}) => client.mutation(makeFunctionReference(`fileArchive:${name}`), args);

/** Uploads when the copy is missing or wrong, then proves it can be read back. */
async function ensureCopy({ read, write, expected }) {
  const matches = async () => sha256(await decryptBytes(config, await read())) === expected;
  if (await matches().catch(() => false)) return;
  await write();
  if (!await matches()) throw new Error('copy does not match after upload');
}

let archived = 0;
let bytesMoved = 0;
let failed = 0;
const files = await query('due', { days, limit: 500, ...(only ? { only } : {}) });
log(`due=${files.length} days=${days}${dryRun ? ' dry-run' : ''}`);
for (const file of dryRun ? [] : files) {
  try {
    const source = await query('sourceUrl', { key: file.key });
    if (!source || !file.sha256) throw new Error('no source');
    // Storage URLs carry the public origin: read from the local backend instead.
    const response = await fetch(new URL(new URL(source).pathname, url));
    if (!response.ok) throw new Error(`source ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (sha256(bytes) !== file.sha256) throw new Error('source checksum');
    const encrypted = await encryptBytes(config, bytes);
    await ensureCopy({ expected: file.sha256, read: () => nasRead(config, file.key), write: () => nasWrite(config, file.key, encrypted) });
    let driveCopyId = file.driveCopyId;
    await ensureCopy({
      expected: file.sha256,
      read: () => driveRead(config, driveCopyId),
      write: async () => { driveCopyId = await driveWrite(config, file.key, encrypted); },
    });
    if (await mutation('markArchived', { key: file.key, sha256: file.sha256, driveCopyId, days })) {
      archived += 1;
      bytesMoved += bytes.length;
    } else log(`kept ${file.key}: opened or changed meanwhile`);
  } catch (error) {
    failed += 1;
    log(`error ${file.key}: ${error instanceof Error ? error.message : error}`);
  }
}
let removed = 0;
for (const copy of dryRun || only ? [] : await query('deletedCopies')) {
  try {
    await nasDelete(config, copy.key).catch(async (error) => { if (!/not found|directory not found/i.test(error.message)) throw error; });
    await driveDelete(config, copy.driveCopyId);
    await mutation('forget', { key: copy.key });
    removed += 1;
  } catch (error) {
    failed += 1;
    log(`error removing ${copy.key}: ${error instanceof Error ? error.message : error}`);
  }
}
log(`done archived=${archived} bytes=${bytesMoved} removed_copies=${removed} failed=${failed}`);
process.exit(failed ? 1 : 0);
