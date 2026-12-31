import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { canDrawPages, pagePixels, pageRatios } from '../scripts/lib/document-pages.mjs';
import { markAllInboxRead } from '../convex/chatInbox.ts';
import { menuForNotification } from '../src/notifications/useNotificationFocus.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('PDF, Word and Excel become page pictures; the page shape is known before a page is drawn', () => {
  for (const name of ['a.pdf', 'B.DOCX', 'c.xlsx', 'd.xls']) assert.equal(canDrawPages(name), true, name);
  for (const name of ['a.png', 'a.webp', 'a.exe', '']) assert.equal(canDrawPages(name), false, name);
  const info = 'Pages:           3\nPage    1 size: 595.28 x 841.89 pts (A4)\nPage    1 rot:  0\nPage    2 size: 841.89 x 595.28 pts (A4)\nPage    2 rot:  0\nPage    3 size: 595.28 x 841.89 pts (A4)\nPage    3 rot:  90\n';
  assert.deepEqual(pageRatios(info), [1.4143, 0.7071, 0.7071]);
  assert.equal(pagePixels(info, 1), 1400);
  assert.equal(pagePixels('Page    1 size: 207.4 x 915 pts\n', 1), 622, 'a narrow sheet');
});

test('every page request is authorized, pictures stay in memory and Office files leave no copy behind', () => {
  const gateway = read('scripts/serve-production.mjs');
  const route = gateway.slice(gateway.indexOf('async function serveDocumentPages('), gateway.indexOf('async function downloadPeopleReviewFile('));
  for (const name of ['work.authorizeFileDownload', 'work.authorizeEvidenceDownload', 'officeRegister.authorizeFileDownload']) assert.ok(route.includes(name), name);
  assert.ok(route.indexOf('authorizeFileDownload') < route.indexOf('await servePages('));
  const pages = read('scripts/lib/document-pages.mjs');
  assert.match(pages, /finally \{\s*await rm\(folder, \{ recursive: true, force: true \}\);/);
  assert.match(pages, /deny network-outbound/);
  assert.equal(pages.match(/writeFile\(/g).length, 1, 'only the temporary Office source');
});

test('Văn bản mới: push once, never the trích yếu; the bell opens the right menu', () => {
  const register = read('convex/officeRegister.ts');
  const push = register.slice(register.indexOf('export const pushNewPublic'), register.indexOf('export async function newDocumentItems'));
  assert.match(push, /filter\(\(row\) => !row\.publicPushedAt\)/);
  assert.doesNotMatch(push, /\.summary/);
  const shares = register.slice(register.indexOf('export const setShares'), register.indexOf('thông báo văn bản mới'));
  assert.doesNotMatch(shares, /\.summary/);
  assert.match(shares, /!before\.has\(id\) && id !== actor\.userId/, 'people already reached are not told again');
  assert.equal(menuForNotification({ kind: 'document', sourceType: 'document_public' }), 'records');
  assert.equal(menuForNotification({ kind: 'document', sourceType: 'document_shared' }), 'register');
});

test('Trao đổi: mark everything read resets every conversation and the total', async () => {
  const rows = [{ _id: 'a', unreadCount: 3 }, { _id: 'b', unreadCount: 0 }, { _id: 'c', unreadCount: 1 }];
  const counter = { _id: 'k', unreadTotal: 4 };
  const patched = {};
  const chain = (result) => ({ withIndex: () => ({ collect: async () => result, first: async () => result }) });
  const db = { query: (table) => chain(table === 'chatInbox' ? rows : counter), patch: async (id, patch) => { patched[id] = patch; } };
  assert.deepEqual(await markAllInboxRead({ db }, 'u'), { marked: 2 });
  assert.deepEqual(Object.keys(patched).sort(), ['a', 'c', 'k']);
  assert.equal(patched.k.unreadTotal, 0);
});

test('a long file name never widens the preview past the screen', () => {
  const css = read('src/work/work.css');
  for (const block of ['.work-file-preview-dialog {', '.work-file-preview-content {', '.work-page-preview {']) {
    assert.match(css.slice(css.indexOf(block)).split('}')[0], /grid-template-columns: minmax\(0, 1fr\)/, block);
  }
});

test('Android rings only for feed items: every pushed kind is in notifications:feed, without private text', () => {
  const feed = read('convex/notifications.ts');
  assert.match(feed, /newDocumentItems\(ctx, user\)\)\.map\(\(\{ item \}\) => item\)/, 'the trích yếu stays out');
  assert.match(feed, /\.\.\.documentItems, \.\.\.reportItems\]/);
  const items = read('convex/officeRegister.ts');
  const body = items.slice(items.indexOf('export async function newDocumentItems'), items.indexOf('export const bell'));
  assert.match(body.slice(body.indexOf('item: {')), /description: "Mở để xem\."/);
  const feedKinds = new Set(['work', 'duty', 'todo', 'group', 'people', 'boarding', 'document', 'tech']);
  for (const file of ['officeRegister', 'techReports', 'work', 'duties', 'dutyWeeks', 'peopleReview', 'personalTodos', 'homeroomClasses', 'groupMessages', 'workMessages', 'dutyMessages']) {
    for (const [, kind] of read(`convex/${file}.ts`).matchAll(/sendToUsers, \{[\s\S]*?\bkind: "(\w+)"/g)) assert.ok(feedKinds.has(kind), `${file}: ${kind}`);
  }
});

test("a closed Văn bản mới dialog stays closed when Hồ sơ công khai changes tab", () => {
  const dialog = readFileSync(new URL("../src/register/RegisterEntryDialog.jsx", import.meta.url), "utf8");
  assert.match(dialog, /wanted\.token !== closedToken/);
  assert.match(dialog, /closedToken = open\.token/);
  const page = readFileSync(new URL("../src/register/RecordsPage.jsx", import.meta.url), "utf8");
  // A tab without data yet must not replace (and so remount) the whole page.
  assert.doesNotMatch(page, /\|\| data === undefined/);
});
