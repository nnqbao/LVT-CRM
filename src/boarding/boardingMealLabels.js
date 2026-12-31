export const DIET_OPTIONS = [
  ['none', 'Không ăn chay'],
  ['all_year', 'Chay cả năm'],
  ['buddhist_1_15', 'Chay Phật giáo 1-15 (âm lịch)'],
  ['buddhist_14_30', 'Chay Phật giáo 14-30 (âm lịch)'],
  ['catholic', 'Chay Công giáo'],
];

// Legacy "buddhist" (before the 1-15 / 14-30 split, góp ý tập huấn 2026-12-21) reads as 1-15.
export const DIET_LABELS = { ...Object.fromEntries(DIET_OPTIONS), buddhist: 'Chay Phật giáo 1-15 (âm lịch)' };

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
