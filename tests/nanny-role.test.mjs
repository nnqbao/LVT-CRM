import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { boardingRoleFor, boardingStaffKind, evalAccess } from '../convex/boardingPolicy.ts';
import { isNannyRole, isStaffDirectoryUser, nannyMenuAccess } from '../convex/menuAccess.ts';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');


test('Bảo mẫu is a system role labelled "Bảo mẫu", not an operational manager', () => {
  const lib = read('convex/lib.ts');
  assert.match(lib, /role === "user" \|\| role === "nanny"/);
  assert.match(lib, /\{ key: "nanny", name: "Bảo mẫu" \}/);
  assert.match(lib, /isOperationalManagerRole\(role: string\)[^{]*\{\s*return role === "admin" \|\| role === "moderator";/);
  assert.ok(isNannyRole('nanny'));
  assert.ok(!isNannyRole('user'));
  assert.equal(isStaffDirectoryUser({ role: 'nanny' }), false);
  assert.equal(isStaffDirectoryUser({ role: 'user' }), true);
  assert.equal(isStaffDirectoryUser(null), false);
});

test('Bảo mẫu menu access is fixed: Nghiệp vụ bán trú only, permission group ignored', () => {
  const access = nannyMenuAccess();
  assert.equal(access.boarding, 'boarding_staff');
  for (const menu of ['reports', 'duties', 'work', 'homeroom', 'attendance', 'people-review', 'staff-faults']) {
    assert.equal(access[menu], 'hidden', menu);
  }
  assert.equal(boardingRoleFor('nanny', access.boarding), 'staff');
  assert.deepEqual(evalAccess('nanny', access.boarding), { canView: false, canEdit: false }, 'a bảo mẫu never sees evaluations');
  const lib = read('convex/lib.ts');
  // The nanny branch returns before any permission group is read.
  assert.match(lib, /if \(isOperationalManagerRole\(user\.role\)\) return full;\s*\/\/ Bảo mẫu[^\n]*\n\s*if \(isNannyRole\(user\.role\)\) return nannyMenuAccess\(\);/);
});

test('server strips Tổ chuyên môn / chức vụ / nhóm quyền / Phòng ban from a Bảo mẫu', () => {
  const users = read('convex/users.ts');
  assert.match(users, /departmentId = isNannyRole\(role\) \? undefined/);
  assert.match(users, /positionId = isNannyRole\(role\) \? undefined/);
  assert.match(users, /role === "user" \? args\.permissionGroupId/);
  assert.match(users, /isNannyRole\(\(patch\.role as string \| undefined\) \?\? current\?\.role\)/);
  assert.match(users, /query\("unitMembers"\)\.withIndex\("by_user"[\s\S]*?syncDutiesForUnit/);
});

test('Phân công: giáo viên phụ trách vs bảo mẫu by role, at least one person; Đánh giá lists Bảo mẫu and assigned giáo viên phụ trách', () => {
  assert.equal(boardingStaffKind('nanny'), 'nanny');
  assert.equal(boardingStaffKind('user'), 'teacher');
  assert.equal(boardingStaffKind('moderator'), 'teacher');
  const meals = read('convex/boardingMeals.ts');
  assert.match(meals, /if \(!wanted\.size\) throw new Error\(BOARDING_STAFF_REQUIRED\)/);
  // Góp ý tập huấn 2026-12-21: the slot is stored per row; both groups come from the same teachers.
  assert.match(meals, /for \(const id of clean\(args\.teacherIds\)\) wanted\.set\(id, "teacher"\);/);
  assert.match(meals, /function rowKind\(/);
  assert.match(meals, /user\.role === "nanny"\) return true;\s*if \(user\.role !== "user"\) return false;/);
  const evalSource = read('convex/boardingEval.ts');
  assert.match(evalSource, /filter\(\(user\) => isNannyRole\(user\.role\)\)/);
  // Góp ý tập huấn 2026-12-21: giáo viên phụ trách in this year's Phân công are evaluated too.
  assert.match(evalSource, /!target \|\| !\(await isEvalTarget\(ctx, target, String\(year\._id\)\)\)\) throw new Error\(BOARDING_EVAL_INVALID\)/);
  assert.match(evalSource, /\.\.\.staff\.map\(\(row\) => String\(row\.userId\)\),/, 'assigned people are listed');
  const view = read('src/boarding/BoardingClassesView.jsx');
  assert.match(view, /Giáo viên phụ trách bán trú/);
  assert.match(view, /Bảo mẫu bán trú/);
});

test('user form: Bảo mẫu greys out Tổ chuyên môn / Chức vụ and shows Nghiệp vụ bán trú (cố định)', () => {
  const main = read('src/main.jsx');
  assert.match(main, /nanny: 'Bảo mẫu'/);
  assert.match(main, /Nghiệp vụ bán trú \(cố định\)/);
  assert.match(main, /value=\{isNanny \? '' : form\.departmentId\}[^\n]*disabled=\{isNanny\}/);
  assert.match(main, /value=\{isNanny \? '' : form\.positionId\}[^\n]*disabled=\{isNanny\}/);
  assert.match(main, /departmentId: values\.role === 'nanny' \? undefined/);
});

test('Đánh giá keeps anyone already scored or reviewed; Kỳ bán trú and Công việc stay closed to Bảo mẫu', () => {
  const evalSource = read('convex/boardingEval.ts');
  assert.match(evalSource, /\.\.\.events\.map\(\(row\) => row\.userId\),\s*\.\.\.reviews\.map\(\(row\) => row\.userId\)/);
  assert.match(evalSource, /isNanny: isNannyRole\(user\.role\)/);
  assert.match(evalSource, /if \(!scored && !reviewed\) throw new Error\(BOARDING_EVAL_INVALID\)/);
  assert.match(read('src/boarding/BoardingEvalView.jsx'), /data\.canEdit && p\.canScore \?/);
  const boarding = read('convex/boarding.ts');
  assert.match(boarding, /if \(!isStaffDirectoryUser\(user\)\) throw new Error\(NANNY_NOT_ALLOWED\)/);
  assert.match(boarding, /user\.status === "active" && isStaffDirectoryUser\(user\)/);
  assert.match(read('src/boarding/BoardingPage.jsx'), /isNanny \? \[\] : \[\['participants'/);
  assert.match(read('src/navigationRoutes.js'), /if \(menuId === 'work'\) return !isNanny;/);
});

test('góp ý tập huấn 2026-12-21: no new Bảo mẫu accounts; a legacy one keeps its role', () => {
  const read2 = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const users = read2('convex/users.ts');
  assert.match(users, /if \(input\.role === "nanny"\) throw new ConvexError\(NANNY_ROLE_RETIRED\);/);
  assert.match(users, /if \(input\.role === "nanny" && target\.role !== "nanny"\) throw new ConvexError\(NANNY_ROLE_RETIRED\);/);
  assert.match(users, /systemRoles: ASSIGNABLE_ROLES/);
  assert.match(read2('convex/lib.ts'), /ASSIGNABLE_ROLES = SYSTEM_ROLES\.filter\(\(role\) => role\.key !== "nanny"\)/);
});
