import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { autoApproveDueAt, isAutoApproveDue } from '../convex/autoApprovePolicy.ts';
import { isWorkApprovalLocked } from '../convex/workDocumentPolicy.ts';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const vn = (iso) => Date.parse(`${iso}+07:00`);

test('tự duyệt 18:00: same day when submitted before 18:00, else 18:00 the next day (Vietnam time)', () => {
  assert.equal(autoApproveDueAt(vn('2026-12-21T09:30:00')), vn('2026-12-21T18:00:00'));
  assert.equal(autoApproveDueAt(vn('2026-12-21T17:59:59')), vn('2026-12-21T18:00:00'));
  assert.equal(autoApproveDueAt(vn('2026-12-21T18:00:00')), vn('2026-12-22T18:00:00'));
  assert.equal(autoApproveDueAt(vn('2026-12-21T23:50:00')), vn('2026-12-22T18:00:00'));
  assert.equal(autoApproveDueAt(vn('2026-12-22T00:10:00')), vn('2026-12-22T18:00:00'), 'after midnight is the new day');
  assert.equal(isAutoApproveDue(vn('2026-12-21T10:00:00'), vn('2026-12-21T17:59:00')), false);
  assert.equal(isAutoApproveDue(vn('2026-12-21T10:00:00'), vn('2026-12-21T18:05:00')), true);
  assert.equal(isAutoApproveDue(undefined, Date.now()), false);
});

test('a system approval locks the document like a BGH approval; jobs only touch items still waiting', () => {
  assert.equal(isWorkApprovalLocked({ status: 'approved', approvedByUserIds: [], autoApprovedAt: 1 }), true);
  assert.equal(isWorkApprovalLocked({ status: 'pending', approvedByUserIds: [] }), false);
  const work = read('convex/work.ts');
  const job = work.slice(work.indexOf('export const autoApprovePending'), work.indexOf('export const rejectDocument'));
  assert.match(job, /withIndex\("by_status_active", \(q\) => q\.eq\("status", "pending"\)\.eq\("active", true\)\)/);
  assert.match(job, /if \(\(document\.rejectedByUserIds \|\| \[\]\)\.length\) continue;/);
  assert.match(job, /notifyWorkAssignees/);
  const duty = read('convex/dutyWeeks.ts');
  assert.match(duty, /q\.eq\("status", "submitted"\)/);
  assert.match(duty, /await publishWeek\(ctx, String\(record\.weekStart\), null\)/);
  const crons = read('convex/crons.ts');
  assert.match(crons, /internal\.dutyWeeks\.autoApproveSubmitted/);
  assert.match(crons, /internal\.work\.autoApprovePending/);
  assert.match(read('src/duties/DutyWeekApprovalBar.jsx'), /Duyệt tự động bởi hệ thống lúc 18:00/);
  assert.match(read('src/work/WorkApprovalParts.jsx'), /Duyệt tự động bởi hệ thống lúc 18:00/);
});
