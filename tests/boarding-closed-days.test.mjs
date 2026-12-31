import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { cleanClosedReason, closedReasonOn } from '../convex/boardingPolicy.ts';
import { menuGaps, parseMenuWorkbook } from '../src/boarding/boardingMonthExcel.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('nghỉ bán trú: marked days and weekends without a menu', () => {
  assert.equal(closedReasonOn('2026-12-22', { closed: 'Nghỉ thi học kì 1', normal: 'Cơm' }), 'Nghỉ thi học kì 1');
  assert.equal(closedReasonOn('2026-12-29', { normal: 'Cơm' }), '');
  assert.equal(closedReasonOn('2026-12-29', null), '', 'a weekday without a menu is still a normal day');
  assert.equal(closedReasonOn('2026-12-26', null), 'Cuối tuần');
  assert.equal(closedReasonOn('2026-12-26', { normal: 'Cơm' }), '', 'a Saturday the kitchen cooks');
  assert.equal(cleanClosedReason('  '), undefined);
});

test('a nghỉ day has 0 portions, no điểm danh, and nobody is reported as not having taken it', () => {
  const meals = read('convex/boardingMeals.ts');
  assert.match(meals, /else if \(!closed\) \{\s*totals\.total \+= 1;/);
  assert.match(meals, /const eating = closed \? \[\] :/);
  assert.match(meals, /notTaken: closed \? \[\] :/);
  assert.match(meals, /throw new ConvexError\(BOARDING_DAY_CLOSED\)/);
  const setClosed = meals.slice(meals.indexOf('export const setClosedDays'), meals.indexOf('export const copyMenuWeek'));
  assert.match(setClosed, /assertManager\(actor\)/);
  assert.doesNotMatch(setClosed, /normal:|dessert:/, 'dishes already entered stay');
});

test('Excel: "Nghỉ …" in the first dish column marks the day', async () => {
  const sheet = XLSX.utils.aoa_to_sheet([['Ngày', 'Bình thường', 'a', 'b', 'c'], ['22/12/2026', 'Nghỉ thi học kì 1', '', '', ''], ['24/12/2026', 'Nghỉ: Lễ', '', '', ''], ['29/12/2026', 'Gà om sả nghệ', '', '', 'Bánh']]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'x');
  const { rows, errors } = await parseMenuWorkbook(new Blob([XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })]));
  assert.deepEqual(errors, []);
  assert.deepEqual(rows.map((row) => [row.date, row.closed || '', row.normal]), [['2026-12-22', 'Nghỉ thi học kì 1', ''], ['2026-12-24', 'Lễ', ''], ['2026-12-29', '', 'Gà om sả nghệ']]);
});

test('the caterer\'s monthly file is imported as it is', async () => {
  const serial = (ymd) => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86400000) + 25569;
  const aoa = [
    ['CÔNG TY …'], [], ['BẢNG THỰC ĐƠN THÁNG 12/2026'], [],
    ['THỨ /NGÀY', '', 'MÓN MẶN', 'MÓN CANH', 'MÓN XÀO', 'MÓN TM'],
    ['Thứ 3', serial('2026-12-15'), 'ĐÙI GÀ CHIÊN KFC', 'CHUA LÁ GIANG', 'SU XÀO', 'SỮA HỘP 110ML'],
    ['Thứ 4', serial('2026-12-16'), 'NGHỈ THI HỌC KÌ 1', '', '', ''],
    ['Thứ 5', serial('2026-12-17'), '', '', '', ''],
    [],
    ['Thứ 5', serial('2026-12-31'), 'PHỞ BÒ NẠM BÒ VIÊN', '', '', 'YAOURT ĐÀO'],
    ['', '', '', 'TP. Hồ Chí Minh, Ngày 27 Tháng 11 Năm 2026'],
  ];
  const parse = async (lines) => {
    const sheet = XLSX.utils.aoa_to_sheet(lines);
    sheet['!merges'] = [{ s: { r: 6, c: 2 }, e: { r: 7, c: 5 } }];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'THÁNG 12-2026');
    return parseMenuWorkbook(new Blob([XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })]));
  };
  const { rows, errors, source } = await parse(aoa);
  assert.equal(source, 'caterer');
  assert.deepEqual(errors, []);
  assert.deepEqual(rows, [
    { date: '2026-12-15', normal: 'Đùi gà chiên KFC, canh chua lá giang, su xào', dessert: 'Sữa hộp 110ml' },
    { date: '2026-12-16', normal: '', dessert: '', closed: 'Nghỉ thi học kì 1' },
    { date: '2026-12-17', normal: '', dessert: '', closed: 'Nghỉ thi học kì 1' },
    { date: '2026-12-31', normal: 'Phở bò nạm bò viên', dessert: 'Yaourt đào' },
  ]);
  const partial = await parse(aoa);
  assert.equal(partial.wholeMonth, false, 'four days do not speak for the whole month');
  const wrong = aoa.map((line) => [...line]);
  wrong[5][1] = serial('2026-12-14');
  assert.match((await parse(wrong)).errors[0], /14\/12\/2026 không phải Thứ 3/, 'a date copied from another month is caught');
  assert.match(read('convex/boardingMeals.ts'), /row\.buddhist !== undefined/, 'chay already entered is kept');
});

test('weekdays without a menu in the monthly file become nghỉ bán trú', () => {
  const rows = [];
  for (let d = 1; d <= 29; d += 1) {
    const date = `2027-01-${String(d).padStart(2, '0')}`;
    if (![0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())) rows.push({ date });
  }
  const without = (...dates) => rows.filter((row) => !dates.includes(row.date));
  assert.deepEqual(menuGaps(rows), { gaps: [], wholeMonth: true }, 'weekends are never listed');
  assert.deepEqual(menuGaps([{ date: '2026-12-31' }, ...without('2027-01-01', '2027-01-14')], ['2027-01-14']), {
    gaps: [{ date: '2027-01-01', listed: false }, { date: '2027-01-14', listed: true }], wholeMonth: true,
  });
  const source = read('convex/boardingMeals.ts');
  const body = source.slice(source.indexOf('export const importMenus'), source.indexOf('export const migrateBuddhistDiet'));
  assert.match(body, /Boolean\(dishes && !gap\.listed\)/, 'a menu entered by hand is not closed');
  assert.match(body, /day\.attendanceAt/, 'a day with điểm danh is not closed');
});
