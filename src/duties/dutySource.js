import { todoMsToLocalInput } from '../work/personalTodoDisplay.js';
import { dutyEventTiming } from './dutyScheduleCache.js';

/**
 * Who a calendar item comes from (owner 2026-12-22). Colours are the --lvt-src-* tokens; the label is always
 * shown too, so nothing relies on colour alone. The server stores `sourceKind` (convex dutySourceKind);
 * "personal" only exists here, for the viewer's own private items.
 */
export const DUTY_SOURCES = [
  ['personal', 'Cá nhân'],
  ['school', 'Văn thư'],
  ['department', 'Tổ trưởng'],
  ['unit', 'Trưởng phòng ban'],
];
const LABELS = Object.fromEntries(DUTY_SOURCES);

export function dutySourceOf(item) {
  return LABELS[item?.sourceKind] ? item.sourceKind : 'school';
}

export function dutySourceLabel(kind) {
  return LABELS[kind] || LABELS.school;
}

/** Create button of Lịch công tác chung, by what the server will let this person create. */
export function dutyCreateCopy({ isOps = false, isTeamLead = false, isUnitLeader = false } = {}) {
  if (isOps) {
    return { label: 'Tạo lịch công tác chung', hint: 'Lịch chung của trường: Ban Giám hiệu duyệt rồi mới hiện cho mọi người.' };
  }
  if (isTeamLead && isUnitLeader) {
    return { label: 'Tạo lịch cho tổ / phòng ban', hint: 'Hiện ngay cho người được chọn trong tổ hoặc phòng ban của bạn, không cần duyệt.' };
  }
  if (isUnitLeader) {
    return { label: 'Tạo lịch cho phòng ban', hint: 'Hiện ngay cho người được chọn trong phòng ban của bạn, không cần duyệt.' };
  }
  return { label: 'Tạo lịch cho tổ', hint: 'Hiện ngay cho người được chọn trong tổ của bạn, không cần duyệt.' };
}

/**
 * The viewer's own private items (personalTodos.listMine) as calendar events. Built in the browser from the
 * owner-only query and never written to the schedule cache. Items without a date stay in "Lịch riêng của tôi".
 */
export function personalScheduleEvents(data, { startDate = '', endDate = '' } = {}, now = Date.now()) {
  const events = [];
  for (const todo of [...(data?.open || []), ...(data?.completed || [])]) {
    const [date, time] = todoMsToLocalInput(todo.dueAt).split('T');
    if (!date || (startDate && date < startDate) || (endDate && date > endDate)) continue;
    const span = { startDate: date, endDate: date, startTime: time, endTime: time };
    events.push({
      ...span,
      _id: `todo:${todo._id}`,
      todo,
      sourceKind: 'personal',
      title: todo.title,
      content: todo.note || '',
      allDay: false,
      locationNames: [],
      locationText: '',
      canChat: false,
      canManage: false,
      timing: todo.completedAt
        ? { isOngoing: false, isUpcoming: false, isOverdue: true, nearDeadline: false }
        : dutyEventTiming(span, now),
    });
  }
  return events;
}
