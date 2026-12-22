import React, { useState } from 'react';
import { useConvex, useQuery } from 'convex/react';
import { exportMonthReport } from './boardingMonthExcel.js';
import { anyApi } from 'convex/server';
import BoardingGenderBadge from './BoardingGenderBadge.jsx';
import * as XLSX from 'xlsx';
import { messageFor } from '../lib/appErrorMessage';
import { DIET_LABELS, MENU_LABELS, formatVnDate, todayVn } from './boardingMealLabels.js';
import { AllergyBadge, AllergyBanner } from './AllergyAlert.jsx';

function exportDayList(data) {
  const eating = data.closed ? [] : data.rows.filter((r) => !r.cancelled);
  // Allergy notes go first so the kitchen sees them before anything else.
  const allergies = eating.filter((r) => r.allergyNote);
  const allergySheet = [
    [`⚠ LƯU Ý DỊ ỨNG NGÀY ${formatVnDate(data.date)} — ${allergies.length} học sinh`],
    [],
    ['STT', 'Họ và tên', 'Lớp', 'Lớp bán trú', 'Phòng ngủ', 'Suất hôm nay', 'KHÔNG ĐƯỢC ĂN / DỊ ỨNG'],
    ...allergies.map((r, i) => [i + 1, r.fullName, r.mainClass, r.classLabel || r.className, r.room, MENU_LABELS[r.menu], r.allergyNote]),
  ];
  const summary = [
    [`TỔNG HỢP SUẤT ĂN BÁN TRÚ NGÀY ${formatVnDate(data.date)}`],
    data.closed
      ? [`NGHỈ BÁN TRÚ: ${data.closed}`]
      : data.menu
      ? [`Thực đơn — Bình thường: ${data.menu.normal || '—'} | Chay Phật giáo: ${data.menu.buddhist || '—'} | Chay Công giáo: ${data.menu.catholic || '—'} | Tráng miệng: ${data.menu.dessert || '—'}`]
      : ['Chưa có thực đơn'],
    [],
    // Góp ý tập huấn 2026-12-21: no Phụ trách column; Lớp bán trú = họ tên bảo mẫu.
    ['Lớp bán trú', 'Phòng ngủ', 'Sĩ số', 'Báo nghỉ', 'Tổng suất', 'Bình thường', 'Chay Phật giáo', 'Chay Công giáo', 'Vắng cuối buổi', 'Đã điểm danh'],
    ...data.byClass.map((c) => [c.classLabel || c.className, c.room, c.members, c.cancelled, c.total, c.normal, c.buddhist, c.catholic, c.absent, c.attendanceTaken ? 'Có' : 'Chưa']),
    ['Toàn trường', '', data.totals.members, data.totals.cancelled, data.totals.total, data.totals.normal, data.totals.buddhist, data.totals.catholic, data.totals.absent, ''],
    [],
    [`Học sinh có lưu ý dị ứng (đang ăn): ${allergies.length} — xem sheet LUU Y DI UNG`],
  ];
  const header = ['STT', 'Lớp bán trú', 'Phòng ngủ', 'Họ và tên', 'Ngày sinh', 'Giới tính', 'Lớp', 'Chế độ ăn', 'Suất hôm nay', 'Báo nghỉ', 'Vắng cuối buổi', 'Lưu ý dị ứng'];
  const rows = data.rows.map((r, i) => [
    i + 1, r.classLabel || r.className, r.room, r.fullName, formatVnDate(r.dateOfBirth), r.gender, r.mainClass,
    DIET_LABELS[r.diet], data.closed || r.cancelled ? '—' : MENU_LABELS[r.menu], data.closed || r.cancelled ? 'Nghỉ' : '', r.absent ? 'Vắng' : '', r.allergyNote,
  ]);
  const book = XLSX.utils.book_new();
  if (allergies.length) {
    const sheet = XLSX.utils.aoa_to_sheet(allergySheet);
    sheet['!cols'] = [{ wch: 5 }, { wch: 28 }, { wch: 7 }, { wch: 20 }, { wch: 16 }, { wch: 15 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(book, sheet, 'LUU Y DI UNG');
  }
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(summary), 'Tong hop');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([header, ...rows]), 'Danh sach');
  XLSX.writeFile(book, `ban_tru_${data.date}.xlsx`);
}

