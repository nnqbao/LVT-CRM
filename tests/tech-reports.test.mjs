import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { cleanErrorPath, cleanErrorText, deviceLabel, errorFingerprint } from '../convex/techReportPolicy.ts';
import { describeError, reportError, setErrorSender } from '../src/tech/errorLog.js';
import { messageFor } from '../src/lib/appErrorMessage.js';
import { isPrimaryMenuVisible, pathnameForMenu } from '../src/navigationRoutes.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('Góp ý kỹ thuật: only Super Admin reads, everyone signed in sends, text never leaves in a push', () => {
  assert.equal(pathnameForMenu('tech-reports'), '/gop-y-ky-thuat');
  assert.equal(isPrimaryMenuVisible('tech-reports', { canManageOperations: true }), false, 'not by role');
  assert.equal(isPrimaryMenuVisible('tech-reports', { canSeeAiSettings: true }), true);
  const source = read('convex/techReports.ts');
  for (const name of ['listReports', 'listErrors', 'setReport', 'setError', 'authorizeFileDownload']) {
    const start = source.indexOf(`export const ${name} =`);
    assert.match(source.slice(start, start + 400), /await readerOrThrow\(ctx\)/, name);
  }
  const push = source.slice(source.indexOf('sendToUsers'), source.indexOf('sourceType: "tech_report"'));
  assert.doesNotMatch(push, /message/);
  assert.match(source, /recent\.length >= TECH_REPORTS_PER_DAY/);
});

test('logged errors carry no personal data', () => {
  assert.equal(cleanErrorText('Lỗi của co.lan@gmail.com số 0901234567, cvx_kg2d6cej67kydp2yezwhahgjbd8mjz2z'), 'Lỗi của [email] số [số], [tệp]');
  assert.equal(cleanErrorText('id jh7bxghgfsek4wxf8hp463be9x8b90q1 hỏng'), 'id [id] hỏng');
  assert.doesNotMatch(cleanErrorText('eyJhbGciOi.eyJzdWIiOi.abc'), /eyJ/);
  assert.equal(cleanErrorPath('/lop/jh7bxghgfsek4wxf8hp463be9x8b90q1/xem?ten=Lan'), '/lop/:id/xem');
  assert.equal(errorFingerprint({ source: 'action', where: 'M(a:b)', message: 'dòng 12' }), errorFingerprint({ source: 'action', where: 'M(a:b)', message: 'dòng 7' }));
  assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14; SM) Chrome/120 LvtCrmApp/3.0.4 (Android)'), 'Android 14 · app 3.0.4');
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Version/18 Safari/604'), 'iOS 18 · Safari');
});

test('unknown errors are logged once; refusals, lost connections and repeats are not', () => {
  const sent = [];
  setErrorSender((entry) => sent.push(entry));
  const unknown = new Error('[CONVEX M(work:createDocument)] [Request ID: abc123] Server Error\n  Called by client');
  assert.deepEqual({ ...describeError(unknown), stack: '' }, { message: 'Server Error', where: 'M(work:createDocument)', requestId: 'abc123', stack: '' });
  messageFor(unknown);
  messageFor(unknown);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].source, 'action');
  assert.equal(sent[0].where, 'M(work:createDocument)');
  messageFor(new Error('WORK_APPROVER_REQUIRED'));
  messageFor(new Error('FORBIDDEN: x'));
  assert.equal(reportError('background', new TypeError('Failed to fetch')), false);
  assert.equal(reportError('background', 'ResizeObserver loop limit exceeded'), false);
  assert.equal(sent.length, 1);
  setErrorSender(null);
});
