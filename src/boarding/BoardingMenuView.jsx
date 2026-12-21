import React, { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import BoardingModal from './BoardingModal.jsx';
import { exportMenuMonth, monthLabel, parseMenuWorkbook } from './boardingMonthExcel.js';
import { MENU_LABELS, formatVnDate, todayVn } from './boardingMealLabels.js';

const WEEKDAY = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const KINDS = [
  ['normal', MENU_LABELS.normal, 'Ví dụ: Cơm, canh chua cá lóc, thịt kho trứng'],
  ['buddhist', `${MENU_LABELS.buddhist} (không thịt, không cá)`, 'Ví dụ: Cơm, canh rau củ, đậu hũ sốt cà'],
  ['catholic', `${MENU_LABELS.catholic} (được ăn cá)`, 'Ví dụ: Cơm, canh chua, cá kho'],
];

/** Thứ of a date (0 = Thứ 2 … 6 = Chủ nhật). */
function weekdayOf(ymd) {
  return WEEKDAY[(new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7];
}

function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

function shiftDate(ymd, days) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Thực đơn — one school-wide menu per day, three kinds (Bình thường / Chay Phật giáo / Chay Công
 * giáo) + tráng miệng. Quản lý bán trú enters today and future days (chọn món thứ 6 cho tuần sau);
 * Nghiệp vụ bán trú only reads it.
 */
export default function BoardingMenuView() {
  const [anchor, setAnchor] = useState(todayVn());
  // Tuần / Tháng (góp ý tập huấn 2026-12-21: thêm thực đơn theo tháng + import Excel).
  const [mode, setMode] = useState('week');
  const [month, setMonth] = useState(todayVn().slice(0, 7));
  const weekData = useQuery(anyApi.boardingMeals.menuWeek, mode === 'week' ? { date: anchor } : 'skip');
  const monthData = useQuery(anyApi.boardingMeals.menuMonth, mode === 'month' ? { month } : 'skip');
  const data = mode === 'week' ? weekData : monthData;
  const setMenu = useMutation(anyApi.boardingMeals.setMenu);
  const importMenus = useMutation(anyApi.boardingMeals.importMenus);
  const [importing, setImporting] = useState(null);
  const copyWeek = useMutation(anyApi.boardingMeals.copyMenuWeek);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  if (data === undefined) return <p className="bt-muted">Đang tải thực đơn…</p>;
  const today = todayVn();
  const days = mode === 'week' ? data.days.filter((day, i) => i < 5 || day.normal || day.buddhist || day.catholic || day.dessert) : data.days;

  const flash = (text) => {
    setToast(text);
    window.setTimeout(() => setToast(''), 3000);
  };

  return (
    <div className="bt-section">
      <div className="bt-toolbar">
        <div>
          <h3>Thực đơn</h3>
          <p className="bt-muted">
            {mode === 'week'
              ? `Thực đơn chung toàn trường, tuần ${formatVnDate(data.monday)} – ${formatVnDate(shiftDate(data.monday, 6))}.`
              : `Thực đơn chung toàn trường, tháng ${monthLabel(month)}.`}
          </p>
        </div>
        <div className="bt-toolbar-actions">
          <div className="bt-mode-switch" role="group" aria-label="Xem theo">
            <button type="button" className={mode === 'week' ? 'is-active' : undefined} onClick={() => setMode('week')}>Tuần</button>
            <button type="button" className={mode === 'month' ? 'is-active' : undefined} onClick={() => setMode('month')}>Tháng</button>
          </div>
          {mode === 'week' ? (
            <>
              <button type="button" className="bt-secondary" onClick={() => setAnchor(shiftDate(data.monday, -7))}>← Tuần trước</button>
              <button type="button" className="bt-secondary" onClick={() => setAnchor(today)}>Tuần này</button>
              <button type="button" className="bt-secondary" onClick={() => setAnchor(shiftDate(data.monday, 7))}>Tuần sau →</button>
            </>
          ) : (
            <>
              <button type="button" className="bt-secondary" onClick={() => setMonth(shiftMonth(month, -1))}>← Tháng trước</button>
              <button type="button" className="bt-secondary" onClick={() => setMonth(today.slice(0, 7))}>Tháng này</button>
              <button type="button" className="bt-secondary" onClick={() => setMonth(shiftMonth(month, 1))}>Tháng sau →</button>
              <button type="button" className="bt-secondary" onClick={() => exportMenuMonth(data)} disabled={!data.days.some((d) => d.normal || d.buddhist || d.catholic || d.dessert)}>
                Xuất Excel
              </button>
              {data.canEdit ? (
                <>
                  <button type="button" className="bt-secondary" onClick={() => exportMenuMonth(data, { template: true })}>Tải file mẫu</button>
                  <label className="bt-primary bt-file-button">
                    Import Excel
                    <input
                      type="file"
                      accept=".xlsx"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          setImporting({ fileName: file.name, ...(await parseMenuWorkbook(file)) });
                        } catch {
                          setImporting({ fileName: file.name, rows: [], errors: ['Không đọc được file. Hãy dùng file mẫu (.xlsx).'] });
                        }
                      }}
                    />
                  </label>
                </>
              ) : null}
            </>
          )}
          {mode === 'week' && data.canEdit ? (
            <button
              type="button"
              className="bt-secondary"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm('Chép thực đơn của tuần trước sang tuần này? Các ngày đã nhập của tuần này sẽ bị ghi đè.')) return;
                setBusy(true);
                try {
                  const result = await copyWeek({ fromDate: shiftDate(data.monday, -7), toDate: data.monday });
                  flash(result.copied ? `Đã chép ${result.copied} ngày từ tuần trước.` : 'Tuần trước chưa có thực đơn.');
                } catch (err) {
                  flash(messageFor(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Chép từ tuần trước
            </button>
          ) : null}
        </div>
      </div>

      {mode === 'month' ? (
        <div className="bt-table-wrap">
          <table className="bt-table bt-keep-first bt-menu-month">
            <thead>
              <tr><th>Ngày</th><th>{MENU_LABELS.normal}</th><th>{MENU_LABELS.buddhist}</th><th>{MENU_LABELS.catholic}</th><th>Tráng miệng</th>{data.canEdit ? <th aria-label="Thao tác" /> : null}</tr>
            </thead>
            <tbody>
              {days.map((day) => {
                const weekend = ['Thứ 7', 'Chủ nhật'].includes(weekdayOf(day.date));
                const empty = !day.normal && !day.buddhist && !day.catholic && !day.dessert;
                if (weekend && empty) return null;
                return (
                  <tr key={day.date} className={day.date === today ? 'is-today' : undefined}>
                    <td><strong>{weekdayOf(day.date)}</strong><small>{formatVnDate(day.date)}</small></td>
                    {['normal', 'buddhist', 'catholic', 'dessert'].map((key) => (
                      <td key={key} data-label={key === 'dessert' ? 'Tráng miệng' : MENU_LABELS[key]} className="bt-menu-cell">{day[key] || <span className="bt-muted">—</span>}</td>
                    ))}
                    {data.canEdit ? (
                      <td className="bt-row-actions">
                        <button type="button" onClick={() => { setError(''); setEditing({ ...day }); }}>{empty ? 'Nhập' : 'Sửa'}</button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
      <ul className="bt-menu-week">
        {days.map((day) => {
          const index = data.days.findIndex((d) => d.date === day.date);
          const empty = !day.normal && !day.buddhist && !day.catholic && !day.dessert;
          return (
            <li key={day.date} className={`bt-menu-day${day.date === today ? ' is-today' : ''}`}>
              <div className="bt-menu-day-head">
                <strong>{WEEKDAY[index]}</strong>
                <span>{formatVnDate(day.date)}{day.date === today ? ' · Hôm nay' : ''}</span>
                {data.canEdit ? (
                  <button type="button" className="bt-secondary" onClick={() => { setError(''); setEditing({ ...day }); }}>
                    {empty ? 'Nhập thực đơn' : 'Sửa'}
                  </button>
                ) : null}
              </div>
              {empty ? (
                <p className="bt-muted">Chưa có thực đơn.</p>
              ) : (
                <dl className="bt-menu-kinds">
                  {KINDS.map(([key, label]) => (
                    <div key={key} className={`bt-menu-kind bt-menu-kind-${key}`}>
                      <dt>{MENU_LABELS[key]}</dt>
                      <dd>{day[key] || <span className="bt-muted">—</span>}</dd>
                    </div>
                  ))}
                  <div className="bt-menu-kind">
                    <dt>Tráng miệng</dt>
                    <dd>{day.dessert || <span className="bt-muted">—</span>}</dd>
                  </div>
                </dl>
              )}
            </li>
          );
        })}
      </ul>
      )}

      {importing ? (
        <BoardingModal
          title="Import thực đơn từ Excel"
          wide
          subtitle={`${importing.fileName}: ${importing.rows.length} ngày. Ngày có trong file sẽ thay thực đơn đã nhập; ngày không có giữ nguyên.`}
          busy={busy}
          error={importing.errors.length ? importing.errors.slice(0, 8).join(' ') : error}
          onClose={() => setImporting(null)}
          submitLabel={importing.errors.length ? 'Sửa file rồi chọn lại' : `Lưu ${importing.rows.length} ngày`}
          onSubmit={async () => {
            if (importing.errors.length || !importing.rows.length) return;
            setBusy(true);
            setError('');
            try {
              const result = await importMenus({ rows: importing.rows });
              setImporting(null);
              flash(`Đã nhập thực đơn ${result.saved} ngày.`);
            } catch (err) {
              setError(messageFor(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          {importing.rows.length ? (
            <div className="bt-table-wrap">
              <table className="bt-table bt-keep-first">
                <thead><tr><th>Ngày</th><th>{MENU_LABELS.normal}</th><th>{MENU_LABELS.buddhist}</th><th>{MENU_LABELS.catholic}</th><th>Tráng miệng</th></tr></thead>
                <tbody>
                  {importing.rows.slice(0, 40).map((row) => (
                    <tr key={row.date}>
                      <td><strong>{weekdayOf(row.date)} {formatVnDate(row.date)}</strong></td>
                      <td data-label={MENU_LABELS.normal}>{row.normal}</td><td data-label={MENU_LABELS.buddhist}>{row.buddhist}</td><td data-label={MENU_LABELS.catholic}>{row.catholic}</td><td data-label="Tráng miệng">{row.dessert}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </BoardingModal>
      ) : null}

      {editing ? (
        <BoardingModal
          title={`Thực đơn ${weekdayOf(editing.date)} ${formatVnDate(editing.date)}`}
          subtitle="Mỗi món một dòng. Học sinh ăn chay tự ăn đúng thực đơn chay của mình theo Lịch ngày chay."
          busy={busy}
          error={error}
          onClose={() => setEditing(null)}
          submitLabel="Lưu thực đơn"
          onSubmit={async () => {
            setBusy(true);
            setError('');
            try {
              await setMenu({ date: editing.date, normal: editing.normal, buddhist: editing.buddhist, catholic: editing.catholic, dessert: editing.dessert });
              setEditing(null);
              flash('Đã lưu thực đơn.');
            } catch (err) {
              setError(messageFor(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          {KINDS.map(([key, label, placeholder]) => (
            <label key={key} className="bt-field">
              {label}
              <textarea rows={3} maxLength={600} value={editing[key]} placeholder={placeholder} onChange={(e) => setEditing({ ...editing, [key]: e.target.value })} />
            </label>
          ))}
          <label className="bt-field">
            Tráng miệng
            <input maxLength={200} value={editing.dessert} placeholder="Ví dụ: Chuối, sữa chua" onChange={(e) => setEditing({ ...editing, dessert: e.target.value })} />
          </label>
        </BoardingModal>
      ) : null}
      {toast ? <div className="bt-toast" role="status">{toast}</div> : null}
    </div>
  );
}
