// Bán trú: fictional boarding periods (kỳ bán trú) and the participant report.
// Mirrors convex/boarding.ts (listAdmin, report). ALL DATA IS FICTIONAL.
import { DAY, T0, USERS, departmentById, menuAccessFor, positionById, userById } from './personas.js';
import { STUDENTS } from './homeroom.js';
import { DEFAULT_EVAL_CRITERIA } from '../../../../convex/boardingPolicy.ts';

const PERIODS = [
  { _id: 'bp_2627_1', semester: 1, schoolYear: '2026-2027', participantUserIds: ['u_teacher', 'u_t5', 'u_gvcn', 'u_t6', 'u_t7', 'u_leader', 'u_t8'] },
  { _id: 'bp_2526_2', semester: 2, schoolYear: '2025-2026', participantUserIds: ['u_teacher', 'u_gvcn', 'u_t7', 'u_t8'] },
  { _id: 'bp_2526_1', semester: 1, schoolYear: '2025-2026', participantUserIds: ['u_t5', 'u_gvcn', 'u_t6'] },
].map((row) => ({ ...row, active: true, createdBy: 'u_clerk', updatedBy: 'u_clerk', createdAt: T0 - 40 * DAY, updatedAt: T0 - 40 * DAY, _creationTime: T0 - 40 * DAY }));

// Videos show a period right after "Tạo kỳ bán trú" through state.extraBoardingPeriods
// ([{ _id, semester, schoolYear, participantUserIds }]); newest first like convex/boarding.ts.
function periodsFor(state = {}) {
  const extra = (state.extraBoardingPeriods || []).map((row) => ({ active: true, createdBy: 'u_clerk', updatedBy: 'u_clerk', createdAt: T0, updatedAt: T0, _creationTime: T0, ...row }));
  if (!extra.length) return PERIODS;
  return [...PERIODS, ...extra].sort((a, b) => b.schoolYear.localeCompare(a.schoolYear) || b.semester - a.semester);
}

const slim = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  departmentName: departmentById(user.departmentId)?.name || '',
  positionName: positionById(user.positionId)?.name || '',
});

const isOps = (user) => user.role === 'admin' || user.role === 'moderator';

function listAdmin(_args, { state } = {}) {
  const PERIODS = periodsFor(state);
  const users = USERS.filter((u) => u.status === 'active').map(slim).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  return {
    users,
    periods: PERIODS.map((period) => ({
      ...period,
      participants: period.participantUserIds.map((id) => users.find((u) => u._id === id)).filter(Boolean),
    })),
  };
}

function report(args, { persona, state }) {
  const PERIODS = periodsFor(state);
  const access = menuAccessFor(persona);
  const canViewAll = isOps(persona) || access.reports === 'view_all';
  const visible = USERS.filter((u) => u.status === 'active' && (canViewAll || u.departmentId === persona.departmentId));
  const periods = PERIODS.filter((p) => p.participantUserIds.some((id) => visible.some((u) => u._id === id)));
  const selected = periods.find((p) => p._id === args?.periodId) || periods[0] || null;
  const participants = visible
    .filter((u) => selected?.participantUserIds.includes(u._id))
    .map((u) => ({ ...slim(userById(u._id)) }))
    .sort((a, b) => a.departmentName.localeCompare(b.departmentName, 'vi') || a.name.localeCompare(b.name, 'vi'));
  const byDept = new Map();
  for (const p of participants) byDept.set(p.departmentName, [...(byDept.get(p.departmentName) || []), p]);
  return {
    visibilityScope: canViewAll ? 'all' : 'department',
    periods: periods.map((p) => ({ _id: p._id, semester: p.semester, schoolYear: p.schoolYear, participantCount: p.participantUserIds.length })),
    selectedPeriod: selected ? { _id: selected._id, semester: selected.semester, schoolYear: selected.schoolYear } : null,
    groups: [...byDept.entries()].map(([departmentName, list]) => ({ departmentName, participants: list, participantCount: list.length })),
    totalParticipants: participants.length,
  };
}

