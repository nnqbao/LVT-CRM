import { DUTY_MENU_PATH, dutiesPathname, parseDutyPath } from './duties/dutyRoutes.js';

const MENU_PATHS = Object.freeze({
  reports: '/bao-cao/cong-viec',
  notifications: '/thong-bao',
  duties: '/cong-tac',
  chat: '/trao-doi',
  work: '/cong-viec',
  homeroom: '/lop-chu-nhiem',
  attendance: '/diem-danh',
  'people-review': '/danh-gia-nhan-su',
  'staff-faults': '/ghi-nhan-loi',
  feedback: '/gop-y',
  register: '/so-van-ban',
  records: '/ho-so-cong-khai',
  'ai-settings': '/thiet-lap-ai',
  'tech-reports': '/gop-y-ky-thuat',
  profile: '/thong-tin-ca-nhan',
  'change-password': '/doi-mat-khau',
  devices: '/quan-ly-thiet-bi-dang-nhap',
  'duties-management': '/quan-ly-cong-tac',
  boarding: '/ban-tru',
  'work-management': '/quan-ly-cong-viec',
  users: '/thiet-lap-nguoi-dung',
  departments: '/thiet-lap-to-chuyen-mon',
  units: '/thiet-lap-phong-ban',
  roles: '/thiet-lap-nhom-quyen',
  positions: '/thiet-lap-chuc-vu',
  'document-types': '/thiet-lap-loai-van-ban',
  'school-years': '/thiet-lap-nam-hoc',
  teachers: '/thiet-lap-giao-vien',
  timetable: '/thiet-lap-lich-day',
  subjects: '/thiet-lap-mon-hoc',
  'test-types': '/thiet-lap-loai-kiem-tra',
  'display-settings': '/thiet-lap-hien-thi',
  'design-library': '/thu-vien-giao-dien',
});

/** Left-sidebar "Chức năng chính" in display order. */
const PRIMARY_MENUS = Object.freeze([
  ['reports', 'Báo cáo'],
  ['notifications', 'Thông báo'],
  ['chat', 'Trao đổi'],
  ['duties', 'Lịch công tác'],
  ['work', 'Công việc'],
  ['homeroom', 'Lớp học'],
  ['attendance', 'Điểm danh'],
  ['boarding', 'Bán trú'],
  ['people-review', 'Đánh giá nhân sự'],
  ['staff-faults', 'Ghi nhận lỗi'],
  ['register', 'Sổ văn bản'],
  ['records', 'Hồ sơ công khai'],
  ['feedback', 'Góp ý'],
  ['ai-settings', 'Thiết lập AI'],
  ['tech-reports', 'Góp ý kỹ thuật'],
]);

/** "Thiết lập tối cao" (Administrator only). */
const SUPREME_SETTINGS = Object.freeze([
  ['users', 'Thiết lập người dùng'],
  ['departments', 'Thiết lập tổ chuyên môn'],
  ['units', 'Thiết lập phòng ban'],
  ['roles', 'Thiết lập nhóm quyền'],
  ['positions', 'Thiết lập chức vụ'],
  ['document-types', 'Thiết lập loại văn bản'],
  ['school-years', 'Thiết lập năm học'],
  ['teachers', 'Thiết lập giáo viên'],
  ['timetable', 'Thiết lập lịch dạy'],
  ['subjects', 'Thiết lập môn học'],
  ['test-types', 'Thiết lập loại kiểm tra'],
  ['display-settings', 'Thiết lập hiển thị'],
  ['design-library', 'Thư viện giao diện'],
]);

/**
 * Sidebar visibility (UX only; every Convex query re-checks on the server).
 * - Trao đổi is open to every active account; Công việc ("Việc của tôi") to every one except Bảo mẫu.
 * - Bán trú has its own matrix row (`boarding`); groups saved before it existed
 *   inherit their Báo cáo level on the server (convex/lib.ts resolveUserMenuAccess).
 * @param {string} menuId
 * @param {{ canManageOperations?: boolean, menuAccess?: Record<string, string> | null, isNanny?: boolean, canSeeFeedback?: boolean, canReadRegister?: boolean, hasSharedRegister?: boolean, canReadRecords?: boolean, canSeeAiSettings?: boolean }} [options]
 */
/**
 * Góp ý tập huấn 2026-12-21: the school keeps Lớp học / Điểm danh in another app, so both menus are
 * hidden for everyone (data and server rules stay; a direct link falls back to the default page).
 * The student list lives in Bán trú.
 */
