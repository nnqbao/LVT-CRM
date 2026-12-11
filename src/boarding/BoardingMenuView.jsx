import React, { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import BoardingModal from './BoardingModal.jsx';
import { MENU_LABELS, formatVnDate, todayVn } from './boardingMealLabels.js';

const WEEKDAY = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const KINDS = [
  ['normal', MENU_LABELS.normal, 'Ví dụ: Cơm, canh chua cá lóc, thịt kho trứng'],
  ['buddhist', `${MENU_LABELS.buddhist} (không thịt, không cá)`, 'Ví dụ: Cơm, canh rau củ, đậu hũ sốt cà'],
  ['catholic', `${MENU_LABELS.catholic} (được ăn cá)`, 'Ví dụ: Cơm, canh chua, cá kho'],
];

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
  const data = useQuery(anyApi.boardingMeals.menuWeek, { date: anchor });
  const setMenu = useMutation(anyApi.boardingMeals.setMenu);
  const copyWeek = useMutation(anyApi.boardingMeals.copyMenuWeek);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  if (data === undefined) return <p className="bt-muted">Đang tải thực đơn…</p>;
  const today = todayVn();
  const days = data.days.filter((day, i) => i < 5 || day.normal || day.buddhist || day.catholic || day.dessert);

  const flash = (text) => {
    setToast(text);
    window.setTimeout(() => setToast(''), 3000);
  };

  return (
    <div className="bt-section">
      <div className="bt-toolbar">
        <div>
          <h3>Thực đơn</h3>
          <p className="bt-muted">Thực đơn chung toàn trường, tuần {formatVnDate(data.monday)} – {formatVnDate(shiftDate(data.monday, 6))}.</p>
        </div>
        <div className="bt-toolbar-actions">
          <button type="button" className="bt-secondary" onClick={() => setAnchor(shiftDate(data.monday, -7))}>← Tuần trước</button>
          <button type="button" className="bt-secondary" onClick={() => setAnchor(today)}>Tuần này</button>
          <button type="button" className="bt-secondary" onClick={() => setAnchor(shiftDate(data.monday, 7))}>Tuần sau →</button>
          {data.canEdit ? (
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

      {editing ? (
        <BoardingModal
          title={`Thực đơn ${WEEKDAY[data.days.findIndex((d) => d.date === editing.date)]} ${formatVnDate(editing.date)}`}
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
