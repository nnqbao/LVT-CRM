import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { lunarDayOf } from '../convex/lunarCalendar.ts';
import {
  boardingRoleFor,
  canWorkOnClass,
  cleanDates,
  mealMenuOn,
  parseSchoolNote,
  parseSheetDate,
  parseSheetTitle,
  matchClassName,
} from '../convex/boardingPolicy.ts';
import {
  cleanPermissionGroupMenuAccess,
  effectiveMenuAccessLevel,
  isLevelAllowedOnMenu,
  normalizeMenuAccess,
} from '../convex/menuAccess.ts';
import { easterDate, fridaysBetween, lentDaysBetween, lunarDaysBetween, solarToLunar } from '../src/lib/fastingCalendar.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('Nghiệp vụ / Quản lý bán trú exist only on the Bán trú menu', () => {
  for (const level of ['boarding_staff', 'boarding_manager']) {
    assert.equal(isLevelAllowedOnMenu('boarding', level), true);
    for (const menu of ['work', 'homeroom', 'attendance', 'reports', 'duties']) {
      assert.equal(isLevelAllowedOnMenu(menu, level), false, `${level} on ${menu}`);
      assert.equal(effectiveMenuAccessLevel(menu, level), 'hidden');
    }
    assert.equal(effectiveMenuAccessLevel('boarding', level), level);
    assert.throws(() => cleanPermissionGroupMenuAccess([{ menu: 'work', access: level }]), /INVALID_MENU_ACCESS/);
  }
  const saved = normalizeMenuAccess([{ menu: 'boarding', access: 'boarding_manager' }]);
  assert.equal(saved.find((e) => e.menu === 'boarding').access, 'boarding_manager');
  // Legacy view / view_all keep their old meaning (the Kỳ bán trú list); they never become a role.
  assert.equal(boardingRoleFor('user', 'view'), null);
  assert.equal(boardingRoleFor('user', 'view_all'), null);
});

test('roles: admin/mod and Quản lý see every lớp, Nghiệp vụ only assigned ones', () => {
  assert.equal(boardingRoleFor('admin', 'hidden'), 'manager');
  assert.equal(boardingRoleFor('moderator', undefined), 'manager');
  assert.equal(boardingRoleFor('user', 'boarding_manager'), 'manager');
  assert.equal(boardingRoleFor('user', 'boarding_staff'), 'staff');
  assert.equal(boardingRoleFor('user', 'hidden'), null);
  const assigned = new Set(['c1']);
  assert.equal(canWorkOnClass('manager', new Set(), 'c9'), true);
  assert.equal(canWorkOnClass('staff', assigned, 'c1'), true);
  assert.equal(canWorkOnClass('staff', assigned, 'c2'), false);
  assert.equal(canWorkOnClass(null, assigned, 'c1'), false);
});

test('the menu a student eats: chay Phật giáo by lunar day (1-15 / 14-30), Công giáo by calendar, manual corrections win', () => {
  const calendars = { buddhist: new Set(), catholic: new Set(['2026-12-11']) };
  // 2026-12-09 = mùng 1 tháng 11 âm; 2026-12-22 = 14; 2026-12-23 = rằm 15; 2027-01-07 = 30 tháng 11 âm.
  const on = (member, date) => mealMenuOn(member, date, calendars, lunarDayOf(date));
  assert.equal(lunarDayOf('2026-12-09'), 1);
  assert.equal(lunarDayOf('2027-02-06'), 1, 'Tết Đinh Mùi');
  assert.equal(lunarDayOf('2027-01-07'), 30);
  assert.equal(on({ diet: 'none' }, '2026-12-09'), 'normal');
  assert.equal(on({ diet: 'all_year' }, '2026-12-10'), 'buddhist', 'chay cả năm eats the Phật giáo menu every day');
  assert.equal(on({ diet: 'buddhist_1_15' }, '2026-12-09'), 'buddhist');
  assert.equal(on({ diet: 'buddhist_1_15' }, '2026-12-23'), 'buddhist');
  assert.equal(on({ diet: 'buddhist_1_15' }, '2026-12-22'), 'normal');
  assert.equal(on({ diet: 'buddhist_14_30' }, '2026-12-22'), 'buddhist');
  assert.equal(on({ diet: 'buddhist_14_30' }, '2027-01-07'), 'buddhist');
  assert.equal(on({ diet: 'buddhist_14_30' }, '2026-12-09'), 'normal');
  assert.equal(on({ diet: 'buddhist' }, '2026-12-23'), 'buddhist', 'legacy Phật giáo reads as 1-15');
  assert.equal(on({ diet: 'catholic' }, '2026-12-11'), 'catholic', 'Công giáo eats the fish-allowed menu');
  assert.equal(on({ diet: 'catholic' }, '2026-12-09'), 'normal');
  assert.equal(on({ diet: 'none', extraChayDates: ['2026-12-10'] }, '2026-12-10'), 'buddhist');
  assert.equal(on({ diet: 'catholic', extraChayDates: ['2026-12-10'] }, '2026-12-10'), 'catholic');
  assert.equal(on({ diet: 'buddhist_1_15', noChayDates: ['2026-12-09'] }, '2026-12-09'), 'normal');
  assert.equal(on({ diet: 'all_year', noChayDates: ['2026-12-10'] }, '2026-12-10'), 'normal');
  assert.throws(() => cleanDates(['2026-13-1']), /BOARDING_DATE_INVALID/);
  assert.deepEqual(cleanDates(['2026-12-11', '2026-12-09', '2026-12-11']), ['2026-12-09', '2026-12-11']);
});

