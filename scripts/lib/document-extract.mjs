/**
 * Sổ văn bản: text of an uploaded document, read on this server only (owner 2026-12-16: no outside
 * service). Electronic PDF → pdftotext; scan (PDF without text layer, JPG/PNG) → pdftoppm + Tesseract
 * (Vietnamese `vie` traineddata); DOCX → its XML. Bytes go through stdin/stdout only: the document is
 * never written to this server's disk. Bounded: first pages only, timeouts, one OCR at a time.
 */
import { spawn } from 'node:child_process';
import JSZip from 'jszip';
import { looksScanned } from './document-fields.mjs';

const TOOL_TIMEOUT_MS = 45_000;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const PDF_TEXT_PAGES = 3;
const OCR_PAGES = 2;
export const EXTRACT_EXTENSIONS = new Set(['pdf', 'docx', 'jpg', 'jpeg', 'png']);

let ocrQueue = Promise.resolve();
/** One OCR job at a time: Tesseract is CPU-heavy and the Mac mini serves other sites. */
function serial(task) {
  const run = ocrQueue.then(task, task);
  ocrQueue = run.catch(() => {});
  return run;
}

function runTool(command, args, input, { binary = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks = [];
    let size = 0;
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('EXTRACT_TIMEOUT'));
    }, TOOL_TIMEOUT_MS);
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) {
        child.kill('SIGKILL');
        return;
      }
      chunks.push(chunk);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !chunks.length) {
        reject(new Error(`EXTRACT_TOOL_FAILED:${command}`));
        return;
      }
      const out = Buffer.concat(chunks);
      resolve(binary ? out : out.toString('utf8'));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

async function ocrImage(bytes) {
  return await runTool('tesseract', ['stdin', 'stdout', '-l', 'vie', '--psm', '4'], bytes);
}

async function ocrPdf(bytes) {
  let text = '';
  for (let page = 1; page <= OCR_PAGES; page += 1) {
    const png = await runTool('pdftoppm', ['-r', '300', '-gray', '-png', '-f', String(page), '-l', String(page), '-singlefile', '-'], bytes, { binary: true }).catch(() => null);
    if (!png || png.length < 100) break;
    text += `${await ocrImage(png)}\n`;
  }
  return text;
}

/** DOCX: paragraphs (and table cells) as lines. */
async function docxText(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml')?.async('string');
  if (!xml) return '';
  return xml
    .replace(/<w:tab\/>/g, '   ')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tc>/g, '   ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * @returns {Promise<{ text: string, method: 'text' | 'ocr' | 'docx' }>}
 */
export async function extractDocumentText(bytes, fileName) {
  const extension = String(fileName).toLowerCase().split('.').pop();
  if (!EXTRACT_EXTENSIONS.has(extension)) throw new Error('EXTRACT_UNSUPPORTED');
  if (extension === 'docx') return { text: await docxText(bytes), method: 'docx' };
  if (extension === 'pdf') {
    const text = await runTool('pdftotext', ['-layout', '-enc', 'UTF-8', '-l', String(PDF_TEXT_PAGES), '-', '-'], bytes);
    if (!looksScanned(text)) return { text, method: 'text' };
    return { text: await serial(() => ocrPdf(bytes)), method: 'ocr' };
  }
  return { text: await serial(() => ocrImage(bytes)), method: 'ocr' };
}
