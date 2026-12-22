import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import DutyListSummary from '../duties/DutyListSummary';
import { DutyListEmpty, DutyListSearch, DutyListTabs } from '../duties/DutyListFilters';
import {
  DUTY_LIST_TAB_UPCOMING,
  emptyDutySearch,
  filterDutiesBySearch,
  filterDutiesByTab,
  tabForDuty,
} from '../duties/dutyDisplay';
import DutyEditModal, { dutyEditModeFor } from '../duties/DutyEditModal';
import DutyChangeHistory from '../duties/DutyChangeHistory';
import DutyScheduleTable from '../duties/DutyScheduleTable';
import { DutySourceChip, DutySourceLegend } from '../duties/DutySourceTag';
import { dutySourceOf, personalScheduleEvents } from '../duties/dutySource.js';
import { PersonalScheduleModal } from '../duties/PersonalScheduleSection';
import { formatTodoMoment } from '../work/personalTodoDisplay.js';
import { DutyChatButton, DutyChatModal } from '../duties/DutyChatButton';
import {
  CardExpandHint,
  CardIconButton,
  PencilIcon,
  TrashIcon,
} from '../lib/CardActionIcons';
import {
  buildSharedScheduleRows,
  toIsoDate as toSharedIsoDate,
  formatVnDateSpan,
  weekPeriodHeading,
} from '../duties/sharedDutySchedule.js';
import { dutyListDateWindow } from '../duties/dutyListRange.js';
import { refreshCachedDutyCalendar } from '../duties/dutyScheduleCache.js';
import { useCachedDutySchedule } from '../duties/useCachedDutySchedule.js';
import '../duties/sharedDutySchedule.css';
import '../work/work.css';
import PersonalReminderPanel, {
  PersonalReminderLayout,
  reminderMapFromList,
} from '../notifications/PersonalReminderPanel';
import { PersonalReminderQueryBoundary } from '../notifications/personalReminderQuery';
import { useNotificationChatModal } from '../lib/chatAutoOpen';
import './dutyCalendar.css';

const VIEW_OPTIONS = [
  ['list', 'Danh sách'],
  ['week', 'Tuần'],
  ['month', 'Tháng'],
  ['year', 'Năm'],
];
const MINI_WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function pad(value) {
  return String(value).padStart(2, '0');
}

function toIsoDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDays(date, amount) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function addMonths(date, amount) {
  const next = new Date(date.getFullYear(), date.getMonth() + amount, 1);
  return next;
}

function startOfWeek(date) {
  const day = date.getDay();
  return addDays(new Date(date.getFullYear(), date.getMonth(), date.getDate()), day === 0 ? -6 : 1 - day);
}