export const RETIRED_MENUS = Object.freeze(['homeroom', 'attendance']);

/**
 * Settings that only served Lớp học (owner 2026-12-22): hidden for Administrator too, a direct link falls back
 * to the default page. Data and server rules stay.
 */
export const RETIRED_SETTINGS = Object.freeze(['teachers', 'timetable', 'subjects', 'test-types']);
export const VISIBLE_SETTINGS = Object.freeze(SUPREME_SETTINGS.filter(([id]) => !RETIRED_SETTINGS.includes(id)));

export function isPrimaryMenuVisible(menuId, { canManageOperations = false, menuAccess = {}, isNanny = false, canSeeFeedback = false, canReadRegister = false, hasSharedRegister = false, canReadRecords = false, canSeeAiSettings = false } = {}) {
  if (RETIRED_MENUS.includes(menuId)) return false;
  // Thiết lập AI, Góp ý kỹ thuật: only the Super Admin emails (server env LVT_AI_SUPER_ADMINS), never by role.
  if (menuId === 'ai-settings' || menuId === 'tech-reports') return Boolean(canSeeAiSettings);
  // Góp ý: Ban giám hiệu 4–5★ and Administrator only (never by role alone: moderators do not see it).
  if (menuId === 'feedback') return Boolean(canSeeFeedback);
  // Sổ văn bản: văn thư (admin/mod) and Ban giám hiệu 4–5★ only (owner 2026-12-16).
  // …plus anyone a văn bản was shared with (góp ý tập huấn 2026-12-21), who sees only that list.
  if (menuId === 'register') return Boolean(canReadRegister || hasSharedRegister);
  // Hồ sơ công khai: every active staff member except Bảo mẫu (owner 2026-12-16).
  if (menuId === 'records') return Boolean(canReadRecords);
  if (canManageOperations) return true;
  if (menuId === 'chat') return true;
  // Công việc (at least Việc của tôi) shows to every staff member; Bảo mẫu only use Bán trú (owner 2026-12-11).
  if (menuId === 'work') return !isNanny;
  const level = menuAccess?.[menuId];
  return Boolean(level) && level !== 'hidden';
}

const REPORT_PATHS = Object.freeze({
  work: '/bao-cao/cong-viec',
  boarding: '/bao-cao/ban-tru',
});

/** Primary menus kept off the left sidebar; still reachable (e.g. header bell). */
const SIDEBAR_HIDDEN_MENUS = Object.freeze(['notifications', 'chat']);

/** Account pages live in the header avatar menu, not the left sidebar. */
const ACCOUNT_MENU_IDS = Object.freeze(['profile', 'change-password', 'devices']);

const ACCOUNT_MENU_TITLES = Object.freeze({
  profile: 'Hồ sơ nội bộ',
  'change-password': 'Đổi mật khẩu',
  devices: 'Quản lý thiết bị đăng nhập',
});

export function isAccountMenu(menuId) {
  return ACCOUNT_MENU_IDS.some((id) => id === menuId);
}

export function isSidebarPrimaryMenu(menuId) {
  return !SIDEBAR_HIDDEN_MENUS.includes(menuId) && !isAccountMenu(menuId);
}

export function titleForAccountMenu(menuId) {
  if (menuId === 'change-password' || menuId === 'devices') {
    return ACCOUNT_MENU_TITLES[menuId];
  }
  return ACCOUNT_MENU_TITLES.profile;
}

const HIDDEN_MENU_ALIASES = Object.freeze({
  '/quan-ly-cong-tac': { menu: 'duties' },
  '/quan-ly-cong-viec': { menu: 'work' },
  '/quan-ly-ban-tru': { menu: 'boarding' },
  '/bao-cao/cong-tac': { menu: 'duties', dutyPath: '/cong-tac/chung' },
  // Thiết lập địa điểm was removed: duty locations are free text now.
  '/thiet-lap-dia-diem': { menu: 'departments' },
  '/ho-so-noi-bo': { menu: 'profile' },
});

/** @type {Map<string, { menu: string, reportSection?: string }>} */
const PATH_ROUTES = new Map(
  Object.entries(MENU_PATHS).map(([menu, pathname]) => [pathname, { menu }]),
);
for (const [reportSection, pathname] of Object.entries(REPORT_PATHS)) {
  PATH_ROUTES.set(pathname, { menu: 'reports', reportSection });
}