/**
 * Báo cơm & bếp: the day's meal count (students minus báo nghỉ, split by menu), absences from
 * điểm danh cuối buổi per lớp / phòng, the day's menu, and the Excel for the kitchen.
 */
export default function BoardingDayList() {
  const [date, setDate] = useState(todayVn());
  const data = useQuery(anyApi.boardingMeals.dayList, { date });
  const [showAll, setShowAll] = useState(false);
  const convex = useConvex();
  const [month, setMonth] = useState(todayVn().slice(0, 7));
  const [monthBusy, setMonthBusy] = useState(false);
  const [monthError, setMonthError] = useState('');
  // Excel theo tháng (góp ý tập huấn 2026-12-21): fetched once on click, not kept subscribed.
  const exportMonth = async () => {
    setMonthBusy(true);
    setMonthError('');
    try {
      const report = await convex.query(anyApi.boardingMeals.monthReport, { month });
      if (!report.rows.length) setMonthError('Tháng này chưa có học sinh bán trú.');
      else exportMonthReport(report);
    } catch (err) {
      setMonthError(messageFor(err));
    } finally {
      setMonthBusy(false);
    }
  };

  return (
    <div className="bt-section">
      <div className="bt-toolbar">
        <div>
          <h3>Báo cơm &amp; tổng hợp cho bếp</h3>
          <p className="bt-muted">
            Tổng suất = học sinh bán trú trừ các em đã báo nghỉ.
            {' Chỉ Quản lý bán trú chốt ăn / không ăn.'}
          </p>
        </div>
        <div className="bt-toolbar-actions">
          <label className="bt-inline-field">
            Ngày
            <input type="date" value={date} onChange={(e) => setDate(e.target.value || todayVn())} />
          </label>
          <button type="button" className="bt-primary" disabled={!data || !data.rows.length} onClick={() => exportDayList(data)}>
            Xuất Excel ngày
          </button>
          <label className="bt-inline-field">
            Tháng
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value || todayVn().slice(0, 7))} />
          </label>
          <button type="button" className="bt-secondary" disabled={monthBusy} onClick={() => { void exportMonth(); }}>
            {monthBusy ? 'Đang xuất…' : 'Xuất Excel tháng'}
          </button>
        </div>
      </div>
      {monthError ? <p className="bt-error" role="alert">{monthError}</p> : null}
      {data === undefined ? (
        <p className="bt-muted">Đang tải…</p>
      ) : (
        <>
          {data.closed ? <p className="bt-closed-note"><b>NGHỈ BÁN TRÚ</b> {data.closed}. Suất ăn ngày {formatVnDate(date)} là 0.</p> : null}
          <div className="bt-stat-row">
            <div className="bt-stat"><span>Tổng suất</span><strong>{data.totals.total}</strong></div>
            {Object.entries(MENU_LABELS).map(([key, label]) => (
              <div key={key} className={`bt-stat bt-stat-${key}`}><span>{label}</span><strong>{data.totals[key]}</strong></div>
            ))}
            <div className="bt-stat"><span>Báo nghỉ</span><strong>{data.totals.cancelled}</strong></div>
            <div className={`bt-stat${data.totals.absent ? ' bt-stat-warn' : ''}`}><span>Vắng cuối buổi</span><strong>{data.totals.absent}</strong></div>
          </div>

          <AllergyBanner items={data.closed ? [] : data.rows.filter((r) => !r.cancelled)} context={`ăn bán trú ngày ${formatVnDate(date)}`} />

          <section className="bt-panel">
            <h4>Thực đơn ngày {formatVnDate(date)}</h4>
            {data.closed ? (
              <p className="bt-muted">Nghỉ bán trú, không có bữa ăn.</p>
            ) : data.menu ? (
              <dl className="bt-menu-kinds bt-menu-kinds-row">
                {Object.entries(MENU_LABELS).map(([key, label]) => (
                  <div key={key} className={`bt-menu-kind bt-menu-kind-${key}`}><dt>{label}</dt><dd>{data.menu[key] || '—'}</dd></div>
                ))}
                <div className="bt-menu-kind"><dt>Tráng miệng</dt><dd>{data.menu.dessert || '—'}</dd></div>
              </dl>
            ) : (
              <p className="bt-muted">Chưa có thực đơn cho ngày này (tab Thực đơn).</p>
            )}
          </section>

          {data.byClass.length ? (
            <div className="bt-table-wrap">
              <table className="bt-table bt-keep-first">
                <thead>
                  <tr><th>Phòng ngủ</th><th>Lớp bán trú</th><th>Sĩ số</th><th>Báo nghỉ</th><th>Suất ăn</th><th>Chay</th><th>Vắng cuối buổi</th></tr>
                </thead>
                <tbody>
                  {data.byClass.map((c) => (
                    <tr key={c.classId} className={c.absent ? 'has-absent' : ''}>
                      <td data-label="Phòng ngủ">{c.room || '—'}</td>
                      <td><BoardingGenderBadge gender={c.gender} /> {c.className}{c.staff.length ? null : <small>Chưa có bảo mẫu</small>}</td>
                      <td data-label="Sĩ số">{c.members}</td>
                      <td data-label="Báo nghỉ">{c.cancelled}</td>
                      <td data-label="Suất ăn"><b>{c.total}</b></td>
                      <td data-label="Chay">{c.buddhist + c.catholic ? `${c.buddhist} Phật giáo · ${c.catholic} Công giáo` : '0'}</td>
                      <td data-label="Vắng cuối buổi">{c.attendanceTaken ? <b>{c.absent}</b> : <span className="bt-muted">{data.closed ? 'Nghỉ' : 'Chưa điểm danh'}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="bt-empty">Không có lớp bán trú nào bạn xem được.</div>
          )}

          {data.rows.length ? (
            <button type="button" className="bt-secondary bt-show-all" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Ẩn danh sách từng học sinh' : `Xem danh sách từng học sinh (${data.rows.length})`}
            </button>
          ) : null}
          {showAll ? (
            <div className="bt-table-wrap">
              <table className="bt-table">
                <thead>
                  <tr><th>#</th><th>Học sinh</th><th>Lớp</th><th>Lớp bán trú</th><th>Suất</th></tr>
                </thead>
                <tbody>
                  {data.rows.map((r, i) => (
                    <tr key={`${r.className}-${r.fullName}-${i}`} className={`${r.allergyNote ? 'has-allergy' : ''}${r.cancelled ? ' is-cancelled' : ''}`}>
                      <td>{i + 1}</td>
                      <td>
                        <strong>{r.fullName}</strong>
                        <small>{[formatVnDate(r.dateOfBirth), r.gender].filter(Boolean).join(' · ')}</small>
                        {r.allergyNote ? <AllergyBadge note={r.allergyNote} /> : null}
                      </td>
                      <td data-label="Lớp">{r.mainClass}</td>
                      <td data-label="Lớp bán trú">{r.className}<small>{r.room}</small></td>
                      <td data-label="Suất">
                        {data.closed ? <span className="bt-menu-chip">Nghỉ</span> : r.cancelled ? <span className="bt-menu-chip">Báo nghỉ</span> : <span className={`bt-menu-chip bt-menu-${r.menu}`}>{MENU_LABELS[r.menu]}</span>}
                        {r.absent ? <span className="bt-menu-chip bt-chip-absent">Vắng cuối buổi</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

        </>
      )}
    </div>
  );
}