function endOfWeek(date) {
  return addDays(startOfWeek(date), 6);
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function endOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

function monthGridDays(date) {
  const start = startOfWeek(startOfMonth(date));
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

function viewRange(mode, anchor) {
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  if (mode === 'week') {
    // Data window and heading are Mon–Sun, like the duty sheet.
    return {
      start: startOfWeek(anchor),
      end: endOfWeek(anchor),
      title: weekPeriodHeading(toSharedIsoDate(anchor)),
    };
  }
  if (mode === 'month') {
    const grid = monthGridDays(anchor);
    return {
      start: grid[0],
      end: grid[grid.length - 1],
      title: `Tháng ${month + 1}, ${year}`,
    };
  }
  return {
    start: new Date(year, 0, 1),
    end: new Date(year, 11, 31),
    title: `Năm ${year}`,
  };
}

function eventsForDay(events, date) {
  const isoDate = toIsoDate(date);
  return events.filter((event) => event.startDate <= isoDate && event.endDate >= isoDate);
}

function statusLabel(status) {
  if (status === 'attended') return 'Đã tham gia';
  if (status === 'absent') return 'Chưa tham gia';
  return 'Chưa xác nhận';
}

function eventTime(event) {
  return event.allDay ? 'Cả ngày' : `${event.startTime}–${event.endTime}`;
}

function MiniMonth({ date, events, onSelect }) {
  const year = date.getFullYear();
  const month = date.getMonth();
  const first = startOfMonth(date);
  const leadingDays = (first.getDay() + 6) % 7;
  const totalDays = endOfMonth(date).getDate();
  const today = toIsoDate(new Date());
  const cells = [
    ...Array.from({ length: leadingDays }, () => null),
    ...Array.from({ length: totalDays }, (_, index) => new Date(year, month, index + 1)),
  ];
  return (
    <article className="report-mini-month">
      <h4>Tháng {month + 1}</h4>
      <div className="report-mini-weekdays">
        {MINI_WEEKDAYS.map((day) => <span key={day}>{day}</span>)}
      </div>
      <div className="report-mini-grid">
        {cells.map((cell, index) => {
          if (!cell) return <span className="report-mini-day empty" key={`empty-${index}`} />;
          const dailyEvents = eventsForDay(events, cell);
          const isoDate = toIsoDate(cell);
          return (
            <button
              type="button"
              className={`report-mini-day ${dailyEvents.length ? 'has-events' : ''} ${isoDate === today ? 'is-today' : ''}`}
              key={isoDate}
              disabled={!dailyEvents.length}
              onClick={() => dailyEvents.length && onSelect(dailyEvents[0])}
              title={dailyEvents.map((event) => event.title || event.content).join(', ')}
            >
              {cell.getDate()}
              {dailyEvents.length ? <i>{dailyEvents.length}</i> : null}
              {dailyEvents.length ? (
                <span className="report-mini-sources" aria-hidden="true">
                  {[...new Set(dailyEvents.map(dutySourceOf))].map((kind) => <b key={kind} className={`src-${kind}`} />)}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </article>
  );
}

function PeriodCalendar({ mode, anchor, events, onSelect }) {
  const year = anchor.getFullYear();
  const firstMonth = mode === 'quarter' ? Math.floor(anchor.getMonth() / 3) * 3 : 0;
  const count = mode === 'quarter' ? 3 : 12;
  return (
    <div className={`report-period-grid mode-${mode}`}>
      {Array.from({ length: count }, (_, index) => (
        <MiniMonth
          key={`${year}-${firstMonth + index}`}
          date={new Date(year, firstMonth + index, 1)}
          events={events}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

function PersonAvatar({ name }) {
  const initials = String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(-2)
    .map((part) => part[0])
    .join('')
    .toLocaleUpperCase('vi');
  return <span className="report-person-avatar">{initials || '?'}</span>;
}

/** Long rosters (e.g. the whole Hội đồng sư phạm) show the first names and expand on demand (Tổ IT report). */
const PARTICIPANTS_SHOWN = 8;

function VisibleParticipants({ participants, showAttendance }) {
  const [all, setAll] = useState(false);
  const shown = all ? participants : participants.slice(0, PARTICIPANTS_SHOWN);
  const hidden = participants.length - shown.length;
  return (
    <div className="report-detail-people">
      <strong>Nhân sự tham gia ({participants.length})</strong>
      <ul>
        {shown.map((participant) => (
          <li key={participant._id}>
            <span>
              {participant.name}
              {participant.departmentName ? <small> · {participant.departmentName}</small> : null}
            </span>
            {showAttendance ? (
              <span className={`attendance-pill ${participant.status}`}>{statusLabel(participant.status)}</span>
            ) : null}
          </li>
        ))}
      </ul>
      {participants.length > PARTICIPANTS_SHOWN ? (
        <button type="button" className="report-people-more" onClick={() => setAll((value) => !value)} aria-expanded={all}>
          {all ? 'Thu gọn' : `Xem thêm ${hidden} người`}
        </button>
      ) : null}
    </div>
  );
}

function EventDetail({
  event,
  personName,
  onClose,
  showAttendance = true,
  pending = '',
  onEdit,
  onDelete,
  onMarkAttendance,
  onMarkSubordinate,
  canManageSubordinates = false,
}) {
  if (!event) return null;
  const attendanceHint = event.timing?.isUpcoming
    ? 'Chưa đến giờ diễn ra — chưa thể xác nhận tham gia.'
    : event.timing?.isOverdue
      ? 'Đã kết thúc — không thể đổi trạng thái tham gia.'
      : '';
  return (
    <aside className="report-event-detail">
      <button type="button" className="report-detail-close" onClick={onClose} aria-label="Đóng chi tiết">×</button>
      {showAttendance ? (
        <span className={`report-detail-status status-${event.attendanceStatus}`}>
          {statusLabel(event.attendanceStatus)}
        </span>
      ) : null}
      <DutySourceChip item={event} />
      <h3>{event.title || event.content}</h3>
      {event.awaitingApproval ? (
        <p className="report-detail-approval">Chưa được Ban Giám hiệu duyệt. Giáo viên chưa thấy thay đổi này.</p>
      ) : null}
      <dl>
        <div><dt>Nhân sự</dt><dd>{personName}</dd></div>
        <div><dt>Thời gian</dt><dd>{eventTime(event)}</dd></div>
        <div><dt>Ngày</dt><dd>{formatVnDateSpan(event.startDate, event.endDate)}</dd></div>
        <div><dt>Địa điểm</dt><dd>{event.locationNames?.length ? event.locationNames.join(', ') : 'Chưa chỉ định'}</dd></div>
        {event.content ? (
          <div>
            <dt>Nội dung</dt>
            <dd>
              {(event.canManage || event.canReviewerEdit) && onEdit ? (
                <button
                  type="button"
                  className="report-content-edit"
                  onClick={() => onEdit(event)}
                >
                  {event.content}
                </button>
              ) : event.content}
            </dd>
          </div>
        ) : null}
        <div><dt>Hình thức gán</dt><dd>{event.assignmentType === 'individual' ? 'Gán cá nhân' : 'Theo tổ / phòng ban'}</dd></div>
      </dl>
      {showAttendance && onMarkAttendance ? (
        <div className="report-detail-attendance">
          <button
            type="button"
            className={`attend-btn ${event.attendanceStatus === 'attended' ? 'active' : ''}`}
            disabled={Boolean(pending) || !event.canMarkAttendance}
            title={!event.canMarkAttendance ? attendanceHint || 'Chỉ xác nhận trong thời gian diễn ra' : 'Xác nhận đã tham gia'}
            onClick={() => onMarkAttendance(event, 'attended')}
          >
            Đã tham gia
          </button>
          <button
            type="button"
            className={`attend-btn absent ${event.attendanceStatus === 'absent' ? 'active' : ''}`}
            disabled={Boolean(pending) || !event.canMarkAttendance}
            title={!event.canMarkAttendance ? attendanceHint || 'Chỉ xác nhận trong thời gian diễn ra' : 'Xác nhận chưa tham gia'}
            onClick={() => onMarkAttendance(event, 'absent')}
          >
            Chưa tham gia
          </button>
          {!event.canMarkAttendance && attendanceHint ? <small>{attendanceHint}</small> : null}
        </div>
      ) : null}
      {showAttendance && event.subordinateParticipants?.length ? (
        <div className="report-detail-people">
          <strong>Cấp dưới cùng tổ chuyên môn</strong>
          <ul>
            {event.subordinateParticipants.map((participant) => (
              <li key={participant._id}>
                <span>{participant.name}</span>
                <span className={`attendance-pill ${participant.status}`}>{statusLabel(participant.status)}</span>
                {onMarkSubordinate ? (
                  <span className="report-detail-inline-actions">
                    <button
                      type="button"
                      className={`attend-btn ${participant.status === 'attended' ? 'active' : ''}`}
                      disabled={Boolean(pending) || !event.canMarkAttendance || !canManageSubordinates}
                      onClick={() => onMarkSubordinate(event, participant, 'attended')}
                    >
                      Đã tham gia
                    </button>
                    <button
                      type="button"
                      className={`attend-btn absent ${participant.status === 'absent' ? 'active' : ''}`}
                      disabled={Boolean(pending) || !event.canMarkAttendance || !canManageSubordinates}
                      onClick={() => onMarkSubordinate(event, participant, 'absent')}
                    >
                      Chưa tham gia
                    </button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {event.visibleParticipants?.length ? (
        <VisibleParticipants participants={event.visibleParticipants} showAttendance={showAttendance} />
      ) : null}
      <div className="report-detail-actions">
        <DutyChatButton dutyId={event._id} title={event.title || event.content} />
        {(event.canManage || event.canReviewerEdit) && onEdit ? (
          <CardIconButton
            className="work-edit-button"
            title={event.canManage ? 'Sửa' : 'Sửa (Ban Giám hiệu)'}
            disabled={Boolean(pending)}
            onClick={() => onEdit(event)}
          >
            <PencilIcon />
          </CardIconButton>
        ) : null}
        {event.canManage && onDelete ? (
          <CardIconButton
            className="work-delete-button"
            title="Xóa"
            disabled={Boolean(pending)}
            onClick={() => onDelete(event)}
          >
            <TrashIcon />
          </CardIconButton>
        ) : null}
      </div>
      {event.canViewHistory ? <DutyChangeHistory key={event._id} dutyId={event._id} /> : null}
    </aside>
  );
}

/** The viewer's own private item: no roster, chat or history, only its time, note and edit. */
function PersonalEventDetail({ event, onClose, onEdit }) {
  const { todo } = event;
  const editable = !todo.completedAt && todo.doneStatus !== 'pending';
  return (
    <aside className="report-event-detail">
      <button type="button" className="report-detail-close" onClick={onClose} aria-label="Đóng chi tiết">×</button>
      <DutySourceChip item={event} />
      <h3>{event.title}</h3>
      <dl>
        <div><dt>Thời gian</dt><dd>{formatTodoMoment(todo.dueAt)}</dd></div>
        {todo.note ? <div><dt>Ghi chú</dt><dd>{todo.note}</dd></div> : null}
        {todo.remindAt ? <div><dt>Nhắc lúc</dt><dd>{formatTodoMoment(todo.remindAt)}</dd></div> : null}
        {todo.completedAt ? <div><dt>Trạng thái</dt><dd>Đã hoàn thành</dd></div> : null}
      </dl>
      <p>Chỉ mình bạn thấy. Bấm Đã hoàn thành hoặc Xóa ở mục Lịch riêng của tôi.</p>
      {editable ? (
        <div className="report-detail-actions">
          <CardIconButton className="work-edit-button" title="Sửa" onClick={() => onEdit(event)}>
            <PencilIcon />
          </CardIconButton>
        </div>
      ) : null}
    </aside>
  );
}

export default function DutyReportsView(props) {
  return (
    <PersonalReminderQueryBoundary fallback={<DutyReportsViewBody {...props} reminderFailed />}>
      <DutyReportsViewBody {...props} />
    </PersonalReminderQueryBoundary>
  );
}

function DutyReportsViewBody({
  currentUserId = '',
  onEdit = null,
  focusDutyId = null,
  openChat = false,
  focusToken = null,
  reminderFailed = false,
} = {}) {
  // Góp ý tập huấn 2026-12-21: Lịch công tác cá nhân opens as Danh sách.
  const [mode, setMode] = useState('list');
  const [anchor, setAnchor] = useState(() => new Date());
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [peopleCollapsed, setPeopleCollapsed] = useState(false);
  // Toàn màn hình (Tổ IT report): the calendar panel covers the page; Esc or the button leaves it.
  const [fullscreen, setFullscreen] = useState(false);
  const [pending, setPending] = useState('');
  const [listTab, setListTab] = useState(DUTY_LIST_TAB_UPCOMING);
  const [search, setSearch] = useState(() => emptyDutySearch());
  const [editingEvent, setEditingEvent] = useState(null);
  const [editingTodo, setEditingTodo] = useState(null);
  const dutyChatFocusTarget = openChat && focusDutyId
    ? { openChat: true, sourceType: 'duty_chat', sourceId: focusDutyId, token: focusToken }
    : null;
  const dutyChatModal = useNotificationChatModal(dutyChatFocusTarget, 'duty_chat');
  const setAttendance = useMutation(anyApi.duties.setAttendance);
  const setAttendanceForUser = useMutation(anyApi.duties.setAttendanceForUser);
  const removeDuty = useMutation(anyApi.duties.remove);
  const calendarRange = useMemo(
    () => viewRange(mode === 'list' ? 'week' : mode, anchor),
    [mode, anchor],
  );
  const listWindow = useMemo(() => (mode === 'list' ? dutyListDateWindow() : null), [mode]);
  const queryUserId = selectedUserId || currentUserId || '';
  const queryArgs = {
    ...(queryUserId ? { userId: queryUserId } : {}),
    startDate: listWindow ? listWindow.startDate : toIsoDate(calendarRange.start),
    endDate: listWindow ? listWindow.endDate : toIsoDate(calendarRange.end),
  };
  const data = useCachedDutySchedule({
    userId: currentUserId,
    view: 'personal',
    mode,
    startDate: queryArgs.startDate,
    endDate: queryArgs.endDate,
    selectedUserId: queryUserId,
    revisionQuery: anyApi.reports.dutyCalendarRevision,
    dataQuery: anyApi.reports.dutyCalendar,
    queryArgs,
    prepare: refreshCachedDutyCalendar,
  });
  // Own private items join the calendar in this browser only: owner-only query, never in the schedule cache.
  const myPrivate = useQuery(anyApi.personalTodos.listMine, data?.isSelectedSelf ? {} : 'skip');
  const allEvents = useMemo(
    () => [
      ...(data?.events || []),
      ...(data?.isSelectedSelf ? personalScheduleEvents(myPrivate, { startDate: queryArgs.startDate, endDate: queryArgs.endDate }) : []),
    ],
    [data?.events, data?.isSelectedSelf, myPrivate, queryArgs.startDate, queryArgs.endDate],
  );
  const myDutyReminders = useQuery(
    anyApi.personalReminders.listMine,
    !reminderFailed && data?.isSelectedSelf ? { kind: 'duty' } : 'skip',
  );

  useEffect(() => {
    if (!fullscreen) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape' && !document.querySelector('.report-event-detail, .work-modal-backdrop')) setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  useEffect(() => {
    if (data?.selectedUserId && !selectedUserId) {
      setSelectedUserId(data.selectedUserId);
    }
  }, [data?.selectedUserId, selectedUserId]);

  const previousUserId = useRef(selectedUserId);
  useEffect(() => {
    if (previousUserId.current && previousUserId.current !== selectedUserId) {
      setSelectedEvent(null);
    }
    previousUserId.current = selectedUserId;
  }, [selectedUserId]);

  useEffect(() => {
    setSelectedEvent(null);
  }, [mode, anchor]);

  useEffect(() => {
    if (!focusDutyId || !openChat) return;
    setMode('list');
    setSearch(emptyDutySearch());
  }, [focusDutyId, openChat, focusToken]);

  useEffect(() => {
    if (!focusDutyId || !data?.events?.length) return;
    const focused = data.events.find((event) => String(event._id) === String(focusDutyId));
    if (!focused) return;
    if (openChat) setListTab(tabForDuty(focused));
    setSelectedEvent(focused);
  }, [focusDutyId, openChat, focusToken, data?.events]);

  useEffect(() => {
    if (!editingEvent?._id) return;
    const next = data?.events?.find((event) => String(event._id) === String(editingEvent._id));
    if (next && next !== editingEvent) setEditingEvent(next);
    if (data?.events && !next) setEditingEvent(null);
  }, [data?.events, editingEvent?._id]);

  const runMutation = async (name, operation) => {
    setPending(name);
    try {
      await operation();
    } catch (error) {
      console.error('Duty calendar mutation failed', name, error);
    } finally {
      setPending('');
    }
  };

  const movePeriod = (direction) => {
    if (mode === 'week') setAnchor((current) => addDays(current, direction * 7));
    else if (mode === 'month') setAnchor((current) => addMonths(current, direction));
    else if (mode === 'year') setAnchor((current) => new Date(current.getFullYear() + direction, current.getMonth(), 1));
  };

  const searchedEvents = useMemo(
    () => filterDutiesBySearch(allEvents, search),
    [allEvents, search],
  );
  const events = useMemo(() => (
    mode === 'list' ? filterDutiesByTab(searchedEvents, listTab) : searchedEvents
  ), [searchedEvents, mode, listTab]);
  const attendanceEnabled = data?.attendanceConfirmationEnabled !== false;
  const attendedCount = events.filter((event) => event.attendanceStatus === 'attended').length;
  const pendingCount = events.filter((event) => event.attendanceStatus === 'pending').length;
  const dutyReminderMap = useMemo(() => reminderMapFromList(myDutyReminders), [myDutyReminders]);
  const showDutyReminders = !reminderFailed
    && Boolean(data?.isSelectedSelf)
    && mode === 'list'
    && listTab === DUTY_LIST_TAB_UPCOMING;
  // Cột Nhân sự only for Xem tối cao (duties view_all / admin-mod); everyone else sees their own calendar.
  const showPeople = data?.visibilityScope === 'all';
  const scheduleSheet = useMemo(
    () => (mode === 'week' || mode === 'month'
      ? buildSharedScheduleRows(mode, toSharedIsoDate(anchor), events)
      : null),
    [mode, anchor, events],
  );
  const openDutyEditor = (event) => {
    if (event?.todo) {
      setSelectedEvent(null);
      setEditingTodo(event.todo);
      return;
    }
    if (!dutyEditModeFor(event)) return;
    setEditingEvent(event);
  };
  const deleteDuty = (event) => {
    if (!event?.canManage) return;
    if (!window.confirm('Xóa công tác này?')) return;
    void runMutation(`del-${event._id}`, async () => {
      await removeDuty({ id: event._id });
      setSelectedEvent((current) => (String(current?._id) === String(event._id) ? null : current));
    });
  };
  const toggleSelectedEvent = (event) => {
    setSelectedEvent((current) => (String(current?._id) === String(event._id) ? null : event));
  };
  const eventFromScheduleRow = (row) => (
    events.find((item) => String(item._id) === String(row.eventId)) || null
  );
  const peopleGroups = useMemo(() => {
    const groups = new Map();
    for (const person of data?.people || []) {
      const departmentName = person.departmentName || 'Chưa gán tổ chuyên môn';
      const people = groups.get(departmentName) || [];
      people.push(person);
      groups.set(departmentName, people);
    }
    return [...groups.entries()]
      .map(([departmentName, people]) => ({ departmentName, people }))
      .sort((a, b) => {
        const aHasSelf = a.people.some((person) => person.isSelf);
        const bHasSelf = b.people.some((person) => person.isSelf);
        return Number(bHasSelf) - Number(aHasSelf) ||
          a.departmentName.localeCompare(b.departmentName, 'vi');
      });
  }, [data?.people]);

  const dutyChatEvent = (data?.events || []).find(
    (event) => String(event._id) === String(dutyChatModal.entityId),
  );

  return (
    <section className="duty-reports-view">
      {data === undefined ? (
        <div className="report-loading">
          <span />
          <p>Đang dựng lịch công tác…</p>
        </div>
      ) : (
        <div className={`report-workspace ${peopleCollapsed || !showPeople ? 'people-collapsed' : ''}${showPeople ? '' : ' no-people'}${fullscreen ? ' is-fullscreen' : ''}`}>
          {showPeople ? (
          <aside className="report-people-panel">
            <div className="report-panel-heading">
              <span>Nhân sự</span>
              <strong>{data.people.length}</strong>
            </div>
            <p>
              {data.people.length > 1
                ? 'Chọn một người để xem lịch công tác.'
                : 'Lịch công tác của bạn.'}
            </p>
            <div className="report-people-list">
              {peopleGroups.map((group) => (
                <section className="report-people-group" key={group.departmentName}>
                  <header>
                    <span>{group.departmentName}</span>
                    <small>{group.people.length}</small>
                  </header>
                  <div className="report-people-group-list">
                    {group.people.map((person) => (
                      <button
                        type="button"
                        className={`report-person ${String(person._id) === String(data.selectedUserId) ? 'active' : ''}`}
                        key={person._id}
                        onClick={() => setSelectedUserId(person._id)}
                      >
                        <PersonAvatar name={person.name} />
                        <span>
                          <strong>{person.name}</strong>
                          <small>
                            {person.isSelf ? 'Lịch của tôi' : person.positionName || 'Chưa gán chức vụ'}
                          </small>
                        </span>
                        <i aria-hidden="true">›</i>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </aside>
          ) : null}

          <main className="report-calendar-panel">
            <div className="report-calendar-search">
              <DutyListSearch value={search} onChange={setSearch} />
            </div>
            <div className="report-calendar-toolbar">
              {showPeople ? (
              <button
                type="button"
                className="report-panel-toggle"
                onClick={() => setPeopleCollapsed((collapsed) => !collapsed)}
                aria-label={peopleCollapsed ? 'Hiện cột nhân sự' : 'Ẩn cột nhân sự'}
                aria-expanded={!peopleCollapsed}
                title={peopleCollapsed ? 'Hiện cột nhân sự' : 'Ẩn cột nhân sự'}
              >
                <span aria-hidden="true">{peopleCollapsed ? '›' : '‹'}</span>
                <small>{peopleCollapsed ? 'Nhân sự' : 'Ẩn nhân sự'}</small>
              </button>
              ) : null}
              <div className="report-calendar-title">
                <span>Lịch công tác của {data.selectedUserName}</span>
                <h3>{mode === 'list' ? 'Danh sách' : calendarRange.title}</h3>
              </div>
              <div className="report-toolbar-actions">
                {mode !== 'list' ? (
                  <div className="report-period-nav">
                    <button type="button" onClick={() => movePeriod(-1)} aria-label="Kỳ trước">‹</button>
                    <button type="button" className="today-button" onClick={() => setAnchor(new Date())}>Hôm nay</button>
                    <button type="button" onClick={() => movePeriod(1)} aria-label="Kỳ sau">›</button>
                  </div>
                ) : null}
                <button
                  type="button"
                  className="report-fullscreen-toggle"
                  onClick={() => setFullscreen((value) => !value)}
                  aria-pressed={fullscreen}
                  title={fullscreen ? 'Thoát toàn màn hình (Esc)' : 'Xem toàn màn hình'}
                >
                  {fullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}
                </button>
                <div className="report-mode-switch">
                  {VIEW_OPTIONS.map(([id, label]) => (
                    <button type="button" className={mode === id ? 'active' : ''} key={id} onClick={() => setMode(id)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {mode === 'list' ? (
              <div className="report-list-tabs">
                <DutyListTabs tab={listTab} onChange={setListTab} />
              </div>
            ) : null}

            <div className={`report-summary-row ${attendanceEnabled ? '' : 'attendance-hidden'}`}>
              <div><strong>{events.length}</strong><span>Công tác trong kỳ</span></div>
              {attendanceEnabled ? <div className="attended"><strong>{attendedCount}</strong><span>Đã tham gia</span></div> : null}
              {attendanceEnabled ? <div className="pending"><strong>{pendingCount}</strong><span>Chưa xác nhận</span></div> : null}
              <span className="report-summary-note">Dữ liệu cập nhật theo lịch được phân công</span>
            </div>

            <DutySourceLegend kinds={data.isSelectedSelf ? undefined : ['school', 'department', 'unit']} />

            <div className="report-calendar-stage">
              {mode === 'list' ? (
                events.length ? (
                  <div className="duty-modern-list report-duty-list">
                    {events.map((event) => {
                      const cardOpen = String(selectedEvent?._id || '') === String(event._id);
                      return (
                      <article className={`duty-modern-card src-${dutySourceOf(event)} ${cardOpen ? 'is-open' : ''}`} key={event._id} data-focus-id={event._id}>
                        <PersonalReminderLayout
                          show={showDutyReminders && !event.todo}
                          panel={(
                            <PersonalReminderPanel
                              kind="duty"
                              sourceType="duty"
                              sourceId={event._id}
                              label="Công tác"
                              reminder={dutyReminderMap.get(String(event._id))}
                            />
                          )}
                        >
                          <button
                            type="button"
                            className="duty-card-toggle"
                            onClick={() => toggleSelectedEvent(event)}
                            aria-expanded={cardOpen}
                            aria-label={cardOpen ? 'Thu gọn' : 'Chi tiết'}
                            title={cardOpen ? 'Thu gọn' : 'Chi tiết'}
                          >
                            <DutyListSummary item={event} />
                            <CardExpandHint open={cardOpen} />
                          </button>
                        </PersonalReminderLayout>
                        <div className="row-actions duty-actions">
                          {event.todo ? (
                            event.todo.completedAt || event.todo.doneStatus === 'pending' ? null : (
                              <CardIconButton className="work-edit-button" title="Sửa" onClick={() => openDutyEditor(event)}>
                                <PencilIcon />
                              </CardIconButton>
                            )
                          ) : <DutyChatButton dutyId={event._id} title={event.title || event.content} />}
                          {!event.canManage && event.canReviewerEdit ? (
                            <CardIconButton
                              className="work-edit-button"
                              title="Sửa (Ban Giám hiệu)"
                              disabled={Boolean(pending)}
                              onClick={() => openDutyEditor(event)}
                            >
                              <PencilIcon />
                            </CardIconButton>
                          ) : null}
                          {event.canManage ? (
                            <>
                              <CardIconButton
                                className="work-edit-button"
                                title="Sửa"
                                disabled={Boolean(pending)}
                                onClick={() => openDutyEditor(event)}
                              >
                                <PencilIcon />
                              </CardIconButton>
                              <CardIconButton
                                className="work-delete-button"
                                title="Xóa"
                                disabled={Boolean(pending)}
                                onClick={() => deleteDuty(event)}
                              >
                                <TrashIcon />
                              </CardIconButton>
                            </>
                          ) : null}
                        </div>
                      </article>
                      );
                    })}
                  </div>
                ) : (
                  <DutyListEmpty
                    tab={listTab}
                    filtered={Boolean(allEvents.length) && searchedEvents.length === 0}
                  />
                )
              ) : mode === 'week' || mode === 'month' ? (
                <DutyScheduleTable
                  title={scheduleSheet.range.title}
                  rows={scheduleSheet.rows}
                  hideParticipants
                  showSource
                  onEditContent={(row) => openDutyEditor(eventFromScheduleRow(row))}
                  onSelectEvent={(row) => {
                    const event = eventFromScheduleRow(row);
                    if (event) setSelectedEvent(event);
                  }}
                />
              ) : (
                <PeriodCalendar mode="year" anchor={anchor} events={events} onSelect={setSelectedEvent} />
              )}
              {mode === 'year' && !events.length ? (
                <div className="report-empty-overlay">
                  <span>✦</span>
                  <strong>Kỳ này đang trống lịch</strong>
                  <small>Hãy chuyển sang kỳ khác hoặc chọn nhân sự khác.</small>
                </div>
              ) : null}
            </div>
          </main>

          {selectedEvent?.todo ? (
            <PersonalEventDetail event={selectedEvent} onClose={() => setSelectedEvent(null)} onEdit={openDutyEditor} />
          ) : <EventDetail
            event={selectedEvent}
            personName={data.selectedUserName}
            showAttendance={attendanceEnabled}
            pending={pending}
            canManageSubordinates={Boolean(data.canManageSubordinates)}
            onEdit={openDutyEditor}
            onDelete={deleteDuty}
            onMarkAttendance={
              attendanceEnabled && (data.isSelectedSelf ? data.canEdit : data.canManageSubordinates)
                ? (event, status) => {
                    const action = data.isSelectedSelf
                      ? () => setAttendance({ dutyId: event._id, status })
                      : () => setAttendanceForUser({ dutyId: event._id, userId: data.selectedUserId, status });
                    void runMutation(`att-${event._id}-${status}`, action);
                  }
                : null
            }
            onMarkSubordinate={
              attendanceEnabled && data.canManageSubordinates
                ? (event, participant, status) => {
                    void runMutation(`sub-${event._id}-${participant._id}-${status}`, () =>
                      setAttendanceForUser({ dutyId: event._id, userId: participant._id, status }),
                    );
                  }
                : null
            }
            onClose={() => setSelectedEvent(null)}
          />}
          {editingTodo ? <PersonalScheduleModal todo={editingTodo} onClose={() => setEditingTodo(null)} /> : null}
          {editingEvent ? (
            <DutyEditModal
              duty={editingEvent}
              mode={dutyEditModeFor(editingEvent) || 'manager'}
              onClose={() => setEditingEvent(null)}
            />
          ) : null}
        </div>
      )}
      {dutyChatModal.open ? (
        <DutyChatModal
          dutyId={dutyChatModal.entityId}
          title={dutyChatEvent?.title || dutyChatEvent?.content || 'Công tác'}
          onClose={dutyChatModal.close}
        />
      ) : null}
    </section>
  );
}
