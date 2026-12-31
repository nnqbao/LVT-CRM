// Đánh giá bảo mẫu: the Excel layout of the school's sheet (pure, unit-tested).

export const DECISION_LABELS = { continue: 'Tiếp tục', stop: 'Ngưng hợp tác', '': 'Chưa quyết định' };

export function groupsOf(criteria) {
  const groups = [];
  for (const c of criteria) {
    const last = groups[groups.length - 1];
    if (last && last.name === c.group) last.items.push(c);
    else groups.push({ name: c.group, items: [c] });
  }
  return groups;
}

/** Rows + merges of the school's layout: STT, Họ và tên, Điểm ban đầu, one column per criterion, totals, Đánh giá. */
export function buildEvalSheet(data) {
  const criteria = [...data.criteria, ...data.retired];
  const groups = groupsOf(criteria);
  const period = data.month ? `THÁNG ${data.month.slice(5)}/${data.month.slice(0, 4)}` : `NĂM HỌC ${data.schoolYear.name.replace('-', ' - ')}`;
  const head1 = ['STT', 'HỌ VÀ TÊN', 'Điểm Ban Đầu', ...groups.flatMap((g) => [g.name.toUpperCase(), ...Array(g.items.length - 1).fill('')]), 'Tổng Điểm Trừ', 'ĐIỂM THỰC TẾ', 'ĐÁNH GIÁ', 'NHẬN XÉT'];
  const head2 = ['', '', '', ...criteria.map((c) => `${c.label} (-${c.points})`), '', '', '', ''];
  const rows = data.people.map((p, i) => [
    i + 1,
    p.name,
    data.baseScore,
    ...criteria.map((c) => p.counts[c._id] || ''),
    p.deduction,
    p.score,
    DECISION_LABELS[p.decision] || '',
    p.comment,
  ]);
  const merges = [{ s: { r: 0, c: 0 }, e: { r: 0, c: head1.length - 1 } }];
  for (const c of [0, 1, 2]) merges.push({ s: { r: 2, c }, e: { r: 3, c } });
  let col = 3;
  for (const g of groups) {
    if (g.items.length > 1) merges.push({ s: { r: 2, c: col }, e: { r: 2, c: col + g.items.length - 1 } });
    col += g.items.length;
  }
  for (let k = 0; k < 4; k += 1) merges.push({ s: { r: 2, c: col + k }, e: { r: 3, c: col + k } });
  return { aoa: [[`BẢNG ĐIỂM BẢO MẪU TỔNG HỢP ${period}`], [], head1, head2, ...rows], merges, columns: criteria.length };
}


const BORDER = { style: 'thin', color: { rgb: '8A9BAE' } };
const BOX = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };

/**
 * Cell styles in the look of the school's sheet (xlsx-js-style): big bold title, shaded wrapped
 * header rows, borders everywhere, "Ngưng hợp tác" rows in red. `sheet` is a worksheet from aoa.
 */
export function styleEvalSheet(sheet, aoa, encodeCell) {
  const width = aoa[2].length;
  const lastRow = aoa.length - 1;
  const decisionCol = width - 2;
  const scoreCol = width - 3;
  const set = (r, c, style) => {
    const ref = encodeCell({ r, c });
    if (!sheet[ref]) sheet[ref] = { t: 's', v: '' };
    sheet[ref].s = style;
  };
  set(0, 0, { font: { bold: true, sz: 16, color: { rgb: '14355F' } }, alignment: { horizontal: 'center', vertical: 'center' } });
  for (let r = 2; r <= 3; r += 1) {
    for (let c = 0; c < width; c += 1) {
      set(r, c, {
        font: { bold: true, sz: r === 2 ? 11 : 10, color: { rgb: '14355F' } },
        fill: { fgColor: { rgb: r === 2 ? 'D9E7F5' : 'EEF4FA' } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        border: BOX,
      });
    }
  }
  for (let r = 4; r <= lastRow; r += 1) {
    const stop = aoa[r][decisionCol] === DECISION_LABELS.stop;
    for (let c = 0; c < width; c += 1) {
      const left = c === 1 || c === width - 1;
      const red = stop || (c === scoreCol && Number(aoa[r][c]) < 80);
      set(r, c, {
        font: { bold: c === scoreCol || c === decisionCol, color: { rgb: red ? 'B3261E' : '16243E' } },
        fill: stop ? { fgColor: { rgb: 'FDE8E4' } } : undefined,
        alignment: { horizontal: left ? 'left' : 'center', vertical: 'center', wrapText: c === width - 1 },
        border: BOX,
      });
    }
  }
  sheet['!rows'] = [{ hpt: 28 }, { hpt: 6 }, { hpt: 22 }, { hpt: 90 }];
  return sheet;
}
