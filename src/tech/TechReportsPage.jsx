import React, { useEffect, useState } from 'react';
import { useConvexAuth } from '@convex-dev/auth/react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import '../register/register.css';
import './tech.css';

const STATUS = { new: 'Mới', doing: 'Đang xử lý', done: 'Đã xử lý' };
const SOURCE = { screen: 'Trang bị lỗi', action: 'Thao tác bị lỗi', network: 'Máy chủ', background: 'Lỗi ngầm' };
const when = (ms) => new Date(ms).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });

function StatusButtons({ value, onChange, busy }) {
  return (
    <div className="tech-status" role="group" aria-label="Trạng thái">
      {Object.entries(STATUS).map(([id, label]) => (
        <button key={id} type="button" className={value === id ? 'is-active' : ''} aria-pressed={value === id} disabled={busy} onClick={() => value !== id && onChange(id)}>{label}</button>
      ))}
    </div>
  );
}

/** Screenshot of a report: private file, loaded only when asked for. */
function ReportPhoto({ reportId }) {
  const { fetchAccessToken } = useConvexAuth();
  const [state, setState] = useState({ url: '', text: '' });
  useEffect(() => () => { if (state.url) URL.revokeObjectURL(state.url); }, [state.url]);
  const load = async () => {
    setState({ url: '', text: 'Đang tải ảnh…' });
    try {
      const token = await fetchAccessToken({ forceRefreshToken: false });
      const response = await fetch(`/api/tech-reports/files/${encodeURIComponent(reportId)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error(String(response.status));
      setState({ url: URL.createObjectURL(await response.blob()), text: '' });
    } catch {
      setState({ url: '', text: 'Không mở được ảnh. Bấm để thử lại.' });
    }
  };
  if (state.url) return <img className="tech-report-photo" src={state.url} alt="Ảnh chụp màn hình người dùng gửi" />;
  return <button type="button" className="rg-secondary" onClick={() => void load()}>{state.text || 'Xem ảnh chụp màn hình'}</button>;
}

function ReportCard({ row }) {
  const save = useMutation(anyApi.techReports.setReport);
  const [note, setNote] = useState(row.note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setNote(row.note), [row.note]);
  const update = async (patch) => {
    setBusy(true);
    setError('');
    try {
      await save({ reportId: row._id, status: row.status, ...patch });
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className={`tech-card is-${row.status}`} data-focus-id={row._id}>
      <header>
        <span className={`tech-tag is-${row.kind}`}>{row.kind === 'bug' ? 'Báo lỗi' : 'Góp ý'}</span>
        <strong>{row.senderName}</strong>
        <small>{[row.senderDepartment, when(row.createdAt)].filter(Boolean).join(' · ')}</small>
      </header>
      <p className="tech-message">{row.message}</p>
      <small>Trang: {row.pageTitle || row.path} ({row.path}) · {[row.device, row.screen].filter(Boolean).join(' · ')}</small>
      {row.fileName ? <ReportPhoto reportId={row._id} /> : null}
      <label className="tech-note">
        Ghi chú của mình
        <textarea rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Chỉ Super Admin thấy" />
      </label>
      {note !== row.note ? <button type="button" className="rg-secondary" disabled={busy} onClick={() => void update({ note })}>Lưu ghi chú</button> : null}
      <StatusButtons value={row.status} busy={busy} onChange={(status) => void update({ status })} />
      {error ? <p className="rg-error" role="alert">{error}</p> : null}
    </article>
  );
}

function ErrorCard({ row }) {
  const save = useMutation(anyApi.techReports.setError);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <article className={`tech-card is-${row.status}`}>
      <header>
        <span className="tech-tag is-error">{SOURCE[row.source] || row.source}</span>
        <strong>{row.count} lần</strong>
        <small>Gần nhất {when(row.lastAt)}, {row.lastUserName}</small>
      </header>
      <p className="tech-message">{row.message}{row.where ? ` — ${row.where}` : ''}</p>
      <small>Trang: {row.path || '—'} · {row.device}</small>
      <details>
        <summary>Chi tiết kỹ thuật</summary>
        <p>Lần đầu: {when(row.firstAt)}</p>
        <p>Bản web: {row.build || '—'}</p>
        {row.requestId ? <p>Mã yêu cầu: {row.requestId}</p> : null}
        {row.stack ? <pre>{row.stack}</pre> : null}
      </details>
      <StatusButtons
        value={row.status}
        busy={busy}
        onChange={async (status) => {
          setBusy(true);
          setError('');
          try {
            await save({ errorId: row._id, status });
          } catch (err) {
            setError(messageFor(err));
          } finally {
            setBusy(false);
          }
        }}
      />
      {error ? <p className="rg-error" role="alert">{error}</p> : null}
    </article>
  );
}

/** Góp ý kỹ thuật (owner 2026-12-22): Super Admin only (convex/techReports.ts). */
export default function TechReportsPage({ counts }) {
  const [tab, setTab] = useState('reports');
  const [status, setStatus] = useState('new');
  const args = status === 'all' ? {} : { status };
  const reports = useQuery(anyApi.techReports.listReports, tab === 'reports' ? args : 'skip');
  const errors = useQuery(anyApi.techReports.listErrors, tab === 'errors' ? args : 'skip');
  const rows = tab === 'reports' ? reports : errors;
  return (
    <div className="rg-page tech-page">
      <p className="rg-muted">Chỉ Super Admin thấy mục này. Thầy cô gửi bằng nút con bọ ở góc trên bên phải; lỗi hệ thống được ghi tự động.</p>
      <div className="rg-tabs" role="group" aria-label="Loại">
        <button type="button" className={tab === 'reports' ? 'is-active' : ''} aria-pressed={tab === 'reports'} onClick={() => setTab('reports')}>Góp ý{counts?.newCount ? ` (${counts.newCount})` : ''}</button>
        <button type="button" className={tab === 'errors' ? 'is-active' : ''} aria-pressed={tab === 'errors'} onClick={() => setTab('errors')}>Log lỗi{counts?.errorCount ? ` (${counts.errorCount})` : ''}</button>
      </div>
      <label className="tech-filter">
        Trạng thái
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          {Object.entries(STATUS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          <option value="all">Tất cả</option>
        </select>
      </label>
      {rows === undefined ? <p className="rg-muted">Đang tải…</p> : null}
      {rows?.length === 0 ? <div className="rg-empty">{tab === 'reports' ? 'Không có góp ý nào ở trạng thái này.' : 'Không có lỗi nào ở trạng thái này.'}</div> : null}
      <div className="tech-list">
        {(rows || []).map((row) => (tab === 'reports' ? <ReportCard key={row._id} row={row} /> : <ErrorCard key={row._id} row={row} />))}
      </div>
      {rows?.length === 200 ? <p className="rg-muted">Đang hiện 200 mục gần nhất.</p> : null}
    </div>
  );
}
