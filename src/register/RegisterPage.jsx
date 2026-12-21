import React, { useMemo, useRef, useState } from 'react';
import { useConvexAuth } from '@convex-dev/auth/react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import ConfirmActionModal from '../lib/ConfirmActionModal';
import {
  REGISTER_FILE_ACCEPT,
  REGISTER_FILE_MAX,
  extractRegisterFields,
  openRegisterFile,
  settleRegisterUpload,
  summarizeRegisterEntry,
  aiErrorText,
  uploadRegisterFile,
} from './registerFiles.js';
import '../work/work.css';
import './register.css';

const DIRECTIONS = [
  ['in', 'Văn bản đến'],
  ['out', 'Văn bản đi'],
];
const DOC_TYPES = ['Công văn', 'Kế hoạch', 'Quyết định', 'Thông báo', 'Báo cáo', 'Tờ trình', 'Giấy mời', 'Hướng dẫn', 'Biên bản', 'Nghị quyết', 'Quy chế', 'Quy định', 'Chương trình', 'Chỉ thị', 'Thông tư', 'Danh sách', 'Giấy xác nhận', 'Giấy giới thiệu'];
const SCAN_NOTE = 'Bản scan từ văn bản giấy có thể nhận dạng chữ không chính xác bằng PDF điện tử: hãy kiểm tra kỹ từng ô trước khi lưu.';

function todayVn() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function dmy(ymd) {
  return ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '';
}

function fold(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

function emptyForm(direction, nextSeq) {
  return {
    registerDate: todayVn(),
    numberCode: direction === 'out' && nextSeq ? `${nextSeq}/` : '',
    issuedDate: direction === 'out' ? todayVn() : '',
    issuer: '',
    docTypeName: '',
    summary: '',
    signer: '',
    signerTitle: '',
    recipient: '',
    copies: '',
    note: '',
  };
}

/** Excel in the Nghị định 30 layout (Phụ lục IV: sổ đăng ký văn bản đến / đi). */
async function exportRegisterExcel(direction, year, rows) {
  const XLSXS = await import('xlsx-js-style');
  const inBook = direction === 'in';
  const title = inBook ? `SỔ ĐĂNG KÝ VĂN BẢN ĐẾN NĂM ${year}` : `SỔ ĐĂNG KÝ VĂN BẢN ĐI NĂM ${year}`;
  const header = inBook
    ? ['Ngày đến', 'Số đến', 'Tác giả', 'Số, ký hiệu', 'Ngày tháng', 'Tên loại và trích yếu nội dung', 'Đơn vị hoặc người nhận', 'Ký nhận', 'Ghi chú']
    : ['Số, ký hiệu văn bản', 'Ngày tháng văn bản', 'Tên loại và trích yếu nội dung', 'Người ký', 'Nơi nhận văn bản', 'Đơn vị, người nhận bản lưu', 'Số lượng bản', 'Ngày chuyển', 'Ký nhận', 'Ghi chú'];
  const sorted = [...rows].sort((a, b) => a.seq - b.seq);
  const body = sorted.map((row) => {
    const typed = [row.docTypeName, row.summary].filter(Boolean).join(': ');
    return inBook
      ? [dmy(row.registerDate), row.seq, row.issuer, row.numberCode, dmy(row.issuedDate), typed, row.recipient, '', row.note]
      : [row.numberCode || String(row.seq), dmy(row.issuedDate || row.registerDate), typed, row.signer, row.recipient, '', row.copies ?? '', dmy(row.registerDate), '', row.note];
  });
  const aoa = [[title], [], header, header.map((_, i) => String(i + 1)), ...body];
  const sheet = XLSXS.utils.aoa_to_sheet(aoa);
  sheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: header.length - 1 } }];
  sheet['!cols'] = inBook
    ? [{ wch: 11 }, { wch: 8 }, { wch: 26 }, { wch: 18 }, { wch: 11 }, { wch: 50 }, { wch: 22 }, { wch: 10 }, { wch: 18 }]
    : [{ wch: 18 }, { wch: 11 }, { wch: 50 }, { wch: 20 }, { wch: 28 }, { wch: 18 }, { wch: 8 }, { wch: 11 }, { wch: 10 }, { wch: 18 }];
  const border = { style: 'thin', color: { rgb: '7A8A99' } };
  const box = { top: border, bottom: border, left: border, right: border };
  for (let r = 2; r < aoa.length; r += 1) {
    for (let c = 0; c < header.length; c += 1) {
      const ref = XLSXS.utils.encode_cell({ r, c });
      if (!sheet[ref]) sheet[ref] = { t: 's', v: '' };
      sheet[ref].s = {
        border: box,
        alignment: { wrapText: true, vertical: r < 4 ? 'center' : 'top', horizontal: r < 4 ? 'center' : 'left' },
        font: { name: 'Times New Roman', sz: 12, bold: r === 2, italic: r === 3 },
      };
    }
  }
  sheet.A1.s = { font: { name: 'Times New Roman', sz: 14, bold: true }, alignment: { horizontal: 'center' } };
  const book = XLSXS.utils.book_new();
  XLSXS.utils.book_append_sheet(book, sheet, inBook ? 'So van ban den' : 'So van ban di');
  XLSXS.writeFile(book, `so_van_ban_${inBook ? 'den' : 'di'}_${year}.xlsx`);
}

