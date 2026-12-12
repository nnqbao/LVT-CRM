import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isStaffDirectoryUser } from '../convex/menuAccess.ts';
import { evaluateDutyRefs } from '../convex/dutyWritePolicy.ts';
import { messageFor } from '../src/lib/appErrorMessage.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

const staff = [
  { _id: 'gv', role: 'user', status: 'active', departmentId: 'toan' },
  { _id: 'vt', role: 'moderator', status: 'active' },
  { _id: 'ad', role: 'admin', status: 'active' },
];
const nanny = { _id: 'bm', role: 'nanny', status: 'active' };

test('directory filter keeps every school account except Bảo mẫu', () => {
  assert.deepEqual([...staff, nanny].filter(isStaffDirectoryUser).map((u) => u._id), ['gv', 'vt', 'ad']);
});

test('Lịch công tác: a Bảo mẫu is never a Thành phần (văn thư included)', () => {
  const actor = { user: { _id: 'vt' }, isOps: true, positions: [] };
  const catalogs = { departments: [], units: [], users: [...staff, nanny] };
  const input = { departmentIds: [], unitIds: [], participantUserIds: ['bm'], otherParticipants: '' };
  assert.equal(evaluateDutyRefs(input, actor, catalogs), 'NANNY_NOT_ALLOWED');
  assert.equal(evaluateDutyRefs({ ...input, participantUserIds: ['gv'] }, actor, catalogs), null);
});

test('NANNY_NOT_ALLOWED has a Vietnamese message', () => {
  const source = read('src/lib/appErrorMessage.js');
  assert.match(source, /NANNY_NOT_ALLOWED: 'Tài khoản Bảo mẫu chỉ dùng cho Bán trú\.'/);
  assert.equal(messageFor(new Error('NANNY_NOT_ALLOWED')), 'Tài khoản Bảo mẫu chỉ dùng cho Bán trú.');
});

// Staff pickers / rosters / statistics hide Bảo mẫu (server-side filter).
const filtered = [
  'convex/work.ts',
  'convex/chatAudience.ts',
  'convex/chatHub.ts',
  'convex/duties.ts',
  'convex/dutyWeeks.ts',
  'convex/dutyImport.ts',
  'convex/peopleReview.ts',
  'convex/reports.ts',
  'convex/teachers.ts',
  'convex/timetable.ts',
  'convex/homeroomClasses.ts',
  'convex/departments.ts',
  'convex/units.ts',
  'convex/unitRoster.ts',
  'convex/positions.ts',
];
for (const file of filtered) {
  test(`${file} filters Bảo mẫu with isStaffDirectoryUser`, () => {
    assert.match(read(file), /isStaffDirectoryUser/);
  });
}

// Writes that take a target user id reject a Bảo mẫu (UI filtering is not enforcement).
const rejecting = [
  'convex/work.ts',
  'convex/chatHub.ts',
  'convex/peopleReview.ts',
  'convex/teachers.ts',
  'convex/timetable.ts',
  'convex/homeroomClasses.ts',
  'convex/departments.ts',
  'convex/units.ts',
  'convex/positions.ts',
  'convex/dutyWritePolicy.ts',
];
for (const file of rejecting) {
  test(`${file} rejects Bảo mẫu targets with NANNY_NOT_ALLOWED`, () => {
    assert.match(read(file), /NANNY_NOT_ALLOWED/);
  });
}

test('work: individual assignees and personal-task assignees reject Bảo mẫu; rosters skip them', () => {
  const work = read('convex/work.ts');
  assert.match(work, /if \(!isStaffDirectoryUser\(target\)\) throw new Error\(NANNY_NOT_ALLOWED\);/);
  assert.match(work, /if \(target && isNannyRole\(target\.role\)\) throw new Error\(NANNY_NOT_ALLOWED\);/);
  assert.match(work, /if \(!isStaffDirectoryUser\(user\)\) return false;\s*if \(isOperationalManagerRole\(user\.role\)\) return false;/);
  assert.match(work, /catalogData\.activeUsers\.filter\(isStaffDirectoryUser\)/);
});

test('people review / staff faults: every target write asserts a staff target', () => {
  const source = read('convex/peopleReview.ts');
  for (const name of ['recordFault', 'upsertEvaluationFile', 'submitEvaluationText', 'saveEvaluationBatch']) {
    const start = source.indexOf(`export const ${name} = mutation`);
    assert.ok(start >= 0, name);
    const next = source.indexOf('export const ', start + 10);
    assert.match(source.slice(start, next === -1 ? undefined : next), /assertStaffTarget\(target\)/, name);
  }
  for (const rule of ['canRecordFault', 'canUploadEvaluationFile', 'canWriteEvaluationText', 'canViewTarget']) {
    assert.match(source, new RegExp(`function ${rule}\\(actor: ActorCtx, target: any\\) \\{\\s*if \\(!isStaffDirectoryUser\\(target\\)\\) return false;`), rule);
  }
});

test('chat groups: create and add-member reject Bảo mẫu, directory hides them', () => {
  const source = read('convex/chatHub.ts');
  assert.equal(source.match(/assertNoNannyMembers\(people\);/g)?.length, 2);
});
