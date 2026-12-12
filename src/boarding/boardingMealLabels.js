export const DIET_OPTIONS = [
  ['none', 'Không ăn chay'],
  ['all_year', 'Chay cả năm'],
  ['buddhist', 'Chay Phật giáo'],
  ['catholic', 'Chay Công giáo'],
];

export const DIET_LABELS = Object.fromEntries(DIET_OPTIONS);

/** The three menus of the day (owner 2026-12-11). */
export const MENU_LABELS = {
  normal: 'Bình thường',
  buddhist: 'Chay Phật giáo',
  catholic: 'Chay Công giáo',
};

export const RELIGION_LABELS = {
  buddhist: 'Phật giáo',
  catholic: 'Công giáo',
};

export function todayVn() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

export function formatVnDate(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

export function genderLabel(value) {
  if (value === 'nam') return 'Nam';
  if (value === 'nu') return 'Nữ';
  return '';
}
