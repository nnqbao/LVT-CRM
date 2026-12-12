import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import ConfirmActionModal from '../lib/ConfirmActionModal';
import { feedbackPublicUrl } from './feedbackRoute.js';
import './feedback.css';

const TABS = [
  ['teacher', 'Góp ý từ giáo viên'],
  ['parent', 'Góp ý từ phụ huynh'],
];
const STATUS_LABELS = { new: 'Mới', seen: 'Đã xem', done: 'Đã xử lý' };

function formatDateTime(ms) {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(ms));
}

function Stars({ value, size = 'md' }) {
  return (
    <span className={`gy-stars gy-stars-${size}`} aria-label={`${value} sao`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} aria-hidden="true" className={n <= value ? 'is-on' : ''}>★</span>
      ))}
    </span>
  );
}

/** Excel of the entries shown (text cells only, no identifiers). */
async function exportFeedbackExcel(label, rows) {
  const XLSXS = await import('xlsx-js-style');
  const aoa = [
    [label],
    [],
    ['STT', 'Thời gian', 'Số sao', 'Nội dung', 'Trạng thái'],
    ...rows.map((row, index) => [index + 1, formatDateTime(row.createdAt), row.rating, row.text, STATUS_LABELS[row.status] || row.status]),
  ];
  const sheet = XLSXS.utils.aoa_to_sheet(aoa);
  sheet['!cols'] = [{ wch: 6 }, { wch: 18 }, { wch: 8 }, { wch: 80 }, { wch: 12 }];
  for (let c = 0; c < 5; c += 1) {
    const cell = sheet[XLSXS.utils.encode_cell({ r: 2, c })];
    if (cell) cell.s = { font: { bold: true }, fill: { fgColor: { rgb: 'E8F1F7' } } };
  }
  rows.forEach((_, index) => {
    const cell = sheet[XLSXS.utils.encode_cell({ r: index + 3, c: 3 })];
    if (cell) cell.s = { alignment: { wrapText: true, vertical: 'top' } };
  });
  if (sheet.A1) sheet.A1.s = { font: { bold: true, sz: 14 } };
  const book = XLSXS.utils.book_new();
  XLSXS.utils.book_append_sheet(book, sheet, 'Gop y');
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  XLSXS.writeFile(book, `gop_y_${label.includes('phụ huynh') ? 'phu_huynh' : 'giao_vien'}_${stamp}.xlsx`);
}

function LinkPanel({ link, onToast }) {
  const rotate = useMutation(anyApi.feedback.rotateLink);
  const setPaused = useMutation(anyApi.feedback.setPaused);
  const [qr, setQr] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef(null);
  const url = link.token ? feedbackPublicUrl(link.token) : '';

  useEffect(() => {
    let alive = true;
    setQr('');
    if (!url) return undefined;
    import('qrcode')
      .then((QR) => QR.toDataURL(url, { margin: 1, width: 360, errorCorrectionLevel: 'M' }))
      .then((data) => { if (alive) setQr(data); })
      .catch(() => {});
    return () => { alive = false; };
  }, [url]);

  const copy = async () => {
    inputRef.current?.select();
    try {
      await navigator.clipboard.writeText(url);
      onToast('Đã sao chép link.');
    } catch {
      onToast('Link đã được chọn: nhấn giữ hoặc Ctrl+C để sao chép.');
    }
  };
  const run = async (fn, text) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      onToast(text);
      return true;
    } catch (err) {
      setError(messageFor(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="gy-link">
      <div className="gy-link-main">
        <div className="gy-link-head">
          <h3>Link góp ý công khai</h3>
          <span className={`gy-pill ${link.paused ? 'is-paused' : 'is-open'}`}>{link.paused ? 'Đang tạm dừng' : 'Đang nhận góp ý'}</span>
        </div>
        <p className="gy-muted">
          Gửi link hoặc mã QR này cho {link.audience === 'parent' ? 'phụ huynh' : 'giáo viên'}. Không cần đăng nhập; góp ý hoàn toàn ẩn danh (1–5 sao và tối đa 2.000 ký tự).
        </p>
        <div className="gy-link-row">
          <input ref={inputRef} readOnly value={url || 'Đang tạo link…'} aria-label="Link góp ý" onFocus={(e) => e.target.select()} />
          <button type="button" className="gy-primary" onClick={copy} disabled={!url}>Sao chép</button>
        </div>
        <div className="gy-link-actions">
          {qr ? <a className="gy-secondary" href={qr} download={`ma_qr_gop_y_${link.audience === 'parent' ? 'phu_huynh' : 'giao_vien'}.png`}>Tải mã QR</a> : null}
          <button type="button" className="gy-secondary" disabled={busy || !url} onClick={() => run(() => setPaused({ audience: link.audience, paused: !link.paused }), link.paused ? 'Đã mở lại nhận góp ý.' : 'Đã tạm dừng nhận góp ý.')}>
            {link.paused ? 'Mở lại nhận góp ý' : 'Tạm dừng nhận góp ý'}
          </button>
          <button type="button" className="gy-secondary" disabled={busy} onClick={() => { setError(''); setConfirm(true); }}>Tạo link mới</button>
        </div>
        {error ? <p className="gy-error" role="alert">{error}</p> : null}
      </div>
      {qr ? <img className="gy-qr" src={qr} alt="Mã QR của link góp ý" width="160" height="160" /> : null}
      {confirm ? (
        <ConfirmActionModal
          title="Tạo link mới?"
          description="Link và mã QR cũ ngừng hoạt động ngay. Các góp ý đã nhận vẫn giữ nguyên."
          confirmLabel="Tạo link mới"
          tone="danger"
          pending={busy}
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            if (await run(() => rotate({ audience: link.audience }), 'Đã tạo link mới. Link cũ không còn dùng được.')) setConfirm(false);
          }}
        />
      ) : null}
    </section>
  );
}

