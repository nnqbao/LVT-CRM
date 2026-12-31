import * as XLSX from 'xlsx';
import { DIET_LABELS, formatVnDate } from './boardingMealLabels.js';

/** Góp ý tập huấn 2026-12-21: Excel by month (Bán trú). */
const dayOf = (ymd) => String(ymd || '').slice(8, 10);

export function monthLabel(month) {
  const [y, m] = String(month || '').split('-');
  return `${m}/${y}`;
}

/** Báo cơm theo tháng: one row per student with the number of báo nghỉ / vắng days and which days. */
export function exportMonthReport(data) {
  const label = monthLabel(data.month);
  const allergies = data.rows.filter((r) => r.allergyNote);
  const header = ['STT', 'Lớp bán trú (bảo mẫu)', 'Phòng ngủ', 'Họ và tên', 'Lớp', 'Chế độ ăn', 'Lưu ý dị ứng', 'Số buổi báo nghỉ (không ăn)', 'Ngày báo nghỉ', 'Số buổi vắng cuối buổi', 'Ngày vắng', 'Ghi chú'];
  const rows = data.rows.map((r, i) => [
    i + 1, r.classLabel, r.room, r.fullName, r.mainClass, DIET_LABELS[r.diet] || '', r.allergyNote,
    r.cancelledDays.length, r.cancelledDays.map(dayOf).join(', '),
    r.absentDays.length, r.absentDays.map(dayOf).join(', '),
    r.leftOn ? `Rời bán trú từ ${formatVnDate(r.leftOn)}` : '',
  ]);
  const summary = [
    [`TỔNG HỢP BÁN TRÚ THÁNG ${label}`],
    [],
    ['Lớp bán trú (bảo mẫu)', 'Phòng ngủ', 'Sĩ số', 'Số buổi đã điểm danh', 'Tổng lượt vắng', 'Tổng lượt báo nghỉ'],
    ...data.classes.map((c) => [c.classLabel, c.room, c.members, c.attendanceDays, c.absences, c.cancellations]),
    [],
    [`Học sinh có lưu ý dị ứng: ${allergies.length}`],
  ];
  const book = XLSX.utils.book_new();
  const list = XLSX.utils.aoa_to_sheet([[`DANH SÁCH HỌC SINH BÁN TRÚ THÁNG ${label} — SỐ BUỔI VẮNG / BÁO NGHỈ`], [], header, ...rows]);
  list['!cols'] = [{ wch: 5 }, { wch: 30 }, { wch: 14 }, { wch: 28 }, { wch: 8 }, { wch: 16 }, { wch: 26 }, { wch: 12 }, { wch: 22 }, { wch: 12 }, { wch: 22 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(book, list, 'Hoc sinh');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(summary), 'Tong hop lop');
  XLSX.writeFile(book, `ban_tru_thang_${data.month}.xlsx`);
}

/* ------------------------------------------------------------ Thực đơn */

export const MENU_TEMPLATE_HEADER = ['Ngày (dd/mm/yyyy)', 'Bình thường', 'Chay Phật giáo', 'Chay Công giáo', 'Tráng miệng'];

function ddmmyyyy(ymd) {
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

/** A nghỉ bán trú day in the file: the first dish column starts with "Nghỉ" (read back by parseMenuWorkbook). */
function closedCell(reason) {
  return /^nghỉ/i.test(reason.normalize('NFC')) ? reason : `Nghỉ: ${reason}`;
}

/** Thực đơn tháng (also the import template: the same columns, one row per day). */
export function exportMenuMonth(data, { template = false } = {}) {
  const days = template
    ? data.days.filter((d) => {
        const wd = new Date(`${d.date}T00:00:00Z`).getUTCDay();
        return wd >= 1 && wd <= 5;
      })
    : data.days.filter((d) => d.closed || d.normal || d.buddhist || d.catholic || d.dessert);
  const aoa = [
    MENU_TEMPLATE_HEADER,
    ...days.map((d) => (d.closed ? [ddmmyyyy(d.date), closedCell(d.closed), '', '', ''] : [ddmmyyyy(d.date), d.normal, d.buddhist, d.catholic, d.dessert])),
  ];
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  sheet['!cols'] = [{ wch: 16 }, { wch: 40 }, { wch: 40 }, { wch: 40 }, { wch: 24 }];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Thuc don');
  if (template) {
    const guide = XLSX.utils.aoa_to_sheet([
      ['HƯỚNG DẪN'],
      ['Mỗi dòng là một ngày. Cột Ngày ghi dd/mm/yyyy (ví dụ 05/01/2027).'],
      ['Mỗi món cách nhau bằng dấu phẩy hoặc xuống dòng trong ô.'],
      ['Ngày có trong file sẽ thay thực đơn đã nhập của ngày đó; ngày không có trong file giữ nguyên.'],
      ['Ngày nghỉ bán trú: ghi “Nghỉ …” ở cột Bình thường, ví dụ “Nghỉ thi học kì 1”; suất ăn ngày đó tính là 0.'],
    ]);
    guide['!cols'] = [{ wch: 90 }];
    XLSX.utils.book_append_sheet(book, guide, 'Huong dan');
  }
  XLSX.writeFile(book, template ? `mau_thuc_don_${data.month}.xlsx` : `thuc_don_${data.month}.xlsx`);
}

function cellDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    // Excel serial day (1900 system) → the calendar date, without any time zone.
    return new Date(Math.floor(value - 25569) * 86400000).toISOString().slice(0, 10);
  }
  const text = String(value ?? '').trim();
  let m = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return text;
  return '';
}

