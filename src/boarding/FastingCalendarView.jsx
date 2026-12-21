import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { messageFor } from '../lib/appErrorMessage';
import { fridaysBetween, lentDaysBetween, solarToLunar } from '../lib/fastingCalendar.js';
import { RELIGION_LABELS, formatVnDate } from './boardingMealLabels.js';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function monthsBetween(from, to) {
  const out = [];
  const cursor = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  const end = new Date(`${to.slice(0, 7)}-01T00:00:00Z`);
  while (cursor <= end) {
    out.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return out;
}

function MonthGrid({ month, selected, from, to, onToggle }) {
  const first = new Date(`${month}-01T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  return (
    <section className="bt-month">
      <h4>Tháng {Number(month.slice(5))}/{month.slice(0, 4)}</h4>
      <div className="bt-month-grid" role="grid">
        {WEEKDAYS.map((w) => <span key={w} className="bt-month-head">{w}</span>)}
        {cells.map((day, i) => {
          if (!day) return <span key={`e${i}`} />;
          const date = `${month}-${String(day).padStart(2, '0')}`;
          const inYear = from <= date && date <= to;
          const lunar = solarToLunar(day, Number(month.slice(5)), Number(month.slice(0, 4)));
          const on = selected.has(date);
          return (
            <button
              key={date}
              type="button"
              disabled={!inYear}
              className={`bt-day${on ? ' is-on' : ''}`}
              aria-pressed={on}
              aria-label={`${formatVnDate(date)}, âm lịch ${lunar.day}/${lunar.month}${on ? ', ngày chay' : ''}`}
              onClick={() => onToggle(date)}
            >
              <b>{day}</b>
              <small>{lunar.day === 1 ? `${lunar.day}/${lunar.month}` : lunar.day}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Lịch ngày chay (Quản lý bán trú): the chay days of Phật giáo and Công giáo for the school year.
 * Quick buttons fill them (mùng 1 / rằm âm lịch; mọi thứ Sáu / Mùa Chay); then toggle days by hand.
 */
export default function FastingCalendarView({ schoolYearId, canManage }) {
  const data = useQuery(anyApi.boardingMeals.fastingCalendars, schoolYearId ? { schoolYearId } : 'skip');
  const save = useMutation(anyApi.boardingMeals.setFastingCalendar);
  // Chay Phật giáo now follows the lunar calendar by itself (1-15 / 14-30, góp ý tập huấn 2026-12-21):
  // only the Công giáo days are set here.
  const religion = 'catholic';
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  useEffect(() => {
    if (data) setDraft({ buddhist: new Set(data.buddhist), catholic: new Set(data.catholic) });
  }, [data?.schoolYearId, data?.buddhist?.join(','), data?.catholic?.join(',')]);

  const months = useMemo(() => (data ? monthsBetween(data.startDate, data.endDate) : []), [data?.startDate, data?.endDate]);
  if (!schoolYearId || data === undefined || !draft) return <p className="bt-muted">Đang tải lịch ngày chay…</p>;

  const selected = draft[religion];
  const saved = new Set(data[religion]);
  const dirty = selected.size !== saved.size || [...selected].some((d) => !saved.has(d));
  const setSelected = (next) => {
    setFeedback({ type: '', text: '' });
    setDraft({ ...draft, [religion]: next });
  };
  const addAll = (dates) => setSelected(new Set([...selected, ...dates]));
  const toggle = (date) => {
    if (!canManage) return;
    const next = new Set(selected);
    if (next.has(date)) next.delete(date);
    else next.add(date);
    setSelected(next);
  };

  return (
    <div className="bt-section">
      <div className="bt-toolbar">
        <div>
          <h3>Lịch ngày chay</h3>
          <p className="bt-muted">
            Học sinh chọn “Chay Công giáo” sẽ ăn thực đơn chay Công giáo vào các ngày được chọn ở đây ({draft.catholic.size} ngày). Năm học {formatVnDate(data.startDate)} – {formatVnDate(data.endDate)}.
          </p>
          <p className="bt-muted">
            Chay Phật giáo tự tính theo âm lịch: <b>1-15</b> ăn chay mùng 1 và rằm; <b>14-30</b> ăn chay ngày 14 và 30 (tháng âm chỉ có 29 ngày thì chỉ ngày 14). Không cần chọn ngày.
          </p>
        </div>
      </div>

      {canManage ? (
        <div className="bt-quick">
          <span>Chọn nhanh:</span>
          <button type="button" onClick={() => addAll(fridaysBetween(data.startDate, data.endDate))}>Mọi thứ Sáu</button>
          <button type="button" onClick={() => addAll(lentDaysBetween(data.startDate, data.endDate))}>Thứ Tư Lễ Tro và các thứ Sáu Mùa Chay</button>
          <button type="button" className="bt-danger" onClick={() => setSelected(new Set())}>Bỏ chọn hết</button>
          <button
            type="button"
            className="bt-primary"
            disabled={!dirty || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await save({ schoolYearId, religion, dates: [...selected].sort() });
                setFeedback({ type: 'success', text: `Đã lưu ${selected.size} ngày chay ${RELIGION_LABELS[religion]}.` });
              } catch (err) {
                setFeedback({ type: 'error', text: messageFor(err) });
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Đang lưu…' : dirty ? 'Lưu lịch' : 'Đã lưu'}
          </button>
        </div>
      ) : null}
      {feedback.text ? <p className={feedback.type === 'error' ? 'bt-error' : 'bt-success'} role="status">{feedback.text}</p> : null}
      {canManage ? <p className="bt-muted">Bấm vào từng ngày để thêm hoặc bỏ. Số nhỏ dưới mỗi ngày là ngày âm lịch. Nhớ bấm “Lưu lịch”.</p> : null}

      <div className="bt-months">
        {months.map((month) => (
          <MonthGrid key={month} month={month} selected={selected} from={data.startDate} to={data.endDate} onToggle={toggle} />
        ))}
      </div>
    </div>
  );
}
