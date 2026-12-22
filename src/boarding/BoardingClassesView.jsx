import React, { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import BoardingModal from './BoardingModal.jsx';
import BoardingClassDetail from './BoardingClassDetail.jsx';
import BoardingImport from './BoardingImport.jsx';
import BoardingGenderBadge from './BoardingGenderBadge.jsx';

const EMPTY_FORM = { nannyId: '', room: '', gender: '', note: '' };

/**
 * Lớp bán trú. Quản lý bán trú sees every lớp and creates / edits / deletes them and adds students;
 * a bảo mẫu sees only her own lớp. Owner 2026-12-22: one lớp = one bảo mẫu (she has no other lớp), named
 * after her, all nam or all nữ, with a phòng ngủ fixed for the school year.
 * Regular classes are never shown here (owner: thầy Phong must not see them).
 */
export default function BoardingClassesView({ schoolYearId, onSchoolYearChange }) {
  const data = useQuery(anyApi.boardingMeals.overview, schoolYearId ? { schoolYearId } : {});
  const leavers = useQuery(anyApi.boardingMeals.recentLeavers);
  const createClass = useMutation(anyApi.boardingMeals.createClass);
  const updateClass = useMutation(anyApi.boardingMeals.updateClass);
  const removeClass = useMutation(anyApi.boardingMeals.removeClass);
  const [openClassId, setOpenClassId] = useState('');
  const [dialog, setDialog] = useState(null); // { kind: 'class' | 'delete' | 'import', item? }
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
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
    setForm(item ? { nannyId: item.staff[0]?.userId || '', room: item.room, gender: item.gender, note: item.note } : EMPTY_FORM);
    setDialog({ kind: 'class', item });
  };

  const saveClass = async () => {
    const { nannyId, ...rest } = form;
    const userIds = nannyId ? [nannyId] : [];
    const item = dialog.item;
    if (!item) return createClass({ schoolYearId: yearId, userIds, ...rest });
    // One call: changing nam / nữ together with the bảo mẫu must not fail halfway. A lớp still without one keeps its name.
    return updateClass({ classId: item._id, ...rest, ...(userIds.length || item.staff.length ? { userIds } : {}) });
  };
  const busyWith = new Map(
    data.classes.filter((item) => item._id !== dialog?.item?._id).flatMap((item) => item.staff.map((s) => [s.userId, item.room || item.name])),
  );
  // Trường's rule (server: canKeepBoardingClass): lớp NỮ only has a female bảo mẫu.
  const fits = (user, gender) => gender !== 'nu' || user?.gender === 'nu';
  const setGender = (gender) =>
    setForm({ ...form, gender, nannyId: fits(data.staffCandidates.find((user) => user._id === form.nannyId), gender) ? form.nannyId : '' });
  const optionNote = (user) => {
    if (busyWith.has(user._id)) return ` (đang phụ trách ${busyWith.get(user._id)})`;
    if (!user.gender) return ' (chưa có giới tính)';
    return '';
  };
  // One phòng ngủ may hold several lớp (Hội trường, 7/5): name the lớp that share it.
  const roomKey = (room) => String(room || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('vi');
  const roommates = (item) => (item.room ? data.classes.filter((other) => other._id !== item._id && roomKey(other.room) === roomKey(item.room)) : []);
  const rooms = [...new Map(data.classes.filter((item) => item.room).map((item) => [roomKey(item.room), item.room])).values()].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));

  const q = search.trim().toLocaleLowerCase('vi');
  const classes = data.classes.filter(
    (item) =>
      (!genderFilter || item.gender === genderFilter) && (!q ||
      `${item.name} ${item.room} ${item.staff.map((s) => s.name).join(' ')}`.toLocaleLowerCase('vi').includes(q)),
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
          placeholder="Tìm bảo mẫu hoặc phòng ngủ…"
          aria-label="Tìm lớp bán trú"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      ) : null}

      {data.classes.length > 1 ? (
        <div className="bt-gender-filter" role="group" aria-label="Lọc lớp nam, nữ">
          {[['', 'Tất cả'], ['nam', 'NAM'], ['nu', 'NỮ']].map(([value, label]) => (
            <button key={value || 'all'} type="button" className={`is-${value || 'all'}`} aria-pressed={genderFilter === value} onClick={() => setGenderFilter(value)}>
              {label} <span>{value ? data.classes.filter((item) => item.gender === value).length : data.classes.length}</span>
            </button>
          ))}
        </div>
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
            <li key={item._id} className={`bt-class-card is-${item.gender || 'none'}`}>
              <button type="button" className="bt-class-open" onClick={() => setOpenClassId(item._id)}>
                <BoardingGenderBadge gender={item.gender} />
                <strong>{item.name}</strong>
                <span>
                  Phòng ngủ: <b>{item.room || 'chưa ghi'}</b>
                  {roommates(item).length ? <small className="bt-roommates">Chung phòng với {roommates(item).map((other) => other.name).join(', ')}</small> : null}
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
                {item.staff.length ? <span className="bt-class-staff">Bảo mẫu: {item.staff.map((s) => s.name).join(', ')}</span> : <span className="bt-class-staff bt-class-no-nanny">Chưa có bảo mẫu phụ trách</span>}
              </button>
              {canManage ? (
                <div className="bt-class-actions">
                  <button type="button" onClick={() => openClassForm(item)}>Sửa</button>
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
            run(saveClass, dialog.item ? 'Đã lưu lớp bán trú.' : 'Đã tạo lớp bán trú.')
          }
        >
          <fieldset className="bt-field bt-gender-choice">
            <legend>Lớp nam hay nữ?</legend>
            {[['nam', 'NAM'], ['nu', 'NỮ']].map(([value, label]) => (
              <label key={value} className={`is-${value}${form.gender === value ? ' is-chosen' : ''}`}>
                <input required type="radio" name="boarding-gender" value={value} checked={form.gender === value} onChange={() => setGender(value)} />
                {label}
              </label>
            ))}
            <small>{form.gender === 'nu' ? 'Lớp nữ: chỉ chọn được bảo mẫu nữ.' : 'Lớp nam: bảo mẫu nam hoặc nữ. Lớp nữ: chỉ bảo mẫu nữ.'}</small>
          </fieldset>
          <label className="bt-field">
            Bảo mẫu phụ trách
            <select required={!(dialog.item && !dialog.item.staff.length)} value={form.nannyId} onChange={(e) => setForm({ ...form, nannyId: e.target.value })}>
              <option value="">Chọn bảo mẫu…</option>
              {data.staffCandidates.filter((user) => user.gender !== 'nam' || fits(user, form.gender)).map((user) => (
                <option key={user._id} value={user._id} disabled={busyWith.has(user._id) || !fits(user, form.gender)}>
                  {user.name}{optionNote(user)}
                </option>
              ))}
            </select>
            <small>Tên lớp tự đặt theo bảo mẫu, ví dụ Cô Cần, Thầy Phong. Chưa thấy tên: thêm người đó ở Kỳ bán trú → Giáo viên tham gia.</small>
          </label>
          {dialog.item?.staff.length > 1 ? (
            <p className="bt-error" role="alert">
              Lớp đang có {dialog.item.staff.length} bảo mẫu ({dialog.item.staff.map((s) => s.name).join(', ')}). Mỗi lớp chỉ một người: lưu lại sẽ giữ người đang chọn; tạo lớp riêng cho người kia, cùng phòng ngủ.
            </p>
          ) : null}
          <label className="bt-field">
            Phòng ngủ
            <input required maxLength={80} list="boarding-rooms" autoComplete="off" value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} placeholder="Ví dụ: P.16-7/6, BT4, Hội trường" />
            <datalist id="boarding-rooms">{rooms.map((room) => <option key={room} value={room} />)}</datalist>
            <small>Cố định cả năm học. Nhiều lớp có thể chung một phòng.</small>
          </label>
          <label className="bt-field">
            Ghi chú
            <textarea maxLength={500} rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </label>
        </BoardingModal>
      ) : null}

      {dialog?.kind === 'delete' ? (
        <BoardingModal
          title={`Xóa lớp bán trú ${dialog.item.name}?`}
          subtitle={
            dialog.item.counts.total
              ? `Lớp còn ${dialog.item.counts.total} học sinh: mở lớp, chuyển hoặc bỏ học sinh ra trước khi xóa.`
              : 'Lớp không còn học sinh. Phân công bảo mẫu của lớp cũng bị xóa.'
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