function validYmd(ymd) {
  if (!ymd) return false;
  const d = new Date(`${ymd}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === ymd;
}

const foldText = (value) => String(value ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[đĐ]/g, 'd')
  .toLowerCase()
  .replace(/\s+/g, ' ')
  .trim();

const KEEP_CASE = [['kfc', 'KFC'], ['akiko', 'Akiko'], ['nabati', 'Nabati'], ['tết', 'Tết'], ['tết dương lịch', 'Tết Dương lịch'], ['tết nguyên đán', 'Tết Nguyên đán']];

/** The caterer writes everything in capitals: "GÀ KHO SẢ ỚT" → "gà kho sả ớt". Mixed-case text is left alone. */
function dishText(value) {
  const text = String(value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!text || text !== text.toLocaleUpperCase('vi')) return text;
  return KEEP_CASE.reduce((out, [from, to]) => out.replace(new RegExp(`(^|\\s)${from}(?=\\s|$)`, 'gi'), `$1${to}`), text.toLocaleLowerCase('vi'));
}

const capital = (text) => text.charAt(0).toLocaleUpperCase('vi') + text.slice(1);

/** Column of each part in the caterer's sheet (header "THỨ /NGÀY | MÓN MẶN | MÓN CANH | MÓN XÀO | MÓN TM"), or null. */
function catererColumns(aoa) {
  for (let row = 0; row < Math.min(aoa.length, 30); row += 1) {
    const cells = aoa[row].map(foldText);
    const find = (test) => cells.findIndex(test);
    const main = find((c) => c.includes('mon man'));
    if (main < 0) continue;
    return {
      row,
      main,
      soup: find((c) => c.includes('canh')),
      side: find((c) => c.includes('xao')),
      dessert: find((c) => c === 'mon tm' || c.includes('trang mieng')),
      buddhist: find((c) => c.includes('chay') && !c.includes('cong giao')),
      catholic: find((c) => c.includes('chay') && c.includes('cong giao')),
    };
  }
  return null;
}

/**
 * Monday–Friday of the file's month without a menu (owner 2026-12-22): the import makes them nghỉ bán trú.
 * `listed` = the day is in the file with empty cells, else it is not in the file at all. `wholeMonth` = the
 * file covers at least half of the month, so a missing day most likely means no meals.
 */
export function menuGaps(rows, blanks = []) {
  const count = new Map();
  for (const { date } of rows) count.set(date.slice(0, 7), (count.get(date.slice(0, 7)) || 0) + 1);
  const month = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!month) return { gaps: [], wholeMonth: false };
  const have = new Set(rows.map((row) => row.date));
  const gaps = new Map(blanks.filter((date) => !have.has(date)).map((date) => [date, { date, listed: true }]));
  let weekdays = 0;
  let covered = 0;
  for (const d = new Date(`${month}-01T00:00:00Z`); d.toISOString().slice(0, 7) === month; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    const date = d.toISOString().slice(0, 10);
    weekdays += 1;
    if (have.has(date) || gaps.has(date)) covered += 1;
    else gaps.set(date, { date, listed: false });
  }
  return { gaps: [...gaps.values()].sort((a, b) => a.date.localeCompare(b.date)), wholeMonth: covered * 2 >= weekdays };
}

/**
 * The monthly file of the school's caterer, used as it is (owner 2026-12-22). "NGHỈ …" (usually one merged
 * cell over several days) marks nghỉ bán trú. The sheet has no chay columns: chay already entered is kept
 * (`buddhist` / `catholic` left out of the row).
 */
function parseCatererSheet(sheet, aoa, columns) {
  const rows = [];
  const errors = [];
  const blanks = [];
  const seen = new Set();
  const at = (r, c) => (c < 0 ? '' : aoa[r]?.[c] ?? '');
  // Value of the merged block a cell belongs to.
  const merged = (r, c) => {
    const area = (sheet['!merges'] || []).find((m) => r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c);
    return area ? at(area.s.r, area.s.c) : at(r, c);
  };
  for (let r = columns.row + 1; r < aoa.length; r += 1) {
    const before = aoa[r].slice(0, columns.main);
    const date = before.map(cellDate).find(validYmd) || '';
    const weekday = foldText(before.find((v) => /^(thu [2-7]|chu nhat)$/.test(foldText(v))) || '');
    const main = dishText(merged(r, columns.main));
    if (!date) {
      if (weekday && main) errors.push(`Dòng ${r + 1}: không đọc được ngày.`);
      continue;
    }
    const day = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (weekday && weekday !== (day === 0 ? 'chu nhat' : `thu ${day + 1}`)) {
      errors.push(`Dòng ${r + 1}: ${ddmmyyyy(date)} không phải ${capital(String(before.find((v) => foldText(v) === weekday)).trim())}. Kiểm tra lại ngày trong file.`);
      continue;
    }
    if (seen.has(date)) {
      errors.push(`Dòng ${r + 1}: ngày ${ddmmyyyy(date)} bị lặp.`);
      continue;
    }
    if (/^nghỉ(?=[\s:]|$)/i.test(main)) {
      seen.add(date);
      rows.push({ date, normal: '', dessert: '', closed: capital(main).slice(0, 120) });
      continue;
    }
    const soup = dishText(at(r, columns.soup));
    const dishes = [main, soup && (/^(canh|súp|lẩu)(?=\s|$)/i.test(soup) ? soup : `canh ${soup}`), dishText(at(r, columns.side))].filter(Boolean);
    const dessert = dishText(at(r, columns.dessert));
    seen.add(date);
    if (!dishes.length && !dessert) {
      if (day !== 0 && day !== 6) blanks.push(date);
      continue;
    }
    rows.push({
      date,
      normal: capital(dishes.join(', ')).slice(0, 600),
      dessert: capital(dessert).slice(0, 200),
      ...(columns.buddhist >= 0 ? { buddhist: capital(dishText(at(r, columns.buddhist))).slice(0, 600) } : {}),
      ...(columns.catholic >= 0 ? { catholic: capital(dishText(at(r, columns.catholic))).slice(0, 600) } : {}),
    });
  }
  return { rows, errors, ...menuGaps(rows, blanks) };
}

/** Reads the caterer's monthly file or our own template: { rows, errors, source } for boardingMeals.importMenus. */
export async function parseMenuWorkbook(file) {
  // Dates stay serial numbers (cellDate): Date objects can slip a day with the time zone.
  const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  for (const name of book.SheetNames) {
    const candidate = book.Sheets[name];
    const lines = XLSX.utils.sheet_to_json(candidate, { header: 1, raw: true, defval: '', blankrows: true, range: 0 });
    const columns = catererColumns(lines);
    if (!columns) continue;
    const result = parseCatererSheet(candidate, lines, columns);
    if (!result.rows.length && !result.errors.length) result.errors.push('File không có dòng thực đơn nào.');
    return { ...result, source: 'caterer' };
  }
  const sheet = book.Sheets[book.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
  const rows = [];
  const errors = [];
  const seen = new Set();
  const text = (v) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, 600);
  aoa.forEach((line, index) => {
    if (index === 0) return;
    const [rawDate, normal, buddhist, catholic, dessert] = line;
    if (![rawDate, normal, buddhist, catholic, dessert].some((v) => String(v ?? '').trim())) return;
    const date = cellDate(rawDate);
    if (!validYmd(date)) {
      errors.push(`Dòng ${index + 1}: ngày “${String(rawDate)}” không hợp lệ (cần dd/mm/yyyy).`);
      return;
    }
    if (seen.has(date)) {
      errors.push(`Dòng ${index + 1}: ngày ${ddmmyyyy(date)} bị lặp.`);
      return;
    }
    seen.add(date);
    const reason = text(normal).normalize('NFC');
    if (/^nghỉ(?=[\s:]|$)/i.test(reason)) {
      rows.push({ date, normal: '', buddhist: '', catholic: '', dessert: '', closed: reason.replace(/^nghỉ:\s*/i, '').slice(0, 120) || 'Nghỉ' });
      return;
    }
    rows.push({ date, normal: text(normal), buddhist: text(buddhist), catholic: text(catholic), dessert: text(dessert) });
  });
  if (!rows.length && !errors.length) errors.push('File không có dòng thực đơn nào.');
  if (rows.length > 93) errors.push('Mỗi lần import tối đa 93 ngày.');
  return { rows, errors, source: 'template', gaps: [], wholeMonth: false };
}
