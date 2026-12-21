import React, { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import BoardingModal from './BoardingModal.jsx';
import BoardingClassDetail from './BoardingClassDetail.jsx';
import BoardingImport from './BoardingImport.jsx';
import { genderLabel } from './boardingMealLabels.js';

const EMPTY_FORM = { name: '', room: '', gender: '', note: '' };

/**
 * Lớp bán trú. Quản lý bán trú sees every lớp and creates / edits / deletes them, assigns the
 * Nghiệp vụ users and adds students; Nghiệp vụ bán trú sees only the lớp assigned to them.
 * Regular classes are never shown here (owner: thầy Phong must not see them).
 */
export default function BoardingClassesView({ schoolYearId, onSchoolYearChange }) {
  const data = useQuery(anyApi.boardingMeals.overview, schoolYearId ? { schoolYearId } : {});
  const leavers = useQuery(anyApi.boardingMeals.recentLeavers);
  const createClass = useMutation(anyApi.boardingMeals.createClass);
  const updateClass = useMutation(anyApi.boardingMeals.updateClass);
  const removeClass = useMutation(anyApi.boardingMeals.removeClass);
  const setClassStaff = useMutation(anyApi.boardingMeals.setClassStaff);
  const [openClassId, setOpenClassId] = useState('');
  const [dialog, setDialog] = useState(null); // { kind: 'class' | 'staff' | 'delete' | 'import', item? }
  const [form, setForm] = useState(EMPTY_FORM);
  const [teacherIds, setTeacherIds] = useState([]);
  const [nannyIds, setNannyIds] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');

  if (data === undefined) return <p className="bt-muted">Đang tải lớp bán trú…</p>;
  const canManage = data.role === 'manager';
  const yearId = data.schoolYear._id;

  if (openClassId) {
    return (
      <BoardingClassDetail
        classId={openClassId}
        schoolYearId={yearId}
        classes={data.classes}
        onBack={() => setOpenClassId('')}
      />
    );
  }

  const run = async (action, success) => {
    setBusy(true);
    setError('');
    try {
      await action();
      setDialog(null);
      setToast(success);
      window.setTimeout(() => setToast(''), 3000);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  };

  const openClassForm = (item = null) => {
    setError('');
    setForm(item ? { name: item.name, room: item.room, gender: item.gender, note: item.note } : EMPTY_FORM);
    setDialog({ kind: 'class', item });
  };

  const q = search.trim().toLocaleLowerCase('vi');
  const classes = data.classes.filter(
    (item) =>
      !q ||
      `${item.name} ${item.room} ${item.staff.map((s) => s.name).join(' ')}`.toLocaleLowerCase('vi').includes(q),
  );
  const totals = data.classes.reduce(
    (sum, item) => ({ students: sum.students + item.counts.total, chay: sum.chay + item.counts.chay }),
    { students: 0, chay: 0 },
  );

  return (
    <div className="bt-section">
      <div className="bt-toolbar">
        <div>
          <h3>Lớp bán trú</h3>
          <p className="bt-muted">
            {data.classes.length} lớp · {totals.students} học sinh · {totals.chay} em có chế độ ăn chay
          </p>
        </div>
        <div className="bt-toolbar-actions">
          {data.schoolYears.length > 1 ? (
            <select
              aria-label="Năm học"
              value={yearId}
              onChange={(event) => onSchoolYearChange(event.target.value)}
            >
              {data.schoolYears.map((year) => (
                <option key={year._id} value={year._id}>
                  Năm học {year.name}
                </option>
              ))}
            </select>
          ) : null}
          {canManage ? (
            <>
              <button type="button" className="bt-secondary" onClick={() => setDialog({ kind: 'import' })}>
                Nhập Excel
              </button>
              <button type="button" className="bt-primary" onClick={() => openClassForm()}>
                + Tạo lớp bán trú
              </button>
            </>
          ) : null}
        </div>
      </div>

      {leavers?.length ? (
        <section className="bt-panel bt-leavers" aria-label="Học sinh vừa rời lớp bán trú">
          <h4>Học sinh vừa nghỉ học (14 ngày qua) — đã tự rời lớp bán trú</h4>
          <ul>
            {leavers.map((row) => (
              <li key={row.memberId}>
                <strong>{row.fullName}</strong> · {row.className}
                {row.lastDay ? ` · ăn đến hết ${row.lastDay.split('-').reverse().join('/')}` : ''}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.classes.length > 6 ? (
        <input
          type="search"
          className="bt-search"
          placeholder="Tìm lớp, phòng hoặc người phụ trách…"
          aria-label="Tìm lớp bán trú"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      ) : null}

      {data.classes.length === 0 ? (
        <div className="bt-empty">
          {canManage
            ? 'Chưa có lớp bán trú nào trong năm học này. Bấm “+ Tạo lớp bán trú” hoặc “Nhập Excel” để nhập danh sách của trường.'
            : 'Bạn chưa được phân công lớp bán trú nào. Liên hệ Quản lý bán trú.'}
        </div>
      ) : (
        <ul className="bt-class-grid">
          {classes.map((item) => (
            <li key={item._id} className="bt-class-card">
              <button type="button" className="bt-class-open" onClick={() => setOpenClassId(item._id)}>
                <strong>{item.name}</strong>
                <span>
                  {[item.room, genderLabel(item.gender)].filter(Boolean).join(' · ') || 'Chưa ghi phòng'}
                </span>
                <span className="bt-class-counts">
                  <b>{item.counts.total}</b> học sinh
                  {item.counts.chay ? <> · {item.counts.chay} ăn chay</> : null}
                </span>
                {item.counts.allergy ? (
                  <span className="bt-allergy bt-allergy-count">
                    <span aria-hidden="true">⚠</span> {item.counts.allergy} em có lưu ý dị ứng
                  </span>
                ) : null}
                <span className="bt-class-staff">
                  {item.staff.length
                    ? [
                        ['teacher', 'GV phụ trách'],
                        ['nanny', 'Bảo mẫu'],
                      ]
                        .map(([kind, label]) => {
                          const names = item.staff.filter((s) => (s.kind || 'teacher') === kind).map((s) => s.name);
                          return names.length ? `${label}: ${names.join(', ')}` : '';
                        })
                        .filter(Boolean)
                        .join(' · ')
                    : 'Chưa phân công người phụ trách'}
                </span>
              </button>
              {canManage ? (
                <div className="bt-class-actions">
                  <button type="button" onClick={() => openClassForm(item)}>Sửa</button>
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setTeacherIds(item.staff.filter((s) => (s.kind || 'teacher') === 'teacher').map((s) => s.userId));
                      setNannyIds(item.staff.filter((s) => s.kind === 'nanny').map((s) => s.userId));
                      setDialog({ kind: 'staff', item });
                    }}
                  >
                    Phân công
                  </button>
                  <button type="button" className="bt-danger" onClick={() => { setError(''); setDialog({ kind: 'delete', item }); }}>
                    Xóa
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {dialog?.kind === 'class' ? (
        <BoardingModal
          title={dialog.item ? 'Sửa lớp bán trú' : 'Tạo lớp bán trú'}
          busy={busy}
          error={error}
          onClose={() => setDialog(null)}
          submitLabel={dialog.item ? 'Lưu' : 'Tạo lớp'}
          onSubmit={() =>
            run(
              () =>
                dialog.item
                  ? updateClass({ classId: dialog.item._id, ...form })
                  : createClass({ schoolYearId: yearId, ...form }),
              dialog.item ? 'Đã lưu lớp bán trú.' : 'Đã tạo lớp bán trú.',
            )
          }
        >
          <label className="bt-field">
            Tên lớp bán trú
            <input required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ví dụ: Cô Cần" />
          </label>
          <label className="bt-field">
            Phòng ngủ
            <input maxLength={80} value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} placeholder="Ví dụ: Lớp 7/6, Phòng BT4, Hội trường" />
          </label>
          <label className="bt-field">
            Lớp nam / nữ
            <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              <option value="">Không phân biệt</option>
              <option value="nam">Nam</option>
              <option value="nu">Nữ</option>
            </select>
          </label>
          <label className="bt-field">
            Ghi chú
            <textarea maxLength={500} rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </label>
        </BoardingModal>
      ) : null}

      {dialog?.kind === 'staff' ? (
        <BoardingModal
          title="Phân công phụ trách"
          subtitle={`${dialog.item.name} — người được chọn sẽ thấy lớp này, điểm danh và cập nhật phần ăn. Cần ít nhất một người.`}
          busy={busy}
          error={error}
          onClose={() => setDialog(null)}
          submitLabel="Lưu phân công"
          onSubmit={() => run(() => setClassStaff({ classId: dialog.item._id, teacherIds, nannyIds }), 'Đã lưu phân công.')}
        >
          {/* Góp ý tập huấn 2026-12-21: bảo mẫu là giáo viên — both groups pick from the same teachers. */}
          {[
            ['teacher', 'Giáo viên phụ trách bán trú (giống GV chủ nhiệm)'],
            ['nanny', 'Bảo mẫu bán trú (giống GV bộ môn)'],
          ].map(([kind, label]) => {
            const mine = kind === 'teacher' ? teacherIds : nannyIds;
            const other = kind === 'teacher' ? nannyIds : teacherIds;
            const setMine = kind === 'teacher' ? setTeacherIds : setNannyIds;
            return (
              <fieldset key={kind} className="bt-field">
                <legend>{label} <small>({mine.length} đã chọn)</small></legend>
                {data.staffCandidates.length === 0 ? (
                  <p className="bt-muted">Chưa có thầy cô nào có quyền Nghiệp vụ / Quản lý bán trú (Thiết lập nhóm quyền, dòng Bán trú).</p>
                ) : (
                  <ul className="bt-check-list">
                    {data.staffCandidates.map((user) => (
                      <li key={user._id}>
                        <label className={other.includes(user._id) ? 'is-disabled' : undefined}>
                          <input
                            type="checkbox"
                            checked={mine.includes(user._id)}
                            disabled={other.includes(user._id)}
                            onChange={(e) =>
                              setMine((ids) => (e.target.checked ? [...ids, user._id] : ids.filter((id) => id !== user._id)))
                            }
                          />
                          <span>{user.name}</span>
                          <small>{other.includes(user._id) ? (kind === 'teacher' ? 'đã chọn làm bảo mẫu lớp này' : 'đã chọn làm GV phụ trách lớp này') : user.email}</small>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </fieldset>
            );
          })}
          {teacherIds.length + nannyIds.length === 0 ? <p className="bt-muted">Chọn ít nhất một người: giáo viên phụ trách hoặc bảo mẫu.</p> : null}
        </BoardingModal>
      ) : null}

      {dialog?.kind === 'delete' ? (
        <BoardingModal
          title={`Xóa lớp bán trú ${dialog.item.name}?`}
          subtitle={
            dialog.item.counts.total
              ? `Lớp còn ${dialog.item.counts.total} học sinh: mở lớp, chuyển hoặc bỏ học sinh ra trước khi xóa.`
              : 'Lớp không còn học sinh. Phân công phụ trách của lớp cũng bị xóa.'
          }
          busy={busy}
          error={error}
          onClose={() => setDialog(null)}
          submitLabel="Xóa lớp"
          onSubmit={() => run(() => removeClass({ classId: dialog.item._id }), 'Đã xóa lớp bán trú.')}
        />
      ) : null}

      {dialog?.kind === 'import' ? (
        <BoardingImport schoolYearId={yearId} onClose={() => setDialog(null)} />
      ) : null}

      {toast ? <div className="bt-toast" role="status">{toast}</div> : null}
    </div>
  );
}