// ------------------------------------------------------------------ lớp bán trú (boardingMeals)
// Mirrors convex/boardingMeals.ts. Fictional students only (Học sinh Mẫu NN from homeroom.js).
const YEAR = { _id: 'sy_2627', name: '2026-2027', startDate: '2026-08-01', endDate: '2027-07-31' };
const BT_CLASSES = [
  { _id: 'bt_1', name: 'Cô Lan', room: 'Phòng BT1', gender: 'nu', staff: ['u_teacher'] },
  { _id: 'bt_2', name: 'Thầy Minh', room: 'Hội trường', gender: 'nam', staff: ['u_t5'] },
  { _id: 'bt_3', name: 'Cô Hạnh', room: 'Lớp 7/5', gender: 'nu', staff: [] },
];
const DIETS = ['none', 'none', 'buddhist', 'none', 'catholic', 'none', 'all_year', 'none'];
const ALLERGIES = { 1: 'Tôm, cua', 4: 'Đậu phộng', 9: 'Hải sản', 13: 'Sữa tươi' };
const MAIN_CLASSES = ['7/2', '7/3', '8/1'];
const BUDDHIST = ['2026-12-09', '2026-12-23', '2027-01-07', '2027-01-21'];
const CATHOLIC = ['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25'];
function btMembers() {
  return STUDENTS.slice(0, 30).map((st, i) => ({
    _id: `bm_${i + 1}`,
    classId: BT_CLASSES[i % 3]._id,
    studentId: st._id,
    fullName: st.fullName,
    dateOfBirth: st.dateOfBirth,
    gender: st.gender === 'male' ? 'Nam' : 'Nữ',
    mainClass: MAIN_CLASSES[i % 3],
    diet: DIETS[i % DIETS.length],
    allergyNote: ALLERGIES[i] || '',
    extraChayDates: i === 3 ? ['2026-12-11'] : [],
    noChayDates: [],
  }));
}
function menuOn(m, date) {
  if (m.noChayDates.includes(date)) return 'normal';
  if (m.extraChayDates.includes(date)) return m.diet === 'catholic' ? 'catholic' : 'buddhist';
  if (m.diet === 'all_year') return 'buddhist';
  if (m.diet === 'buddhist' && BUDDHIST.includes(date)) return 'buddhist';
  if (m.diet === 'catholic' && CATHOLIC.includes(date)) return 'catholic';
  return 'normal';
}
const btRole = (persona) => {
  if (isOps(persona)) return 'manager';
  const level = menuAccessFor(persona).boarding;
  return level === 'boarding_manager' ? 'manager' : level === 'boarding_staff' ? 'staff' : null;
};
const visibleClasses = (persona) => {
  const role = btRole(persona);
  return BT_CLASSES.filter((c) => role === 'manager' || (role === 'staff' && c.staff.includes(persona._id)));
};
function overview(_args, { persona }) {
  const role = btRole(persona);
  const members = btMembers();
  return {
    role,
    schoolYear: YEAR,
    schoolYears: role === 'manager' ? [{ ...YEAR, active: true }] : [],
    classes: visibleClasses(persona).map((c) => {
      const list = members.filter((m) => m.classId === c._id);
      return {
        _id: c._id,
        name: c.name,
        room: c.room,
        gender: c.gender,
        note: '',
        counts: { total: list.length, chay: list.filter((m) => m.diet !== 'none').length, allergy: list.filter((m) => m.allergyNote).length },
        staff: c.staff.map((id) => ({ userId: id, name: userById(id)?.name || '', kind: NANNY_IDS.has(id) ? 'nanny' : 'teacher' })),
      };
    }),
    staffCandidates: role === 'manager' ? [...USERS.filter((u) => u.status === 'active' && !NANNY_IDS.has(u._id)).slice(0, 5), ...USERS.filter((u) => NANNY_IDS.has(u._id))].map((u) => ({ _id: u._id, name: u.name, email: u.email, kind: NANNY_IDS.has(u._id) ? 'nanny' : 'teacher' })) : [],
  };
}
function classDetail(args, { persona }) {
  const c = BT_CLASSES.find((x) => x._id === args.classId) || BT_CLASSES[0];
  const date = args.date || '2026-12-09';
  const list = btMembers().filter((m) => m.classId === c._id);
  return {
    date,
    canManage: btRole(persona) === 'manager',
    day: {
      cutoff: '09:00',
      mealState: btRole(persona) === 'manager' ? 'open' : 'locked',
      canAttend: true,
      cancelledStudentIds: [list[5]?.studentId].filter(Boolean),
      absentStudentIds: [list[8]?.studentId].filter(Boolean),
      attendanceAt: null,
      attendanceByName: '',
    },
    class: { _id: c._id, name: c.name, room: c.room, gender: c.gender, note: '' },
    members: btMembers().filter((m) => m.classId === c._id).map((m) => ({ ...m, menuToday: menuOn(m, date) })),
  };
}
function dayList(args, { persona }) {
  const ids = new Set(visibleClasses(persona).map((c) => c._id));
  const totals = { members: 0, cancelled: 0, absent: 0, total: 0, normal: 0, buddhist: 0, catholic: 0 };
  const rows = btMembers()
    .filter((m) => ids.has(m.classId))
    .map((m, i) => {
      const c = BT_CLASSES.find((x) => x._id === m.classId);
      const menu = menuOn(m, args.date);
      const cancelled = i === 15 || i === 22;
      const absent = i === 24;
      totals.members += 1;
      if (cancelled) totals.cancelled += 1;
      else { totals.total += 1; totals[menu] += 1; }
      if (absent) totals.absent += 1;
      return { cancelled, absent, className: c.name, room: c.room, fullName: m.fullName, dateOfBirth: m.dateOfBirth, gender: m.gender, mainClass: m.mainClass, diet: m.diet, menu, allergyNote: m.allergyNote };
    });
  const byClass = visibleClasses(persona).map((c, ci) => {
    const list = rows.filter((r) => r.className === c.name);
    const eating = list.filter((r) => !r.cancelled);
    return {
      classId: c._id, className: c.name, room: c.room, staff: c.staff.map((id) => userById(id)?.name || ''),
      members: list.length, cancelled: list.length - eating.length, total: eating.length,
      normal: eating.filter((r) => r.menu === 'normal').length, buddhist: eating.filter((r) => r.menu === 'buddhist').length,
      catholic: eating.filter((r) => r.menu === 'catholic').length, absent: list.filter((r) => r.absent).length, attendanceTaken: ci !== 2,
    };
  });
  return {
    date: args.date, rows, totals, byClass, cutoff: '09:00', locked: true, canManage: btRole(persona) === 'manager',
    menu: { normal: 'Cơm trắng\nCanh chua cá lóc\nThịt kho trứng', buddhist: 'Cơm trắng\nCanh rau củ\nĐậu hũ sốt cà', catholic: 'Cơm trắng\nCanh chua\nCá kho tộ', dessert: 'Chuối' },
  };
}
function studentPicker() {
  const taken = new Map(btMembers().map((m) => [m.studentId, m.classId]));
  return STUDENTS.map((st, i) => ({
    _id: st._id,
    fullName: st.fullName,
    dateOfBirth: st.dateOfBirth,
    mainClass: MAIN_CLASSES[i % 3],
    boardingClassId: taken.get(st._id) || '',
    boardingClassName: BT_CLASSES.find((c) => c._id === taken.get(st._id))?.name || '',
  }));
}

