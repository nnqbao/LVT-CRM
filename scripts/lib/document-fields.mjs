/**
 * Sổ văn bản (owner 2026-12-16): read the fields of an administrative document laid out per Nghị định
 * 30/2020/NĐ-CP (Phụ lục I) from its extracted text — pdftotext -layout for electronic PDFs, Tesseract
 * (vie) for scans. Pure: no I/O. Every field is only a suggestion the văn thư checks before saving.
 */

const TYPE_BY_CODE = {
  KH: 'Kế hoạch',
  QĐ: 'Quyết định',
  TB: 'Thông báo',
  BC: 'Báo cáo',
  TTR: 'Tờ trình',
  GM: 'Giấy mời',
  CT: 'Chỉ thị',
  HD: 'Hướng dẫn',
  BB: 'Biên bản',
  NQ: 'Nghị quyết',
  QC: 'Quy chế',
  QYĐ: 'Quy định',
  CTR: 'Chương trình',
  PA: 'Phương án',
  ĐA: 'Đề án',
  GXN: 'Giấy xác nhận',
  GGT: 'Giấy giới thiệu',
  GUQ: 'Giấy ủy quyền',
  GNP: 'Giấy nghỉ phép',
  CĐ: 'Công điện',
  HĐ: 'Hợp đồng',
  DS: 'Danh sách',
  TTRA: 'Thông tri',
};
const TYPE_NAMES = [...new Set([...Object.values(TYPE_BY_CODE), 'Công văn', 'Thông tư', 'Nghị định', 'Luật', 'Lệnh'])];

const ORG_START = /(?:^|\s)(UBND|ỦY BAN|UỶ BAN|SỞ|BỘ|PHÒNG|TRƯỜNG|CÔNG ĐOÀN|ĐẢNG ỦY|ĐẢNG BỘ|CHI BỘ|BAN|HỘI ĐỒNG|ĐOÀN|LIÊN ĐỘI|CHI ĐOÀN|TRUNG TÂM)(?=\s)/gu;
const NATIONAL = /(CỘNG\s*H[OÒÓ]A|CỘNG\s*HOÀ|ĐỘC\s*LẬP|Độc\s*lập|Độc lập)/u;
const POSITION = /^(?:(KT|TM|TL|TUQ|Q)\.\s*)?(PHÓ HIỆU TRƯỞNG|HIỆU TRƯỞNG|PHÓ TRƯỞNG PHÒNG|TRƯỞNG PHÒNG|PHÓ GIÁM ĐỐC|GIÁM ĐỐC|PHÓ CHỦ TỊCH|CHỦ TỊCH|PHÓ BÍ THƯ|BÍ THƯ|TRƯỞNG BAN|PHÓ TRƯỞNG BAN|THƯ KÝ|CHỦ TỌA|CHỦ TRÌ|TỔ TRƯỞNG|NGƯỜI LẬP|THỦ TRƯỞNG|BỘ TRƯỞNG|THỨ TRƯỞNG)\b/u;

