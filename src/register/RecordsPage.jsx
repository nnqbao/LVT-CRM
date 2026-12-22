import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useConvexAuth } from '@convex-dev/auth/react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import { openRegisterFile } from './registerFiles.js';
import '../work/work.css';
import './register.css';

/**
 * Hồ sơ công khai (góp ý tập huấn 2026-12-21): only Sổ văn bản entries marked Công khai. A văn thư puts
 * them in tabs with "Thêm hồ sơ" (from the tab it was pressed in); the rest stay in "Chưa phân loại",
 * the fixed leftmost tab. Nothing new is created here.
 */
const UNSORTED_TAB = ['unsorted', 'Chưa phân loại'];

function dmy(ymd) {
  return ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '';
}

function fold(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

/** "Thêm hồ sơ": pick Công khai entries of this school year into the current tab. */
function AddFromRegisterDialog({ category, categoryName, schoolYear, onClose, onDone }) {
  const rows = useQuery(anyApi.publicRecords.candidates, { category, schoolYear });
  const assign = useMutation(anyApi.publicRecords.assignToCategory);
  const [picked, setPicked] = useState([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const visible = (rows || []).filter((row) => !q.trim() || fold(`${row.label} ${row.title}`).includes(fold(q.trim())));
  return (
    <div className="work-modal-backdrop rg-modal-backdrop" role="presentation" onClick={busy ? undefined : onClose}>
      <section className="work-modal rg-modal" role="dialog" aria-modal="true" aria-labelledby="rc-add-title" onClick={(e) => e.stopPropagation()}>
        <h3 id="rc-add-title">Thêm hồ sơ vào “{categoryName}”</h3>
        <p className="work-modal-context">Chọn văn bản đã bật Công khai trong Sổ văn bản (năm học {schoolYear}). Muốn thêm văn bản mới, hãy vào sổ ở menu Sổ văn bản rồi bấm Công khai.</p>
        <input type="search" className="rg-search" placeholder="Tìm số, trích yếu…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm văn bản" />
        {rows === undefined ? (
          <p className="rg-muted">Đang tải…</p>
        ) : visible.length === 0 ? (
          <div className="rg-empty">{rows.length ? 'Không có văn bản khớp tìm kiếm.' : 'Không còn văn bản Công khai nào để thêm vào tab này.'}</div>
        ) : (
          <ul className="rc-pick-list">
            {visible.map((row) => (
              <li key={row._id}>
                <label>
                  <input type="checkbox" checked={picked.includes(row._id)} onChange={(e) => setPicked((ids) => (e.target.checked ? [...ids, row._id] : ids.filter((id) => id !== row._id)))} />
                  <span>
                    <b>{row.label}</b> {row.title}
                    <small>Đang ở: {row.currentTab}</small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {error ? <p className="rg-error" role="alert">{error}</p> : null}
        <div className="work-modal-actions">
          <button type="button" className="work-ghost-button" onClick={onClose} disabled={busy}>Hủy</button>
          <button
            type="button"
            className="work-primary-button"
            disabled={busy || !picked.length}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await assign({ category, entryIds: picked });
                onDone(`Đã thêm ${picked.length} hồ sơ vào “${categoryName}”.`);
              } catch (err) {
                setError(messageFor(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Đang thêm…' : `Thêm ${picked.length || ''} hồ sơ`}
          </button>
        </div>
      </section>
    </div>
  );
}

/** Văn thư quản lý các tab (góp ý tập huấn 2026-12-21): thêm, đổi tên, đổi thứ tự, xoá tab trống. */
function CategoryDialog({ categories, onClose, onToast }) {
  const createCategory = useMutation(anyApi.publicRecords.createCategory);
  const renameCategory = useMutation(anyApi.publicRecords.renameCategory);
  const moveCategory = useMutation(anyApi.publicRecords.moveCategory);
  const removeCategory = useMutation(anyApi.publicRecords.removeCategory);
  const [names, setNames] = useState({});
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn, text) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      if (text) onToast(text);
      return true;
    } catch (err) {
      setError(messageFor(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="work-modal-backdrop rg-modal-backdrop" role="presentation" onClick={busy ? undefined : onClose}>
      <section className="work-modal rg-modal" role="dialog" aria-modal="true" aria-labelledby="rc-cat-title" onClick={(e) => e.stopPropagation()}>
        <h3 id="rc-cat-title">Quản lý tab hồ sơ</h3>
        <p className="work-modal-context">Thêm tab mới, đổi tên, đổi thứ tự. Xoá tab thì hồ sơ trong tab tự chuyển sang “Chưa phân loại”. Tab “Chưa phân loại” luôn ở bên trái và không xoá được.</p>
        <ul className="rc-cat-list">
          {categories.map((cat, index) => {
            const value = names[cat.key] ?? cat.name;
            return (
              <li key={cat.key}>
                <input aria-label={`Tên tab ${cat.name}`} maxLength={80} value={value} onChange={(e) => setNames((prev) => ({ ...prev, [cat.key]: e.target.value }))} />
                <button type="button" className="rg-secondary" disabled={busy || !value.trim() || value.trim() === cat.name} onClick={() => run(() => renameCategory({ key: cat.key, name: value }), 'Đã đổi tên tab.')}>Lưu tên</button>
                <button type="button" className="rg-secondary" aria-label="Lên" disabled={busy || index === 0} onClick={() => run(() => moveCategory({ key: cat.key, delta: -1 }))}>↑</button>
                <button type="button" className="rg-secondary" aria-label="Xuống" disabled={busy || index === categories.length - 1} onClick={() => run(() => moveCategory({ key: cat.key, delta: 1 }))}>↓</button>
                <button
                  type="button"
                  className="rg-secondary rg-danger"
                  disabled={busy}
                  onClick={() => { if (window.confirm(`Xoá tab “${cat.name}”? Hồ sơ trong tab sẽ chuyển sang “Chưa phân loại”.`)) void run(() => removeCategory({ key: cat.key }), 'Đã xoá tab.'); }}
                >
                  Xoá
                </button>
              </li>
            );
          })}
        </ul>
        <form
          className="rc-cat-new"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run(() => createCategory({ name: newName }), 'Đã thêm tab.')) setNewName('');
          }}
        >
          <input placeholder="Tên tab mới, ví dụ: Kế hoạch năm học" maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="Tên tab mới" />
          <button type="submit" className="rg-primary" disabled={busy || !newName.trim()}>+ Thêm tab</button>
        </form>
        {error ? <p className="rg-error" role="alert">{error}</p> : null}
        <div className="work-modal-actions">
          <button type="button" className="work-ghost-button" onClick={onClose} disabled={busy}>Đóng</button>
        </div>
      </section>
    </div>
  );
}

export default function RecordsPage() {
  const { fetchAccessToken } = useConvexAuth();
  const yearsData = useQuery(anyApi.publicRecords.years);
  const categoryData = useQuery(anyApi.publicRecords.categories);
  const unassign = useMutation(anyApi.publicRecords.unassign);
  const tabs = [UNSORTED_TAB, ...(categoryData?.categories || []).map((c) => [c.key, c.name])];
  const [chosenTab, setTab] = useState('');
  const tab = tabs.some(([id]) => id === chosenTab) ? chosenTab : UNSORTED_TAB[0];
  const [schoolYear, setSchoolYear] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState('');
  const year = schoolYear || yearsData?.current || '';
  const data = useQuery(anyApi.publicRecords.list, year && categoryData ? { category: tab, schoolYear: year } : 'skip');
  const opening = useRef(false);

  useEffect(() => setSearch(''), [tab]);
  const rows = useMemo(() => {
    const q = fold(search.trim());
    return (data?.records || []).filter((row) => !q || fold(`${row.title} ${row.decisionNumber} ${row.signer} ${row.issuer} ${row.aiSummary}`).includes(q));
  }, [data, search]);

  if (yearsData === undefined || categoryData === undefined || data === undefined) return <p className="rg-muted">Đang tải hồ sơ…</p>;
  const flash = (text) => {
    setToast(text);
    window.setTimeout(() => setToast(''), 3500);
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
  const years = yearsData.years.includes(year) ? yearsData.years : [year, ...yearsData.years];
  const unsorted = tab === UNSORTED_TAB[0];
  const tabName = tabs.find(([id]) => id === tab)?.[1] || '';

  return (
    <div className="rg-page">
      <div className="rg-tabs" role="tablist" aria-label="Hồ sơ công khai">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="rg-toolbar">
        <div>
          <h3>{tabName} · năm học {year}</h3>
          <p className="rg-muted">
            {rows.length} hồ sơ.{' '}
            {unsorted ? 'Văn bản đã bật Công khai trong Sổ văn bản nhưng chưa đưa vào tab nào.' : 'Văn bản Công khai từ Sổ văn bản.'}
          </p>
        </div>
        <div className="rg-toolbar-actions">
          <select aria-label="Năm học" value={year} onChange={(e) => setSchoolYear(e.target.value)}>
            {years.map((y) => <option key={y} value={y}>Năm học {y}</option>)}
          </select>
          <input type="search" className="rg-search" placeholder="Tìm nội dung, số, người ký…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Tìm hồ sơ" />
          {data.canWrite ? <button type="button" className="rg-secondary" onClick={() => setDialog({ kind: 'categories' })}>Quản lý tab</button> : null}
          {data.canWrite && !unsorted ? <button type="button" className="rg-primary" onClick={() => setDialog({ kind: 'add' })}>+ Thêm hồ sơ</button> : null}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rg-empty">
          {data.records.length
            ? 'Không có hồ sơ nào khớp tìm kiếm.'
            : unsorted
              ? 'Không có văn bản Công khai nào chưa phân loại trong năm học này.'
              : data.canWrite
                ? 'Tab chưa có hồ sơ. Bấm “+ Thêm hồ sơ” để chọn từ văn bản đã bật Công khai.'
                : 'Tab chưa có hồ sơ trong năm học này.'}
        </div>
      ) : (
        <div className="rg-table-wrap">
          <table className="rg-table">
            <thead>
              <tr><th>Số, ký hiệu</th><th>Ngày</th><th>Tên loại và trích yếu</th><th>Người ký</th><th aria-label="Thao tác" /></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row._id}>
                  <td data-label="Số, ký hiệu">{row.decisionNumber || '—'}<small>Sổ {row.direction === 'in' ? 'đến' : 'đi'} số {row.seq}</small></td>
                  <td data-label="Ngày">{dmy(row.decisionDate)}</td>
                  <td data-label="Trích yếu" className="rg-summary">
                    {row.docTypeName ? <span className="rg-type">{row.docTypeName}</span> : null}
                    {row.title}
                    {row.issuer ? <small>{row.issuer}</small> : null}
                    {row.aiSummary ? <p className="rg-ai-summary"><b>Tóm tắt AI</b> {row.aiSummary}</p> : null}
                  </td>
                  <td data-label="Người ký">{row.signer}</td>
                  <td className="rg-actions">
                    {row.hasFile ? <button type="button" onClick={() => void open(row)}>Xem tệp</button> : null}
                    {data.canWrite && !unsorted ? (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await unassign({ entryId: row._id });
                            flash('Đã chuyển hồ sơ về “Chưa phân loại”.');
                          } catch (err) {
                            flash(messageFor(err));
                          }
                        }}
                      >
                        Bỏ khỏi tab
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {dialog?.kind === 'add' ? (
        <AddFromRegisterDialog category={tab} categoryName={tabName} schoolYear={year} onClose={() => setDialog(null)} onDone={(text) => { setDialog(null); flash(text); }} />
      ) : null}
      {dialog?.kind === 'categories' ? (
        <CategoryDialog categories={categoryData.categories} onClose={() => setDialog(null)} onToast={flash} />
      ) : null}
      {toast ? <div className="rg-toast" role="status">{toast}</div> : null}
    </div>
  );
}
