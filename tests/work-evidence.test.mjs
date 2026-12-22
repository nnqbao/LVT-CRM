import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('file bằng chứng: only the submitter and the approvers of that submission may open it', () => {
  const work = read('convex/work.ts');
  const body = work.slice(work.indexOf('export const authorizeEvidenceDownload'), work.indexOf('async function activeUsersList'));
  assert.match(body, /requireWorkAccess\(ctx\)/);
  assert.match(body, /if \(actorId !== args\.userId\) \{[\s\S]*!reviewersOf\(document, item, args\.userId\)\.has\(actorId\)\) throw new Error\("WORK_FILE_FORBIDDEN"\)/);
  assert.doesNotMatch(body, /getUrl|storageUrl/, 'never a storage link');
  const gateway = read('scripts/serve-production.mjs');
  assert.match(gateway, /authorizeEvidenceDownload/);
  assert.match(gateway, /'Cache-Control': 'private, no-store'/);
  assert.match(read('convex/fileHttp.ts'), /purpose === "work-evidence"[\s\S]*?api\.work\.authorizeEvidenceDownload/, 'the bytes are re-authorized');
  assert.match(read('src/work/WorkViews.jsx'), /\/api\/work-evidence\//);
});
