import React, { useEffect, useState } from 'react';
import { useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import { AllergyBadge } from './AllergyAlert.jsx';
import { formatVnDate, todayVn } from './boardingMealLabels.js';
import './boarding.css';
import './boardingMeals.css';

const EMPTY_MENU = 'Chưa có thực đơn';

function Dish({ kind, title, text }) {
  return (
    <div className={`bt-menu-kind bt-menu-kind-${kind}`}>
      <dt>{title}</dt>
      <dd>{text || EMPTY_MENU}</dd>
    </div>
  );
}

/**
 * Báo cáo → Bán trú (owner 2026-12-22): thực đơn hôm nay (mặn / chay) and học sinh không ăn hôm nay, from
 * điểm danh cuối buổi. The server decides whose students are listed (boardingReportScope).
 */
export default function BoardingTodayReport() {
  const [date, setDate] = useState(todayVn);
  // A page left open overnight moves to the new day.
  useEffect(() => {
    const timer = setInterval(() => setDate(todayVn()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const data = useQuery(anyApi.boardingMeals.dayReport, { date });
  if (data === undefined) return <div className="boarding-page"><p className="bt-muted">Đang tải báo cáo bán trú…</p></div>;
  const { menu, absent, notTaken } = data;
  const taken = data.classCount - notTaken.length;

  return (
    <div className="boarding-page"><div className="bt-section bt-today-report">
      <section className="bt-panel" aria-labelledby="bt-today-menu">
        <h3 id="bt-today-menu">Thực đơn hôm nay <small>{formatVnDate(date)}</small></h3>
        {menu ? (
          <>
            <div className="bt-today-menus">
              <div>
                <h4>Thực đơn mặn</h4>
                <dl className="bt-menu-kinds"><Dish kind="normal" title="Bình thường" text={menu.normal} /></dl>
              </div>
              <div>
                <h4>Thực đơn chay</h4>
                <dl className="bt-menu-kinds">
                  <Dish kind="buddhist" title="Chay Phật giáo" text={menu.buddhist} />
                  <Dish kind="catholic" title="Chay Công giáo" text={menu.catholic} />
                </dl>
              </div>
            </div>
            {menu.dessert ? <p className="bt-today-dessert"><b>Tráng miệng:</b> {menu.dessert}</p> : null}
          </>
        ) : (
          <p className="bt-muted">Hôm nay chưa có thực đơn. Quản lý bán trú nhập ở menu Bán trú › Thực đơn.</p>
        )}
      </section>

      {data.scope === 'menu' ? null : (
        <section className="bt-panel" aria-labelledby="bt-today-absent">
          <h3 id="bt-today-absent">Học sinh không ăn hôm nay</h3>
          <p className="bt-muted">
            Lấy từ điểm danh cuối buổi. {data.scope === 'all' ? 'Bạn đang xem toàn bộ lớp bán trú.' : 'Bạn đang xem các lớp bạn phụ trách hoặc làm bảo mẫu.'}
          </p>
          {data.classCount ? (
            <>
              <div className="bt-stat-row bt-today-stats">
                <div className={`bt-stat${absent.length ? ' bt-stat-warn' : ''}`}><span>Không ăn hôm nay</span><strong>{absent.length}</strong></div>
                <div className="bt-stat"><span>Học sinh bán trú</span><strong>{data.members}</strong></div>
                <div className="bt-stat"><span>Lớp đã điểm danh</span><strong>{taken}/{data.classCount}</strong></div>
              </div>
              {notTaken.length ? (
                <details className="bt-today-pending">
                  <summary>{notTaken.length} lớp chưa điểm danh cuối buổi, danh sách có thể chưa đủ</summary>
                  <p>{notTaken.join(', ')}</p>
                </details>
              ) : null}
              {absent.length ? (
                <>
                {/* Phones (most teachers): one short card per student; the table is for wider screens. */}
                <ul className="bt-today-cards">
                  {absent.map((row) => (
                    <li key={row._id}>
                      <strong>{row.fullName}</strong>
                      <span>{[row.mainClass, `Bán trú ${row.className}`, row.room && (/^(phòng|lớp)/i.test(row.room) ? row.room.replace(/^lớp/i, 'Phòng') : `Phòng ${row.room}`)].filter(Boolean).join(' · ')}</span>
                      {row.allergyNote ? <AllergyBadge note={row.allergyNote} /> : null}
                    </li>
                  ))}
                </ul>
                <div className="bt-table-wrap bt-today-table">
                  <table className="bt-table">
                    <thead><tr><th>#</th><th>Học sinh</th><th>Lớp</th><th>Lớp bán trú</th><th>Phòng</th><th>Giáo viên phụ trách</th></tr></thead>
                    <tbody>
                      {absent.map((row, index) => (
                        <tr key={row._id}>
                          <td>{index + 1}</td>
                          <td><strong>{row.fullName}</strong>{row.allergyNote ? <AllergyBadge note={row.allergyNote} /> : null}</td>
                          <td data-label="Lớp">{row.mainClass || '—'}</td>
                          <td data-label="Lớp bán trú">{row.className}</td>
                          <td data-label="Phòng">{row.room || '—'}</td>
                          <td data-label="Giáo viên phụ trách">{row.teacher === row.className ? '—' : row.teacher}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              ) : (
                <div className="bt-empty">{taken ? 'Các lớp đã điểm danh không có học sinh nào vắng.' : 'Chưa lớp nào điểm danh cuối buổi hôm nay.'}</div>
              )}
            </>
          ) : (
            <div className="bt-empty">{data.scope === 'all' ? 'Chưa có lớp bán trú nào có học sinh.' : 'Bạn chưa được phân công lớp bán trú nào có học sinh.'}</div>
          )}
        </section>
      )}
    </div></div>
  );
}
