import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ARCHIVE_AFTER_DAYS, archiveDue } from '../convex/fileArchivePolicy.ts';
import { archiveConfig, decryptBytes, encryptBytes, readArchivedFile, sha256 } from '../scripts/lib/file-archive.mjs';
import { readConvexObject } from '../scripts/lib/convex-file-objects.mjs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const DAY = 24 * 60 * 60 * 1000;

test('a file is due only 30 days after its last opening (or upload)', () => {
  const now = 100 * DAY;
  assert.equal(ARCHIVE_AFTER_DAYS, 30);
  assert.equal(archiveDue({ storedAt: now - 30 * DAY, now, days: 30 }), true);
  assert.equal(archiveDue({ storedAt: now - 29 * DAY, now, days: 30 }), false);
  assert.equal(archiveDue({ storedAt: now - 90 * DAY, lastOpenedAt: now - 2 * DAY, now, days: 30 }), false);
  assert.equal(archiveDue({ storedAt: 0, now, days: 30 }), false);
});

test('copies are encrypted, checked, and Drive is used when My Cloud fails', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lvt-archive-test-'));
  const keyFile = join(dir, 'key');
  writeFileSync(keyFile, 'test passphrase');
  const config = { keyFile };
  const bytes = Buffer.from('Kế hoạch giảng dạy');
  const encrypted = await encryptBytes(config, bytes);
  assert.equal(encrypted.includes(bytes), false);
  assert.deepEqual(await decryptBytes(config, encrypted), bytes);
  const wanted = { key: 'cvx_abc', sha256: sha256(bytes), driveCopyId: 'drive-copy-id' };
  const io = (nas, drive) => ({ decryptBytes, nasRead: nas, driveRead: drive });
  const good = async () => encrypted;
  const off = async () => { throw new Error('host unreachable'); };
  const other = await encryptBytes(config, Buffer.from('file khác'));
  assert.equal((await readArchivedFile(config, wanted, io(good, off))).from, 'nas');
  assert.equal((await readArchivedFile(config, wanted, io(off, good))).from, 'drive');
  assert.equal((await readArchivedFile(config, wanted, io(async () => other, good))).from, 'drive', 'a wrong copy is never served');
  await assert.rejects(readArchivedFile(config, wanted, io(off, off)), /ARCHIVE_UNAVAILABLE/);

  const env = join(dir, '.env');
  writeFileSync(env, 'LVT_ARCHIVE_NAS=:smb:x\nLVT_ARCHIVE_KEY_FILE=/k\n');
  assert.equal(archiveConfig(env), null, 'incomplete settings archive nothing');
});

test('Convex deletes the object only after both copies were verified', async () => {
  const job = read('scripts/archive-work-files.mjs');
  const loop = job.slice(job.indexOf('for (const file of'), job.indexOf('let removed'));
  assert.ok(loop.indexOf('nasRead(config, file.key)') < loop.indexOf("mutation('markArchived'"));
  assert.ok(loop.indexOf('driveRead(config, driveCopyId)') < loop.indexOf("mutation('markArchived'"));
  assert.match(job, /if \(!await matches\(\)\) throw/);
  const archive = read('convex/fileArchive.ts');
  assert.doesNotMatch(archive, /= (query|mutation)\(/, 'nothing here is callable from a browser');
  const mark = archive.slice(archive.indexOf('export const markArchived'));
  assert.ok(mark.indexOf('!== args.sha256) return false') < mark.indexOf('ctx.storage.delete'));
  const http = read('convex/fileHttp.ts');
  assert.equal(http.match(/await authorizedFile\(ctx, new URL\(request\.url\)\.searchParams\)/g).length, 2, 'open and restore both re-authorize');
});

test('the gateway learns which copies to read', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ error: 'FILE_ARCHIVED', key: 'cvx_a', sha256: 'x', driveCopyId: 'd' }), { status: 409 });
  await assert.rejects(readConvexObject({ siteUrl: 'http://x', token: 't', query: {}, fetchImpl }), (error) => {
    assert.deepEqual(error.archived, { key: 'cvx_a', sha256: 'x', driveCopyId: 'd' });
    return error.code === 'FILE_ARCHIVED';
  });
});