function clean(text) {
  return String(text || '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/ /g, ' ');
}

/**
 * Left column of a header line. Layout text: the characters before the column where the national
 * motto starts (`splitAt`). OCR text (one space between columns): the part before the motto words.
 */
function leftColumn(line, splitAt = 0) {
  let left = splitAt > 0 ? line.slice(0, splitAt) : line.split(/\s{3,}/).filter(Boolean)[0] ?? '';
  const motto = left.search(NATIONAL);
  if (motto >= 0) left = left.slice(0, motto);
  return left.replace(/[.,;:]+\s*$/, '').trim();
}

/** Accent-free upper case, to match words OCR misread ("KÉ HOẠCH" → "KE HOACH"). */
function fold(text) {
  return String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Right column (layout text: after the last wide gap; otherwise the whole line). */
function rightColumn(line) {
  const parts = line.split(/\s{3,}/).map((part) => part.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

function isUpperish(text) {
  const letters = text.replace(/[^\p{L}]/gu, '');
  if (letters.length < 2) return false;
  return letters === letters.toLocaleUpperCase('vi');
}

function titleCase(text) {
  return text
    .toLocaleLowerCase('vi')
    .replace(/(^|[\s(])(\p{L})/gu, (_, before, letter) => before + letter.toLocaleUpperCase('vi'));
}

export function vnDate(day, month, year) {
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (!(y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function typeFromCode(numberCode) {
  const parts = numberCode.split('/').slice(1);
  for (const part of parts) {
    const code = part.split('-')[0].toLocaleUpperCase('vi');
    if (TYPE_BY_CODE[code]) return TYPE_BY_CODE[code];
  }
  return '';
}

function typeFromLine(line) {
  const folded = fold(line);
  return TYPE_NAMES.find((name) => folded === fold(name)) || '';
}

/**
 * @param {string} rawText extracted text
 * @returns {{ numberCode: string, issuedDate: string, issuer: string, docTypeName: string, summary: string,
 *   signer: string, signerTitle: string, found: string[] }}
 */
export function parseDocumentFields(rawText) {
  const lines = clean(rawText).split('\n');
  const out = { numberCode: '', issuedDate: '', issuer: '', docTypeName: '', summary: '', signer: '', signerTitle: '', found: [] };
  if (!lines.some((line) => line.trim())) return out;

  // Số, ký hiệu: the first "Số:" in the top part of the page.
  const top = Math.min(lines.length, 25);
  let numberLine = -1;
  for (let i = 0; i < top; i += 1) {
    const match = lines[i].match(/S[ốỐốÔôo]\s*[:.]?\s*(\d{1,6})?\s*\/\s*([\p{L}\d&.\-]+(?:\s*\/\s*[\p{L}\d&.\-]+)*)/u);
    if (match) {
      numberLine = i;
      out.numberCode = `${match[1] || ''}/${match[2].replace(/\s+/g, '')}`.replace(/[.,;]+$/, '');
      break;
    }
  }

  // Ngày ban hành: "…, ngày 05 tháng 12 năm 2026" in the header.
  let dateLine = -1;
  for (let i = 0; i < top; i += 1) {
    const match = lines[i].match(/ng[àa]y\s+(\d{1,2})\s+th[áa]ng\s+(\d{1,2})\s+n[ăa]m\s+(\d{4})/iu);
    if (match) {
      const date = vnDate(match[1], match[2], match[3]);
      if (date) {
        out.issuedDate = date;
        dateLine = i;
        break;
      }
    }
  }

  // Cơ quan ban hành: upper-case left-column lines above "Số" (the lowest org when two are stacked).
  const headerEnd = numberLine >= 0 ? numberLine : Math.min(6, lines.length);
  const header = lines.slice(0, headerEnd);
  // Layout text keeps the columns aligned: split at the column of "CỘNG HÒA" when it has a wide gap before it.
  const mottoLine = header.find((line) => /\s{3,}\S/.test(line) && NATIONAL.test(line));
  const splitAt = mottoLine ? mottoLine.search(NATIONAL) - 1 : 0;
  // "…CHỦ NGHĨA VIỆT" / "NAM" wrapped onto the next line must not join the agency name.
  const mottoWrapped = header.some((line) => /VIỆT\s*$/u.test(line.trim()));
  const orgText = header
    .map((line) => leftColumn(line, splitAt))
    .map((part) => (mottoWrapped ? part.replace(/\s+NAM$/u, '') : part))
    .filter((part) => part && isUpperish(part))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (orgText) {
    const starts = [...orgText.matchAll(ORG_START)].map((match) => match.index + (match[0].startsWith(' ') ? 1 : 0));
    const lastStart = starts.length > 1 ? starts[starts.length - 1] : 0;
    out.issuer = orgText.slice(lastStart).trim();
  }

  // Loại văn bản + trích yếu.
  const bodyFrom = Math.max(numberLine, dateLine) + 1;
  let summaryLines = [];
  for (let i = Math.max(0, numberLine); i < Math.min(lines.length, bodyFrom + 6); i += 1) {
    const vv = lines[i].match(/V\/v\s*[:.]?\s*(.+)$/u);
    if (vv) {
      const segment = vv[1].split(/\s{3,}/)[0].trim();
      summaryLines = [segment];
      for (let j = i + 1; j < Math.min(lines.length, i + 4); j += 1) {
        const next = leftColumn(lines[j]);
        if (!next || /^(Kính gửi|Số|Căn cứ|Thực hiện)/u.test(next) || /ng[àa]y\s+\d/u.test(next)) break;
        summaryLines.push(next);
      }
      out.docTypeName = 'Công văn';
      break;
    }
  }
  if (!summaryLines.length) {
    for (let i = bodyFrom > 0 ? bodyFrom : 0; i < Math.min(lines.length, bodyFrom + 8); i += 1) {
      const type = typeFromLine(lines[i]);
      if (!type) continue;
      out.docTypeName = type;
      for (let j = i + 1; j < Math.min(lines.length, i + 5); j += 1) {
        const next = lines[j].trim();
        if (!next) {
          if (summaryLines.length) break;
          continue;
        }
        if (/^(Căn cứ|Kính gửi|Thực hiện|Hôm nay|Vào lúc|I\.|1\.|Điều 1|-{3,}|_{3,})/u.test(next)) break;
        summaryLines.push(next);
      }
      break;
    }
  }
  out.summary = summaryLines.join(' ').replace(/\s+/g, ' ').replace(/^[“"]|[”"]$/g, '').trim();
  if (out.numberCode) {
    const fromCode = typeFromCode(out.numberCode);
    if (fromCode && (!out.docTypeName || out.docTypeName === 'Công văn')) out.docTypeName = fromCode;
  }
  if (!out.docTypeName && out.numberCode && !typeFromCode(out.numberCode)) out.docTypeName = 'Công văn';

  // Người ký: the last position title, then the first name-like line under it.
  let titleIndex = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const right = rightColumn(lines[i]).replace(/^Nơi nhận:?\s*/u, '');
    const candidate = POSITION.test(right) ? right : (lines[i].match(/((?:(?:KT|TM|TL|TUQ|Q)\.\s*)?(?:PHÓ\s+)?(?:HIỆU TRƯỞNG|TRƯỞNG PHÒNG|GIÁM ĐỐC|CHỦ TỊCH|BÍ THƯ|TRƯỞNG BAN|THƯ KÝ|CHỦ TỌA|CHỦ TRÌ))\s*$/u) || [])[1];
    if (candidate) {
      titleIndex = i;
      out.signerTitle = candidate.replace(/\s+/g, ' ').trim();
      break;
    }
  }
  if (titleIndex >= 0) {
    // "KT. HIỆU TRƯỞNG" sits above the actual position ("PHÓ HIỆU TRƯỞNG"): keep both.
    const prevRight = rightColumn(lines[titleIndex - 1] || '').replace(/^Nơi nhận:?\s*/u, '');
    if (!/^(KT|TM|TL|TUQ|Q)\./u.test(out.signerTitle) && /^(KT|TM|TL|TUQ|Q)\.\s*\S/u.test(prevRight)) {
      out.signerTitle = `${prevRight.replace(/\s+/g, ' ')} – ${out.signerTitle}`;
    }
    const nextRight = rightColumn(lines[titleIndex + 1] || '');
    if (/^(KT|TM|TL|TUQ|Q)\./u.test(out.signerTitle) && POSITION.test(nextRight)) {
      out.signerTitle = `${out.signerTitle} – ${nextRight}`;
      titleIndex += 1;
    }
    for (let i = titleIndex + 1; i < Math.min(lines.length, titleIndex + 10); i += 1) {
      const right = rightColumn(lines[i]);
      if (!right || /[:\d;]|^-|^\(|Lưu/u.test(right)) continue;
      const words = right.split(/\s+/);
      if (words.length < 2 || words.length > 6) continue;
      if (!words.every((word) => /^\p{L}+$/u.test(word))) continue;
      out.signer = isUpperish(right) ? titleCase(right) : right;
      break;
    }
  }

  for (const key of ['numberCode', 'issuedDate', 'issuer', 'docTypeName', 'summary', 'signer']) if (out[key]) out.found.push(key);
  return out;
}

/** Text this short means the PDF has no text layer (a scan): run OCR instead. */
export function looksScanned(text) {
  return String(text || '').replace(/\s+/g, '').length < 40;
}