function EntryDialog({ direction, nextSeq, entry, onClose, onSaved, onSummarize = null }) {
  const { fetchAccessToken } = useConvexAuth();
  const create = useMutation(anyApi.officeRegister.create);
  const update = useMutation(anyApi.officeRegister.update);
  const inBook = direction === 'in';
  const [form, setForm] = useState(() =>
    entry
      ? {
          registerDate: entry.registerDate,
          numberCode: entry.numberCode,
          issuedDate: entry.issuedDate,
          issuer: entry.issuer,
          docTypeName: entry.docTypeName,
          summary: entry.summary,
          signer: entry.signer,
          signerTitle: entry.signerTitle,
          recipient: entry.recipient,
          copies: entry.copies ?? '',
          note: entry.note,
        }
      : emptyForm(direction, nextSeq),
  );
  const [file, setFile] = useState(null);
  const [reading, setReading] = useState(false);
  const [method, setMethod] = useState('');
  const [found, setFound] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const canAttach = !entry || !entry.hasFile;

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
      const result = await extractRegisterFields(fetchAccessToken, chosen);
      const f = result.fields;
      setMethod(result.method);
      setFound(f.found || []);
      setForm((prev) => ({
        ...prev,
        numberCode: f.numberCode || prev.numberCode,
        issuedDate: f.issuedDate || prev.issuedDate,
        issuer: inBook ? f.issuer || prev.issuer : prev.issuer,
        docTypeName: f.docTypeName || prev.docTypeName,
        summary: f.summary || prev.summary,
        signer: f.signer || prev.signer,
        signerTitle: f.signerTitle || prev.signerTitle,
        registerDate: !inBook && f.issuedDate ? f.issuedDate : prev.registerDate,
      }));
    } catch (err) {
      setMethod('');
      setError(`Không đọc được nội dung tệp (${messageFor(err)}). Vẫn có thể nhập tay và lưu kèm tệp.`);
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
    let savedId = '';
    try {
      if (file && canAttach) uploaded = await uploadRegisterFile(fetchAccessToken, file);
      const payload = {
        registerDate: form.registerDate,
        numberCode: form.numberCode,
        issuedDate: form.issuedDate,
        issuer: form.issuer,
        docTypeName: form.docTypeName,
        summary: form.summary,
        signer: form.signer,
        signerTitle: form.signerTitle,
        recipient: form.recipient,
        note: form.note,
        ...(form.copies === '' ? {} : { copies: Number(form.copies) }),
        ...(uploaded
          ? {
              cleanupToken: uploaded.cleanupToken,
              driveFileId: uploaded.driveFileId,
              fileName: file.name,
              fileSize: uploaded.fileSize || file.size,
              driveChecksum: uploaded.driveChecksum,
              ...(method ? { extractedBy: method } : {}),
            }
          : {}),
      };
      const result = entry ? await update({ entryId: entry._id, direction, ...payload }) : await create({ direction, ...payload });
      committed = true;
      savedId = entry ? entry._id : result.entryId;
      onSaved(entry ? 'Đã lưu thay đổi.' : `Đã vào sổ: số ${result.seq}/${result.year}.`);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      if (uploaded) await settleRegisterUpload(fetchAccessToken, uploaded.cleanupToken, committed);
      setBusy(false);
    }
    // Tóm tắt AI (góp ý tập huấn 2026-12-21): once the new file is kept, summarize it in the background.
    if (committed && uploaded && savedId) onSummarize?.(savedId);
  };

  const mark = (key) => (found.includes(key) ? ' rg-found' : '');
  return (
    <div className="work-modal-backdrop rg-modal-backdrop" role="presentation" onClick={busy ? undefined : onClose}>
      <section className="work-modal rg-modal" role="dialog" aria-modal="true" aria-labelledby="rg-dialog-title" onClick={(e) => e.stopPropagation()}>
        <h3 id="rg-dialog-title">{entry ? `Sửa: số ${entry.seq}/${entry.year}` : inBook ? 'Vào sổ văn bản đến' : 'Vào sổ văn bản đi'}</h3>
        <p className="work-modal-context">
          {entry ? 'Số trong sổ và năm giữ nguyên.' : `Số trong sổ sẽ là ${nextSeq} (tự cấp khi lưu).`}
        </p>
        <form className="rg-form" onSubmit={save}>
          {canAttach ? (
            <div className="rg-file">
              <label className="rg-file-pick">
                <input type="file" accept={REGISTER_FILE_ACCEPT} onChange={pick} disabled={busy || reading} />
                <span className="rg-file-button">{file ? 'Chọn tệp khác' : 'Chọn tệp văn bản'}</span>
                <span className="rg-file-name">{file ? file.name : 'PDF, Word (.docx) hoặc ảnh chụp JPG/PNG, tối đa 20 MB'}</span>
              </label>
              {reading ? <p className="rg-reading" role="status">Đang đọc văn bản…</p> : null}
              {method && !reading ? (
                <p className={`rg-method rg-method-${method}`}>
                  {method === 'ocr' ? 'Đã nhận dạng chữ từ bản scan / ảnh chụp.' : 'Đã đọc chữ từ văn bản điện tử.'} Các ô tô xanh được điền tự động, hãy kiểm tra lại.
                </p>
              ) : null}
              <p className="rg-note">{SCAN_NOTE}</p>
            </div>
          ) : (
            <p className="rg-muted">Đã có tệp: {entry.fileName}</p>
          )}
          <div className="rg-grid">
            <label>
              {inBook ? 'Ngày đến' : 'Ngày văn bản'}
              <input type="date" required value={form.registerDate} disabled={Boolean(entry)} onChange={set('registerDate')} />
            </label>
            <label className={mark('numberCode')}>
              Số, ký hiệu
              <input maxLength={60} value={form.numberCode} onChange={set('numberCode')} placeholder={inBook ? 'VD: 125/KH-PGDĐT' : `VD: ${nextSeq}/KH-THCSLVT`} />
            </label>
            {inBook ? (
              <label className={mark('issuedDate')}>
                Ngày tháng văn bản
                <input type="date" value={form.issuedDate} onChange={set('issuedDate')} />
              </label>
            ) : null}
            {inBook ? (
              <label className={`rg-wide${mark('issuer')}`}>
                Tác giả (cơ quan ban hành)
                <input maxLength={200} value={form.issuer} onChange={set('issuer')} />
              </label>
            ) : null}
            <label className={mark('docTypeName')}>
              Tên loại văn bản
              <input list="rg-doc-types" maxLength={60} value={form.docTypeName} onChange={set('docTypeName')} />
              <datalist id="rg-doc-types">{DOC_TYPES.map((name) => <option key={name} value={name} />)}</datalist>
            </label>
            <label className={`rg-wide${mark('summary')}`}>
              Trích yếu nội dung *
              <textarea required rows={3} maxLength={1000} value={form.summary} onChange={set('summary')} />
            </label>
            <label className={mark('signer')}>
              Người ký
              <input maxLength={120} value={form.signer} onChange={set('signer')} />
            </label>
            <label className={mark('signer')}>
              Chức vụ người ký
              <input maxLength={120} value={form.signerTitle} onChange={set('signerTitle')} />
            </label>
            <label className="rg-wide">
              {inBook ? 'Đơn vị hoặc người nhận (xử lý)' : 'Nơi nhận văn bản'}
              <input maxLength={500} value={form.recipient} onChange={set('recipient')} />
            </label>
            {!inBook ? (
              <label>
                Số lượng bản
                <input type="number" min={0} max={9999} value={form.copies} onChange={set('copies')} />
              </label>
            ) : null}
            <label className="rg-wide">
              Ghi chú
              <input maxLength={500} value={form.note} onChange={set('note')} />
            </label>
          </div>
          {error ? <p className="rg-error" role="alert">{error}</p> : null}
          <div className="work-modal-actions">
            <button type="button" className="work-ghost-button" onClick={onClose} disabled={busy}>Đóng</button>
            <button type="submit" className="work-primary-button" disabled={busy || reading}>{busy ? 'Đang lưu…' : entry ? 'Lưu thay đổi' : 'Vào sổ'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

/**
 * Sổ văn bản đến / đi. Văn thư (admin/mod) write; Ban giám hiệu read. convex/officeRegister.ts enforces it.
 */
/** Một nhóm chọn trong hộp Chia sẻ: ô tìm + danh sách tích chọn. */
function SharePicker({ title, items, selected, onToggle }) {
  const [q, setQ] = useState('');
  const shown = items.filter((item) => !q.trim() || fold(item.name).includes(fold(q.trim())));
  return (
    <fieldset className="rg-share-group">
      <legend>{title} <small>({selected.size} đã chọn)</small></legend>
      {items.length > 8 ? <input type="search" className="rg-search" placeholder="Tìm…" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Tìm ${title}`} /> : null}
      <div className="rg-share-list">
        {shown.map((item) => (
          <label key={item._id} className={selected.has(item._id) ? 'is-on' : undefined}>
            <input type="checkbox" checked={selected.has(item._id)} onChange={() => onToggle(item._id)} />
            {item.name}
          </label>
        ))}
        {!shown.length ? <span className="rg-muted">Không có kết quả.</span> : null}
      </div>
    </fieldset>
  );
}

/** Văn thư chia sẻ một văn bản cho cá nhân, Tổ chuyên môn, Phòng ban (góp ý tập huấn 2026-12-21). */
function ShareDialog({ entry, onClose, onSaved }) {
  const info = useQuery(anyApi.officeRegister.shareInfo, { entryId: entry._id });
  const setShares = useMutation(anyApi.officeRegister.setShares);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = picked || (info ? { user: new Set(info.userIds), department: new Set(info.departmentIds), unit: new Set(info.unitIds) } : null);
  const toggle = (type, id) => {
    const next = { user: new Set(current.user), department: new Set(current.department), unit: new Set(current.unit) };
    if (next[type].has(id)) next[type].delete(id);
    else next[type].add(id);
    setPicked(next);
  };
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await setShares({ entryId: entry._id, userIds: [...current.user], departmentIds: [...current.department], unitIds: [...current.unit] });
      const total = current.user.size + current.department.size + current.unit.size;
      onSaved(total ? `Đã chia sẻ văn bản số ${entry.seq}.` : `Đã thôi chia sẻ văn bản số ${entry.seq}.`);
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="work-modal-backdrop rg-modal-backdrop" role="presentation" onClick={busy ? undefined : onClose}>
      <section className="work-modal rg-modal" role="dialog" aria-modal="true" aria-labelledby="rg-share-title" onClick={(e) => e.stopPropagation()}>
        <h3 id="rg-share-title">Chia sẻ văn bản số {entry.seq}/{entry.year}</h3>
        <p className="work-modal-context">Người được chia sẻ (trực tiếp, qua Tổ chuyên môn hoặc Phòng ban) xem được văn bản và tệp đính kèm ở mục Sổ văn bản → Văn bản được chia sẻ.</p>
        {!current ? (
          <p className="rg-muted">Đang tải…</p>
        ) : (
          <div className="rg-share">
            <SharePicker title="Cá nhân" items={info.users} selected={current.user} onToggle={(id) => toggle('user', id)} />
            <SharePicker title="Tổ chuyên môn" items={info.departments} selected={current.department} onToggle={(id) => toggle('department', id)} />
            <SharePicker title="Phòng ban" items={info.units} selected={current.unit} onToggle={(id) => toggle('unit', id)} />
          </div>
        )}
        {error ? <p className="rg-error" role="alert">{error}</p> : null}
        <div className="work-modal-actions">
          <button type="button" className="work-ghost-button" onClick={onClose} disabled={busy}>Hủy</button>
          <button type="button" className="work-primary-button" onClick={() => void save()} disabled={busy || !current}>{busy ? 'Đang lưu…' : 'Lưu chia sẻ'}</button>
        </div>
      </section>
    </div>
  );
}

/** Người được chia sẻ (không thuộc Văn thư / BGH): chỉ thấy các văn bản được chia sẻ với mình. */
function SharedRegisterList() {
  const { fetchAccessToken } = useConvexAuth();
  const rows = useQuery(anyApi.officeRegister.sharedWithMe, {});
  const [toast, setToast] = useState('');
  if (rows === undefined) return <p className="rg-muted">Đang tải văn bản được chia sẻ…</p>;
  return (
    <div className="rg-page">
      <div className="rg-toolbar">
        <div>
          <h3>Văn bản được chia sẻ với tôi</h3>
          <p className="rg-muted">{rows.length} văn bản Văn thư đã chia sẻ cho bạn, Tổ chuyên môn hoặc Phòng ban của bạn.</p>
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="rg-empty">Chưa có văn bản nào được chia sẻ với bạn.</div>
      ) : (
        <div className="rg-table-wrap">
          <table className="rg-table">
            <thead>
              <tr><th>Sổ</th><th>Ngày</th><th>Số, ký hiệu</th><th>Tên loại và trích yếu</th><th>Người ký</th><th aria-label="Thao tác" /></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row._id}>
                  <td data-label="Sổ">{row.direction === 'in' ? 'Đến' : 'Đi'} · <b>{row.seq}</b></td>
                  <td data-label="Ngày">{dmy(row.registerDate)}</td>
                  <td data-label="Số, ký hiệu">{row.numberCode}</td>
                  <td data-label="Trích yếu" className="rg-summary">{row.docTypeName ? <span className="rg-type">{row.docTypeName}</span> : null}{row.summary}{row.aiSummary ? <p className="rg-ai-summary"><b>Tóm tắt AI</b> {row.aiSummary}</p> : null}</td>
                  <td data-label="Người ký">{row.signer}{row.signerTitle ? <small>{row.signerTitle}</small> : null}</td>
                  <td className="rg-actions">
                    {row.hasFile ? (
                      <button type="button" onClick={() => { void openRegisterFile(fetchAccessToken, row._id, row.fileName).catch(() => { setToast('Không mở được tệp. Vui lòng thử lại.'); window.setTimeout(() => setToast(''), 3500); }); }}>Xem tệp</button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {toast ? <div className="rg-toast" role="status">{toast}</div> : null}
    </div>
  );
}

export default function RegisterPage({ sharedOnly = false }) {
  return sharedOnly ? <SharedRegisterList /> : <RegisterBooks />;
}

function RegisterBooks() {
  const { fetchAccessToken } = useConvexAuth();
  const [direction, setDirection] = useState('in');
  const [year, setYear] = useState(new Date().getFullYear());
  const [search, setSearch] = useState('');
  const [month, setMonth] = useState('');
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState('');
  const data = useQuery(anyApi.officeRegister.list, { direction, year });
  const setPublic = useMutation(anyApi.officeRegister.setPublic);
  const remove = useMutation(anyApi.officeRegister.remove);
  const opening = useRef(false);
  const [summarizing, setSummarizing] = useState({});
  const summarize = async (entryId) => {
    setSummarizing((prev) => ({ ...prev, [entryId]: true }));
    flash('Đang tạo tóm tắt AI…');
    try {
      await summarizeRegisterEntry(fetchAccessToken, entryId);
      flash('Đã tạo tóm tắt AI.');
    } catch (err) {
      flash(aiErrorText(err));
    } finally {
      setSummarizing((prev) => ({ ...prev, [entryId]: false }));
    }
  };

  const rows = useMemo(() => {
    const q = fold(search.trim());
    return (data?.entries || []).filter(
      (row) =>
        (!month || row.registerDate.slice(5, 7) === month) &&
        (!q || fold(`${row.seq} ${row.numberCode} ${row.issuer} ${row.docTypeName} ${row.summary} ${row.signer} ${row.recipient}`).includes(q)),
    );
  }, [data, search, month]);

  const flash = (text) => {
    setToast(text);
    window.setTimeout(() => setToast(''), 3500);
  };
  const act = async (fn, text) => {
    try {
      await fn();
      if (text) flash(text);
    } catch (err) {
      flash(messageFor(err));
    }
  };
  const open = async (row) => {
    if (opening.current) return;
    opening.current = true;
    try {
      await openRegisterFile(fetchAccessToken, row._id, row.fileName);
    } catch {
      flash('Không mở được tệp. Vui lòng thử lại.');
    } finally {
      opening.current = false;
    }
  };

  if (data === undefined) return <p className="rg-muted">Đang tải sổ văn bản…</p>;
  const inBook = direction === 'in';

  return (
    <div className="rg-page">
      <div className="rg-tabs" role="tablist" aria-label="Sổ văn bản">
        {DIRECTIONS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={direction === id} className={direction === id ? 'is-active' : ''} onClick={() => { setDirection(id); setMonth(''); }}>
            {label}
          </button>
        ))}
      </div>

      <div className="rg-toolbar">
        <div>
          <h3>{inBook ? 'Sổ đăng ký văn bản đến' : 'Sổ đăng ký văn bản đi'} năm {year}</h3>
          <p className="rg-muted">
            {rows.length} văn bản · số tiếp theo: <b>{data.nextSeq}</b>
            {data.canWrite ? '' : ' · chỉ xem (Văn thư vào sổ)'}
          </p>
        </div>
        <div className="rg-toolbar-actions">
          <select aria-label="Năm" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {data.years.map((y) => <option key={y} value={y}>Năm {y}</option>)}
          </select>
          <select aria-label="Tháng" value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">Cả năm</option>
            {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => <option key={m} value={m}>Tháng {Number(m)}</option>)}
          </select>
          <input type="search" className="rg-search" placeholder="Tìm số, trích yếu, cơ quan…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Tìm văn bản" />
          <button type="button" className="rg-secondary" disabled={!rows.length} onClick={() => { void exportRegisterExcel(direction, year, rows); }}>Xuất Excel</button>
          {data.canWrite ? (
            <button type="button" className="rg-primary" onClick={() => setDialog({ kind: 'entry' })}>{inBook ? '+ Vào sổ văn bản đến' : '+ Vào sổ văn bản đi'}</button>
          ) : null}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rg-empty">{data.entries.length ? 'Không có văn bản nào khớp bộ lọc.' : `Chưa có văn bản ${inBook ? 'đến' : 'đi'} nào trong năm ${year}.`}</div>
      ) : (
        <div className="rg-table-wrap">
          <table className="rg-table">
            <thead>
              <tr>
                <th>Số</th>
                <th>{inBook ? 'Ngày đến' : 'Ngày'}</th>
                <th>Số, ký hiệu</th>
                {inBook ? <th>Tác giả</th> : null}
                <th>Tên loại và trích yếu</th>
                <th>Người ký</th>
                <th>{inBook ? 'Người nhận' : 'Nơi nhận'}</th>
                <th aria-label="Thao tác" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row._id}>
                  <td data-label="Số"><b>{row.seq}</b></td>
                  <td data-label={inBook ? 'Ngày đến' : 'Ngày'}>{dmy(row.registerDate)}</td>
                  <td data-label="Số, ký hiệu">{row.numberCode}{row.issuedDate && inBook ? <small>{dmy(row.issuedDate)}</small> : null}</td>
                  {inBook ? <td data-label="Tác giả">{row.issuer}</td> : null}
                  <td data-label="Trích yếu" className="rg-summary">
                    {row.docTypeName ? <span className="rg-type">{row.docTypeName}</span> : null}
                    {row.summary}
                    {row.isPublic ? <span className="rg-public">Công khai</span> : null}
                    {row.shareCount ? <span className="rg-shared">Đã chia sẻ ({row.shareCount})</span> : null}
                    {row.aiSummary ? <p className="rg-ai-summary"><b>Tóm tắt AI</b> {row.aiSummary}</p> : null}
                  </td>
                  <td data-label="Người ký">{row.signer}{row.signerTitle ? <small>{row.signerTitle}</small> : null}</td>
                  <td data-label={inBook ? 'Người nhận' : 'Nơi nhận'}>{row.recipient}</td>
                  <td className="rg-actions">
                    {row.hasFile ? <button type="button" onClick={() => void open(row)}>Xem tệp</button> : null}
                    {data.canWrite ? (
                      <>
                        <button type="button" onClick={() => setDialog({ kind: 'entry', entry: row })}>Sửa</button>
                        <button type="button" onClick={() => act(() => setPublic({ entryId: row._id, isPublic: !row.isPublic }), row.isPublic ? 'Đã thôi công khai.' : 'Đã công khai: văn bản hiện trong Hồ sơ công khai.')}>
                          {row.isPublic ? 'Thôi công khai' : 'Công khai'}
                        </button>
                        <button type="button" onClick={() => setDialog({ kind: 'share', entry: row })}>Chia sẻ</button>
                        {row.hasFile ? (
                          <button type="button" disabled={Boolean(summarizing[row._id])} onClick={() => { void summarize(row._id); }}>
                            {summarizing[row._id] ? 'Đang tóm tắt…' : row.aiSummary ? 'Tóm tắt lại' : 'Tóm tắt AI'}
                          </button>
                        ) : null}
                        <button type="button" className="rg-danger" onClick={() => setDialog({ kind: 'delete', entry: row })}>Xóa</button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {dialog?.kind === 'entry' ? (
        <EntryDialog
          direction={direction}
          nextSeq={data.nextSeq}
          entry={dialog.entry}
          onClose={() => setDialog(null)}
          onSaved={(text) => { setDialog(null); flash(text); }}
          onSummarize={(entryId) => { void summarize(entryId); }}
        />
      ) : null}
      {dialog?.kind === 'share' ? (
        <ShareDialog entry={dialog.entry} onClose={() => setDialog(null)} onSaved={(text) => { setDialog(null); flash(text); }} />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <ConfirmActionModal
          title={`Xóa văn bản số ${dialog.entry.seq}/${dialog.entry.year}?`}
          description="Văn bản bị gỡ khỏi sổ và khỏi Hồ sơ công khai. Số này không được cấp lại cho văn bản khác."
          confirmLabel="Xóa"
          tone="danger"
          onCancel={() => setDialog(null)}
          onConfirm={async () => { await act(() => remove({ entryId: dialog.entry._id }), 'Đã xóa khỏi sổ.'); setDialog(null); }}
        />
      ) : null}
      {toast ? <div className="rg-toast" role="status">{toast}</div> : null}
    </div>
  );
}
