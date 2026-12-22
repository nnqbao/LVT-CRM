import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  canApproveTodoFor,
  canTickDone,
  cleanApprovalSettings,
  cleanReturnReason,
  todoApprovalBellItems,
  todoDecisionBellItems,
} from '../convex/personalTodoPolicy.ts';
import { validateTodoForm } from '../src/work/personalTodoDisplay.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const owner = { _id: 'u1', role: 'user', status: 'active', departmentId: 'toan', level: 1 };

test('người duyệt: higher level in the same Tổ chuyên môn, or Ban giám hiệu (4–5★); never self, ops or Bảo mẫu', () => {
  assert.ok(canApproveTodoFor(owner, { _id: 'lead', role: 'user', status: 'active', departmentId: 'toan', level: 2 }));
  assert.ok(canApproveTodoFor(owner, { _id: 'bgh', role: 'user', status: 'active', departmentId: 'van', level: 4 }));
  assert.ok(!canApproveTodoFor(owner, { _id: 'peer', role: 'user', status: 'active', departmentId: 'toan', level: 1 }), 'same level');
  assert.ok(!canApproveTodoFor(owner, { _id: 'other', role: 'user', status: 'active', departmentId: 'van', level: 3 }), 'other tổ, not BGH');
  assert.ok(!canApproveTodoFor({ ...owner, departmentId: undefined }, { _id: 'x', role: 'user', status: 'active', departmentId: undefined, level: 3 }), 'no tổ');
  assert.ok(!canApproveTodoFor(owner, { _id: 'mod', role: 'moderator', status: 'active', departmentId: 'toan', level: 5 }));
  assert.ok(!canApproveTodoFor(owner, { _id: 'n', role: 'nanny', status: 'active', level: 0 }));
  assert.ok(!canApproveTodoFor(owner, { _id: 'off', role: 'user', status: 'disabled', departmentId: 'toan', level: 5 }));
  assert.ok(!canApproveTodoFor({ ...owner, level: 5 }, { _id: 'u1', role: 'user', status: 'active', level: 5 }), 'never self');
});

test('bước duyệt: optional approver, at least one step; plan approval blocks ticking done', () => {
  assert.deepEqual(cleanApprovalSettings({}), { approverUserId: undefined, approveBefore: false, approveAfter: false });
  assert.deepEqual(cleanApprovalSettings({ approverUserId: 'a', approveBefore: true, approveAfter: true }), { approverUserId: 'a', approveBefore: true, approveAfter: true });
  assert.throws(() => cleanApprovalSettings({ approverUserId: 'a' }), /TODO_APPROVAL_STEP_REQUIRED/);
  assert.equal(canTickDone({}), true);
  assert.equal(canTickDone({ approverUserId: 'a', approveBefore: true, planStatus: 'pending' }), false);
  assert.equal(canTickDone({ approverUserId: 'a', approveBefore: true, planStatus: 'approved' }), true);
  assert.equal(canTickDone({ approverUserId: 'a', approveAfter: true }), true);
  assert.throws(() => cleanReturnReason('  '), /TODO_RETURN_REASON_INVALID/);
  const form = validateTodoForm({ title: 'X', approverUserId: 'a', approveBefore: false, approveAfter: false });
  assert.equal(form.ok, false);
  assert.ok(form.errors.approval);
  assert.deepEqual(validateTodoForm({ title: 'X' }).payload.approverUserId, null);
});

test('chuông: approver sees owner + step only, never the todo text; owner sees decisions', () => {
  const todo = { _id: 't1', title: 'Việc bí mật', active: true, planStatus: 'pending', planSubmittedAt: 100, doneStatus: 'pending', doneSubmittedAt: 200 };
  const items = todoApprovalBellItems(todo, 'Nguyễn A');
  assert.equal(items.length, 2);
  for (const item of items) assert.doesNotMatch(`${item.title} ${item.description}`, /bí mật/);
  const decided = todoDecisionBellItems({ ...todo, planStatus: 'returned', planDecidedAt: Date.now(), doneStatus: '' }, Date.now());
  assert.equal(decided.length, 1);
  assert.match(decided[0].title, /bị trả lại/);
});

test('server: approval writes check the approver; only named approvers see the todo; old apps keep settings', () => {
  const src = read('convex/personalTodos.ts');
  assert.match(src, /String\(todo\.approverUserId \|\| ""\) !== String\(user\._id\)\) throw new Error\(TODO_APPROVAL_FORBIDDEN\)/);
  assert.match(src, /withIndex\("by_approver_active", \(q: any\) => q\.eq\("approverUserId", user\._id\)/);
  assert.match(src, /args\.approverUserId === undefined\s*\?/);
  assert.match(src, /if \(!canTickDone\(todo\)\) throw new Error\(TODO_PLAN_NOT_APPROVED\)/);
  assert.match(src, /title: "Việc riêng chờ duyệt"/);
  const view = read('src/work/PersonalTodosView.jsx');
  assert.match(view, /Duyệt trước khi làm/);
  assert.match(view, /Duyệt khi hoàn thành/);
  assert.match(view, /aria-label="Tìm người duyệt"/);
  assert.match(read('src/duties/duties.css'), /\.duty-private-schedule\[open\] \.duty-private-chevron \{ transform: rotate\(90deg\); \}/);
});

test('"Đã hoàn thành" is a confirmed button (no checkbox), then a clock (chờ duyệt) or a green tick', () => {
  const view = read('src/work/PersonalTodosView.jsx');
  assert.doesNotMatch(view, /type="checkbox"\s+checked=\{done/);
  assert.match(view, />\s*Đã hoàn thành\s*<\/button>/);
  assert.match(view, /Bạn có chắc chắn xác nhận hoàn thành/);
  assert.match(view, /todo-state-icon is-waiting/);
  assert.match(view, /todo-state-icon is-done/);
  assert.match(read('convex/personalTodos.ts'), /if \(todo\.doneStatus === "pending"\) return;/, 'a repeat while waiting sends nothing');
});

test('Lịch riêng của tôi never holds other people\'s items waiting for my approval', () => {
  const section = readFileSync(new URL('../src/duties/PersonalScheduleSection.jsx', import.meta.url), 'utf8');
  assert.match(section, /<ToApproveList[\s\S]*<details className="duty-private-schedule">/, 'approval queue sits outside the details');
  assert.match(section, /showApprovals=\{false\}/);
});
