import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { dutySourceForWriter, dutyTargetRoute, evaluateDutyRefs } from '../convex/dutyWritePolicy.ts';
import { dutySourceKind } from '../convex/dutyApproval.ts';
import { dutyWriterKind } from '../convex/dutyChangeLog.ts';
import { dutyCreateCopy, personalScheduleEvents } from '../src/duties/dutySource.js';
import { validateTodoForm } from '../src/work/personalTodoDisplay.js';

const read = (relative) => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');
const positions = [1, 2, 3, 4, 5].map((level) => ({ _id: `p${level}`, level, active: true }));
const person = (id, level, departmentId = 'toan', role = 'user') => ({ _id: id, role, status: 'active', departmentId, positionId: `p${level}` });
const lead = (id, members, isHead = true) => [{ unitId: 'u', isHead, memberIds: [id, ...members], headId: isHead ? id : 'boss', deputyIds: isHead ? [] : [id] }];
const input = (ids) => ({ departmentIds: [], unitIds: [], participantUserIds: ids, otherParticipants: '' });

test('trưởng phòng ban creates công tác for the Phòng ban members only', () => {
  const users = [person('head', 1), person('a', 1, 'van'), person('peer', 1), person('ops', 1, 'van', 'admin'), person('bgh', 5, 'van'), person('boss', 1, 'van')];
  const by = Object.fromEntries(users.map((user) => [user._id, user]));
  const actor = { user: by.head, isOps: false, positions, unitLeads: lead('head', ['a', 'ops', 'bgh']) };
  const run = (ids) => evaluateDutyRefs(input(ids), actor, { departments: [], units: [], users });
  assert.equal(run(['a']), null);
  assert.equal(run(['peer']), 'NOT_A_SUBORDINATE', 'same tổ but not in the Phòng ban');
  assert.equal(run(['ops']), 'NOT_A_SUBORDINATE');
  assert.equal(run(['bgh']), 'NOT_A_SUBORDINATE', 'Ban giám hiệu above the leader');
  assert.equal(evaluateDutyRefs({ ...input([]), unitIds: ['u'] }, actor, { departments: [], units: [{ _id: 'u', active: true }], users }), 'DUTY_UNIT_FORBIDDEN');
  const deputy = { ...actor, unitLeads: lead('head', ['a', 'boss'], false) };
  assert.equal(dutyTargetRoute(deputy, by.boss), null, 'a phó phòng never assigns the trưởng phòng');
  assert.equal(dutyTargetRoute(deputy, by.a), 'unit');
  // Without leading a Phòng ban nothing opens up, and a level 4 leader gains no tổ rights.
  assert.equal(dutyTargetRoute({ ...actor, unitLeads: [] }, by.a), null);
  assert.equal(dutyTargetRoute({ user: person('hp', 4), isOps: false, positions, unitLeads: [] }, by.peer), null);
});

test('source: văn thư, tổ trưởng, trưởng phòng ban; older rows follow their scope', () => {
  const tt = { user: person('tt', 3), isOps: false, positions, unitLeads: lead('tt', ['x']) };
  assert.equal(dutySourceForWriter({ ...tt, isOps: true }, []), 'school');
  assert.equal(dutySourceForWriter(tt, [person('gv', 1)]), 'department');
  assert.equal(dutySourceForWriter(tt, [person('gv', 1), person('x', 1, 'van')]), 'unit');
  assert.equal(dutySourceForWriter({ ...tt, user: person('tt', 1) }, []), 'unit', 'only khách mời');
  assert.equal(dutySourceKind({ scope: 'team' }), 'department');
  assert.equal(dutySourceKind({ scope: 'school' }), 'school');
  assert.equal(dutySourceKind({ scope: 'team', sourceKind: 'unit' }), 'unit');
  assert.equal(dutyWriterKind(false, 'unit'), 'unit_lead');
});

test('create button names what the person can create', () => {
  assert.equal(dutyCreateCopy({ isOps: true }).label, 'Tạo lịch công tác chung');
  assert.equal(dutyCreateCopy({ isTeamLead: true }).label, 'Tạo lịch cho tổ');
  assert.equal(dutyCreateCopy({ isUnitLeader: true }).label, 'Tạo lịch cho phòng ban');
  assert.equal(dutyCreateCopy({ isTeamLead: true, isUnitLeader: true }).label, 'Tạo lịch cho tổ / phòng ban');
});

test('own private items join the calendar in the browser only', () => {
  const dueAt = Date.UTC(2026, 11, 22, 18, 30); // 01:30 on 23/12 in Vietnam
  const data = { open: [{ _id: 't1', title: 'Gặp phụ huynh', note: '', dueAt }, { _id: 't2', title: 'Không ngày', dueAt: null }], completed: [] };
  const [event, ...rest] = personalScheduleEvents(data, { startDate: '2026-12-23', endDate: '2026-12-23' }, dueAt - 1000);
  assert.equal(rest.length, 0);
  assert.deepEqual([event.startDate, event.startTime, event.sourceKind, event.canChat], ['2026-12-23', '01:30', 'personal', false]);
  assert.equal(event.timing.isUpcoming, true);
  assert.equal(personalScheduleEvents(data, { startDate: '2026-12-24' }).length, 0);
  assert.ok(validateTodoForm({ title: 'A' }, 0, null, { requireDue: true }).errors.due);
  assert.equal(validateTodoForm({ title: 'A' }, 0).ok, true);
  const reports = read('src/reports/DutyReportsView.jsx');
  assert.match(reports, /personalTodos\.listMine, data\?\.isSelectedSelf \? \{\} : 'skip'/, 'never while viewing someone else');
  assert.doesNotMatch(read('convex/reports.ts'), /personalTodos/);
});

test('tổ / phòng ban rows stay out of the shared sheet and only reach people who may see them', () => {
  const duties = read('convex/duties.ts');
  const team = duties.slice(duties.indexOf('export const teamSchedule'), duties.indexOf('export const sharedScheduleRevision'));
  assert.match(team, /isTeamDuty\(duty\) &&\s*\(isAdmin \|\| access === "view_all" \|\| String\(duty\.createdBy \|\| ""\) === String\(user\._id\) \|\| userIsParticipant\(user, duty\)\)/);
  assert.match(duties, /!canCreateAssignments\(base\.user\.role, base\.level\) && !unitLeads\.length\) throw new Error\("ASSIGNMENT_CREATE_FORBIDDEN"\)/);
});