// Bảo mẫu accounts (role nanny) of the fixtures: the people scored in Đánh giá bảo mẫu.
const NANNY_IDS = new Set(['u_t5', 'u_t6', 'u_t7']);

// ------------------------------------------------------------------ đánh giá bảo mẫu (boardingEval)
const EVAL_CRITERIA = DEFAULT_EVAL_CRITERIA.map((c, i) => ({ _id: `ec_${i}`, ...c }));
const EVAL_PEOPLE = [
  { userId: 'u_teacher', classes: ['Cô Lan'], counts: { ec_0: 2, ec_6: 1 }, decision: 'continue', comment: 'Đi làm đều, quản lý phòng ngủ tốt.' },
  { userId: 'u_t5', classes: ['Thầy Minh'], counts: { ec_1: 2, ec_8: 1, ec_14: 2, ec_12: 1 }, decision: '', comment: '' },
  { userId: 'u_t6', classes: ['Cô Hạnh'], counts: { ec_3: 1, ec_15: 1 }, decision: 'stop', comment: 'Bỏ vị trí trực phòng ngủ, đã nhắc nhở nhiều lần.' },
  { userId: 'u_t7', classes: ['Cô Hạnh'], counts: {}, decision: 'continue', comment: '' },
];
function evalSummary(args, { persona }) {
  const canEdit = btRole(persona) === 'manager';
  return {
    canEdit,
    baseScore: 100,
    schoolYear: YEAR,
    schoolYears: [{ _id: YEAR._id, name: YEAR.name }],
    month: args.month || '',
    criteria: EVAL_CRITERIA,
    retired: [],
    people: EVAL_PEOPLE.map((p) => {
      const deduction = Object.entries(p.counts).reduce((sum, [id, n]) => sum + EVAL_CRITERIA.find((c) => c._id === id).points * n, 0);
      return { ...p, name: userById(p.userId)?.name || '', active: true, isNanny: true, events: Object.keys(p.counts).length, deduction, score: 100 - deduction };
    }),
  };
}
function evalEvents(args) {
  const p = EVAL_PEOPLE.find((x) => x.userId === args.userId) || EVAL_PEOPLE[0];
  return Object.entries(p.counts).map(([id, n], i) => {
    const c = EVAL_CRITERIA.find((x) => x._id === id);
    return { _id: `ev_${i}`, date: `2026-1${i % 2}-${String(10 + i * 3).padStart(2, '0')}`, group: c.group, label: c.label, points: c.points, count: n, note: i === 0 ? 'Phòng BT1, giờ ngủ trưa' : '', createdByName: 'Đỗ Thị G' };
  });
}

