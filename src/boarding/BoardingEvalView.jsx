import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { useConvexAuth } from '@convex-dev/auth/react';
import { openBoardingEvalPhoto, settleRegisterUpload, uploadRegisterFile } from '../register/registerFiles.js';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import BoardingModal from './BoardingModal.jsx';
import BoardingEvalGuide from './BoardingEvalGuide.jsx';
import '../help/pageHelp.css';
import { formatVnDate, todayVn } from './boardingMealLabels.js';
import { DECISION_LABELS, buildEvalSheet, groupsOf, styleEvalSheet } from './boardingEvalSheet.js';


/** Góp ý tập huấn 2026-12-21: Đánh giá covers giáo viên phụ trách as well as bảo mẫu. */
const STAFF_KIND_LABELS = { nanny: 'Bảo mẫu', teacher: 'GV phụ trách', both: 'GV phụ trách · Bảo mẫu' };

function fold(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
}

export async function exportEvalExcel(data) {
  // xlsx-js-style (SheetJS + cell styles) is loaded only for this export.
  const XLSXS = await import('xlsx-js-style');
  const { aoa, merges, columns } = buildEvalSheet(data);
  const sheet = XLSXS.utils.aoa_to_sheet(aoa);
  sheet['!merges'] = merges;
  sheet['!cols'] = [{ wch: 5 }, { wch: 28 }, { wch: 8 }, ...Array.from({ length: columns }, () => ({ wch: 11 })), { wch: 9 }, { wch: 9 }, { wch: 14 }, { wch: 40 }];
  styleEvalSheet(sheet, aoa, XLSXS.utils.encode_cell);
  const book = XLSXS.utils.book_new();
  XLSXS.utils.book_append_sheet(book, sheet, 'Cham diem bao mau');
  XLSXS.writeFile(book, `danh_gia_bao_mau_${data.month || data.schoolYear.name}.xlsx`);
}

/**
 * Bán trú → Đánh giá. Quản lý bán trú records violations, writes a comment and decides Tiếp tục /
 * Ngưng hợp tác by hand; Ban Giám hiệu (Xem tối cao) reads and exports. convex/boardingEval.ts enforces it.
 */
