import React, { useRef, useState } from 'react';
import { useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import BoardingManagement from './BoardingManagement';
import BoardingReportsView from './BoardingReportsView';
import BoardingClassesView from './BoardingClassesView.jsx';
import BoardingDayList from './BoardingDayList.jsx';
import FastingCalendarView from './FastingCalendarView.jsx';
import BoardingMenuView from './BoardingMenuView.jsx';
import BoardingEvalView from './BoardingEvalView.jsx';
import './boarding.css';
import './boardingMeals.css';

/**
 * Menu Bán trú.
 * - Quản lý bán trú (or admin/mod): Lớp bán trú (all), Danh sách hôm nay, Lịch ngày chay.
 * - Nghiệp vụ bán trú: Lớp bán trú (assigned only), Danh sách hôm nay.
 * - admin/mod also keep Kỳ bán trú (teacher periods); everyone with the menu keeps Giáo viên tham gia.
 * convex/boardingMeals.ts and convex/boarding.ts enforce all of it.
 */
export default function BoardingPage({ canManage = false, isNanny = false }) {
  const role = useQuery(anyApi.boardingMeals.myRole);
  const evalAccess = useQuery(anyApi.boardingEval.access);
  const [schoolYearId, setSchoolYearId] = useState('');
  const overview = useQuery(anyApi.boardingMeals.overview, role ? (schoolYearId ? { schoolYearId } : {}) : 'skip');
  const [tab, setTab] = useState('');
  const [editPeriodId, setEditPeriodId] = useState('');
  const tabRefs = useRef({});
  if (role === undefined || evalAccess === undefined) return <div className="boarding-page"><p className="bt-muted">Đang tải…</p></div>;
  const tabs = [
    ...(role ? [['classes', 'Lớp bán trú'], ['day', 'Báo cơm & bếp'], ['menu', 'Thực đơn']] : []),
    ...(role === 'manager' ? [['fasting', 'Lịch ngày chay']] : []),
    ...(evalAccess?.canView ? [['eval', 'Đánh giá']] : []),
    ...(canManage ? [['periods', 'Kỳ bán trú']] : []),
    // Bảo mẫu only work on their lớp bán trú; the Kỳ bán trú teacher list is not theirs.
    ...(isNanny ? [] : [['participants', 'Giáo viên tham gia']]),
  ];
  const active = tabs.some(([id]) => id === tab) ? tab : tabs[0][0];

  if (tabs.length === 1) {
    return (
      <div className="boarding-page">
        <BoardingReportsView />
      </div>
    );
  }

  const onKeyDown = (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const index = tabs.findIndex(([id]) => id === active);
    const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0];
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  const yearId = schoolYearId || overview?.schoolYear?._id || '';

  return (
    <div className="boarding-page bt-page">
      <div className="boarding-page-tabs" role="tablist" aria-label="Bán trú" onKeyDown={onKeyDown}>
        {tabs.map(([id, label]) => (
          <button
            key={id}
            ref={(node) => { tabRefs.current[id] = node; }}
            type="button"
            role="tab"
            id={`boarding-tab-${id}`}
            aria-selected={active === id}
            aria-controls={`boarding-panel-${id}`}
            tabIndex={active === id ? 0 : -1}
            onClick={() => {
              setEditPeriodId('');
              setTab(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`boarding-panel-${active}`} aria-labelledby={`boarding-tab-${active}`}>
        {active === 'classes' ? <BoardingClassesView schoolYearId={schoolYearId} onSchoolYearChange={setSchoolYearId} /> : null}
        {active === 'day' ? <BoardingDayList /> : null}
        {active === 'menu' ? <BoardingMenuView /> : null}
        {active === 'eval' ? <BoardingEvalView /> : null}
        {active === 'fasting' ? <FastingCalendarView schoolYearId={yearId} canManage={role === 'manager'} /> : null}
        {active === 'periods' ? <BoardingManagement openPeriodId={editPeriodId} /> : null}
        {active === 'participants' ? (
          <BoardingReportsView
            onEditPeriod={canManage ? (id) => {
              setEditPeriodId(id);
              setTab('periods');
            } : null}
          />
        ) : null}
      </div>
    </div>
  );
}