test("the school's Ghi chú column becomes a diet + allergy note", () => {
  const cases = [
    ['Chay 1, 15', 'buddhist_1_15', ''],
    ['Chay 1,15\nTôm', 'buddhist_1_15', 'Tôm'],
    ['Chay 1, 14, \n15, 30', 'buddhist_1_15', ''],
    ['Chay 1,14\n      15, 30', 'buddhist_1_15', ''],
    ['Chay 14, 30', 'buddhist_14_30', ''],
    ['Chay Đạo', 'buddhist_1_15', ''],
    ['Chay trường', 'all_year', ''],
    ['Chay\n trường', 'all_year', ''],
    ['Công giáo', 'catholic', ''],
    ['CG', 'catholic', ''],
    ['CG, Tôm', 'catholic', 'Tôm'],
    ['Chay 1,14,15\nphục sinh', 'buddhist_1_15', ''],
    ['Tôm, \nđậu phộng', 'none', 'Tôm, đậu phộng'],
    ['Tôm, cua, mực\nĐồ cay', 'none', 'Tôm, cua, mực, Đồ cay'],
    ['Bs 05/10/2026', 'none', ''],
    ['bs 30/9/2026', 'none', ''],
    ['Bs từ đầu năm', 'none', ''],
    ['', 'none', ''],
  ];
  for (const [raw, diet, allergyNote] of cases) {
    const parsed = parseSchoolNote(raw);
    assert.equal(parsed.diet, diet, JSON.stringify(raw));
    assert.equal(parsed.allergyNote, allergyNote, JSON.stringify(raw));
    assert.equal(parsed.review, false, JSON.stringify(raw));
  }
  assert.deepEqual(parseSchoolNote('Chay'), { diet: 'buddhist_1_15', allergyNote: '', review: true }, 'a bare "Chay" asks a person');
});

test("the school's sheet title gives the room and the teacher; dates and class names normalise", () => {
  assert.deepEqual(parseSheetTitle('DANH SÁCH LỚP BÁN TRÚ NAM     P.HỘI TRƯỜNG     THẦY TUẤN ĐẠT'), { gender: 'nam', room: 'P.HỘI TRƯỜNG', teacher: 'THẦY TUẤN ĐẠT' });
  assert.deepEqual(parseSheetTitle('DANH SÁCH LỚP BÁN TRÚ NỮ                   LỚP 7/3      CÔ KIM OANH'), { gender: 'nu', room: 'LỚP 7/3', teacher: 'CÔ KIM OANH' });
  assert.deepEqual(parseSheetTitle('DANH SÁCH LỚP BÁN TRÚ NAM LỚP 9/8 CÔ BÍCH THỦY'), { gender: 'nam', room: 'LỚP 9/8', teacher: 'CÔ BÍCH THỦY' });
  assert.equal(parseSheetDate('02/12/2015'), '2015-12-02');
  assert.equal(parseSheetDate('5/7/2014'), '2014-07-05');
  assert.equal(parseSheetDate(''), '');
  assert.equal(matchClassName(' Lớp 6 / 2 '), '6/2');
  assert.equal(matchClassName('Lớp 6-2'), '6/2', 'Lớp học names classes "Lớp 6-2"');
  assert.equal(matchClassName('9/14'), matchClassName('Lớp 9-14'));
});