function EntriesPanel({ audience, label, onToast }) {
  const [month, setMonth] = useState('');
  const [rating, setRating] = useState(0);
  const [status, setStatus] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const data = useQuery(anyApi.feedback.entries, { audience, ...(month ? { month } : {}) });
  const setEntryStatus = useMutation(anyApi.feedback.setStatus);
  const setHidden = useMutation(anyApi.feedback.setHidden);
  const markAllSeen = useMutation(anyApi.feedback.markAllSeen);

  const rows = useMemo(
    () =>
      (data?.entries || []).filter(
        (row) => (showHidden ? row.hidden : !row.hidden) && (!rating || row.rating === rating) && (!status || row.status === status),
      ),
    [data, showHidden, rating, status],
  );
  if (data === undefined) return <p className="gy-muted">Đang tải góp ý…</p>;
  const act = async (fn, text) => {
    try {
      await fn();
      if (text) onToast(text);
    } catch (err) {
      onToast(messageFor(err));
    }
  };
  const max = Math.max(1, ...data.stats.stars);

  return (
    <section className="gy-entries">
      <div className="gy-stat-row">
        <div className="gy-stat"><span>Góp ý</span><strong>{data.stats.total}</strong></div>
        <div className="gy-stat"><span>Điểm trung bình</span><strong>{data.stats.total ? data.stats.average.toFixed(1) : '—'}</strong>{data.stats.total ? <Stars value={Math.round(data.stats.average)} size="sm" /> : null}</div>
        <div className={`gy-stat${data.stats.new ? ' is-new' : ''}`}><span>Chưa xem</span><strong>{data.stats.new}</strong></div>
        <div className="gy-stat"><span>Đã xử lý</span><strong>{data.stats.done}</strong></div>
        <div className="gy-histogram" aria-label="Số góp ý theo số sao">
          {[5, 4, 3, 2, 1].map((n) => (
            <button key={n} type="button" className={rating === n ? 'is-active' : ''} onClick={() => setRating(rating === n ? 0 : n)} title={`Lọc ${n} sao`}>
              <span>{n}★</span>
              <span className="gy-bar"><span style={{ width: `${(data.stats.stars[n - 1] / max) * 100}%` }} /></span>
              <b>{data.stats.stars[n - 1]}</b>
            </button>
          ))}
        </div>
      </div>

      <div className="gy-toolbar">
        <select aria-label="Khoảng thời gian" value={month} onChange={(e) => setMonth(e.target.value)}>
          <option value="">Mọi thời gian</option>
          {data.months.map((m) => <option key={m} value={m}>Tháng {Number(m.slice(5))}/{m.slice(0, 4)}</option>)}
        </select>
        <select aria-label="Số sao" value={rating} onChange={(e) => setRating(Number(e.target.value))}>
          <option value={0}>Mọi số sao</option>
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} sao</option>)}
        </select>
        <select aria-label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Mọi trạng thái</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="gy-check"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> Góp ý đã ẩn ({data.stats.hidden})</label>
        <span className="gy-toolbar-spacer" />
        <button type="button" className="gy-secondary" disabled={!data.stats.new} onClick={() => act(() => markAllSeen({ audience }), 'Đã đánh dấu tất cả là đã xem.')}>Đánh dấu tất cả đã xem</button>
        <button type="button" className="gy-secondary" disabled={!rows.length} onClick={() => { void exportFeedbackExcel(label, rows); }}>Xuất Excel</button>
      </div>

      {rows.length === 0 ? (
        <div className="gy-empty">{data.stats.total || data.stats.hidden ? 'Không có góp ý nào khớp bộ lọc.' : 'Chưa có góp ý nào. Hãy gửi link phía trên cho mọi người.'}</div>
      ) : (
        <ul className="gy-list">
          {rows.map((row) => (
            <li key={row._id} className={`gy-item gy-item-${row.status}${row.hidden ? ' is-hidden' : ''}`}>
              <div className="gy-item-head">
                <Stars value={row.rating} />
                <span className={`gy-status gy-status-${row.status}`}>{STATUS_LABELS[row.status]}</span>
                <time>{formatDateTime(row.createdAt)}</time>
              </div>
              {row.text ? <p className="gy-text">{row.text}</p> : <p className="gy-muted">(Chỉ chấm sao, không ghi nội dung)</p>}
              <div className="gy-item-actions">
                {row.hidden ? (
                  <button type="button" onClick={() => act(() => setHidden({ entryId: row._id, hidden: false }), 'Đã hiện lại góp ý.')}>Hiện lại</button>
                ) : (
                  <>
                    {row.status !== 'seen' ? <button type="button" onClick={() => act(() => setEntryStatus({ entryId: row._id, status: 'seen' }))}>Đã xem</button> : null}
                    {row.status !== 'done' ? <button type="button" onClick={() => act(() => setEntryStatus({ entryId: row._id, status: 'done' }))}>Đã xử lý</button> : null}
                    <button type="button" className="gy-danger" onClick={() => act(() => setHidden({ entryId: row._id, hidden: true }), 'Đã ẩn góp ý.')}>Ẩn (rác)</button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Menu Góp ý. Ban giám hiệu (4–5★): links + entries; Administrator: links only.
 * convex/feedback.ts enforces both (FEEDBACK_FORBIDDEN).
 */
export default function FeedbackPage() {
  const access = useQuery(anyApi.feedback.access);
  const links = useQuery(anyApi.feedback.links, access?.canManageLinks ? {} : 'skip');
  const bell = useQuery(anyApi.feedback.bell, access?.canRead ? {} : 'skip');
  const ensureLinks = useMutation(anyApi.feedback.ensureLinks);
  const [tab, setTab] = useState('teacher');
  const [toast, setToast] = useState('');
  const ensured = useRef(false);

  useEffect(() => {
    if (links && links.some((link) => !link.token) && !ensured.current) {
      ensured.current = true;
      void ensureLinks({}).catch(() => {});
    }
  }, [links, ensureLinks]);

  if (access === undefined || (access.canManageLinks && links === undefined)) return <p className="gy-muted">Đang tải…</p>;
  if (!access.canSeeMenu) return <p className="gy-muted">Bạn không có quyền xem menu này.</p>;
  const flash = (text) => {
    setToast(text);
    window.setTimeout(() => setToast(''), 3500);
  };
  const newBy = (audience) => (bell?.items || []).filter((item) => item.audience === audience).length;
  const link = links?.find((item) => item.audience === tab);
  const label = TABS.find(([id]) => id === tab)[1];

  return (
    <div className="gy-page">
      <div className="gy-tabs" role="tablist" aria-label="Góp ý">
        {TABS.map(([id, text]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>
            {text}
            {access.canRead && newBy(id) ? <span className="gy-tab-badge">{newBy(id)}</span> : null}
          </button>
        ))}
      </div>
      {link ? <LinkPanel key={tab} link={link} onToast={flash} /> : null}
      {access.canRead ? (
        <EntriesPanel key={`e-${tab}`} audience={tab} label={label} onToast={flash} />
      ) : (
        <div className="gy-empty">Chỉ Ban giám hiệu xem được nội dung góp ý. Administrator quản lý và chia sẻ link.</div>
      )}
      {toast ? <div className="gy-toast" role="status">{toast}</div> : null}
    </div>
  );
}
