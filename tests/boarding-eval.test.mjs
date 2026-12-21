import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { DEFAULT_EVAL_CRITERIA, cleanCriterion, evalAccess, evalScore } from '../convex/boardingPolicy.ts';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('Đánh giá: Quản lý bán trú (and admin/mod) write; Xem tối cao (BGH) reads; Nghiệp vụ / bảo mẫu get nothing', () => {
  assert.deepEqual(evalAccess('user', 'boarding_manager'), { canView: true, canEdit: true });
  assert.deepEqual(evalAccess('admin', 'hidden'), { canView: true, canEdit: true });
  assert.deepEqual(evalAccess('moderator', undefined), { canView: true, canEdit: true });
  assert.deepEqual(evalAccess('user', 'view_all'), { canView: true, canEdit: false });
  assert.deepEqual(evalAccess('user', 'boarding_staff'), { canView: false, canEdit: false }, 'bảo mẫu never see their own score');
  assert.deepEqual(evalAccess('user', 'view'), { canView: false, canEdit: false });
});

test("the school's 18 criteria use the header points (the sheet's row-2 formula is wrong)", () => {
  assert.equal(DEFAULT_EVAL_CRITERIA.length, 18);
  assert.deepEqual([...new Set(DEFAULT_EVAL_CRITERIA.map((c) => c.group))], ['Chuyên cần', 'Quản lý học sinh', 'Phục vụ & phối hợp', 'Nghiệp vụ & kỷ luật']);
  assert.deepEqual(DEFAULT_EVAL_CRITERIA.map((c) => c.points), [1, 3, 7, 10, 1, 2, 2, 1, 4, 4, 3, 2, 5, 5, 2, 20, 50, 50]);
  // 2× Trễ có phép (-1) + 1× Trễ không phép (-3) + 2× Vắng không phép (-10) → 25 deducted, 75 left.
  assert.deepEqual(evalScore([{ points: 1, count: 2 }, { points: 3, count: 1 }, { points: 10, count: 2 }]), { deduction: 25, score: 75 });
  assert.deepEqual(evalScore([]), { deduction: 0, score: 100 });
  assert.throws(() => cleanCriterion({ group: 'A', label: 'x', points: 0 }), /BOARDING_EVAL_INVALID/);
  assert.throws(() => cleanCriterion({ group: '', label: 'x', points: 3 }), /BOARDING_EVAL_INVALID/);
});

test('server: every function checks the actor; writes need Quản lý; no automatic 80-point decision', () => {
  const src = read('convex/boardingEval.ts');
  const exports = [...src.matchAll(/export const (\w+) = (query|mutation)\(\{([\s\S]*?)\n\}\);/g)];
  for (const [, name, kind, body] of exports) {
    if (name === 'access') continue;
    // Queries read (evalActorOrThrow(ctx)); the upload gate is a query that needs edit rights.
    assert.match(body, kind === 'mutation' || name === 'authorizeFileUpload' ? /evalActorOrThrow\(ctx, true\)/ : /evalActorOrThrow\(ctx\)/, `${name} guarded`);
  }
  assert.doesNotMatch(src, />=\s*80|< 80/, 'the decision is the manager’s, not a threshold');
  assert.match(src, /criterionLabel: criterion\.label,[\s\S]*points: criterion\.points/, 'events snapshot the criterion');
});

test('Excel follows the school layout: title, merged group headers, one column per criterion, totals, Đánh giá', async () => {
  const { buildEvalSheet, styleEvalSheet } = await import('../src/boarding/boardingEvalSheet.js');
  const criteria = DEFAULT_EVAL_CRITERIA.map((c, i) => ({ _id: `c${i}`, ...c }));
  const data = {
    baseScore: 100, month: '', schoolYear: { name: '2026-2027' }, criteria, retired: [],
    people: [{ name: 'A', counts: { c1: 2 }, deduction: 6, score: 94, decision: 'stop', comment: 'x' }],
  };
  const { aoa, merges, columns } = buildEvalSheet(data);
  assert.equal(aoa[0][0], 'BẢNG ĐIỂM BẢO MẪU TỔNG HỢP NĂM HỌC 2026 - 2027');
  assert.deepEqual(aoa[2].slice(0, 4), ['STT', 'HỌ VÀ TÊN', 'Điểm Ban Đầu', 'CHUYÊN CẦN']);
  assert.deepEqual(aoa[2].slice(-4), ['Tổng Điểm Trừ', 'ĐIỂM THỰC TẾ', 'ĐÁNH GIÁ', 'NHẬN XÉT']);
  assert.equal(aoa[3][3], 'Trễ có phép (-1)');
  assert.equal(columns, 18);
  assert.deepEqual(aoa[4], [1, 'A', 100, '', 2, ...Array(16).fill(''), 6, 94, 'Ngưng hợp tác', 'x']);
  assert.ok(merges.some((m) => m.s.r === 2 && m.s.c === 3 && m.e.c === 6), 'CHUYÊN CẦN spans its 4 columns');
  const sheet = {};
  const ref = ({ r, c }) => `${r}:${c}`;
  styleEvalSheet(sheet, aoa, ref);
  assert.equal(sheet['4:1'].s.fill.fgColor.rgb, 'FDE8E4', 'Ngưng hợp tác rows are red');
  assert.equal(buildEvalSheet({ ...data, month: '2026-11' }).aoa[0][0], 'BẢNG ĐIỂM BẢO MẪU TỔNG HỢP THÁNG 11/2026');
  assert.match(read('src/boarding/BoardingPage.jsx'), /evalAccess\?\.canView \? \[\['eval', 'Đánh giá'\]\]/);
  assert.match(read('src/boarding/BoardingEvalView.jsx'), /await import\('xlsx-js-style'\)/, 'the styled writer loads only on export');
});

test('Hướng dẫn Đánh giá bảo mẫu chỉ hiện cho Quản lý (canEdit), không nằm trong trang hướng dẫn chung', () => {
  const view = readFileSync(new URL('../src/boarding/BoardingEvalView.jsx', import.meta.url), 'utf8');
  assert.match(view, /data\.canEdit \? \(\s*<button[\s\S]*?className="page-help-button"[\s\S]*?kind: 'guide'/);
  assert.match(view, /dialog\?\.kind === 'guide' && data\.canEdit/);
  const outline = readFileSync(new URL('../docs/guide/outline.json', import.meta.url), 'utf8');
  assert.doesNotMatch(outline, /bt-danh-gia/);
  // No public help page carries the evaluation guide (it lives in the in-app panel for Quản lý only).
  const pages = readdirSync(new URL('../public/huong-dan/bai/', import.meta.url)).filter((name) => name.endsWith('.html'));
  for (const name of pages) {
    const page = readFileSync(new URL(`../public/huong-dan/bai/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(page, /bt-danh-gia|Đánh giá bảo mẫu|đánh giá bảo mẫu/, name);
  }
});