export const queries = {
  'boarding:listAdmin': listAdmin,
  'boarding:report': report,
  'boardingMeals:myRole': (_args, { persona }) => btRole(persona),
  'boardingEval:access': (_args, { persona }) => ({ canView: btRole(persona) === 'manager' || menuAccessFor(persona).boarding === 'view_all', canEdit: btRole(persona) === 'manager' }),
  'boardingEval:summary': evalSummary,
  'boardingEval:personEvents': evalEvents,
  'boardingMeals:overview': overview,
  'boardingMeals:classDetail': classDetail,
  'boardingMeals:dayList': dayList,
  'boardingMeals:studentPicker': studentPicker,
  'boardingMeals:recentLeavers': () => [],
  'boardingMeals:menuWeek': (args, { persona }) => {
    const d = new Date(`${args.date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    const monday = d.toISOString().slice(0, 10);
    const dishes = [
      ['Canh chua cá lóc, thịt kho trứng', 'Canh rau củ, đậu hũ sốt cà', 'Canh chua, cá kho tộ', 'Chuối'],
      ['Canh bí đỏ, gà rô ti', 'Canh bí đỏ, nấm xào', 'Canh bí đỏ, cá chiên', 'Sữa chua'],
      ['Canh cải, bò xào', 'Canh cải, chả chay', 'Canh cải, cá sốt', 'Dưa hấu'],
    ];
    return {
      monday,
      canEdit: btRole(persona) === 'manager',
      days: Array.from({ length: 7 }, (_, i) => {
        const x = new Date(`${monday}T00:00:00Z`);
        x.setUTCDate(x.getUTCDate() + i);
        const m = i < 3 ? dishes[i] : ['', '', '', ''];
        return { date: x.toISOString().slice(0, 10), normal: m[0], buddhist: m[1], catholic: m[2], dessert: m[3] };
      }),
    };
  },
  'boardingMeals:fastingCalendars': () => ({ schoolYearId: YEAR._id, startDate: YEAR.startDate, endDate: YEAR.endDate, buddhist: BUDDHIST, catholic: CATHOLIC }),
};