function normalizePathname(pathname) {
  const raw = String(pathname || '/').split(/[?#]/, 1)[0] || '/';
  if (raw === '/') return '/';
  return `/${raw.replace(/^\/+|\/+$/g, '')}`;
}

/** Settings pages with their own sub-pages (/thiet-lap-giao-vien/..., /thiet-lap-lich-day/...). */
const SETTINGS_WITH_SUBROUTES = Object.freeze(['teachers', 'timetable']);

export function settingsSubPathname(menu, ...parts) {
  const base = MENU_PATHS[menu];
  const rest = parts.filter(Boolean).map((part) => encodeURIComponent(part));
  return rest.length ? `${base}/${rest.join('/')}` : base;
}

/** Path segments after the settings base path (decoded). */
export function settingsSubPath(menu, pathname) {
  const base = MENU_PATHS[menu];
  const normalized = normalizePathname(pathname);
  if (!base || (normalized !== base && !normalized.startsWith(`${base}/`))) return [];
  return normalized.slice(base.length).split('/').filter(Boolean).map((part) => decodeURIComponent(part));
}

/** Lớp học tabs: /lop-chu-nhiem/{tab}. Path keeps the old prefix so existing links keep working. */
export const HOMEROOM_TABS = Object.freeze({
  homeroom: 'chu-nhiem',
  teaching: 'giang-day',
  schedule: 'lich-day',
  gradebook: 'hoc-ba',
});

export function homeroomPathname(args = {}) {
  if (args.gradebookStudentId) return `/lop-chu-nhiem/hoc-ba/hoc-sinh/${encodeURIComponent(args.gradebookStudentId)}`;
  if (args.gradebookClassId) return `/lop-chu-nhiem/hoc-ba/lop/${encodeURIComponent(args.gradebookClassId)}`;
  if (args.section && HOMEROOM_TABS[args.section]) return `/lop-chu-nhiem/${HOMEROOM_TABS[args.section]}`;
  if (args.studentId) return `/lop-chu-nhiem/hoc-sinh/${encodeURIComponent(args.studentId)}`;
  if (args.manageClasses) return '/lop-chu-nhiem/quan-ly-lop';
  if (args.classId && args.tab) {
    return `/lop-chu-nhiem/lop/${encodeURIComponent(args.classId)}/${args.tab}`;
  }
  if (args.classId) return `/lop-chu-nhiem/lop/${encodeURIComponent(args.classId)}`;
  return MENU_PATHS.homeroom;
}

const CHAT_KIND_PATHS = Object.freeze({
  'cong-viec': 'work',
  'cong-tac': 'duty',
  nhom: 'group',
});

export function chatPathname(args) {
  const kind = args?.kind;
  const entityId = args?.entityId;
  if (kind === 'work' && entityId) return `/trao-doi/cong-viec/${encodeURIComponent(entityId)}`;
  if (kind === 'duty' && entityId) return `/trao-doi/cong-tac/${encodeURIComponent(entityId)}`;
  if (kind === 'group' && entityId) return `/trao-doi/nhom/${encodeURIComponent(entityId)}`;
  return MENU_PATHS.chat;
}

export function parseChatPath(pathname) {
  const normalized = normalizePathname(pathname);
  if (normalized === MENU_PATHS.chat) {
    return { kind: '', entityId: '', chatPath: normalized };
  }
  const match = normalized.match(/^\/trao-doi\/(cong-viec|cong-tac|nhom)\/([^/]+)$/);
  if (!match) return null;
  return {
    kind: CHAT_KIND_PATHS[match[1]],
    entityId: decodeURIComponent(match[2]),
    chatPath: normalized,
  };
}

export function routeForPathname(pathname) {
  const normalized = normalizePathname(pathname);
  if (normalized === MENU_PATHS.chat || normalized.startsWith(`${MENU_PATHS.chat}/`)) {
    const parsed = parseChatPath(normalized);
    if (!parsed) return null;
    return {
      menu: 'chat',
      reportSection: undefined,
      chatPath: parsed.chatPath,
      chatKind: parsed.kind,
      chatEntityId: parsed.entityId,
    };
  }
  if (normalized === MENU_PATHS.homeroom || normalized.startsWith(`${MENU_PATHS.homeroom}/`)) {
    return { menu: 'homeroom', reportSection: undefined, homeroomPath: normalized };
  }
  if (normalized === DUTY_MENU_PATH || normalized.startsWith(`${DUTY_MENU_PATH}/`)) {
    const parsed = parseDutyPath(normalized);
    return {
      menu: 'duties',
      reportSection: undefined,
      dutyPath: parsed?.dutyPath || DUTY_MENU_PATH,
    };
  }
  for (const menu of SETTINGS_WITH_SUBROUTES) {
    if (normalized.startsWith(`${MENU_PATHS[menu]}/`)) return { menu, reportSection: undefined };
  }
  const alias = HIDDEN_MENU_ALIASES[normalized];
  if (alias) {
    return {
      menu: alias.menu,
      reportSection: alias.reportSection,
      ...(alias.dutyPath ? { dutyPath: alias.dutyPath } : {}),
    };
  }
  const route = PATH_ROUTES.get(normalized);
  return route ? { menu: route.menu, reportSection: route.reportSection } : null;
}

export function pathnameForMenu(menu, reportSection = 'work') {
  if (menu === 'reports') return REPORT_PATHS[reportSection] || REPORT_PATHS.work;
  return MENU_PATHS[menu] || '/';
}

export function pathnameForReportSection(reportSection) {
  if (reportSection === 'duties') return dutiesPathname({ view: 'shared' });
  return REPORT_PATHS[reportSection] || REPORT_PATHS.work;
}

// ---------------------------------------------------------------- in-app guide

/** Help pages built by `npm run guide:build`: one page per topic (the combined guide is retired). */
export const GUIDE_PAGE_DIR = '/huong-dan/bai';

/**
 * Menu id -> topic id in docs/guide/outline.json, shown by the "?" button.
 * tests/page-help.test.mjs checks every sidebar, settings and account page.
 */
const GUIDE_ANCHORS = Object.freeze({
  reports: 'menu-bao-cao',
  notifications: 'tb-thong-bao',
  chat: 'td-trao-doi',
  duties: 'menu-lich-cong-tac',
  work: 'menu-cong-viec',
  homeroom: 'menu-lop-chu-nhiem',
  attendance: 'menu-diem-danh',
  boarding: 'bt-lop-ban-tru',
  'people-review': 'menu-danh-gia-nhan-su',
  'staff-faults': 'ln-ghi-nhan-loi',
  feedback: 'gy-gop-y',
  register: 'vb-so-van-ban',
  records: 'hs-ho-so-cong-khai',
  'ai-settings': 'ai-thiet-lap',
  'tech-reports': 'ky-thuat-gop-y',
  profile: 'tai-khoan-ca-nhan',
  settings: 'tai-khoan-ca-nhan',
  'change-password': 'doi-mat-khau',
  devices: 'thiet-bi-dang-nhap',
  users: 'tl-nguoi-dung',
  departments: 'tl-to-chuyen-mon',
  units: 'tl-phong-ban',
  roles: 'tl-nhom-quyen',
  positions: 'tl-chuc-vu',
  'document-types': 'tl-loai-van-ban',
  'school-years': 'nh-thiet-lap-nam-hoc',
  teachers: 'tl-giao-vien',
  timetable: 'tl-lich-day',
  subjects: 'tl-mon-hoc',
  'test-types': 'tl-loai-kiem-tra',
  'display-settings': 'tl-hien-thi',
  'design-library': 'menu-thiet-lap',
});

/** Topics that have their own help page (public/huong-dan/bai/<id>.html, built by npm run guide:build). */
export const GUIDE_TOPIC_IDS = Object.freeze([...new Set(Object.values(GUIDE_ANCHORS))]);

export function guideAnchorForMenu(menuId) {
  return GUIDE_ANCHORS[menuId] || '';
}

/** The help page of one topic, shown in the "?" panel. */
export function guideEmbedUrl(anchor) {
  return `${GUIDE_PAGE_DIR}/${anchor}.html`;
}

/** Plain menu name for labels ("Hướng dẫn: Bán trú"). */
export function menuLabel(menuId) {
  if (menuId === 'settings') return ACCOUNT_MENU_TITLES.profile;
  if (isAccountMenu(menuId)) return titleForAccountMenu(menuId);
  return [...PRIMARY_MENUS, ...SUPREME_SETTINGS].find(([id]) => id === menuId)?.[1] || '';
}

export {
  GUIDE_ANCHORS,
  PRIMARY_MENUS,
  SUPREME_SETTINGS,
  ACCOUNT_MENU_IDS,
  ACCOUNT_MENU_TITLES,
  MENU_PATHS,
  REPORT_PATHS,
  HIDDEN_MENU_ALIASES,
  dutiesPathname,
};
