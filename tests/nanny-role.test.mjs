import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BOARDING_NANNIES_MAX, boardingClassName, boardingRoleFor, canKeepBoardingClass, evalAccess, keepsClassName, nextImportNames } from '../convex/boardingPolicy.ts';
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

test('one lớp bán trú = one bảo mẫu, named after her, with phòng ngủ and nam / nữ (owner 2026-12-22)', () => {
  const co = (name) => ({ name, gender: 'nu' });
  const thay = (name) => ({ name, gender: 'nam' });
  assert.equal(boardingClassName([co(' Hoàng  Thị Cần ')]), 'Cô Cần');
  assert.equal(boardingClassName([thay('Nguyễn Thanh Phong')]), 'Thầy Phong');
  assert.equal(boardingClassName([co('Trần Thị Bích Thủy')], { nannyNames: ['Lã Thị Thủy'], classNames: [] }), 'Cô Bích Thủy', 'same given name');
  assert.equal(boardingClassName([co('Trần Thị Bích Thủy')], { nannyNames: [], classNames: ['Cô Thủy', 'cô bích thủy'] }), 'Cô Trần Thị Bích Thủy');
  assert.equal(boardingClassName([co('Nguyễn Thị Huyền Trang'), co('Dương Nguyên Thảo')]), 'Cô Trang – Cô Thảo');
  assert.equal(boardingClassName([{ name: 'Lê Thị Cúc' }]), 'Lê Thị Cúc', 'no giới tính yet');
  for (const [name, people] of [['Cô Hạnh Vp', [co('Nguyễn Thị Mỹ Hạnh')]], ['Cô Tâm (cn)', [co('Vũ Thị Thanh Tâm')]], ['Cô Trang - Cô Nguyên Thảo', [co('Nguyễn Thị Huyền Trang'), co('Dương Nguyên Thảo')]], ['Cô Vân', [{ name: 'Đoàn Thị Vân' }]]]) {
    assert.ok(keepsClassName(name, people), name);
  }
  assert.ok(!keepsClassName('Cô Cần', [co('Lê Thị Cúc')]), 'another person');
  assert.ok(!keepsClassName('Cô Phong', [thay('Nguyễn Thanh Phong')]), 'wrong title');
  assert.ok(!keepsClassName('Hoàng Thị Cần', [co('Hoàng Thị Cần')]), 'renamed once giới tính is known');
  assert.deepEqual(nextImportNames({ name: 'Cô Cần' }, 'Hoàng Thị Cần', true), ['Cô Cần'], 'the Excel name still matches');
  assert.deepEqual(nextImportNames({ name: 'Hoàng Thị Cần', importNames: ['Cô Cần'] }, 'Hoàng Thị Cần', true), ['Cô Cần'], 'saving again keeps it');
  assert.deepEqual(nextImportNames({ name: 'Hoàng Thị Cần', importNames: ['Cô Cần'] }, 'Lê Thị Cúc', false), [], 'another bảo mẫu');
  const meals = read('convex/boardingMeals.ts');
  assert.match(meals, /if \(!wanted\.length\) throw new ConvexError\(BOARDING_STAFF_REQUIRED\)/);
  assert.match(meals, /other\?\.active && other\.schoolYearId === schoolYearId\) throw new ConvexError\(BOARDING_NANNY_BUSY\)/);
  assert.match(meals, /throw new ConvexError\(BOARDING_ROOM_REQUIRED\)/);
  assert.match(meals, /throw new ConvexError\(BOARDING_GENDER_REQUIRED\)/);
  assert.match(meals, /\[\.\.\.\(row\.importNames \|\| \[\]\), row\.name\]/);
  assert.match(read('convex/boardingEval.ts'), /!target \|\| !\(await isEvalTarget\(ctx, target, String\(year\._id\)\)\)\) throw new Error\(BOARDING_EVAL_INVALID\)/);
  const view = read('src/boarding/BoardingClassesView.jsx');
  assert.match(view, /Bảo mẫu phụ trách/);
  assert.equal(BOARDING_NANNIES_MAX, 1, 'one bảo mẫu; a phòng may hold several lớp');
  assert.match(view, /Chung phòng với/);
  assert.match(view, /<BoardingGenderBadge gender=\{item\.gender\} \/>/);
  assert.doesNotMatch(view, /Giáo viên phụ trách/);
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

test('a male bảo mẫu only keeps lớp NAM, a female one lớp NAM or NỮ (trường, 2026-12-22)', () => {
  assert.ok(canKeepBoardingClass('nam', 'nam'));
  assert.ok(canKeepBoardingClass('nu', 'nam'));
  assert.ok(canKeepBoardingClass('nu', 'nu'));
  assert.equal(canKeepBoardingClass('nam', 'nu'), false);
  assert.equal(canKeepBoardingClass(undefined, 'nu'), false, 'giới tính must be set first');
  assert.ok(canKeepBoardingClass(undefined, 'nam'));
  const meals = read('convex/boardingMeals.ts');
  assert.match(meals, /people\.some\(\(user\) => !canKeepBoardingClass\(user!\.gender, gender\)\)\) throw new ConvexError\(BOARDING_NANNY_GENDER\)/);
  assert.match(meals, /user && !canKeepBoardingClass\(user\.gender, clean\.gender\)/, 'changing nam → nữ re-checks');
  assert.equal((read('convex/users.ts').match(/await assertGenderFitsClasses\(/g) || []).length, 2, 'both ways to change giới tính');
});
