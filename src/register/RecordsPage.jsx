import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useConvexAuth } from '@convex-dev/auth/react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import ConfirmActionModal from '../lib/ConfirmActionModal';
import {
  REGISTER_FILE_ACCEPT,
  REGISTER_FILE_MAX,
  extractRegisterFields,
  openRecordFile,
  openRegisterFile,
  settleRegisterUpload,
  uploadRegisterFile,
} from './registerFiles.js';
import '../work/work.css';
import './register.css';

const TABS = [
  ['achievement', 'Thành tích'],
  ['minutes', 'Biên bản tập thể'],
  ['conference', 'Hội nghị viên chức và NLĐ'],
  ['documents', 'Công văn công khai'],
];
const LEVELS = ['Cấp trường', 'Cấp quận / huyện', 'Cấp thành phố / tỉnh', 'Cấp bộ', 'Cấp nhà nước'];
const SCAN_NOTE = 'Bản scan từ văn bản giấy có thể nhận dạng chữ không chính xác bằng PDF điện tử: hãy kiểm tra kỹ từng ô trước khi lưu.';

function dmy(ymd) {
  return ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '';
}

function fold(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

function RecordDialog({ category, schoolYear, years, record, onClose, onSaved }) {
  const { fetchAccessToken } = useConvexAuth();
  const create = useMutation(anyApi.publicRecords.create);
  const update = useMutation(anyApi.publicRecords.update);
  const achievement = category === 'achievement';
  const [form, setForm] = useState(() => ({
    schoolYear: schoolYear,
    title: record?.title || '',
    decisionNumber: record?.decisionNumber || '',
    decisionDate: record?.decisionDate || '',
    signer: record?.signer || '',
    awardLevel: record?.awardLevel || '',
    recipient: record?.recipient || '',
    note: record?.note || '',
  }));
  const [file, setFile] = useState(null);
  const [reading, setReading] = useState(false);
  const [method, setMethod] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const canAttach = !record?.hasFile;

  const pick = async (event) => {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (!chosen) return;
    if (chosen.size > REGISTER_FILE_MAX) {
      setError('Tệp lớn hơn 20 MB.');
      return;
    }
    setFile(chosen);
    setError('');
    setReading(true);
    try {
      const { method: how, fields } = await extractRegisterFields(fetchAccessToken, chosen);
      setMethod(how);
      setForm((prev) => ({
        ...prev,
        decisionNumber: prev.decisionNumber || fields.numberCode || '',
        decisionDate: prev.decisionDate || fields.issuedDate || '',
        signer: prev.signer || [fields.signer, fields.signerTitle].filter(Boolean).join(' – '),
        title: prev.title || [fields.docTypeName, fields.summary].filter(Boolean).join(': '),
      }));
    } catch {
      setMethod('');
    } finally {
      setReading(false);
    }
  };

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    let uploaded = null;
    let committed = false;
    try {
      if (file && canAttach) uploaded = await uploadRegisterFile(fetchAccessToken, file, 'records');
      const payload = {
        category,
        ...form,
        ...(uploaded
          ? { cleanupToken: uploaded.cleanupToken, driveFileId: uploaded.driveFileId, fileName: file.name, fileSize: uploaded.fileSize || file.size, driveChecksum: uploaded.driveChecksum }
          : {}),
      };
      if (record) await update({ recordId: record._id, ...payload });
      else await create(payload);
      committed = true;
      onSaved(record ? 'Đã lưu thay đổi.' : 'Đã thêm vào Hồ sơ công khai.');
    } catch (err) {
      setError(messageFor(err));
    } finally {
      if (uploaded) await settleRegisterUpload(fetchAccessToken, uploaded.cleanupToken, committed);
      setBusy(false);
    }
  };

  const label = TABS.find(([id]) => id === category)[1];
  return (
    <div className="work-modal-backdrop rg-modal-backdrop" role="presentation" onClick={busy ? undefined : onClose}>
      <section className="work-modal rg-modal" role="dialog" aria-modal="true" aria-labelledby="hs-dialog-title" onClick={(e) => e.stopPropagation()}>
        <h3 id="hs-dialog-title">{record ? 'Sửa hồ sơ' : `Thêm: ${label}`}</h3>
        <p className="work-modal-context">Mọi giáo viên, nhân viên xem được hồ sơ này.</p>
        <form className="rg-form" onSubmit={save}>
          {canAttach ? (
            <div className="rg-file">
              <label className="rg-file-pick">
                <input type="file" accept={REGISTER_FILE_ACCEPT} onChange={pick} disabled={busy || reading} />
                <span className="rg-file-button">{file ? 'Chọn tệp khác' : achievement ? 'Chọn ảnh / tệp minh chứng' : 'Chọn tệp'}</span>
                <span className="rg-file-name">{file ? file.name : 'Ảnh chụp bằng khen, giấy khen hoặc PDF, Word; tối đa 20 MB'}</span>
              </label>
              {reading ? <p className="rg-reading" role="status">Đang đọc tệp…</p> : null}
              {method && !reading ? <p className={`rg-method rg-method-${method}`}>Đã điền sẵn các ô đọc được, hãy kiểm tra lại.</p> : null}
              <p className="rg-note">{SCAN_NOTE}</p>
            </div>
          ) : (
            <p className="rg-muted">Đã có tệp: {record.fileName}</p>
          )}
          <div className="rg-grid">
            <label>
              Năm học
              <select value={form.schoolYear} onChange={set('schoolYear')}>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            {achievement ? (
              <label>
                Cấp khen thưởng
                <input list="hs-levels" maxLength={120} value={form.awardLevel} onChange={set('awardLevel')} />
                <datalist id="hs-levels">{LEVELS.map((l) => <option key={l} value={l} />)}</datalist>
              </label>
            ) : null}
            <label className="rg-wide">
              {achievement ? 'Nội dung khen thưởng (giấy khen, bằng khen…) *' : 'Tên hồ sơ *'}
              <textarea required rows={2} maxLength={300} value={form.title} onChange={set('title')} />
            </label>
            {achievement ? (
              <label className="rg-wide">
                Khen cho (tập thể trường, tổ, cá nhân)
                <input maxLength={300} value={form.recipient} onChange={set('recipient')} />
              </label>
            ) : null}
            <label>
              {achievement ? 'Quyết định số' : 'Số văn bản'}
              <input maxLength={60} value={form.decisionNumber} onChange={set('decisionNumber')} />
            </label>
            <label>
              Ngày
              <input type="date" value={form.decisionDate} onChange={set('decisionDate')} />
            </label>
            <label className="rg-wide">
              {achievement ? 'Người ký / cấp ký' : 'Người ký'}
              <input maxLength={200} value={form.signer} onChange={set('signer')} />
            </label>
            <label className="rg-wide">
              Ghi chú
              <input maxLength={1000} value={form.note} onChange={set('note')} />
            </label>
          </div>
          {error ? <p className="rg-error" role="alert">{error}</p> : null}
          <div className="work-modal-actions">
            <button type="button" className="work-ghost-button" onClick={onClose} disabled={busy}>Đóng</button>
            <button type="submit" className="work-primary-button" disabled={busy || reading}>{busy ? 'Đang lưu…' : record ? 'Lưu thay đổi' : 'Thêm'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

/**
 * Hồ sơ công khai: every staff member reads; văn thư (admin/mod) adds and edits.
 * convex/publicRecords.ts enforces both.
 */
export default function RecordsPage() {
  const { fetchAccessToken } = useConvexAuth();
  const yearsData = useQuery(anyApi.publicRecords.years);
  const [tab, setTab] = useState('achievement');
  const [schoolYear, setSchoolYear] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState('');
  const year = schoolYear || yearsData?.current || '';
  const data = useQuery(anyApi.publicRecords.list, year ? { category: tab, schoolYear: year } : 'skip');
  const remove = useMutation(anyApi.publicRecords.remove);
  const opening = useRef(false);

  useEffect(() => setSearch(''), [tab]);
  const rows = useMemo(() => {
    const q = fold(search.trim());
    return (data?.records || []).filter((row) => !q || fold(`${row.title} ${row.decisionNumber} ${row.signer} ${row.recipient} ${row.awardLevel} ${row.note}`).includes(q));
  }, [data, search]);

  if (yearsData === undefined || data === undefined) return <p className="rg-muted">Đang tải hồ sơ…</p>;
  const flash = (text) => {
    setToast(text);
    window.setTimeout(() => setToast(''), 3500);
  };
  const open = async (row) => {
    if (opening.current) return;
    opening.current = true;
    try {
      if (row.source === 'register') await openRegisterFile(fetchAccessToken, row._id, row.fileName);
      else await openRecordFile(fetchAccessToken, row._id, row.fileName);
    } catch {
      flash('Không mở được tệp. Vui lòng thử lại.');
    } finally {
      opening.current = false;
    }
  };
  const years = yearsData.years.includes(year) ? yearsData.years : [year, ...yearsData.years];
  const achievement = tab === 'achievement';
  const documents = tab === 'documents';

  return (
    <div className="rg-page">
      <div className="rg-tabs" role="tablist" aria-label="Hồ sơ công khai">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="rg-toolbar">
        <div>
          <h3>{TABS.find(([id]) => id === tab)[1]} · năm học {year}</h3>
          <p className="rg-muted">
            {documents ? 'Văn bản Văn thư đã bấm "Công khai" trong Sổ văn bản.' : `${rows.length} hồ sơ.`}
            {data.canWrite || documents ? '' : ' Văn thư cập nhật hồ sơ.'}
          </p>
        </div>
        <div className="rg-toolbar-actions">
          <select aria-label="Năm học" value={year} onChange={(e) => setSchoolYear(e.target.value)}>
            {years.map((y) => <option key={y} value={y}>Năm học {y}</option>)}
          </select>
          <input type="search" className="rg-search" placeholder="Tìm nội dung, số, người ký…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Tìm hồ sơ" />
          {data.canWrite && !documents ? <button type="button" className="rg-primary" onClick={() => setDialog({ kind: 'record' })}>+ Thêm hồ sơ</button> : null}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rg-empty">{data.records.length ? 'Không có hồ sơ nào khớp tìm kiếm.' : documents ? 'Chưa có văn bản công khai trong năm học này.' : 'Chưa có hồ sơ trong năm học này.'}</div>
      ) : (
        <div className="rg-table-wrap">
          <table className="rg-table">
            <thead>
              <tr>
                <th>Ngày</th>
                <th>{achievement ? 'Nội dung khen thưởng' : 'Tên hồ sơ'}</th>
                {achievement ? <th>Khen cho</th> : null}
                <th>Số</th>
                <th>Người ký</th>
                <th aria-label="Thao tác" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row._id}>
                  <td data-label="Ngày">{dmy(row.decisionDate)}</td>
                  <td data-label={achievement ? 'Nội dung' : 'Tên hồ sơ'} className="rg-summary">
                    {achievement && row.awardLevel ? <span className="rg-type">{row.awardLevel}</span> : null}
                    {row.title}
                    {row.note ? <small>{row.note}</small> : null}
                  </td>
                  {achievement ? <td data-label="Khen cho">{row.recipient}</td> : null}
                  <td data-label="Số">{row.decisionNumber}</td>
                  <td data-label="Người ký">{row.signer}</td>
                  <td className="rg-actions">
                    {row.hasFile ? <button type="button" onClick={() => void open(row)}>{achievement ? 'Xem minh chứng' : 'Xem tệp'}</button> : null}
                    {data.canWrite && row.source === 'record' ? (
                      <>
                        <button type="button" onClick={() => setDialog({ kind: 'record', record: row })}>Sửa</button>
                        <button type="button" className="rg-danger" onClick={() => setDialog({ kind: 'delete', record: row })}>Xóa</button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {dialog?.kind === 'record' ? (
        <RecordDialog
          category={tab}
          schoolYear={year}
          years={years}
          record={dialog.record}
          onClose={() => setDialog(null)}
          onSaved={(text) => { setDialog(null); flash(text); }}
        />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <ConfirmActionModal
          title="Xóa hồ sơ này?"
          description="Hồ sơ không còn hiện với giáo viên, nhân viên."
          confirmLabel="Xóa"
          tone="danger"
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            try {
              await remove({ recordId: dialog.record._id });
              flash('Đã xóa hồ sơ.');
            } catch (err) {
              flash(messageFor(err));
            }
            setDialog(null);
          }}
        />
      ) : null}
      {toast ? <div className="rg-toast" role="status">{toast}</div> : null}
    </div>
  );
}
