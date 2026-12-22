/**
 * Encrypted copies of old work files (convex/fileArchive.ts): My Cloud over SMB with rclone, and Google Drive
 * with gog. Same encryption and key file as the nightly backups, because the My Cloud share is open to guests.
 * Machine-local settings come from the untracked infra/convex-local/.env; without them nothing is archived.
 */
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { CONVEX_LOCAL_ENV, parseEnv } from './convex-local-ports.mjs';

const RCLONE = '/opt/homebrew/bin/rclone';
const GOG = '/opt/homebrew/bin/gog';
const OPENSSL = '/usr/bin/openssl';
const TIMEOUT_MS = 90_000;
const KEY = /^cvx_[a-zA-Z0-9]+$/;
const DRIVE_ID = /^[a-zA-Z0-9_-]{10,}$/;
const run = promisify(execFile);

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** null when this checkout has no archive configured. */
export function archiveConfig(file = CONVEX_LOCAL_ENV) {
  if (!existsSync(file)) return null;
  const env = parseEnv(readFileSync(file, 'utf8'));
  const config = {
    nas: String(env.LVT_ARCHIVE_NAS || '').replace(/\/+$/, ''),
    keyFile: env.LVT_ARCHIVE_KEY_FILE || '',
    driveAccount: env.LVT_ARCHIVE_DRIVE_ACCOUNT || '',
    driveFolder: env.LVT_ARCHIVE_DRIVE_FOLDER || '',
  };
  return Object.values(config).every(Boolean) ? config : null;
}

/** Runs a command with bytes in / bytes out; file contents never touch the disk. */
export function pipeBytes(command, args, input = null) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    let errorText = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), TIMEOUT_MS);
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => { errorText = `${errorText}${chunk}`.slice(-400); });
    child.stdin.on('error', () => {});
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(`${path.basename(command)} failed (${code}): ${errorText.trim().split('\n').pop()}`));
    });
    child.stdin.end(input || undefined);
  });
}

const cipher = (config, decrypt) => ['enc', ...(decrypt ? ['-d'] : ['-salt']), '-aes-256-cbc', '-pbkdf2', '-iter', '200000', '-pass', `file:${config.keyFile}`];
export const encryptBytes = (config, bytes) => pipeBytes(OPENSSL, cipher(config, false), bytes);
export const decryptBytes = (config, bytes) => pipeBytes(OPENSSL, cipher(config, true), bytes);
const rclone = (args, input) => pipeBytes(RCLONE, ['-q', '--config', '/dev/null', '--contimeout', '15s', '--retries', '2', ...args], input);

function nasPath(config, key) {
  if (!KEY.test(key)) throw new Error('INVALID_FILE');
  return `${config.nas}/${key}.enc`;
}

export const nasWrite = (config, key, encrypted) => rclone(['rcat', nasPath(config, key)], encrypted);
export const nasRead = (config, key) => rclone(['cat', nasPath(config, key)]);
export const nasDelete = (config, key) => rclone(['deletefile', nasPath(config, key)]);

async function withTemporaryFile(action) {
  const directory = await mkdtemp(path.join(tmpdir(), 'lvt-archive-'));
  try {
    return await action(path.join(directory, 'copy.enc'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const gog = async (config, args) => (await run(GOG, ['drive', ...args, '--account', config.driveAccount, '--no-input'], { maxBuffer: 1024 * 1024, timeout: TIMEOUT_MS })).stdout;

/** gog works with files: only the encrypted copy is written, and removed at once. */
export async function driveWrite(config, key, encrypted) {
  if (!KEY.test(key)) throw new Error('INVALID_FILE');
  return await withTemporaryFile(async (file) => {
    await writeFile(file, encrypted, { mode: 0o600 });
    const result = JSON.parse(await gog(config, ['upload', file, '--name', `${key}.enc`, '--parent', config.driveFolder, '--json']));
    const id = String(result?.file?.id || result?.id || '');
    if (!DRIVE_ID.test(id)) throw new Error('DRIVE_UPLOAD_ID_MISSING');
    return id;
  });
}

export async function driveRead(config, driveCopyId) {
  if (!DRIVE_ID.test(String(driveCopyId || ''))) throw new Error('INVALID_FILE');
  return await withTemporaryFile(async (file) => {
    await gog(config, ['download', driveCopyId, '--out', file]);
    return await readFile(file);
  });
}

export async function driveDelete(config, driveCopyId) {
  if (DRIVE_ID.test(String(driveCopyId || ''))) await gog(config, ['delete', driveCopyId, '--force']);
}

/** The archived file, from My Cloud or (My Cloud off, copy damaged) from Drive; always checked against sha256. */
export async function readArchivedFile(config, { key, sha256: expected, driveCopyId }, io = { nasRead, driveRead, decryptBytes }) {
  const failures = [];
  for (const [name, read] of [['nas', () => io.nasRead(config, key)], ['drive', () => io.driveRead(config, driveCopyId)]]) {
    try {
      const bytes = await io.decryptBytes(config, await read());
      if (bytes.length && sha256(bytes) === expected) return { bytes, from: name };
      failures.push(`${name}: checksum`);
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : 'UNKNOWN'}`);
    }
  }
  throw new Error(`ARCHIVE_UNAVAILABLE ${failures.join('; ')}`);
}