test('lunar calendar and Lent quick-select match known dates', () => {
  assert.deepEqual(solarToLunar(17, 2, 2026), { day: 1, month: 1, year: 2026, leap: false }, 'Tết Bính Ngọ');
  assert.deepEqual(solarToLunar(6, 2, 2027), { day: 1, month: 1, year: 2027, leap: false }, 'Tết Đinh Mùi');
  assert.deepEqual(solarToLunar(25, 9, 2026), { day: 15, month: 8, year: 2026, leap: false }, 'Trung thu 2026');
  assert.deepEqual(solarToLunar(22, 3, 2023), { day: 1, month: 2, year: 2023, leap: true }, 'tháng 2 nhuận 2023');
  assert.deepEqual(lunarDaysBetween('2026-12-01', '2026-12-31', [1, 15]), ['2026-12-09', '2026-12-23']);
  assert.equal(easterDate(2026), '2026-04-05');
  assert.equal(easterDate(2027), '2027-03-28');
  assert.deepEqual(lentDaysBetween('2026-09-01', '2027-05-31'), [
    '2027-02-10', '2027-02-12', '2027-02-19', '2027-02-26', '2027-03-05', '2027-03-12', '2027-03-19', '2027-03-26',
  ]);
  assert.deepEqual(fridaysBetween('2026-12-01', '2026-12-14'), ['2026-12-04', '2026-12-11']);
});

