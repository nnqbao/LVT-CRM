// Read the school's Bán trú list (one sheet per lớp bán trú, title row "DANH SÁCH LỚP BÁN TRÚ NAM
// <phòng> <THẦY/CÔ …>", header "STT | Lớp | Họ và tên | Ngày sinh | Giới tính | ĐT BA | ĐT MẸ | Ghi chú")
// into rows for boardingMeals.importRoster. Phone numbers are not read: the school already keeps
// them in Lớp học. The server matches each row to an existing student; since góp ý tập huấn 2026-12-21
// (Lớp học hidden) a student not found is created with their lớp chính.
import * as XLSX from 'xlsx';
import { parseSchoolNote, parseSheetDate, parseSheetTitle } from '../../convex/boardingPolicy';

const MAX_BYTES = 5 * 1024 * 1024;

function titleCase(text) {
  return String(text || '')
    .toLocaleLowerCase('vi')
    .replace(/(^|[\s.-])(\p{L})/gu, (_, sep, ch) => sep + ch.toLocaleUpperCase('vi'));
}

/** Name of the lớp bán trú for a sheet: "Thầy Tuấn Đạt", else the sheet name. */
export function boardingClassNameFor(sheetName, teacher) {
  return teacher ? titleCase(teacher) : titleCase(sheetName);
}

export function parseBoardingWorkbook(workbook) {
  const sheets = [];
  const skipped = [];
  for (const sheetName of workbook.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '', raw: true });
    const headerIndex = rows.findIndex((row) => String(row[0]).trim().toUpperCase() === 'STT');
    if (headerIndex < 0) {
      if (rows.some((row) => row.some((cell) => String(cell).trim()))) skipped.push(sheetName);
      continue;
    }
    const header = rows[headerIndex].map((cell) => String(cell).normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase());
    const col = (re, fallback) => {
      const index = header.findIndex((cell) => re.test(cell));
      return index >= 0 ? index : fallback;
    };
    const cClass = col(/^lớp/, 1);
    const cName = col(/họ.*tên/, 2);
    const cDob = col(/ngày\s*sinh/, 3);
    const cGender = col(/giới\s*tính/, -1);
    const cNote = col(/ghi chú/, -1);
    const title = rows.slice(0, headerIndex).flat().map(String).find((cell) => /DANH SÁCH/i.test(cell)) || '';
    const parsedTitle = parseSheetTitle(title);
    const students = [];
    rows.slice(headerIndex + 1).forEach((row, i) => {
      const fullName = String(row[cName] ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
      if (!/^\d+$/.test(String(row[0]).trim()) || !fullName) return;
      const note = parseSchoolNote(cNote >= 0 ? String(row[cNote] ?? '') : '');
      students.push({
        row: headerIndex + 2 + i,
        className: String(row[cClass] ?? '').trim(),
        fullName,
        dateOfBirth: parseSheetDate(row[cDob]),
        gender: cGender >= 0 ? String(row[cGender] ?? '').normalize('NFC').trim().slice(0, 10) : '',
        diet: note.diet,
        allergyNote: note.allergyNote,
        review: note.review,
      });
    });
    if (!students.length) {
      skipped.push(sheetName);
      continue;
    }
    sheets.push({
      sheet: sheetName,
      name: boardingClassNameFor(sheetName, parsedTitle.teacher),
      room: titleCase(parsedTitle.room),
      gender: parsedTitle.gender || '',
      rows: students,
    });
  }
  return { sheets, skipped };
}

export async function readBoardingFile(file) {
  if (!file) throw new Error('Chưa chọn file.');
  if (!/\.(xlsx|xls)$/i.test(file.name)) throw new Error('Chỉ nhận file Excel (.xlsx hoặc .xls).');
  if (file.size > MAX_BYTES) throw new Error('File quá 5 MB.');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
  return parseBoardingWorkbook(workbook);
}