export default function BoardingEvalView() {
  const [schoolYearId, setSchoolYearId] = useState('');
  const [month, setMonth] = useState('');
  const data = useQuery(anyApi.boardingEval.summary, { ...(schoolYearId ? { schoolYearId } : {}), ...(month ? { month } : {}) });
  const ensureCriteria = useMutation(anyApi.boardingEval.ensureCriteria);
  const [dialog, setDialog] = useState(null); // { kind: 'add' | 'person' | 'criteria' | 'guide', person? }
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');
  const seeded = useRef(false);

  useEffect(() => {
    if (data?.canEdit && data.criteria.length === 0 && !seeded.current) {
      seeded.current = true;
      void ensureCriteria({}).catch(() => {});
    }
  }, [data?.canEdit, data?.criteria.length, ensureCriteria]);

  const people = useMemo(() => {
    const q = fold(search.trim());
    return (data?.people || []).filter((p) => !q || fold(`${p.name} ${p.classes.join(' ')}`).includes(q));
  }, [data, search]);

  if (data === undefined) return <p className="bt-muted">Đang tải đánh giá…</p>;
  const flash = (text) => {
    setToast(text);
    window.setTimeout(() => setToast(''), 3000);
  };
  const months = [];
  for (let d = new Date(`${data.schoolYear.startDate.slice(0, 7)}-01T00:00:00Z`); d.toISOString().slice(0, 10) <= data.schoolYear.endDate; d.setUTCMonth(d.getUTCMonth() + 1)) {
    months.push(d.toISOString().slice(0, 7));
  }
  const decided = data.people.reduce((sum, p) => ({ ...sum, [p.decision || 'none']: (sum[p.decision || 'none'] || 0) + 1 }), {});

  return (
    <div className="bt-section">
      <div className="bt-toolbar">
        <div>
          <div className="bt-title-row">
            <h3>Đánh giá bảo mẫu &amp; giáo viên phụ trách</h3>
            {data.canEdit ? (
              <button
                type="button"
                className="page-help-button"
                aria-label="Hướng dẫn: đánh giá bảo mẫu"
                aria-haspopup="dialog"
                aria-expanded={dialog?.kind === 'guide'}
                title="Hướng dẫn: đánh giá bảo mẫu"
                onClick={() => setDialog({ kind: 'guide' })}
              >
                <span aria-hidden="true">?</span>
              </button>
            ) : null}
          </div>
          <p className="bt-muted">
            Mỗi người bắt đầu {data.baseScore} điểm, bị trừ theo từng lần vi phạm. {data.canEdit ? 'Quản lý bán trú quyết định tiếp tục hay ngưng hợp tác.' : 'Chỉ xem — Quản lý bán trú chấm điểm.'}
          </p>
        </div>
        <div className="bt-toolbar-actions">
          {data.schoolYears.length > 1 ? (
            <select aria-label="Năm học" value={data.schoolYear._id} onChange={(e) => { setSchoolYearId(e.target.value); setMonth(''); }}>
              {data.schoolYears.map((y) => <option key={y._id} value={y._id}>Năm học {y.name}</option>)}
            </select>
          ) : null}
          <select aria-label="Khoảng thời gian" value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">Cả năm học</option>
            {months.map((m) => <option key={m} value={m}>Tháng {Number(m.slice(5))}/{m.slice(0, 4)}</option>)}
          </select>
          <button type="button" className="bt-secondary" disabled={!data.people.length} onClick={() => { void exportEvalExcel(data); }}>Xuất Excel</button>
          {data.canEdit ? (
            <>
              <button type="button" className="bt-secondary" onClick={() => setDialog({ kind: 'criteria' })}>Tiêu chí</button>
              <button type="button" className="bt-primary" disabled={!data.criteria.length || !data.people.length} onClick={() => setDialog({ kind: 'add' })}>+ Ghi vi phạm</button>
            </>
          ) : null}
        </div>
      </div>

      <div className="bt-stat-row">
        <div className="bt-stat"><span>Người được đánh giá</span><strong>{data.people.length}</strong></div>
        <div className="bt-stat bt-stat-buddhist"><span>Tiếp tục</span><strong>{decided.continue || 0}</strong></div>
        <div className={`bt-stat${decided.stop ? ' bt-stat-warn' : ''}`}><span>Ngưng hợp tác</span><strong>{decided.stop || 0}</strong></div>
        <div className="bt-stat"><span>Chưa quyết định</span><strong>{decided.none || 0}</strong></div>
      </div>

      {data.people.length > 8 ? (
        <input type="search" className="bt-search" placeholder="Tìm người hoặc lớp bán trú…" aria-label="Tìm người được đánh giá" value={search} onChange={(e) => setSearch(e.target.value)} />
      ) : null}

      {data.people.length === 0 ? (
        <div className="bt-empty">Chưa có ai để đánh giá. Danh sách gồm bảo mẫu và giáo viên phụ trách có trong Phân công của các lớp bán trú năm học này.</div>
      ) : (
        <div className="bt-table-wrap">
          <table className="bt-table">
            <thead>
              <tr><th>#</th><th>Họ và tên</th><th>Số lần vi phạm</th><th>Tổng điểm trừ</th><th>Điểm thực tế</th><th>Đánh giá</th><th aria-label="Thao tác" /></tr>
            </thead>
            <tbody>
              {people.map((p, i) => (
                <tr key={p.userId} className={p.decision === 'stop' ? 'has-allergy' : ''}>
                  <td>{i + 1}</td>
                  <td><strong>{p.name}</strong>{p.staffKind ? <span className={`bt-staff-kind is-${p.staffKind}`}>{STAFF_KIND_LABELS[p.staffKind]}</span> : null}{p.classes.length ? <small>{p.classes.join(', ')}</small> : null}</td>
                  <td data-label="Số lần vi phạm">{Object.values(p.counts).reduce((a, b) => a + b, 0)}</td>
                  <td data-label="Tổng điểm trừ">{p.deduction ? `-${p.deduction}` : '0'}</td>
                  <td data-label="Điểm thực tế"><b className={p.score < 80 ? 'bt-warn-text' : ''}>{p.score}</b></td>
                  <td data-label="Đánh giá"><span className={`bt-decision bt-decision-${p.decision || 'none'}`}>{DECISION_LABELS[p.decision]}</span></td>
                  <td className="bt-row-actions">
                    <button type="button" onClick={() => setDialog({ kind: 'person', person: p })}>Chi tiết</button>
                    {data.canEdit && p.canScore ? <button type="button" onClick={() => setDialog({ kind: 'add', person: p })}>+ Vi phạm</button> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {dialog?.kind === 'add' ? (
        <AddEventDialog data={data} person={dialog.person} onClose={() => setDialog(null)} onDone={(t) => { setDialog(null); flash(t); }} />
      ) : null}
      {dialog?.kind === 'person' ? (
        <PersonDialog data={data} person={data.people.find((p) => p.userId === dialog.person.userId) || dialog.person} onClose={() => setDialog(null)} onToast={flash} />
      ) : null}
      {dialog?.kind === 'guide' && data.canEdit ? <BoardingEvalGuide onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'criteria' ? <CriteriaDialog data={data} onClose={() => setDialog(null)} onToast={flash} /> : null}
      {toast ? <div className="bt-toast" role="status">{toast}</div> : null}
    </div>
  );
}

function AddEventDialog({ data, person, onClose, onDone }) {
  const addEvent = useMutation(anyApi.boardingEval.addEvent);
  const [form, setForm] = useState({ userId: person?.userId || '', criterionId: '', date: todayVn(), count: 1, note: '' });
  const { fetchAccessToken } = useConvexAuth();
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const groups = groupsOf(data.criteria);
  const criterion = data.criteria.find((c) => c._id === form.criterionId);
  return (
    <BoardingModal
      title="Ghi vi phạm"
      subtitle="Điểm trừ = điểm của lỗi × số lần. Ghi chú giúp xem lại về sau."
      busy={busy}
      error={error}
      onClose={onClose}
      submitLabel={criterion ? `Ghi (trừ ${criterion.points * form.count} điểm)` : 'Ghi'}
      onSubmit={async () => {
        setBusy(true);
        setError('');
        let uploaded = null;
        let committed = false;
        try {
          // Hình minh chứng (không bắt buộc): staged private upload, kept only if the violation is saved.
          if (photo) uploaded = await uploadRegisterFile(fetchAccessToken, photo, 'boarding-eval');
          await addEvent({
            schoolYearId: data.schoolYear._id,
            userId: form.userId,
            criterionId: form.criterionId,
            date: form.date,
            count: Number(form.count),
            note: form.note,
            ...(uploaded
              ? { cleanupToken: uploaded.cleanupToken, driveFileId: uploaded.driveFileId, fileName: photo.name, fileSize: uploaded.fileSize || photo.size, driveChecksum: uploaded.driveChecksum }
              : {}),
          });
          committed = true;
          onDone('Đã ghi vi phạm.');
        } catch (err) {
          setError(messageFor(err));
        } finally {
          if (uploaded) await settleRegisterUpload(fetchAccessToken, uploaded.cleanupToken, committed);
          setBusy(false);
        }
      }}
    >
      <label className="bt-field">
        Người vi phạm (bảo mẫu / giáo viên phụ trách)
        <select required value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })}>
          <option value="">Chọn người…</option>
          {data.people.filter((p) => p.canScore).map((p) => <option key={p.userId} value={p.userId}>{p.name}{p.classes.length ? ` — ${p.classes.join(', ')}` : ''}</option>)}
        </select>
      </label>
      <label className="bt-field">
        Lỗi vi phạm
        <select required value={form.criterionId} onChange={(e) => setForm({ ...form, criterionId: e.target.value })}>
          <option value="">Chọn lỗi…</option>
          {groups.map((g) => (
            <optgroup key={g.name} label={g.name}>
              {g.items.map((c) => <option key={c._id} value={c._id}>{c.label} (-{c.points})</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="bt-inline-row">
        <label className="bt-field">
          Ngày
          <input type="date" required min={data.schoolYear.startDate} max={data.schoolYear.endDate} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </label>
        <label className="bt-field">
          Số lần
          <input type="number" min={1} max={20} required value={form.count} onChange={(e) => setForm({ ...form, count: Number(e.target.value) || 1 })} />
        </label>
      </div>
      <label className="bt-field">
        Ghi chú (không bắt buộc)
        <textarea rows={2} maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Ví dụ: phòng 7/6, giờ ngủ trưa" />
      </label>
      <label className="bt-field">
        Hình minh chứng (không bắt buộc, JPG/PNG tối đa 20 MB)
        <input
          type="file"
          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
          onChange={(e) => {
            const chosen = e.target.files?.[0] || null;
            if (chosen && (!/\.(jpe?g|png)$/i.test(chosen.name) || chosen.size > 20 * 1024 * 1024)) {
              setError('Chỉ nhận hình JPG hoặc PNG, tối đa 20 MB.');
              e.target.value = '';
              setPhoto(null);
              return;
            }
            setError('');
            setPhoto(chosen);
          }}
        />
      </label>
    </BoardingModal>
  );
}

function PersonDialog({ data, person, onClose, onToast }) {
  const { fetchAccessToken } = useConvexAuth();
  const events = useQuery(anyApi.boardingEval.personEvents, { schoolYearId: data.schoolYear._id, userId: person.userId });
  const removeEvent = useMutation(anyApi.boardingEval.removeEvent);
  const setReview = useMutation(anyApi.boardingEval.setReview);
  const [decision, setDecision] = useState(person.decision || '');
  const [comment, setComment] = useState(person.comment || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shown = (events || []).filter((e) => !data.month || e.date.startsWith(data.month));
  return (
    <BoardingModal
      title={person.name}
      subtitle={`${person.classes.join(', ') || 'Chưa phân công lớp'} · Điểm thực tế ${person.score}/${data.baseScore}${data.month ? ` (tháng ${Number(data.month.slice(5))})` : ''}`}
      wide
      busy={busy}
      error={error}
      onClose={onClose}
      submitLabel="Lưu nhận xét"
      onSubmit={data.canEdit ? async () => {
        setBusy(true);
        setError('');
        try {
          await setReview({ schoolYearId: data.schoolYear._id, userId: person.userId, decision, comment });
          onToast('Đã lưu nhận xét và quyết định.');
          onClose();
        } catch (err) {
          setError(messageFor(err));
        } finally {
          setBusy(false);
        }
      } : undefined}
    >
      <section className="bt-panel">
        <h4>Các lần vi phạm{data.month ? ` tháng ${Number(data.month.slice(5))}` : ' trong năm học'}</h4>
        {events === undefined ? <p className="bt-muted">Đang tải…</p> : shown.length === 0 ? <p className="bt-muted">Không có vi phạm nào.</p> : (
          <ul className="bt-eval-events">
            {shown.map((e) => (
              <li key={e._id}>
                <div>
                  <strong>{formatVnDate(e.date)} · {e.label}</strong>
                  <small>{e.group} · -{e.points}{e.count > 1 ? ` × ${e.count} lần` : ''}{e.createdByName ? ` · ghi bởi ${e.createdByName}` : ''}</small>
                  {e.note ? <small>{e.note}</small> : null}
                  {e.hasPhoto ? (
                    <button
                      type="button"
                      className="bt-link-button"
                      onClick={() => { void openBoardingEvalPhoto(fetchAccessToken, e._id, e.fileName).catch((err) => onToast(messageFor(err))); }}
                    >
                      Xem hình minh chứng
                    </button>
                  ) : null}
                </div>
                <b className="bt-warn-text">-{e.points * e.count}</b>
                {data.canEdit ? (
                  <button
                    type="button"
                    className="bt-danger"
                    onClick={async () => {
                      if (!window.confirm('Xóa lần vi phạm này? Điểm sẽ được cộng lại.')) return;
                      try {
                        await removeEvent({ eventId: e._id });
                        onToast('Đã xóa lần vi phạm.');
                      } catch (err) {
                        setError(messageFor(err));
                      }
                    }}
                  >
                    Xóa
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <fieldset className="bt-field">
        <legend>Đánh giá (Quản lý bán trú quyết định)</legend>
        <div className="bt-radio-row">
          {[['', 'Chưa quyết định'], ['continue', 'Tiếp tục'], ['stop', 'Ngưng hợp tác']].map(([value, label]) => (
            <label key={value || 'none'}>
              <input type="radio" name="decision" disabled={!data.canEdit} checked={decision === value} onChange={() => setDecision(value)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="bt-field">
        Nhận xét
        <textarea rows={4} maxLength={2000} disabled={!data.canEdit} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={data.canEdit ? 'Nhận xét chung về bảo mẫu trong năm học' : ''} />
      </label>
    </BoardingModal>
  );
}

function CriteriaDialog({ data, onClose, onToast }) {
  const save = useMutation(anyApi.boardingEval.saveCriterion);
  const remove = useMutation(anyApi.boardingEval.removeCriterion);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const groups = groupsOf(data.criteria);
  const submit = async () => {
    setError('');
    try {
      await save({ ...(editing._id ? { criterionId: editing._id } : {}), group: editing.group, label: editing.label, points: Number(editing.points) });
      setEditing(null);
      onToast('Đã lưu tiêu chí.');
    } catch (err) {
      setError(messageFor(err));
    }
  };
  return (
    <BoardingModal title="Tiêu chí đánh giá" subtitle="Sửa điểm trừ hoặc thêm lỗi mới. Các lần đã ghi giữ nguyên điểm lúc ghi." wide error={error} onClose={onClose}>
      {editing ? (
        <section className="bt-panel">
          <div className="bt-inline-row">
            <label className="bt-field">Nhóm<input list="bt-eval-groups" value={editing.group} onChange={(e) => setEditing({ ...editing, group: e.target.value })} /></label>
            <label className="bt-field">Điểm trừ<input type="number" min={1} max={100} value={editing.points} onChange={(e) => setEditing({ ...editing, points: e.target.value })} /></label>
          </div>
          <datalist id="bt-eval-groups">{groups.map((g) => <option key={g.name} value={g.name} />)}</datalist>
          <label className="bt-field">Nội dung lỗi<input maxLength={160} value={editing.label} onChange={(e) => setEditing({ ...editing, label: e.target.value })} /></label>
          <div className="bt-inline-row">
            <button type="button" className="bt-primary" onClick={submit}>Lưu tiêu chí</button>
            <button type="button" className="bt-secondary" onClick={() => setEditing(null)}>Hủy</button>
          </div>
        </section>
      ) : (
        <button type="button" className="bt-secondary" onClick={() => setEditing({ group: groups[0]?.name || '', label: '', points: 1 })}>+ Thêm lỗi</button>
      )}
      {groups.map((g) => (
        <section key={g.name} className="bt-panel">
          <h4>{g.name}</h4>
          <ul className="bt-eval-events">
            {g.items.map((c) => (
              <li key={c._id}>
                <div><strong>{c.label}</strong></div>
                <b className="bt-warn-text">-{c.points}</b>
                <button type="button" onClick={() => setEditing({ ...c })}>Sửa</button>
                <button
                  type="button"
                  className="bt-danger"
                  onClick={async () => {
                    if (!window.confirm(`Bỏ tiêu chí “${c.label}”? Các lần đã ghi vẫn giữ nguyên.`)) return;
                    try {
                      await remove({ criterionId: c._id });
                      onToast('Đã bỏ tiêu chí.');
                    } catch (err) {
                      setError(messageFor(err));
                    }
                  }}
                >
                  Bỏ
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </BoardingModal>
  );
}
