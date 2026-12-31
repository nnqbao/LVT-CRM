/**
 * Preview of a private document as WebP page pictures (owner 2026-12-30): phones show pictures quickly and never
 * break the layout. PDF pages are drawn with poppler through stdin/stdout. Word and Excel are first turned into a
 * PDF by LibreOffice, which only works with files: they go to a private temporary folder that is deleted at once,
 * and the converter has no network. Results stay in this process's memory only (bounded), never on the disk.
 */
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const BIN = '/opt/homebrew/bin';
const SOFFICE = '/Applications/LibreOffice.app/Contents/MacOS/soffice';
const TOOL_TIMEOUT_MS = 45_000;
const CACHE_BYTES = 96 * 1024 * 1024;
export const PAGE_WIDTH = 1400;
export const MAX_PAGES = 300;
/** A longer sheet (hundreds of rows on one page) reads better as the table preview. */
const MAX_PAGE_RATIO = 8;
const OFFICE = new Set(['docx', 'xlsx', 'xls']);

export class PreviewError extends Error {}

const extensionOf = (fileName) => String(fileName || '').toLowerCase().split('.').pop() || '';
export const canDrawPages = (fileName) => extensionOf(fileName) === 'pdf' || OFFICE.has(extensionOf(fileName));

function pipe(command, args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), TOOL_TIMEOUT_MS);
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stdin.on('error', () => {});
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new PreviewError(`PREVIEW_TOOL_FAILED:${path.basename(command)}`));
    });
    child.stdin.end(input);
  });
}

/** Small queues: this Mac serves other sites too. */
function queue(limit) {
  let running = 0;
  const waiting = [];
  const next = () => {
    if (running >= limit || !waiting.length) return;
    running += 1;
    const { task, resolve, reject } = waiting.shift();
    task().then(resolve, reject).finally(() => { running -= 1; next(); });
  };
  return (task) => new Promise((resolve, reject) => { waiting.push({ task, resolve, reject }); next(); });
}
const convertOne = queue(1);
const drawFew = queue(3);

async function officeToPdf(bytes, extension) {
  const folder = await mkdtemp(path.join(tmpdir(), 'lvt-preview-'));
  try {
    const source = path.join(folder, `document.${extension}`);
    await writeFile(source, bytes, { mode: 0o600 });
    const filter = extension === 'docx' ? 'pdf' : 'pdf:calc_pdf_Export:{"SinglePageSheets":{"type":"boolean","value":"true"}}';
    await promisify(execFile)('/usr/bin/sandbox-exec', [
      '-p', '(version 1)(allow default)(deny network-outbound (remote ip))',
      SOFFICE, `-env:UserInstallation=file://${path.join(folder, 'profile')}`,
      '--headless', '--norestore', '--convert-to', filter, '--outdir', path.join(folder, 'out'), source,
    ], { timeout: TOOL_TIMEOUT_MS, killSignal: 'SIGKILL' });
    return await readFile(path.join(folder, 'out', 'document.pdf'));
  } catch {
    throw new PreviewError('PREVIEW_CONVERT_FAILED');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Pixels across for a page: a narrow sheet does not need the width of an A4 page (3 px per point is sharp). */
export function pagePixels(info, number) {
  const match = info.match(new RegExp(`^Page\\s+${number} size:\\s+([\\d.]+) x ([\\d.]+)`, 'm'));
  const turned = new RegExp(`^Page\\s+${number} rot:\\s+(90|270)`, 'm').test(info);
  return match ? Math.min(PAGE_WIDTH, Math.max(600, Math.round(Number(match[turned ? 2 : 1]) * 3))) : PAGE_WIDTH;
}

/** Height ÷ width of every page, from `pdfinfo -f 1 -l N`. */
export function pageRatios(info) {
  const rotated = new Map([...info.matchAll(/^Page\s+(\d+) rot:\s+(\d+)/gm)].map((match) => [match[1], Number(match[2]) % 180 === 90]));
  return [...info.matchAll(/^Page\s+(\d+) size:\s+([\d.]+) x ([\d.]+)/gm)].map(([, page, width, height]) => {
    const ratio = Number(height) / Number(width);
    return Number((rotated.get(page) ? 1 / ratio : ratio).toFixed(4));
  });
}

const cache = new Map();
let cachedBytes = 0;

function keep(key, entry) {
  cache.delete(key);
  cache.set(key, entry);
  cachedBytes = [...cache.values()].reduce((sum, item) => sum + item.size, 0);
  for (const [oldest, item] of cache) {
    if (cachedBytes <= CACHE_BYTES || oldest === key) break;
    cache.delete(oldest);
    cachedBytes -= item.size;
  }
}

const preparing = new Map();

/**
 * The document ready to draw: { ratios, pdf, … }. `version` identifies the exact bytes; `load` reads them and runs
 * only when they are not in memory. The caller has authorized the person for this document already.
 */
export async function openDocument({ version, fileName, load }) {
  if (!canDrawPages(fileName)) throw new PreviewError('PREVIEW_UNSUPPORTED');
  const known = cache.get(version);
  if (known) {
    keep(version, known);
    return known;
  }
  if (!preparing.has(version)) {
    preparing.set(version, (async () => {
      const bytes = await load();
      const extension = extensionOf(fileName);
      const pdf = OFFICE.has(extension) ? await convertOne(() => officeToPdf(bytes, extension)) : bytes;
      const info = (await pipe(`${BIN}/pdfinfo`, ['-f', '1', '-l', String(MAX_PAGES), '-'], pdf)).toString('utf8');
      const ratios = pageRatios(info);
      if (!ratios.length) throw new PreviewError('PREVIEW_EMPTY');
      if (ratios.some((ratio) => ratio > MAX_PAGE_RATIO)) throw new PreviewError('PREVIEW_TOO_LONG');
      const entry = { pdf, info, ratios, images: new Map(), size: pdf.length };
      keep(version, entry);
      return entry;
    })().finally(() => preparing.delete(version)));
  }
  return await preparing.get(version);
}

export async function drawPage(version, document, number) {
  if (!Number.isInteger(number) || number < 1 || number > document.ratios.length) throw new PreviewError('PREVIEW_PAGE_MISSING');
  if (!document.images.has(number)) {
    const drawing = drawFew(async () => {
      const png = await pipe(`${BIN}/pdftoppm`, ['-f', String(number), '-l', String(number), '-scale-to-x', String(pagePixels(document.info, number)), '-scale-to-y', '-1', '-png', '-'], document.pdf);
      return await pipe(`${BIN}/cwebp`, ['-quiet', '-q', '78', '-o', '-', '--', '-'], png);
    });
    document.images.set(number, drawing);
    try {
      document.size += (await drawing).length;
      if (cache.has(version)) keep(version, document);
    } catch (error) {
      document.images.delete(number);
      throw error;
    }
  }
  return await document.images.get(number);
}