test('every boarding function checks the actor on the server; writes on lớp/students need a manager', () => {
  const src = read('convex/boardingMeals.ts');
  const exports = [...src.matchAll(/export const (\w+) = (query|mutation)\(\{([\s\S]*?)\n\}\);/g)];
  assert.ok(exports.length >= 14);
  for (const [, name, , body] of exports) {
    if (name === 'myRole') continue;
    if (name === 'dayReport') {
      // Also open to Ban giám hiệu, who hold no bán trú role: own gate + boardingReportScope.
      assert.match(body, /currentUserOrThrow\(ctx\)[\s\S]*throw new Error\(BOARDING_FORBIDDEN\)[\s\S]*boardingReportScope\(role, isBgh\)/);
      continue;
    }
    assert.match(body, /boardingActorOrThrow\(ctx\)/, `${name} authenticates`);
  }
  const managerOnly = ['createStudentInClass', 'studentPicker', 'createClass', 'updateClass', 'removeClass', 'setClassStaff', 'addMembers', 'removeMember', 'moveMember', 'setFastingCalendar', 'importRoster'];
  for (const name of managerOnly) {
    const body = exports.find(([, n]) => n === name)?.[3] || '';
    assert.match(body, /assertManager\(actor\)/, `${name} is Quản lý only`);
  }
  for (const name of ['classDetail', 'updateMember']) {
    const body = exports.find(([, n]) => n === name)?.[3] || '';
    assert.match(body, /canWorkOnClass\(actor\.role, actor\.assignedClassIds/, `${name} is scoped to the assigned lớp`);
  }
  assert.match(src, /if \(member\) throw new Error\(BOARDING_CLASS_HAS_STUDENTS\)/, 'a lớp with students cannot be deleted');
  assert.match(src, /if \(existing\) throw new Error\(BOARDING_STUDENT_ALREADY\)/, 'one lớp bán trú per student and year');
  // Góp ý tập huấn 2026-12-21 (Lớp học hidden): students are created only by Quản lý, through the
  // import (createMissing) or "Học sinh mới", always with a lớp chính for the school year.
  assert.equal((src.match(/insert\("students"/g) || []).length, 1, 'one place creates students');
  const create = src.slice(src.indexOf('async function createSchoolStudent'), src.indexOf('export const createStudentInClass'));
  assert.match(create, /if \(!parsed \|\| !fullName \|\| fullName\.length > 120\) throw new Error\(BOARDING_STUDENT_INVALID\)/);
  assert.match(create, /insert\("classEnrollments"/);
  assert.match(src, /if \(!narrowed\.length && args\.createMissing && parseMainClass\(row\.className\)\)/);
});

test('allergy notes are the most visible thing on the Bán trú screens and in the Excel', () => {
  const detail = read('src/boarding/BoardingClassDetail.jsx');
  const day = read('src/boarding/BoardingDayList.jsx');
  const css = read('src/boarding/boardingMeals.css');
  for (const src of [detail, day]) {
    assert.match(src, /<AllergyBanner items=/);
    assert.match(src, /\w\.allergyNote \? 'has-allergy' : ''/);
    assert.match(src, /<AllergyBadge note=/);
  }
  assert.match(day, /XLSX\.utils\.book_append_sheet\(book, sheet, 'LUU Y DI UNG'\);[\s\S]*'Tong hop'/, 'allergy sheet comes first');
  assert.match(css, /\.bt-allergy \{[\s\S]*border: 2px solid var\(--lvt-coral-strong\)[\s\S]*font-weight: 800/);
  assert.match(read('src/boarding/AllergyAlert.jsx'), /role="alert"/);
});

import {
  canTakeAttendance,
  cleanCutoff,
  cleanMenuText,
  mealEditState,
  mondayOf,
  presentOn,
} from '../convex/boardingPolicy.ts';

test('báo cơm closes at the cut-off (9:00) for Nghiệp vụ; Quản lý can always correct', () => {
  const today = '2026-12-11';
  // Góp ý tập huấn 2026-12-21: chốt ăn / không ăn is Quản lý only, at any time.
  assert.equal(mealEditState('staff', today, today, '08:59', '09:00'), 'manager_only');
  assert.equal(mealEditState('staff', '2026-12-12', today, '07:00', '09:00'), 'manager_only');
  assert.equal(mealEditState('manager', today, today, '13:00', '09:00'), 'open');
  assert.equal(mealEditState(null, today, today, '07:00', '09:00'), 'manager_only');
  assert.equal(mealEditState('manager', '2026-12-01', today, '13:00', '09:00'), 'open');
  assert.equal(cleanCutoff('9:30'), '09:30');
  assert.throws(() => cleanCutoff('25:00'), /BOARDING_CUTOFF_INVALID/);
});

test('điểm danh cuối buổi: never ahead of time; Nghiệp vụ today only, Quản lý also earlier days', () => {
  const today = '2026-12-11';
  assert.equal(canTakeAttendance('staff', today, today), true);
  assert.equal(canTakeAttendance('staff', '2026-12-10', today), false);
  assert.equal(canTakeAttendance('manager', '2026-12-10', today), true);
  assert.equal(canTakeAttendance('manager', '2026-12-12', today), false);
  assert.equal(canTakeAttendance(null, today, today), false);
});

test('a student who stops school still eats until the day before, then leaves bán trú', () => {
  assert.equal(presentOn({ active: true }, '2026-12-11'), true);
  assert.equal(presentOn({ active: true, endDate: '2026-12-14' }, '2026-12-14'), true);
  assert.equal(presentOn({ active: true, endDate: '2026-12-14' }, '2026-12-15'), false);
  assert.equal(presentOn({ active: false }, '2026-12-11'), false);
  assert.equal(mondayOf('2026-12-13'), '2026-12-07');
  assert.equal(cleanMenuText(' Cơm \n\n  canh  chua '), 'Cơm\ncanh chua');
  assert.throws(() => cleanMenuText('x'.repeat(601)), /BOARDING_MENU_TOO_LONG/);
});

test('đợt 2 server guards: menu is Quản lý only; báo cơm / điểm danh scoped to the lớp and to the cut-off', () => {
  const src = read('convex/boardingMeals.ts');
  const body = (name) => src.slice(src.indexOf(`export const ${name} =`), src.indexOf('\n});', src.indexOf(`export const ${name} =`)));
  for (const name of ['setMenu', 'copyMenuWeek', 'setMealCutoff']) assert.match(body(name), /assertManager\(actor\)/, name);
  for (const name of ['setMealCancelled', 'saveAttendance']) {
    assert.match(body(name), /canWorkOnClass\(actor\.role, actor\.assignedClassIds/, `${name} scoped`);
    assert.match(body(name), /inClass\.has\(id\)/, `${name} only students of that lớp`);
  }
  assert.match(body('setMealCancelled'), /mealEditState\(actor\.role[\s\S]*BOARDING_MEAL_LOCKED/);
  assert.match(body('saveAttendance'), /canTakeAttendance\(actor\.role[\s\S]*BOARDING_ATTENDANCE_LOCKED/);
  // Nghỉ học in Lớp học ends bán trú and tells the people in charge, without the child's name on lock screens.
  assert.match(read('convex/homeroomClasses.ts'), /await leaveBoardingOnWithdraw\(ctx, \{/);
  const leaveStart = src.indexOf('export async function leaveBoardingOnWithdraw');
  const leave = src.slice(leaveStart, src.indexOf('\nexport ', leaveStart + 10));
  assert.match(leave, /internal\.pushActions\.sendToUsers/);
  assert.doesNotMatch(leave.slice(leave.indexOf('sendToUsers')), /fullName/);
  const bell = src.slice(src.indexOf('export async function boardingNotificationItems'), src.indexOf('export async function leaveBoardingOnWithdraw'));
  assert.doesNotMatch(bell.slice(bell.indexOf('rows.map')), /fullName/, 'bell text never carries the name');
  assert.match(read('convex/notifications.ts'), /boardingNotificationItems\(ctx, user, menuAccess\.boarding\)/);
  assert.match(read('src/notifications/useNotificationFocus.js'), /if \(item\?\.kind === 'boarding'\) return 'boarding';/);
});

test('góp ý tập huấn 2026-12-21: Đánh giá covers giáo viên phụ trách; violations take an optional private photo', () => {
  const evalSrc = read('convex/boardingEval.ts');
  assert.match(evalSrc, /return isNannyRole\(user\.role\) \|\| \(await assignedStaffIds\(ctx, yearId\)\)\.has\(String\(user\._id\)\)/);
  assert.match(evalSrc, /if \(!target \|\| !\(await isEvalTarget\(ctx, target, String\(year\._id\)\)\)\) throw new Error\(BOARDING_EVAL_INVALID\)/);
  assert.match(evalSrc, /commitDriveUploadStage\(ctx, \{ cleanupToken: args\.cleanupToken, driveFileId: args\.driveFileId \}, actorId, "boarding-eval"\)/);
  assert.match(evalSrc, /const PHOTO_EXTENSIONS = \/\\\.\(jpe\?g\|png\)\$\/i;/);
  for (const fn of ['authorizeFileUpload', 'authorizeFileDownload']) assert.match(evalSrc, new RegExp(`export const ${fn} = query`));
  for (const fn of ['registerDriveUpload', 'claimStagedUploadCleanup', 'finalizeStagedUpload', 'completeStagedUploadCleanup', 'releaseStagedUploadCleanup']) {
    assert.match(evalSrc, new RegExp(`export const ${fn} = mutation`));
  }
  assert.match(read('convex/fileHttp.ts'), /api\.boardingEval\.authorizeFileDownload/);
  assert.match(read('scripts/serve-production.mjs'), /\/api\\\/boarding-eval\\\/files\\\//);
  // Excel báo cơm: no Phụ trách column; lớp named after giáo viên phụ trách.
  const day = read('src/boarding/BoardingDayList.jsx');
  assert.doesNotMatch(day, /'Phụ trách'/);
  assert.match(day, /c\.classLabel \|\| c\.className/);
});

test('góp ý tập huấn 2026-12-21: Excel tháng with per-student absences, thực đơn tháng and Excel import (Quản lý only)', () => {
  const src = read('convex/boardingMeals.ts');
  assert.match(src, /export const monthReport = query/);
  assert.match(src, /export const menuMonth = query/);
  const importFn = src.slice(src.indexOf('export const importMenus = mutation'));
  assert.match(importFn, /assertManager\(actor\);/);
  assert.match(importFn, /cleanMenuText\(row\.normal\)/);
  const excel = read('src/boarding/boardingMonthExcel.js');
  assert.match(excel, /'Số buổi vắng cuối buổi'/);
  assert.match(excel, /export async function parseMenuWorkbook/);
  assert.match(read('src/boarding/BoardingMenuView.jsx'), /Tải file mẫu/);
});
