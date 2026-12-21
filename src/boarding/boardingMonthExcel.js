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
  const header = ['STT', 'Lớp bán trú (GV phụ trách)', 'Phòng', 'Họ và tên', 'Lớp', 'Chế độ ăn', 'Lưu ý dị ứng', 'Số buổi báo nghỉ (không ăn)', 'Ngày báo nghỉ', 'Số buổi vắng cuối buổi', 'Ngày vắng', 'Ghi chú'];
  const rows = data.rows.map((r, i) => [
    i + 1, r.classLabel, r.room, r.fullName, r.mainClass, DIET_LABELS[r.diet] || '', r.allergyNote,
    r.cancelledDays.length, r.cancelledDays.map(dayOf).join(', '),
    r.absentDays.length, r.absentDays.map(dayOf).join(', '),
    r.leftOn ? `Rời bán trú từ ${formatVnDate(r.leftOn)}` : '',
  ]);
  const summary = [
    [`TỔNG HỢP BÁN TRÚ THÁNG ${label}`],
    [],
    ['Lớp bán trú (GV phụ trách)', 'Phòng', 'Sĩ số', 'Số buổi đã điểm danh', 'Tổng lượt vắng', 'Tổng lượt báo nghỉ'],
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

/** Thực đơn tháng (also the import template: the same columns, one row per day). */
export function exportMenuMonth(data, { template = false } = {}) {
  const days = template
    ? data.days.filter((d) => {
        const wd = new Date(`${d.date}T00:00:00Z`).getUTCDay();
        return wd >= 1 && wd <= 5;
      })
    : data.days.filter((d) => d.normal || d.buddhist || d.catholic || d.dessert);
  const aoa = [
    MENU_TEMPLATE_HEADER,
    ...days.map((d) => [ddmmyyyy(d.date), d.normal, d.buddhist, d.catholic, d.dessert]),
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
      ['Để trống cả dòng (trừ cột Ngày) nếu ngày đó không có bán trú.'],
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
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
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

/** Reads the template: returns { rows, errors } (rows ready for boardingMeals.importMenus). */
export async function parseMenuWorkbook(file) {
  const book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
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
    rows.push({ date, normal: text(normal), buddhist: text(buddhist), catholic: text(catholic), dessert: text(dessert) });
  });
  if (!rows.length && !errors.length) errors.push('File không có dòng thực đơn nào.');
  if (rows.length > 93) errors.push('Mỗi lần import tối đa 93 ngày.');
  return { rows, errors };
}
