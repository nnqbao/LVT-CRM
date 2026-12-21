import React, { useState } from 'react';
import { useMutation } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import { readBoardingFile } from '../lib/boardingImportExcel.js';
import BoardingModal from './BoardingModal.jsx';
import { DIET_LABELS } from './boardingMealLabels.js';
import { AllergyBadge } from './AllergyAlert.jsx';

const STATUS_LABELS = {
  ok: 'Sẽ thêm',
  added: 'Đã thêm',
  new: 'Học sinh mới — sẽ tạo và thêm',
  created: 'Đã tạo và thêm',
  already: 'Đã có trong lớp',
  not_found: 'Không đọc được lớp chính (cần dạng 6/1)',
  ambiguous: 'Trùng tên, cần chọn tay',
  duplicate: 'Lặp ở sheet khác',
  other_class: 'Đang ở lớp bán trú khác',
};
const PROBLEM = new Set(['not_found', 'ambiguous', 'duplicate', 'other_class']);
const COMMIT_BATCH = 6;

/**
 * Nhập Excel: the school's own file (one sheet per lớp bán trú). Rows are matched to students by
 * họ tên + lớp; a student not found is created with their lớp chính (góp ý tập huấn 2026-12-21:
 * Lớp học is hidden and Bán trú keeps the list). Preview first, then add in batches.
 */
export default function BoardingImport({ schoolYearId, onClose }) {
  const importRoster = useMutation(anyApi.boardingMeals.importRoster);
  const [parsed, setParsed] = useState(null);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [done, setDone] = useState(null);
  const [open, setOpen] = useState('');

  const onFile = async (file) => {
    setError('');
    setReport(null);
    setDone(null);
    setBusy(true);
    try {
      const result = await readBoardingFile(file);
      if (!result.sheets.length) throw new Error('Không thấy sheet nào có dòng tiêu đề “STT | Lớp | Họ và tên”.');
      setParsed(result);
      setReport(await importRoster({ schoolYearId, sheets: result.sheets, commit: false, createMissing: true }));
    } catch (err) {
      setParsed(null);
      setError(err instanceof Error && !/\[Request ID/.test(err.message) ? err.message : messageFor(err));
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    setBusy(true);
    setError('');
    let created = 0;
    let added = 0;
    let last = report;
    try {
      const names = parsed.sheets.map((s) => s.sheet);
      for (let i = 0; i < names.length; i += COMMIT_BATCH) {
        setProgress(`Đang thêm… ${Math.min(i + COMMIT_BATCH, names.length)}/${names.length} lớp`);
        last = await importRoster({
          schoolYearId,
          sheets: parsed.sheets,
          commit: true,
          createMissing: true,
          commitSheets: names.slice(i, i + COMMIT_BATCH),
        });
        created += last.created;
        added += last.added;
      }
      setDone({ created, added });
      setReport(await importRoster({ schoolYearId, sheets: parsed.sheets, commit: false, createMissing: true }));
    } catch (err) {
      setError(`${messageFor(err)} Đã thêm ${added} học sinh trước khi lỗi; nhập lại file sẽ chỉ thêm phần còn thiếu.`);
    } finally {
      setProgress('');
      setBusy(false);
    }
  };

  const all = report ? report.sheets.flatMap((s) => s.rows) : [];
  const count = (status) => all.filter((r) => r.status === status).length;
  const toAdd = count('ok') + count('new');
  const problems = all.filter((r) => PROBLEM.has(r.status)).length;
  const review = all.filter((r) => r.review).length;

  return (
    <BoardingModal
      title="Nhập danh sách bán trú từ Excel"
      subtitle="Dùng đúng file của trường: mỗi sheet là một lớp bán trú (dòng tiêu đề có phòng và thầy/cô phụ trách), cột STT, Lớp, Họ và tên, Ngày sinh, Ghi chú."
      wide
      busy={busy}
      error={error}
      onClose={onClose}
      submitLabel={toAdd ? `Thêm ${toAdd} học sinh` : ''}
      onSubmit={report && toAdd ? commit : undefined}
    >
      <label className="bt-field">
        File Excel (.xlsx, .xls)
        <input type="file" accept=".xlsx,.xls" disabled={busy} onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      </label>
      <p className="bt-muted">
        Học sinh được tìm theo họ tên và lớp đang học (thêm ngày sinh khi trùng tên). Không tạo học sinh mới, không nhập số điện thoại.
        Cột Ghi chú được đọc thành chế độ ăn (“Chay 1, 15” → Phật giáo, “Chay trường” → cả năm, “CG / Công giáo” → Công giáo) và lưu ý dị ứng.
      </p>
      {progress ? <p className="bt-muted" role="status">{progress}</p> : null}
      {done ? (
        <p className="bt-success" role="status">
          Đã tạo {done.created} lớp bán trú và thêm {done.added} học sinh.
        </p>
      ) : null}
      {report ? (
        <>
          <div className="bt-stat-row">
            <div className="bt-stat"><span>Lớp trong file</span><strong>{report.sheets.length}</strong></div>
            <div className="bt-stat"><span>Học sinh sẽ thêm</span><strong>{toAdd}</strong></div>
            <div className="bt-stat"><span>Đã có sẵn</span><strong>{count('already') + count('added')}</strong></div>
            <div className={`bt-stat${problems ? ' bt-stat-warn' : ''}`}><span>Cần xem lại</span><strong>{problems}</strong></div>
          </div>
          {review ? (
            <p className="bt-muted">{review} em ghi chú chỉ có chữ “Chay”: tạm tính Chay Phật giáo, nhớ kiểm tra lại trong lớp.</p>
          ) : null}
          {parsed?.skipped.length ? <p className="bt-muted">Bỏ qua sheet không có danh sách: {parsed.skipped.join(', ')}.</p> : null}
          <ul className="bt-import-sheets">
            {report.sheets.map((sheet) => {
              const bad = sheet.rows.filter((r) => PROBLEM.has(r.status));
              return (
                <li key={sheet.sheet}>
                  <button type="button" onClick={() => setOpen(open === sheet.sheet ? '' : sheet.sheet)} aria-expanded={open === sheet.sheet}>
                    <strong>{sheet.name}</strong>
                    <span>{sheet.room}</span>
                    <span>
                      {sheet.rows.length} em{sheet.exists ? ' · lớp đã có' : ' · lớp mới'}
                      {bad.length ? <b className="bt-warn-text"> · {bad.length} cần xem lại</b> : null}
                    </span>
                  </button>
                  {open === sheet.sheet ? (
                    <table className="bt-table bt-table-compact">
                      <thead>
                        <tr><th>Dòng</th><th>Học sinh</th><th>Lớp</th><th>Chế độ ăn</th><th>Dị ứng</th><th>Kết quả</th></tr>
                      </thead>
                      <tbody>
                        {sheet.rows.map((r) => (
                          <tr key={r.row} className={PROBLEM.has(r.status) ? 'is-problem' : ''}>
                            <td>{r.row}</td>
                            <td>{r.fullName}</td>
                            <td>{r.className}</td>
                            <td>{DIET_LABELS[r.diet]}{r.review ? ' (?)' : ''}</td>
                            <td><AllergyBadge note={r.allergyNote} /></td>
                            <td>
                              {STATUS_LABELS[r.status]}
                              {r.otherClass ? `: ${r.otherClass}` : ''}
                              {r.fuzzy ? <small> (khớp gần đúng tên — kiểm tra lại)</small> : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </BoardingModal>
  );
}
