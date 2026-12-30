import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ConvexAuthProvider, useAuthActions } from '@convex-dev/auth/react';
import { Authenticated, AuthLoading, Unauthenticated, useAction, useMutation, useQuery, ConvexReactClient } from 'convex/react';
import { anyApi } from 'convex/server';
import '@fontsource-variable/montserrat';
import '@fontsource-variable/montserrat/wght-italic.css';
import './styles.css';
import { installTextSize } from './lib/textSize.js';
import AppErrorBoundary from './tech/AppErrorBoundary.jsx';
import TechReportButton from './tech/TechReportButton.jsx';
import TechReportsPage from './tech/TechReportsPage.jsx';
import { installErrorLog, setErrorSender } from './tech/errorLog.js';
import WorkReportsView from './reports/WorkReportsView';
import DutyReportsView from './reports/DutyReportsView';
import SharedDutyScheduleView from './duties/SharedDutyScheduleView';
import { isDutyWeekNotification } from './duties/dutyWeekApproval.js';
import { PersonalScheduleHead } from './duties/PersonalScheduleSection';
import { dutyCreateCopy } from './duties/dutySource.js';
import { fromIsoDate, startOfWeekMonday, toIsoDate as toDutyIsoDate } from './duties/sharedDutySchedule.js';
import UserUnitsField, { userUnitsLabel, userUnitsOf } from './management/UserUnitsField.jsx';
import WorkHub from './work/WorkHub';
import DocumentTypeSettings from './settings/DocumentTypeSettings';
import SchoolYearSettings from './settings/SchoolYearSettings';
import TeacherSettings from './teaching/TeacherSettings';
import TimetableSettings from './teaching/TimetableSettings';
import { SubjectSettings, TestTypeSettings } from './teaching/CatalogSettings';
import DisplaySettings from './settings/DisplaySettings';
import DesignLibraryView from './settings/DesignLibraryView';
import UserBulkImport from './settings/UserBulkImport';
import './settings/userBulkImport.css';
import NotificationsView from './notifications/NotificationsView';
import { DUTY_NOTIFICATION_FOCUS_TYPES, menuForNotification, peopleNotificationLabel, useNotificationFocus } from './notifications/useNotificationFocus';
import {
  ACCOUNT_MENU_IDS,
  PRIMARY_MENUS,
  SUPREME_SETTINGS,
  VISIBLE_SETTINGS,
  isAccountMenu,
  isPrimaryMenuVisible,
  isSidebarPrimaryMenu,
  pathnameForMenu,
  pathnameForReportSection,
  routeForPathname,
  dutiesPathname,
  chatPathname,
  titleForAccountMenu,
} from './navigationRoutes';
import PageHelpButton from './help/PageHelpButton.jsx';
import BoardingPage from './boarding/BoardingPage.jsx';
import FeedbackPage from './feedback/FeedbackPage.jsx';
import RegisterPage from './register/RegisterPage.jsx';
import RecordsPage from './register/RecordsPage.jsx';
import FeedbackPublicPage from './feedback/FeedbackPublicPage.jsx';
import { isPublicFeedbackPath } from './feedback/feedbackRoute.js';
import UpdateBanner from './lib/UpdateBanner.jsx';
import BoardingTodayReport from './boarding/BoardingTodayReport.jsx';
import { parseDutyPath } from './duties/dutyRoutes';
import AccountDeletionPage from './privacy/AccountDeletionPage';
import PrivacyPolicyPage from './privacy/PrivacyPolicyPage';
import IntroductionPage from './introduction/IntroductionPage';
import { isPublicIntroductionPath } from './introduction/introductionRoute';
import { isPublicAccountDeletionPath, isPublicPrivacyPath } from './privacy/privacyPolicy';
import PeopleReviewView from './peopleReview/PeopleReviewView';
import StaffFaultsView from './peopleReview/StaffFaultsView';
import HomeroomRouter from './homeroom/HomeroomRouter';
import AttendancePage from './attendance/AttendancePage';
import DevicesPanel from './profile/DevicesPanel';
import { describeWebDevice } from './profile/deviceSession';
import { convexErrorText, messageFor } from './lib/appErrorMessage';
import { filterByPickerSearch } from './lib/pickerSearch';
import CollapsibleMultiCheckList from './lib/CollapsibleMultiCheckList.jsx';
import StarRating from './lib/StarRating.jsx';
import AccountMenu from './profile/AccountMenu.jsx';
import { ChangePasswordView, DevicesView, ProfileView } from './profile/ProfilePages.jsx';
import { OwnAvatarProvider } from './profile/useOwnAvatar.jsx';
import { ChatAutoOpenProvider } from './lib/chatAutoOpen.jsx';
import './management/managementTheme.css';
import './duties/duties.css';
import DutyChangeHistory from './duties/DutyChangeHistory';
import DutyCreatePreview from './duties/DutyCreatePreview';
import ConfirmActionModal, { EditActionConfirm } from './lib/ConfirmActionModal';
import { sortUsersBy } from './lib/userSort';
import DutyEditorFields from './duties/DutyEditorFields';
import {
  applyDutyEndDateTime,
  applyDutyFormField,
  applyDutyStartDateTime,
  dutyFormFromItem,
  dutyFormHasParticipants,
  dutyPayloadFromForm,
  emptyDutyForm,
} from './duties/dutyDisplay';
import './profile/profile.css';
import './profile/devices.css';
import './settings/displaySettings.css';
import './notifications/notifications.css';
import { navIconFor } from './navIcons';
import AiSettingsPage from './ai/AiSettingsPage';
import AssistantWidget from './assistant/AssistantWidget';
import ChatHub from './chat/ChatHub';
import {
  appSignOutRequested,
  installAppBridge,
  isInApp,
  markAppSignOut,
  onAppMessage,
  postToApp,
  requestAppHandoff,
} from './lib/appBridge';
// Last: phone rules override the component styles above.
import './mobile.css';

const configuredConvexUrl = import.meta.env.VITE_CONVEX_URL;
// thcslevantam.ai.vn is the official domain; lvt.vscgroup.io.vn stays for app builds and the passkey RP id.
const PUBLIC_HOSTS = new Set(['thcslevantam.ai.vn', 'lvt.vscgroup.io.vn']);
const publicConvexUrl =
  configuredConvexUrl ||
  (PUBLIC_HOSTS.has(window.location.hostname) ? window.location.origin : null);
const convex = publicConvexUrl ? new ConvexReactClient(publicConvexUrl) : null;

const SYSTEM_MANAGEMENT_MENUS = [];
/** Menus stored in permission groups (Trao đổi has no matrix key; the backend list wins once loaded). */
const MATRIX_MENUS = PRIMARY_MENUS.filter(([id]) => id !== 'chat');
const ROLE_LABELS = { admin: 'Administrator', moderator: 'Moderator', user: 'User', nanny: 'Bảo mẫu' };
const ACCESS_LABELS = {
  hidden: 'Ẩn',
  view: 'Xem',
  view_all: 'Xem tối cao',
  supervisor: 'Giám thị',
  boarding_staff: 'Nghiệp vụ bán trú',
  boarding_manager: 'Quản lý bán trú',
  edit: 'Xem',
};
const MATRIX_ACCESS_LEVELS = ['hidden', 'view', 'view_all', 'supervisor', 'boarding_staff', 'boarding_manager'];
const BOARDING_MATRIX_LEVELS = ['boarding_staff', 'boarding_manager'];
/**
 * Giám thị chỉ có ở menu Điểm danh; menu Điểm danh chỉ có Ẩn / Giám thị. Nghiệp vụ / Quản lý bán trú
 * chỉ có ở menu Bán trú (backend kiểm tra lại: convex/menuAccess.ts).
 */
function isMatrixLevelAvailable(menuId, level) {
  if (menuId === 'attendance') return level === 'hidden' || level === 'supervisor';
  if (BOARDING_MATRIX_LEVELS.includes(level)) return menuId === 'boarding';
  return level !== 'supervisor';
}

function signInMessageFor(error) {
  const raw = convexErrorText(error);
  if (/^\[Request ID:[^\]]+\]\s*Server Error\s*$/i.test(raw.trim()) || /^Server Error\s*$/i.test(raw.trim())) {
    return 'Không thể đăng nhập. Hãy kiểm tra email (hoặc tên đăng nhập), mật khẩu rồi thử lại.';
  }
  return messageFor(error);
}

function AuthenticatedApp() {
  const session = useQuery(anyApi.users.sessionContext);
  const registerDevice = useMutation(anyApi.sessions.registerCurrent);
  const touchSession = useMutation(anyApi.sessions.touchCurrent);
  const { signOut } = useAuthActions();

  // In the app shell the app's own session is the phone's row in Thiết bị đăng nhập.
  useEffect(() => {
    if (!session?.user || session.user.status !== 'active' || isInApp()) return;
    const device = describeWebDevice();
    void registerDevice(device).catch(() => {});
    const timer = window.setInterval(() => {
      void touchSession({}).catch(() => {});
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [session?.user?._id, session?.user?.status, registerDevice, touchSession]);

  // The app signed out (its own session ended): end this WebView session too.
  useEffect(
    () =>
      onAppMessage((message) => {
        if (message.type !== 'sign-out') return;
        markAppSignOut();
        void signOut();
      }),
    [signOut],
  );

  if (session === undefined) return <LoadingView label="Đang kiểm tra quyền truy cập…" />;
  if (!session?.user) return <AccessDeniedView message="Phiên đăng nhập không gắn với hồ sơ người dùng hợp lệ." />;
  if (session.user.loginLockedAt) {
    return (
      <AccessDeniedView message="Tài khoản đã bị khóa do đăng nhập sai quá số lần. Vui lòng liên hệ quản trị viên để được mở khóa." />
    );
  }
  if (session.user.status !== 'active') {
    return <AccessDeniedView message="Tài khoản này đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên." />;
  }
  if (session.user.mustChangePassword) {
    return (
      <main className="auth-page">
        <div className="auth-card password-gate-card">
          <MustChangePasswordView />
        </div>
      </main>
    );
  }
  return <AppShell session={session} />;
}

function AppShell({ session }) {
  const { signOut } = useAuthActions();
  const { user, isAdmin, isModerator, isOperationalManager, menuAccess } = session;
  const canManageOperations = Boolean(isOperationalManager || isAdmin || isModerator);
  // A công tác just created: Lịch công tác chung opens at its week with the confirmation.
  const [createdDuty, setCreatedDuty] = useState(null);
  // UX hint for the Lịch công tác page actions; duties.create re-checks on the server.
  const canCreateDuties = canManageOperations || Boolean(session.canCreateDuties);
  const workBadge = useQuery(anyApi.work.badge, canManageOperations || menuAccess?.work !== 'hidden' ? {} : 'skip');
  const chatUnread = useQuery(anyApi.chatHub.unreadTotal, {});
  const canUseNotifications = canManageOperations || menuAccess?.notifications !== 'hidden';
  const baseNotificationFeed = useQuery(
    anyApi.notifications.feed,
    canUseNotifications ? {} : 'skip',
  );
  // Góp ý bell items come from their own web-only query (never notifications:feed, which the Android
  // app turns into phone notifications): Ban giám hiệu only, chuông only (owner 2026-12-12).
  const feedbackBell = useQuery(anyApi.feedback.bell, session.canReadFeedback ? {} : 'skip');
  // Góp ý kỹ thuật: Super Admin only, same way.
  const techBell = useQuery(anyApi.techReports.bell, session.canSeeAiSettings ? {} : 'skip');
  const logError = useMutation(anyApi.techReports.logError);
  useEffect(() => {
    setErrorSender((entry) => void logError(entry).catch(() => {}));
    return () => setErrorSender(null);
  }, [logError]);
  // Văn bản mới is in the feed without its trích yếu (phones show feed text); the web bell adds it back.
  const documentBell = useQuery(anyApi.officeRegister.bell, session.canReadRecords && canUseNotifications ? {} : 'skip');
  const notificationFeed = useMemo(() => {
    if (!baseNotificationFeed) return baseNotificationFeed;
    const summaries = new Map((documentBell?.items || []).map((item) => [item.key, item.description]));
    const extra = feedbackBell?.items || [];
    if (!extra.length && !summaries.size) return baseNotificationFeed;
    const items = [...extra, ...baseNotificationFeed.items.map((item) => (summaries.get(item.key) ? { ...item, description: summaries.get(item.key) } : item))].sort(
      (a, b) => Number(Boolean(a.read)) - Number(Boolean(b.read)) || (b.availableAt || 0) - (a.availableAt || 0),
    );
    return { ...baseNotificationFeed, items, unreadCount: baseNotificationFeed.unreadCount + (feedbackBell?.unreadCount || 0) };
  }, [baseNotificationFeed, documentBell, feedbackBell]);
  const visiblePrimaryMenus = useMemo(
    () => PRIMARY_MENUS.filter(([id]) => isPrimaryMenuVisible(id, { canManageOperations, menuAccess, isNanny: user.role === 'nanny', canSeeFeedback: Boolean(session.canSeeFeedback), canReadRegister: Boolean(session.canReadRegister), hasSharedRegister: Boolean(session.hasSharedRegister), canReadRecords: Boolean(session.canReadRecords), canSeeAiSettings: Boolean(session.canSeeAiSettings) })),
    [canManageOperations, menuAccess, user.role, session.canSeeFeedback, session.canReadRegister, session.hasSharedRegister, session.canReadRecords, session.canSeeAiSettings],
  );
  const canUseChat = visiblePrimaryMenus.some(([id]) => id === 'chat');
  // Báo cáo → Bán trú: whoever has the Bán trú menu, plus Ban giám hiệu (boardingMeals.dayReport re-checks).
  const canSeeBoardingReport = visiblePrimaryMenus.some(([id]) => id === 'boarding') || Boolean(session.isDutyReviewer);
  const sidebarPrimaryMenus = useMemo(
    () => visiblePrimaryMenus.filter(([id]) => isSidebarPrimaryMenu(id)),
    [visiblePrimaryMenus],
  );

  const defaultActive = canManageOperations
    ? 'reports'
    : sidebarPrimaryMenus[0]?.[0] || 'profile';
  const initialRoute = routeForPathname(window.location.pathname);
  const [active, setActive] = useState(initialRoute?.menu || defaultActive);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [reportSection, setReportSection] = useState(initialRoute?.reportSection || 'work');
  const [dutyPath, setDutyPath] = useState(
    initialRoute && 'dutyPath' in initialRoute && initialRoute.dutyPath
      ? initialRoute.dutyPath
      : dutiesPathname(),
  );
  const [chatPath, setChatPath] = useState(
    initialRoute?.menu === 'chat' && initialRoute.chatPath ? initialRoute.chatPath : chatPathname(),
  );
  const [focusTarget, setFocusTarget] = useState(null);
  const dutyRoute = parseDutyPath(dutyPath) || { view: 'personal', dutyId: undefined };
  const dutyListViewRef = useRef(dutyRoute.view === 'shared' ? 'shared' : 'personal');

  useEffect(() => {
    if (active !== 'duties' || !dutyPath) return;
    if (window.location.pathname === '/bao-cao/cong-tac' && dutyPath !== window.location.pathname) {
      window.history.replaceState({}, '', dutyPath);
    }
  }, [active, dutyPath]);

  const allowedMenus = useMemo(() => new Set([
    ...visiblePrimaryMenus.map(([id]) => id),
    ...(canManageOperations ? SYSTEM_MANAGEMENT_MENUS.map(([id]) => id) : []),
    ...(isAdmin ? VISIBLE_SETTINGS.map(([id]) => id) : []),
    ...ACCOUNT_MENU_IDS,
    'settings',
  ]), [canManageOperations, isAdmin, visiblePrimaryMenus]);

  useEffect(() => {
    const currentRoute = routeForPathname(window.location.pathname);
    if (!allowedMenus.has(active) || !currentRoute || !allowedMenus.has(currentRoute.menu)) {
      setActive(defaultActive);
      setReportSection('work');
      window.history.replaceState({}, '', pathnameForMenu(defaultActive));
    }
  }, [active, allowedMenus, defaultActive]);

  useEffect(() => {
    const handlePopState = () => {
      const route = routeForPathname(window.location.pathname);
      if (route && allowedMenus.has(route.menu)) {
        setActive(route.menu);
        if (route.reportSection) setReportSection(route.reportSection);
        if ('dutyPath' in route && route.dutyPath) setDutyPath(route.dutyPath);
        if (route.menu === 'chat' && route.chatPath) setChatPath(route.chatPath);
      } else {
        setActive(defaultActive);
        setReportSection('work');
        window.history.replaceState({}, '', pathnameForMenu(defaultActive));
      }
      setMobileOpen(false);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [allowedMenus, defaultActive]);

  useEffect(() => {
    if (!mobileOpen) return undefined;

    const scrollY = window.scrollY;
    const previousBodyStyle = {
      position: document.body.style.position,
      top: document.body.style.top,
      left: document.body.style.left,
      right: document.body.style.right,
      width: document.body.style.width,
      overflow: document.body.style.overflow,
    };
    const previousHtmlOverflow = document.documentElement.style.overflow;

    document.documentElement.classList.add('mobile-nav-open');
    Object.assign(document.body.style, {
      position: 'fixed',
      top: `-${scrollY}px`,
      left: '0',
      right: '0',
      width: '100%',
      overflow: 'hidden',
    });
    document.documentElement.style.overflow = 'hidden';

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.documentElement.classList.remove('mobile-nav-open');
      Object.assign(document.body.style, previousBodyStyle);
      document.documentElement.style.overflow = previousHtmlOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [mobileOpen]);

  const title = useMemo(() => {
    if (active === 'settings') return titleForAccountMenu('profile');
    if (isAccountMenu(active)) return titleForAccountMenu(active);
    if (active === 'duties') {
      if (dutyRoute.view === 'create') return 'Tạo lịch công tác';
      if (dutyRoute.view === 'edit') return 'Sửa lịch công tác';
      return 'Lịch công tác';
    }
    const all = [...PRIMARY_MENUS, ...SYSTEM_MANAGEMENT_MENUS, ...SUPREME_SETTINGS];
    return all.find(([id]) => id === active)?.[1] || 'THCS Lê Văn Tám DMS';
  }, [active, dutyRoute.view]);

  const choose = (id, { replace = false } = {}) => {
    setActive(id);
    if (id === 'reports') setReportSection('work');
    if (id === 'duties') setDutyPath(dutiesPathname());
    if (id === 'chat') setChatPath(chatPathname());
    const pathname = pathnameForMenu(id);
    if (window.location.pathname !== pathname) {
      window.history[replace ? 'replaceState' : 'pushState']({}, '', pathname);
      window.dispatchEvent(new Event('lvt:locationchange'));
    }
    setMobileOpen(false);
  };

  const chooseReportSection = (section) => {
    if (section === 'duties') {
      chooseDutyView('shared');
      return;
    }
    setActive('reports');
    setReportSection(section);
    const pathname = pathnameForReportSection(section);
    if (window.location.pathname !== pathname) window.history.pushState({}, '', pathname);
    setMobileOpen(false);
  };

  const chooseDutyView = (requestedView, extra = {}) => {
    // Closing the editor returns to whichever sheet opened it (cá nhân or chung).
    const view = requestedView === 'back' ? dutyListViewRef.current : requestedView;
    if (view === 'personal' || view === 'shared') dutyListViewRef.current = view;
    setCreatedDuty(extra.weekStart ? { weekStart: extra.weekStart, notice: extra.notice, token: Date.now() } : null);
    setActive('duties');
    const pathname = dutiesPathname({ view, dutyId: extra.dutyId });
    setDutyPath(pathname);
    if (window.location.pathname !== pathname) window.history.pushState({}, '', pathname);
    setMobileOpen(false);
  };

  const openChatThread = (kind, entityId) => {
    const pathname = chatPathname(kind && entityId ? { kind, entityId } : {});
    setActive('chat');
    setChatPath(pathname);
    if (window.location.pathname !== pathname) window.history.pushState({}, '', pathname);
    setMobileOpen(false);
  };

  const openChatEntity = (kind, entityId) => {
    if (kind === 'work') {
      setFocusTarget({
        menu: 'work',
        sourceType: 'work_chat',
        sourceId: String(entityId),
        openChat: false,
        token: Date.now(),
      });
      choose('work');
      return;
    }
    if (kind === 'duty') {
      setFocusTarget({
        menu: 'duties',
        sourceType: 'duty_chat',
        sourceId: String(entityId),
        openChat: false,
        token: Date.now(),
      });
      choose('duties');
    }
  };

  const openFromNotification = (item) => {
    const menu = menuForNotification(item);
    const isChat = item.sourceType === 'work_chat' || item.sourceType === 'duty_chat' || item.sourceType === 'group_chat';
    if (isChat) {
      const kind = item.sourceType === 'duty_chat' ? 'duty' : item.sourceType === 'group_chat' ? 'group' : 'work';
      setFocusTarget({
        menu: 'chat',
        sourceType: item.sourceType,
        sourceId: String(item.sourceId),
        openChat: true,
        token: Date.now(),
      });
      openChatThread(kind, String(item.sourceId));
      return;
    }
    setFocusTarget({
      menu,
      sourceType: item.sourceType,
      sourceId: String(item.sourceId),
      openChat: false,
      token: Date.now(),
    });
    if (isDutyWeekNotification(item)) {
      chooseDutyView('shared');
      return;
    }
    choose(menu);
  };

  const activeFocusTarget = focusTarget?.menu === active ? focusTarget : null;

  // "Đã đọc tất cả" in Trao đổi also clears the message items of the bell.
  const markAllNotificationsRead = useMutation(anyApi.notifications.markAllRead);
  const readChatNotifications = async () => {
    const notificationKeys = (notificationFeed?.items || [])
      .filter((item) => !item.read && ['work_chat', 'duty_chat', 'group_chat'].includes(item.sourceType))
      .map((item) => item.key);
    if (notificationKeys.length) await markAllNotificationsRead({ notificationKeys: notificationKeys.slice(0, 500) });
  };

  const signOutFromMenu = () => {
    markAppSignOut();
    void signOut();
  };

  // App shell: a tapped push / app notification opens here like a bell item (the app marks it read).
  const openFromNotificationRef = useRef(openFromNotification);
  openFromNotificationRef.current = openFromNotification;
  useEffect(() => {
    if (!isInApp()) return undefined;
    const stop = onAppMessage((message) => {
      if (message.type === 'open-notification' && message.item?.sourceId) openFromNotificationRef.current(message.item);
    });
    // The app checks the account: storage left by another account is signed out, never shown.
    postToApp({ type: 'ready', userId: String(user._id) });
    return stop;
  }, [user._id]);

  return (
    <OwnAvatarProvider user={user}>
    <ChatAutoOpenProvider target={activeFocusTarget}>
    <div className={`shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <aside
        className={`shell-sidebar ${mobileOpen ? 'is-open' : ''}`}
        aria-label="Menu điều hướng"
        {...(mobileOpen ? { role: 'dialog', 'aria-modal': true } : {})}
      >
        <div className="school-brand">
          <img src="/assets/logo-thcs-le-van-tam.png" alt="Logo Trường THCS Lê Văn Tám" />
          <div>
            <strong>
              Trường THCS
              <br />
              Lê Văn Tám
            </strong>
            <span>Hệ thống quản lý số</span>
          </div>
        </div>
        <nav className="shell-nav" aria-label="Điều hướng CRM">
          <p className="nav-label">Chức năng chính</p>
          {visiblePrimaryMenus.length === 0 && !canManageOperations ? (
            <p className="nav-empty">Chưa được gán menu. Liên hệ quản trị viên.</p>
          ) : (
            sidebarPrimaryMenus.map(([id, label]) => (
              <React.Fragment key={id}>
                <NavButton
                  id={id}
                  label={label}
                  badge={id === 'work' ? workBadge?.count : id === 'chat' ? chatUnread?.count : id === 'feedback' ? feedbackBell?.newCount : id === 'tech-reports' ? techBell?.newCount : 0}
                  active={active}
                  onClick={choose}
                />
                {id === 'reports' && active === 'reports' ? (
                  <ReportSubmenu
                    active={reportSection}
                    onChoose={chooseReportSection}
                    showBoarding={canSeeBoardingReport}
                  />
                ) : null}
              </React.Fragment>
            ))
          )}
          {canManageOperations && SYSTEM_MANAGEMENT_MENUS.length ? (
            <>
              <p className="nav-label admin-label">Quản trị hệ thống</p>
              {SYSTEM_MANAGEMENT_MENUS.map(([id, label]) => (
                <NavButton key={id} id={id} label={label} active={active} onClick={choose} nested />
              ))}
            </>
          ) : null}
          {isAdmin ? (
            <>
              <p className="nav-label admin-label">Thiết lập tối cao</p>
              {VISIBLE_SETTINGS.map(([id, label]) => (
                <NavButton key={id} id={id} label={label} active={active} onClick={choose} nested />
              ))}
            </>
          ) : null}
        </nav>
        <div className="sidebar-note">
          <b>{ROLE_LABELS[user.role] || user.role}</b>
          <span>
            {isAdmin
              ? 'Toàn quyền hệ thống, bao gồm Thiết lập tối cao và quản lý tài khoản.'
              : isModerator
                ? 'Toàn quyền nghiệp vụ và Quản trị hệ thống; không truy cập Thiết lập tối cao.'
                : user.role === 'nanny'
                  ? 'Nghiệp vụ bán trú ở lớp được phân công. Quên mật khẩu: bấm “Quên mật khẩu?” ở màn hình đăng nhập.'
                  : 'Quyền chức năng phụ thuộc nhóm quyền. Quên mật khẩu: bấm “Quên mật khẩu?” ở màn hình đăng nhập.'}
          </span>
        </div>
      </aside>
      {mobileOpen ? (
        <button
          type="button"
          className="mobile-nav-overlay"
          aria-label="Đóng menu"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}
      <main className="shell-main">
        <header className="shell-header">
          <button
            type="button"
            className="sidebar-collapse-button"
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
            aria-label={sidebarCollapsed ? 'Hiện menu bên trái' : 'Ẩn menu bên trái'}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? 'Hiện menu bên trái' : 'Ẩn menu bên trái'}
          >
            {sidebarCollapsed ? '›' : '‹'}
          </button>
          <button className="mobile-menu" onClick={() => setMobileOpen((open) => !open)} aria-label="Mở menu" aria-expanded={mobileOpen}>
            ☰
          </button>
          <div className="shell-title">
            <p className="eyebrow">THCS Lê Văn Tám DMS</p>
            <div className="shell-title-row">
              <h1>{title}</h1>
              <PageHelpButton menuId={active} />
            </div>
          </div>
          <div className="header-user">
            <TechReportButton pageTitle={title} />
            {canUseChat ? (
              <ChatHeaderButton
                active={active === 'chat'}
                unreadCount={chatUnread?.count || 0}
                onClick={() => choose('chat')}
              />
            ) : null}
            {canUseNotifications ? (
              <NotificationBell
                data={notificationFeed}
                onViewAll={() => choose('notifications')}
                onOpenItem={openFromNotification}
              />
            ) : null}
            <AccountMenu onChoose={choose} onSignOut={signOutFromMenu} />
          </div>
        </header>
        <UpdateBanner />
        <AppErrorBoundary resetKey={active}>
        {active === 'users' && isAdmin ? (
          <UserManagement />
        ) : active === 'departments' && isAdmin ? (
          <DepartmentManagement />
        ) : active === 'units' && isAdmin ? (
          <UnitManagement />
        ) : active === 'roles' && isAdmin ? (
          <PermissionGroupManagement />
        ) : active === 'positions' && isAdmin ? (
          <PositionManagement />
        ) : active === 'document-types' && isAdmin ? (
          <DocumentTypeSettings />
        ) : active === 'school-years' && isAdmin ? (
          <SchoolYearSettings />
        ) : active === 'teachers' && isAdmin ? (
          <TeacherSettings />
        ) : active === 'timetable' && isAdmin ? (
          <TimetableSettings />
        ) : active === 'subjects' && isAdmin ? (
          <SubjectSettings />
        ) : active === 'test-types' && isAdmin ? (
          <TestTypeSettings />
        ) : active === 'display-settings' && isAdmin ? (
          <DisplaySettings />
        ) : active === 'design-library' && isAdmin ? (
          <DesignLibraryView />
        ) : active === 'notifications' ? (
          <NotificationsView data={notificationFeed} onOpenItem={openFromNotification} />
        ) : active === 'duties' ? (
          dutyRoute.view === 'shared' ? (
            <SharedDutyScheduleView
              currentUserId={user._id}
              canCreate={canCreateDuties}
              onChooseView={chooseDutyView}
              createCopy={dutyCreateCopy({ isOps: canManageOperations, isTeamLead: session.isTeamLead, isUnitLeader: session.isUnitLeader })}
              notice={createdDuty?.notice}
              focusWeek={
                createdDuty || (isDutyWeekNotification(activeFocusTarget)
                  ? { weekStart: activeFocusTarget.sourceId, token: activeFocusTarget.token }
                  : null)
              }
            />
          ) : canManageOperations ? (
            <DutiesAdminView
              currentUserId={user._id}
              allowManage
              focusTarget={activeFocusTarget}
              dutyPage={dutyRoute.view}
              editDutyId={dutyRoute.dutyId}
              onDutyNavigate={chooseDutyView}
            />
          ) : (
            <DutiesUserView
              access={menuAccess?.duties || 'view'}
              currentUserId={user._id}
              focusTarget={activeFocusTarget}
              dutyPage={dutyRoute.view}
              editDutyId={dutyRoute.dutyId}
              onDutyNavigate={chooseDutyView}
            />
          )
        ) : active === 'work' ? (
          <WorkHub
            focusTarget={activeFocusTarget}
            workHidden={!canManageOperations && (menuAccess?.work || 'hidden') === 'hidden'}
          />
        ) : active === 'chat' ? (
          <ChatHub path={chatPath} onNavigate={openChatThread} onOpenEntity={openChatEntity} onReadAll={readChatNotifications} />
        ) : active === 'people-review' ? (
          <PeopleReviewView focusTarget={activeFocusTarget} />
        ) : active === 'staff-faults' ? (
          <StaffFaultsView focusTarget={activeFocusTarget} />
        ) : active === 'reports' ? (
          reportSection === 'boarding' && canSeeBoardingReport ? <BoardingTodayReport /> : <WorkReportsView />
        ) : active === 'register' && (session.canReadRegister || session.hasSharedRegister) ? (
          <RegisterPage sharedOnly={!session.canReadRegister} focusTarget={activeFocusTarget} />
        ) : active === 'ai-settings' && session.canSeeAiSettings ? (
          <AiSettingsPage />
        ) : active === 'tech-reports' && session.canSeeAiSettings ? (
          <TechReportsPage counts={techBell} />
        ) : active === 'records' && session.canReadRecords ? (
          <RecordsPage focusTarget={activeFocusTarget} />
        ) : active === 'feedback' && session.canSeeFeedback ? (
          <FeedbackPage />
        ) : active === 'boarding' ? (
          <BoardingPage canManage={canManageOperations} isNanny={user.role === 'nanny'} />
        ) : active === 'homeroom' ? (
          <HomeroomRouter session={session} />
        ) : active === 'attendance' ? (
          <AttendancePage />
        ) : active === 'profile' || (active === 'settings' && !isAdmin) ? (
          <ProfileView session={session} />
        ) : active === 'change-password' ? (
          <ChangePasswordView />
        ) : active === 'devices' ? (
          <DevicesView />
        ) : (
          <PlaceholderView
            title={title}
            access={canManageOperations ? 'view_all' : menuAccess?.[active] || 'view'}
            isAdmin={canManageOperations}
          />
        )}
        </AppErrorBoundary>
      </main>
      {/* Trợ lý (góp ý tập huấn 2026-12-21): rule-based, never AI. */}
      <AssistantWidget canSeeBoarding={canSeeBoardingReport}
        onChatPage={active === 'chat'}
        persona={{
          role: user.role,
          level: Number(session.position?.level) || 0,
          boarding: ['boarding_staff', 'boarding_manager'].includes(menuAccess?.boarding),
          superAdmin: Boolean(session.canSeeAiSettings),
          unitLeader: Boolean(session.isUnitLeader),
        }}
      />
    </div>
    </ChatAutoOpenProvider>
    </OwnAvatarProvider>
  );
}

function ChatHeaderButton({ active = false, unreadCount = 0, onClick }) {
  return (
    <button
      type="button"
      className={`header-chat-button${active ? ' is-active' : ''}${unreadCount > 0 ? ' has-unread' : ''}`}
      onClick={onClick}
      aria-label={`Trao đổi${unreadCount ? `, ${unreadCount} chưa đọc` : ''}`}
      aria-current={active ? 'page' : undefined}
      title="Trao đổi"
    >
      {navIconFor('chat')}
      {unreadCount > 0 ? <span className="header-chat-badge">{unreadCount > 99 ? '99+' : unreadCount}</span> : null}
    </button>
  );
}

function NotificationBell({ data, onViewAll, onOpenItem }) {
  const markRead = useMutation(anyApi.notifications.markRead);
  const [open, setOpen] = useState(false);
  const markAllRead = useMutation(anyApi.notifications.markAllRead);
  const [readingAll, setReadingAll] = useState(false);
  const readAll = async () => {
    setReadingAll(true);
    try {
      await markAllRead({ notificationKeys: (data?.items || []).filter((item) => !item.read).map((item) => item.key).slice(0, 500) });
    } catch (error) {
      console.error('Notification read state was not saved', error);
    } finally {
      setReadingAll(false);
    }
  };
  const latestItems = (data?.items || []).slice(0, 10);
  const unreadCount = data?.unreadCount || 0;

  useEffect(() => {
    if (!open) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  const openItem = (item) => {
    if (!item.read) void markRead({ notificationKey: item.key });
    setOpen(false);
    onOpenItem?.(item);
  };

  return (
    <div className="notification-bell-wrap">
      <button
        type="button"
        className={`notification-bell-button ${unreadCount > 0 ? 'has-unread' : ''}`}
        onClick={() => setOpen((current) => !current)}
        aria-label={`Thông báo${unreadCount ? `, ${unreadCount} chưa đọc` : ''}`}
        aria-expanded={open}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
        </svg>
        {unreadCount > 0 ? <span className="notification-bell-badge">{unreadCount > 99 ? '99+' : unreadCount}</span> : null}
      </button>

      {open ? (
        <div className="notification-popover">
          <header>
            <strong>Thông báo gần nhất</strong>
            <span>{unreadCount} CHƯA ĐỌC</span>
          </header>
          {unreadCount > 0 ? (
            <button type="button" className="notification-popover-read-all" disabled={readingAll} onClick={() => void readAll()}>
              {readingAll ? 'Đang đánh dấu…' : '✓ Đánh dấu tất cả là đã đọc'}
            </button>
          ) : null}
          {latestItems.length ? (
            <div className="notification-popover-list">
              {latestItems.map((item) => (
                <button
                  type="button"
                  className={`notification-popover-item ${item.read ? '' : 'unread'}${item.sourceType === 'completion_rejected' || item.sourceType === 'work_returned' || item.sourceType === 'evaluation_text_returned' ? ' is-rejection' : ''}`}
                  key={item.key}
                  title={item.sourceType === 'group_chat' || item.kind === 'group' ? 'Mở nhóm trao đổi' : item.kind === 'duty' ? 'Mở công tác này' : item.kind === 'todo' ? 'Mở Việc của tôi' : item.kind === 'people' ? `Mở ${peopleNotificationLabel(item)}` : item.kind === 'document' ? 'Mở văn bản này' : 'Mở công việc này'}
                  onClick={() => openItem(item)}
                >
                  <span>{item.sourceType === 'group_chat' || item.kind === 'group' ? 'Nhóm' : item.kind === 'duty' ? 'Công tác' : item.kind === 'todo' ? 'Việc của tôi' : item.kind === 'people' ? peopleNotificationLabel(item) : item.kind === 'tech' ? 'Kỹ thuật' : item.kind === 'document' ? 'Văn bản' : item.kind === 'feedback' ? 'Phản hồi' : item.sourceType === 'completion_rejected' ? 'Từ chối hoàn thành' : 'Công việc'} · {item.milestoneLabel}</span>
                  <strong>{item.title}</strong>
                  <small>{item.description}</small>
                </button>
              ))}
            </div>
          ) : (
            <div className="notification-popover-empty">Hiện chưa có thông báo gần đến hạn.</div>
          )}
          <button
            type="button"
            className="notification-popover-footer"
            onClick={() => {
              setOpen(false);
              onViewAll();
            }}
          >
            Xem toàn bộ
          </button>
        </div>
      ) : null}
    </div>
  );
}

function ReportSubmenu({ active, onChoose, showBoarding = true }) {
  return (
    <div className="report-submenu" aria-label="Loại báo cáo">
      <button type="button" className={active === 'work' ? 'active' : ''} onClick={() => onChoose('work')}>
        <span className="nav-icon">{navIconFor('work')}</span> Công việc/công tác
      </button>
      {showBoarding ? (
        <button type="button" className={active === 'boarding' ? 'active' : ''} onClick={() => onChoose('boarding')}>
          <span className="nav-icon">{navIconFor('boarding')}</span> Bán trú
        </button>
      ) : null}
    </div>
  );
}

function NavButton({ id, label, active, onClick, nested = false, badge = 0 }) {
  return (
    <button type="button" className={`shell-nav-button ${active === id ? 'active' : ''} ${nested ? 'nested' : ''}`} onClick={() => onClick(id)}>
      <span className="nav-icon">{navIconFor(id)}</span>
      <span>{label}</span>
      {badge > 0 ? <b className="nav-badge">{badge > 99 ? '99+' : badge}</b> : null}
    </button>
  );
}

function DutiesAdminView({
  currentUserId,
  allowManage = true,
  focusTarget = null,
  dutyPage = 'personal',
  editDutyId = null,
  onDutyNavigate,
}) {
  const editorOpen = dutyPage === 'create' || dutyPage === 'edit';
  const options = useQuery(anyApi.duties.formOptions, allowManage && editorOpen ? {} : 'skip');
  const listData = useQuery(anyApi.duties.listAdmin, editorOpen ? {} : 'skip');
  const list = listData?.duties || [];
  const create = useMutation(anyApi.duties.create);
  const update = useMutation(anyApi.duties.update);
  const [form, setForm] = useState(emptyDutyForm);
  const [editing, setEditing] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [editConfirm, setEditConfirm] = useState(null);
  const editorRef = useRef(null);
  const { pending, feedback, setFeedback, run } = useFeedback();
  const missingEdit = dutyPage === 'edit' && listData !== undefined &&
    !list.some((item) => String(item._id) === String(editDutyId));

  useNotificationFocus(focusTarget, {
    acceptSourceTypes: DUTY_NOTIFICATION_FOCUS_TYPES,
  });

  const setField = (field, value) => {
    setForm((prev) => applyDutyFormField(prev, field, value));
  };

  const startEdit = (item) => {
    if (onDutyNavigate) {
      onDutyNavigate('edit', { dutyId: item._id });
      return;
    }
    setEditing(item);
    setPreviewOpen(false);
    setForm(dutyFormFromItem(item));
  };

  const closeEditor = () => {
    setEditing(null);
    setPreviewOpen(false);
    setEditConfirm(null);
    setForm(emptyDutyForm());
    onDutyNavigate?.('back');
  };

  // New rows land on Lịch công tác chung, at the week they belong to.
  const finishCreate = (startDate, notice) => {
    setPreviewOpen(false);
    setForm(emptyDutyForm());
    onDutyNavigate?.('shared', { weekStart: toDutyIsoDate(startOfWeekMonday(fromIsoDate(startDate))), notice });
  };

  useEffect(() => {
    if (dutyPage === 'create') {
      setEditing(null);
      setForm(emptyDutyForm());
      setPreviewOpen(false);
      return;
    }
    if (dutyPage !== 'edit' || !editDutyId || listData === undefined) return;
    const item = list.find((row) => String(row._id) === String(editDutyId));
    if (!item) return;
    setEditing(item);
    setForm(dutyFormFromItem(item));
  }, [dutyPage, editDutyId, listData === undefined]);

  const persistDuty = async () => {
    if (pending === 'save') return;
    const payload = dutyPayloadFromForm(form);
    if (editing) {
      const ok = await run('save', () => update({ id: editing._id, ...payload }), 'Đã cập nhật công tác.');
      if (ok) closeEditor();
      return;
    }
    setPreviewOpen(false);
    // Văn thư may leave Thành phần empty and add it before sending the week to BGH.
    const ok = await run('save', () => create(payload), 'Đã thêm công tác vào lịch tuần.');
    if (ok) finishCreate(form.startDate, 'Đã thêm công tác vào lịch tuần. Nhớ nộp Ban Giám hiệu duyệt.');
  };

  const submit = (event) => {
    event.preventDefault();
    if (editing) {
      setEditConfirm('save');
      return;
    }
    setPreviewOpen(true);
  };

  useEffect(() => {
    if (!editorOpen) return;
    window.requestAnimationFrame(() => {
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [editorOpen]);

  if (editorOpen && ((allowManage && options === undefined) || listData === undefined)) {
    return <LoadingView label="Đang tải công tác…" />;
  }

  return (
    <section className="work-management duty-workspace">
      {editorOpen ? (
        <div className="duty-editor-page-bar">
          <button type="button" className="work-ghost-button" onClick={closeEditor}>
            ← Quay lại lịch công tác
          </button>
        </div>
      ) : (
        <PersonalScheduleHead onChoose={onDutyNavigate} />
      )}
      {feedback.text && !editorOpen ? (
        <div className={`work-feedback ${feedback.type}`} role="status" aria-live="polite">
          {feedback.text}
        </div>
      ) : null}

      {editorOpen && missingEdit ? (
        <p className="work-feedback error" role="status">Công tác này không còn tồn tại hoặc bạn không có quyền sửa.</p>
      ) : null}

      {allowManage && editorOpen && !missingEdit ? <form ref={editorRef} className="work-editor duty-modern-editor" onSubmit={submit}>
        <div className="work-editor-title">
          <div>
            <span>{editing ? 'CẬP NHẬT LỊCH' : 'LỊCH MỚI'}</span>
            <h3>{editing ? 'Sửa công tác' : 'Tạo công tác'}</h3>
          </div>
          <div className="duty-editor-heading-actions">
            {editing ? (
              <button type="button" className="work-ghost-button" onClick={() => setEditConfirm('cancel')}>
                Hủy chỉnh sửa
              </button>
            ) : null}
            <button type="button" className="duty-editor-close" onClick={closeEditor} aria-label="Đóng biểu mẫu">
              <span aria-hidden="true">×</span> Đóng
            </button>
          </div>
        </div>

        {editing ? null : <p className="duty-editor-audience">{dutyCreateCopy(options).hint}</p>}
        <DutyEditorFields
          form={form}
          onField={setField}
          onStartDateTime={(date, time) => setForm((prev) => applyDutyStartDateTime(prev, date, time))}
          onEndDateTime={(date, time) => setForm((prev) => applyDutyEndDateTime(prev, date, time))}
        >
        <div className="duty-field">
          <span className="duty-field-label">Tổ chuyên môn tham gia</span>
          <CollapsibleMultiCheckList
            title="Chọn tổ chuyên môn"
            options={options.departments}
            values={form.departmentIds}
            onChange={(ids) => setField('departmentIds', ids)}
            getLabel={(d) => `${d.name}${d.code ? ` (${d.code})` : ''}`}
            searchPlaceholder="Tìm tổ chuyên môn…"
            emptyText="Chưa có tổ chuyên môn."
          />
        </div>

        <div className="duty-field">
          <span className="duty-field-label">Phòng ban tham gia</span>
          <CollapsibleMultiCheckList
            title="Chọn phòng ban"
            options={options.units || []}
            values={form.unitIds || []}
            onChange={(ids) => setField('unitIds', ids)}
            getLabel={(u) => `${u.name}${u.code ? ` (${u.code})` : ''}`}
            searchPlaceholder="Tìm phòng ban…"
            emptyText="Chưa có phòng ban."
          />
        </div>

        <div className="duty-field">
          <span className="duty-field-label">Cá nhân tham gia</span>
          <CollapsibleMultiCheckList
            title="Chọn cá nhân"
            options={options.users}
            values={form.participantUserIds}
            onChange={(ids) => setField('participantUserIds', ids)}
            getLabel={(u) => `${u.name || '—'} · ${u.email || ''}`}
            searchPlaceholder="Tìm theo tên, email…"
            emptyText="Chưa có người dùng."
          />
        </div>
        </DutyEditorFields>

        {feedback.text ? (
          <div className={`work-feedback ${feedback.type}`} role="status" aria-live="polite">
            {feedback.text}
          </div>
        ) : null}
        {editing ? <DutyChangeHistory dutyId={editing._id} /> : null}
        <div className="work-editor-actions duty-editor-actions">
          <button
            type="button"
            className="work-ghost-button"
            onClick={editing ? () => setEditConfirm('cancel') : () => setForm(emptyDutyForm())}
          >
            {editing ? 'Hủy sửa' : 'Xóa biểu mẫu'}
          </button>
          <button className="work-primary-button" disabled={Boolean(pending)}>
            {pending === 'save' ? (editing ? 'Đang lưu…' : 'Đang tạo…') : editing ? 'Lưu thay đổi' : 'Tạo'}
          </button>
        </div>
      </form> : null}

      {previewOpen ? (
        <DutyCreatePreview
          form={form}
          catalogs={options}
          pending={pending === 'save'}
          onCancel={() => setPreviewOpen(false)}
          onConfirm={() => void persistDuty()}
        />
      ) : null}

      <EditActionConfirm
        action={editConfirm}
        onDismiss={() => setEditConfirm(null)}
        onConfirmCancel={() => closeEditor()}
        onConfirmSave={() => {
          setEditConfirm(null);
          void persistDuty();
        }}
      />

      {!editorOpen ? (
        <DutyReportsView
          currentUserId={currentUserId}
          onEdit={(event) => startEdit({ _id: event._id })}
          focusDutyId={focusTarget?.sourceId}
          openChat={Boolean(focusTarget?.openChat && focusTarget?.sourceType === 'duty_chat')}
          focusToken={focusTarget?.token}
        />
      ) : null}
    </section>
  );
}

function DutiesUserView({
  access,
  currentUserId,
  focusTarget = null,
  dutyPage = 'personal',
  editDutyId = null,
  onDutyNavigate,
}) {
  const editorOpen = dutyPage === 'create' || dutyPage === 'edit';
  const data = useQuery(anyApi.duties.listMine, editorOpen ? {} : 'skip');
  const options = useQuery(anyApi.duties.formOptions, editorOpen ? {} : 'skip');
  const create = useMutation(anyApi.duties.create);
  const update = useMutation(anyApi.duties.update);
  const { pending, feedback, setFeedback, run } = useFeedback();
  const canCreate = Boolean(data?.canCreate);
  const [form, setForm] = useState(emptyDutyForm);
  const [editing, setEditing] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [editConfirm, setEditConfirm] = useState(null);
  const editorRef = useRef(null);
  const duties = data?.duties;
  const missingEdit = dutyPage === 'edit' && data !== undefined &&
    !(duties || []).some((item) => String(item._id) === String(editDutyId));

  useNotificationFocus(focusTarget, { acceptSourceTypes: DUTY_NOTIFICATION_FOCUS_TYPES });

  const setField = (field, value) => {
    setForm((prev) => applyDutyFormField(prev, field, value));
  };

  const startEdit = (item) => {
    if (onDutyNavigate) {
      onDutyNavigate('edit', { dutyId: item._id });
      return;
    }
    setEditing(item);
    setPreviewOpen(false);
    setForm(dutyFormFromItem(item));
  };

  const closeEditor = () => {
    setEditing(null);
    setPreviewOpen(false);
    setEditConfirm(null);
    setForm(emptyDutyForm());
    onDutyNavigate?.('back');
  };

  // New rows land on Lịch công tác chung, at the week they belong to.
  const finishCreate = (startDate, notice) => {
    setPreviewOpen(false);
    setForm(emptyDutyForm());
    onDutyNavigate?.('shared', { weekStart: toDutyIsoDate(startOfWeekMonday(fromIsoDate(startDate))), notice });
  };

  useEffect(() => {
    if (dutyPage === 'create') {
      if (data && !canCreate) {
        onDutyNavigate?.('personal');
        return;
      }
      setEditing(null);
      setForm(emptyDutyForm());
      setPreviewOpen(false);
      return;
    }
    if (dutyPage !== 'edit' || !editDutyId || data === undefined) return;
    const item = (duties || []).find((row) => String(row._id) === String(editDutyId));
    if (!item) return;
    setEditing(item);
    setForm(dutyFormFromItem(item));
  }, [dutyPage, editDutyId, data === undefined, canCreate]);

  const persistDuty = async () => {
    if (pending === 'save') return;
    const includeDepartments = Boolean(options?.isOps);
    const payload = dutyPayloadFromForm(form, { includeDepartments });
    if (editing) {
      const ok = await run('save', () => update({ id: editing._id, ...payload }), 'Đã cập nhật công tác.');
      if (ok) closeEditor();
      return;
    }
    setPreviewOpen(false);
    if (!includeDepartments && !dutyFormHasParticipants(form, { includeDepartments })) {
      setFeedback({ type: 'error', text: 'Vui lòng chọn tổ chuyên môn, phòng ban, cá nhân tham gia, hoặc điền thành phần khác.' });
      return;
    }
    const ok = await run('save', () => create(payload), 'Đã tạo công tác.');
    if (ok) finishCreate(form.startDate, 'Đã tạo lịch. Người được chọn thấy ngay; xem ở mục Lịch của tổ và phòng ban bên dưới.');
  };

  const submit = (event) => {
    event.preventDefault();
    if (editing) {
      setEditConfirm('save');
      return;
    }
    if (!options?.isOps && !dutyFormHasParticipants(form, { includeDepartments: false })) {
      setFeedback({ type: 'error', text: 'Vui lòng chọn tổ chuyên môn, phòng ban, cá nhân tham gia, hoặc điền thành phần khác.' });
      return;
    }
    setPreviewOpen(true);
  };

  if (editorOpen && (data === undefined || options === undefined)) {
    return <LoadingView label="Đang tải danh sách công tác…" />;
  }
  return (
    <section className="work-user-view duty-workspace">
      {editorOpen ? (
        <div className="duty-editor-page-bar">
          <button type="button" className="work-ghost-button" onClick={closeEditor}>
            ← Quay lại lịch công tác
          </button>
        </div>
      ) : (
        <PersonalScheduleHead onChoose={onDutyNavigate} />
      )}

      {editorOpen && missingEdit ? (
        <p className="work-feedback error" role="status">Công tác này không còn tồn tại hoặc bạn không có quyền sửa.</p>
      ) : null}

      {editorOpen && !missingEdit && options ? (
        <form ref={editorRef} className="work-editor duty-modern-editor" onSubmit={submit}>
          <div className="work-editor-title">
            <div>
              <span>{editing ? 'CẬP NHẬT LỊCH' : 'LỊCH MỚI'}</span>
              <h3>{editing ? 'Sửa công tác' : 'Tạo công tác'}</h3>
            </div>
            <button type="button" className="duty-editor-close" onClick={closeEditor} aria-label="Đóng biểu mẫu">
              <span aria-hidden="true">×</span> Đóng
            </button>
          </div>
          {editing ? null : <p className="duty-editor-audience">{dutyCreateCopy(options).hint}</p>}
          <DutyEditorFields
            form={form}
            onField={setField}
            onStartDateTime={(date, time) => setForm((prev) => applyDutyStartDateTime(prev, date, time))}
            onEndDateTime={(date, time) => setForm((prev) => applyDutyEndDateTime(prev, date, time))}
          >
          <div className="duty-field">
            <span className="duty-field-label">Người tham gia</span>
            <CollapsibleMultiCheckList
              title="Chọn người tham gia"
              options={options.users}
              values={form.participantUserIds}
              onChange={(ids) => setField('participantUserIds', ids)}
              getLabel={(u) => `${u.name || '—'} · ${u.email || ''}${u.via === 'unit' ? ' · Phòng ban' : ''}`}
              searchPlaceholder="Tìm theo tên, email…"
              emptyText="Chưa có người tham gia trong tổ hoặc phòng ban của bạn."
            />
          </div>
          </DutyEditorFields>
          {feedback.text ? (
            <div className={`work-feedback ${feedback.type}`} role="status" aria-live="polite">
              {feedback.text}
            </div>
          ) : null}
          {editing ? <DutyChangeHistory dutyId={editing._id} /> : null}
          <div className="work-editor-actions duty-editor-actions">
            {editing ? (
              <button type="button" className="work-ghost-button" onClick={() => setEditConfirm('cancel')}>
                Hủy sửa
              </button>
            ) : null}
            <button className="work-primary-button" disabled={Boolean(pending)}>
              {pending === 'save' ? (editing ? 'Đang lưu…' : 'Đang tạo…') : editing ? 'Lưu thay đổi' : 'Tạo'}
            </button>
          </div>
        </form>
      ) : null}

      {previewOpen ? (
        <DutyCreatePreview
          form={form}
          catalogs={{ ...options, includeDepartments: Boolean(options?.isOps) }}
          pending={pending === 'save'}
          onCancel={() => setPreviewOpen(false)}
          onConfirm={() => void persistDuty()}
        />
      ) : null}

      <EditActionConfirm
        action={editConfirm}
        onDismiss={() => setEditConfirm(null)}
        onConfirmCancel={() => closeEditor()}
        onConfirmSave={() => {
          setEditConfirm(null);
          void persistDuty();
        }}
      />

      {feedback.text && !editorOpen ? (
        <div className={`work-feedback ${feedback.type}`} role="status" aria-live="polite">
          {feedback.text}
        </div>
      ) : null}

      {!editorOpen ? (
        <DutyReportsView
          currentUserId={currentUserId}
          onEdit={(event) => startEdit({ _id: event._id })}
          focusDutyId={focusTarget?.sourceId}
          openChat={Boolean(focusTarget?.openChat && focusTarget?.sourceType === 'duty_chat')}
          focusToken={focusTarget?.token}
        />
      ) : null}
    </section>
  );
}

function useFeedback() {
  const [pending, setPending] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const run = async (name, operation, success) => {
    setPending(name);
    setFeedback({ type: '', text: '' });
    try {
      await operation();
      setFeedback({ type: 'success', text: success });
      return true;
    } catch (error) {
      console.error('CRM operation failed', name, error);
      setFeedback({ type: 'error', text: messageFor(error) });
      return false;
    } finally {
      setPending('');
    }
  };
  return { pending, feedback, setFeedback, run };
}

function emptyUserForm() {
  return {
    name: '',
    email: '',
    role: 'user',
    departmentId: '',
    permissionGroupId: '',
    positionId: '',
    gender: '',
    units: [],
    temporaryPassword: '',
  };
}

const NO_DEPARTMENT_FILTER = '__none__';
const NO_GENDER_FILTER = '__no_gender__';

/** Tên đăng nhập của Bảo mẫu: bỏ dấu, chữ thường, chỉ giữ a–z và 0–9 (khớp convex/loginId.ts). */
function toLoginUsername(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 32);
}

function UserFormFields({ form, setForm, editing, departments, positions, groups, systemRoles, units = [], users = [], userId = '' }) {
  const setField = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));
  const usesPermissionGroup = form.role === 'user';
  // Bảo mẫu (owner 2026-12-11): thời vụ, chỉ Bán trú — không Tổ chuyên môn / Chức vụ / nhóm quyền (server cũng xóa).
  const isNanny = form.role === 'nanny';
  return (
    <>
      <label>
        Họ tên
        <input required maxLength={120} value={form.name} onChange={(e) => setField('name', e.target.value)} />
      </label>
      <fieldset className="user-gender-field">
        <legend>Giới tính</legend>
        {[['nam', 'NAM'], ['nu', 'NỮ']].map(([value, label]) => (
          <label key={value} className={`is-${value}${form.gender === value ? ' is-chosen' : ''}`}>
            <input type="radio" name={`gender-${userId || 'new'}`} required={!editing} checked={form.gender === value} onChange={() => setField('gender', value)} />
            {label}
          </label>
        ))}
        <small>Dùng để đặt tên lớp bán trú: Thầy hoặc Cô + tên.</small>
      </fieldset>
      {isNanny ? (
        // Bảo mẫu (owner 2026-12-21): tên đăng nhập thay cho email — chữ thường không dấu và số (convex/loginId.ts).
        <label>
          Tên đăng nhập
          <input
            required
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            minLength={3}
            maxLength={32}
            pattern="[a-z0-9]{3,32}"
            value={form.email}
            onChange={(e) => setField('email', toLoginUsername(e.target.value))}
            disabled={editing}
            placeholder="vd: nguyenthilan"
          />
          <small>
            {editing
              ? 'Tên đăng nhập không đổi qua form này.'
              : 'Bảo mẫu đăng nhập bằng tên này thay cho email: 3–32 ký tự, chỉ chữ thường không dấu và số (gõ “Nguyễn Thị Lan” sẽ thành nguyenthilan).'}
          </small>
        </label>
      ) : (
        <label>
          Email (đăng nhập)
          <input required type="email" autoComplete="off" value={form.email} onChange={(e) => setField('email', e.target.value)} disabled={editing} />
          <small>{editing ? 'Email đăng nhập không đổi qua form này.' : 'Email được chuẩn hóa (trim + lowercase) và phải duy nhất.'}</small>
        </label>
      )}
      <label>
        Vai trò
        <select
          value={form.role}
          onChange={(e) => {
            const role = e.target.value;
            setForm((prev) => ({
              ...prev,
              role,
              // Nhóm quyền chỉ áp dụng cho User; Bảo mẫu không có Tổ chuyên môn / Chức vụ.
              permissionGroupId: role === 'user' ? prev.permissionGroupId : '',
              ...(role === 'nanny' ? { departmentId: '', positionId: '' } : {}),
              // Đổi giữa email và tên đăng nhập khi tạo mới: bỏ giá trị không còn hợp kiểu.
              ...(!editing && (role === 'nanny') !== (prev.role === 'nanny')
                ? { email: role === 'nanny' ? toLoginUsername(prev.email.split('@')[0]) : '' }
                : {}),
            }));
          }}
        >
          {/* Bảo mẫu is no longer assigned (góp ý tập huấn 2026-12-21); a legacy account still shows its role. */}
          {[...systemRoles.filter((role) => role.key !== 'nanny'), ...(form.role === 'nanny' ? [{ key: 'nanny', name: 'Bảo mẫu (vai trò cũ)' }] : [])].map((role) => (
            <option key={role.key} value={role.key}>
              {role.name}
            </option>
          ))}
        </select>
        <small>
          {isNanny
            ? 'Vai trò cũ: chỉ dùng menu Bán trú (lớp được phân công) và có tên trong Đánh giá bảo mẫu; không hiện ở các danh sách nhân sự khác.'
            : 'Administrator và Moderator không dùng nhóm quyền. User phụ thuộc nhóm quyền được gán. Bảo mẫu chỉ dùng Bán trú.'}
        </small>
      </label>
      <label className={isNanny ? 'field-disabled' : undefined}>
        Tổ chuyên môn
        <select value={isNanny ? '' : form.departmentId} onChange={(e) => setField('departmentId', e.target.value)} disabled={isNanny}>
          <option value="">{isNanny ? 'Không áp dụng (Bảo mẫu)' : 'Chưa gán'}</option>
          {departments.map((d) => (
            <option key={d._id} value={d._id}>
              {d.name}
            </option>
          ))}
        </select>
        {form.role === 'moderator' ? (
          <small>
            Moderator chỉ thao tác trong tổ chuyên môn này ở Công việc, Báo cáo, Đánh giá nhân sự và Ghi nhận lỗi. Để trống = toàn trường.
          </small>
        ) : null}
      </label>
      <label className={isNanny ? 'field-disabled' : undefined}>
        Chức vụ
        <select value={isNanny ? '' : form.positionId} onChange={(e) => setField('positionId', e.target.value)} disabled={isNanny}>
          <option value="">{isNanny ? 'Không áp dụng (Bảo mẫu)' : 'Chưa gán'}</option>
          {positions.map((p) => (
            <option key={p._id} value={p._id}>
              {p.name} ({p.level}★)
            </option>
          ))}
        </select>
      </label>
      {isNanny ? null : (
        <UserUnitsField units={units} users={users} userId={userId} value={form.units} onChange={(value) => setField('units', value)} />
      )}
      <label className={!usesPermissionGroup ? 'field-disabled' : undefined}>
        Nhóm quyền
        <select
          value={usesPermissionGroup ? form.permissionGroupId : ''}
          onChange={(e) => setField('permissionGroupId', e.target.value)}
          disabled={!usesPermissionGroup}
        >
          <option value="">{usesPermissionGroup ? 'Chưa gán' : isNanny ? 'Nghiệp vụ bán trú (cố định)' : `Không áp dụng (${ROLE_LABELS[form.role]})`}</option>
          {usesPermissionGroup &&
            groups.map((g) => (
              <option key={g._id} value={g._id}>
                {g.name}
              </option>
            ))}
        </select>
        <small>
          {usesPermissionGroup
            ? 'Chỉ áp dụng cho User. Quyết định menu Ẩn / Xem / Xem tối cao / Giám thị (Giám thị chỉ dành cho menu Điểm danh).'
            : isNanny
              ? 'Bảo mẫu luôn có quyền Nghiệp vụ bán trú, không đổi được.'
              : `${ROLE_LABELS[form.role]} có toàn quyền chức năng — không cần gán nhóm quyền.`}
        </small>
      </label>
      {!editing && (
        <label>
          Mật khẩu tạm thời
          <input required minLength={8} type="password" autoComplete="new-password" value={form.temporaryPassword} onChange={(e) => setField('temporaryPassword', e.target.value)} />
          <small>Ít nhất 8 ký tự. Không gửi qua email hoặc chat công khai.</small>
        </label>
      )}
    </>
  );
}

/** Popup form opened from a row of Thiết lập người dùng, right where the admin is in the list. */
function UserDialog({ title, subtitle, error, busy, onClose, onSubmit, submitLabel, children }) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  return (
    <div className="work-modal-backdrop duty-preview-backdrop" role="presentation" onClick={busy ? undefined : onClose}>
      <section
        className="work-modal user-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id={titleId}>{title}</h3>
        {subtitle ? <p className="work-modal-context">{subtitle}</p> : null}
        <form className="admin-form user-dialog-form" onSubmit={onSubmit}>
          {children}
          {error ? <p className="feedback error" role="alert">{error}</p> : null}
          <div className="work-modal-actions">
            <button type="button" className="work-ghost-button" onClick={onClose} disabled={busy}>
              Đóng
            </button>
            <button type="submit" className="work-primary-button" disabled={busy}>
              {submitLabel}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function UserManagement() {
  const data = useQuery(anyApi.users.bootstrap);
  const lockoutSettings = useQuery(anyApi.loginSecurity.lockoutSettings);
  const updateLockoutSettings = useMutation(anyApi.loginSecurity.updateLockoutSettings);
  const unlockLogin = useMutation(anyApi.loginSecurity.unlockLogin);
  const create = useAction(anyApi.users.create);
  const update = useAction(anyApi.users.update);
  const setDisabled = useAction(anyApi.users.setDisabled);
  const remove = useAction(anyApi.users.remove);
  const resetPassword = useAction(anyApi.users.resetPassword);
  const setGender = useMutation(anyApi.users.setGender);
  // `form` is the Tạo tài khoản form at the top. Row actions open a popup over the list instead
  // (owner request 2026-11-18: no scrolling back to the top to edit a user far down the list).
  const [form, setForm] = useState(emptyUserForm);
  const [dialog, setDialog] = useState(null); // { kind: 'edit' | 'reset' | 'status' | 'delete', user }
  const [editForm, setEditForm] = useState(emptyUserForm);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [sessionsUserId, setSessionsUserId] = useState(null);
  const [lockoutForm, setLockoutForm] = useState({ maxFailedAttempts: '5', windowMinutes: '15' });
  const { pending, feedback, run } = useFeedback();

  useEffect(() => {
    if (!lockoutSettings) return;
    setLockoutForm({
      maxFailedAttempts: String(lockoutSettings.maxFailedAttempts),
      windowMinutes: String(lockoutSettings.windowMinutes),
    });
  }, [lockoutSettings?.maxFailedAttempts, lockoutSettings?.windowMinutes]);

  const departments = (data?.departments || []).filter((d) => d.active);
  const groups = (data?.permissionGroups || []).filter((g) => g.active);
  const positions = (data?.positions || []).filter((p) => p.active);
  const users = data?.users || [];
  const [userSearch, setUserSearch] = useState('');
  const [userDepartmentFilter, setUserDepartmentFilter] = useState('');
  const usersInDepartment = !userDepartmentFilter
    ? users
    : userDepartmentFilter === NO_GENDER_FILTER
      ? users.filter((u) => u.status === 'active' && !u.gender)
    : userDepartmentFilter === NO_DEPARTMENT_FILTER
      ? users.filter((u) => !departments.some((d) => d._id === u.departmentId))
      : users.filter((u) => u.departmentId === userDepartmentFilter);
  const visibleUsers = filterByPickerSearch(usersInDepartment, userSearch, (u) => `${u.name || ''} ${u.email || ''}`);
  const [userSort, setUserSort] = useState('default');
  const missingGender = users.filter((u) => u.status === 'active' && !u.gender).length;
  const sortedUsers = sortUsersBy(visibleUsers, userSort, departments, positions);
  const systemRoles = data?.systemRoles || [
    { key: 'admin', name: 'Administrator' },
    { key: 'moderator', name: 'Moderator' },
    { key: 'user', name: 'User' },
  ];

  const payloadOf = (values) => ({
    name: values.name,
    email: values.email,
    role: values.role,
    departmentId: values.role === 'nanny' ? undefined : values.departmentId || undefined,
    // Administrator and Moderator have full feature access and ignore permission groups; Bảo mẫu is fixed.
    permissionGroupId: values.role === 'user' ? values.permissionGroupId || undefined : undefined,
    positionId: values.role === 'nanny' ? undefined : values.positionId || undefined,
    gender: values.gender || undefined,
    units: values.role === 'nanny' ? undefined : values.units.filter((row) => row.unitId),
  });

  const submitCreate = async (event) => {
    event.preventDefault();
    const ok = await runAtTop(
      'create',
      () => create({ ...payloadOf(form), temporaryPassword: form.temporaryPassword }),
      'Đã tạo tài khoản. Chuyển mật khẩu tạm thời qua kênh nội bộ an toàn.',
    );
    if (ok) setForm(emptyUserForm());
  };

  const openDialog = (kind, user) => {
    setDialogError('');
    setResetPasswordValue('');
    if (kind === 'edit') {
      setEditForm({
        name: user.name || '',
        email: user.email || '',
        role: ['admin', 'moderator', 'user'].includes(user.role) ? user.role : 'user',
        departmentId: user.departmentId || '',
        permissionGroupId: user.permissionGroupId || '',
        positionId: user.positionId || '',
        gender: user.gender || '',
        units: userUnitsOf(data?.units, user._id),
        temporaryPassword: '',
      });
    }
    setDialog({ kind, user });
  };

  const closeDialog = () => {
    if (pending) return;
    setDialog(null);
    setDialogError('');
    setResetPasswordValue('');
  };

  /** Runs a popup action: success closes it and shows the toast; failure stays in the popup. */
  const runDialog = async (name, operation, success) => {
    setDialogError('');
    feedbackAtTop.current = false;
    const ok = await run(name, operation, success);
    if (ok) setDialog(null);
    return ok;
  };

  // A failed popup action is shown inside the popup, not in the toast behind it.
  useEffect(() => {
    if (dialog && feedback.type === 'error') setDialogError(feedback.text);
  }, [dialog, feedback.type, feedback.text]);

  const submitEdit = (event) => {
    event.preventDefault();
    const user = dialog.user;
    void runDialog('update', () => update({ id: user._id, ...payloadOf(editForm) }), `Đã cập nhật tài khoản ${user.email}.`);
  };

  const submitReset = (event) => {
    event.preventDefault();
    const user = dialog.user;
    void runDialog(
      `reset-${user._id}`,
      () => resetPassword({ id: user._id, temporaryPassword: resetPasswordValue }),
      `Đã đặt mật khẩu tạm thời cho ${user.email}, thu hồi phiên và yêu cầu đổi mật khẩu khi đăng nhập.`,
    );
  };

  const confirmStatus = () => {
    const user = dialog.user;
    const disable = user.status === 'active';
    void runDialog(
      `status-${user._id}`,
      () => setDisabled({ id: user._id, disabled: disable }),
      disable ? `Đã khóa tài khoản ${user.email}.` : `Đã mở lại tài khoản ${user.email}.`,
    );
  };

  const confirmDelete = () => {
    const user = dialog.user;
    void runDialog(`delete-${user._id}`, () => remove({ id: user._id }), `Đã xóa tài khoản ${user.email}.`);
  };

  // Results of row actions appear as a toast near the list, not at the top of the page. The
  // Tạo tài khoản / Giới hạn đăng nhập forms keep their message in place, right above the form.
  const feedbackAtTop = useRef(false);
  const runAtTop = (name, operation, success) => {
    feedbackAtTop.current = true;
    return run(name, operation, success);
  };
  const runInRow = (name, operation, success) => {
    feedbackAtTop.current = false;
    return run(name, operation, success);
  };
  const [toast, setToast] = useState(null);
  useEffect(() => {
    if (dialog || !feedback.text || feedbackAtTop.current) return undefined;
    setToast({ ...feedback });
    if (feedback.type !== 'success') return undefined;
    const timer = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(timer);
  }, [dialog, feedback.type, feedback.text]);

  if (data === undefined) return <LoadingView label="Đang tải danh sách người dùng…" />;

  return (
    <section className="admin-view modern-management users-management">
      <div className="section-intro">
        <div>
          <span className="status-pill blue">Quản trị người dùng</span>
          <h2>Thiết lập người dùng</h2>
          <p>
            Administrator có toàn quyền; Moderator quản trị toàn bộ nghiệp vụ nhưng không truy cập Cài đặt tối cao; User phụ thuộc nhóm quyền.
          </p>
        </div>
      </div>
      <div className="user-settings-quick-grid">
        <UserBulkImport
          users={users}
          departments={data?.departments || []}
          positions={data?.positions || []}
          permissionGroups={data?.permissionGroups || []}
        />
        <div className="lockout-settings">
          <div className="lockout-settings-heading">
            <h3>Giới hạn đăng nhập thất bại</h3>
            <button
              type="button"
              className="field-help-trigger"
              aria-label="Thông tin giới hạn đăng nhập thất bại"
              title="Khi vượt số lần sai trong khung thời gian, tài khoản bị khóa và chỉ Administrator mở khóa thủ công. Người dùng sẽ thấy thông báo trên màn hình đăng nhập và nhận email hướng dẫn liên hệ admin."
            >
              !
            </button>
          </div>
          <form
            className="lockout-settings-grid"
            onSubmit={(event) => {
              event.preventDefault();
              void runAtTop(
                'lockout',
                () =>
                  updateLockoutSettings({
                    maxFailedAttempts: Number(lockoutForm.maxFailedAttempts),
                    windowMinutes: Number(lockoutForm.windowMinutes),
                  }),
                'Đã cập nhật giới hạn đăng nhập thất bại.',
              );
            }}
          >
            <label>
              Số lần sai tối đa
              <input
                required
                type="number"
                min={1}
                max={50}
                value={lockoutForm.maxFailedAttempts}
                onChange={(e) => setLockoutForm((prev) => ({ ...prev, maxFailedAttempts: e.target.value }))}
              />
            </label>
            <label>
              Trong vòng (phút)
              <input
                required
                type="number"
                min={1}
                max={1440}
                value={lockoutForm.windowMinutes}
                onChange={(e) => setLockoutForm((prev) => ({ ...prev, windowMinutes: e.target.value }))}
              />
            </label>
            <button type="submit" className="primary-button" disabled={Boolean(pending)}>
              Lưu cấu hình
            </button>
          </form>
        </div>
      </div>
      <div className={`feedback ${feedbackAtTop.current ? feedback.type : ''}`} role="status" aria-live="polite">
        {feedbackAtTop.current ? feedback.text : ''}
      </div>
      <form className="admin-form" onSubmit={submitCreate}>
        <div className="form-heading">
          <strong>Tạo tài khoản</strong>
        </div>
        <UserFormFields
          form={form}
          setForm={setForm}
          editing={false}
          departments={departments}
          positions={positions}
          groups={groups}
          systemRoles={systemRoles}
          units={data.units || []}
          users={users}
        />
        <button className="primary-button" disabled={Boolean(pending)}>
          {pending === 'create' ? 'Đang tạo…' : '+ Tạo tài khoản'}
        </button>
      </form>
      <div className="user-list-filters">
        <input
          type="search"
          placeholder="Tìm theo tên hoặc email…"
          aria-label="Tìm người dùng"
          value={userSearch}
          onChange={(e) => setUserSearch(e.target.value)}
        />
        <select
          aria-label="Lọc theo tổ chuyên môn"
          value={userDepartmentFilter}
          onChange={(e) => setUserDepartmentFilter(e.target.value)}
        >
          <option value="">Tất cả tổ chuyên môn</option>
          {departments.map((d) => (
            <option key={d._id} value={d._id}>
              {d.name}
            </option>
          ))}
          <option value={NO_DEPARTMENT_FILTER}>Chưa gán tổ</option>
          {missingGender ? <option value={NO_GENDER_FILTER}>Chưa có giới tính ({missingGender})</option> : null}
        </select>
        <select aria-label="Sắp xếp người dùng" value={userSort} onChange={(e) => setUserSort(e.target.value)}>
          <option value="default">Sắp xếp mặc định</option>
          <option value="name">Theo tên A → Z</option>
          <option value="department">Theo tổ chuyên môn</option>
          <option value="position">Theo chức vụ</option>
        </select>
        <span className="muted">
          {visibleUsers.length}/{users.length} người dùng
        </span>
      </div>
      <div className="user-table wide-table" aria-label="Danh sách người dùng">
        <div className="user-table-head user-table-head-5">
          <span>Người dùng</span>
          <span>Vai trò</span>
          <span>Tổ CM / Chức vụ / Nhóm quyền / Phòng ban</span>
          <span>Trạng thái</span>
          <span>Thao tác</span>
        </div>
        {visibleUsers.length === 0 ? <p className="muted user-list-empty">Không có người dùng phù hợp.</p> : null}
        {sortedUsers.map((item) => (
          <div className="user-row user-row-5" key={item._id}>
            <div>
              <strong>{item.name}</strong>
              <span>{item.email}</span>
            </div>
            <div>
              <span className="role-tag">{ROLE_LABELS[item.role] || item.role}</span>
            </div>
            <div className="meta-stack">
              {item.gender ? (
                <span>Giới tính: {item.gender === 'nam' ? 'Nam' : 'Nữ'}</span>
              ) : (
                <div className="user-gender-quick" role="group" aria-label={`Chọn giới tính cho ${item.name}`}>
                  <span>Giới tính:</span>
                  {[['nam', 'NAM'], ['nu', 'NỮ']].map(([value, label]) => (
                    <button key={value} type="button" className={`is-${value}`} disabled={Boolean(pending)} onClick={() => void runInRow(`gender-${item._id}`, () => setGender({ id: item._id, gender: value }), `Đã lưu giới tính của ${item.name}.`)}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <span>{departments.find((d) => d._id === item.departmentId)?.name || 'Chưa gán tổ'}</span>
              <span>{positions.find((p) => p._id === item.positionId)?.name || 'Chưa gán chức vụ'}</span>
              <span>{groups.find((g) => g._id === item.permissionGroupId)?.name || 'Chưa gán nhóm quyền'}</span>
              {userUnitsLabel(data.units, item._id) ? <span>Phòng ban: {userUnitsLabel(data.units, item._id)}</span> : null}
            </div>
            <span
              className={
                item.loginLockedAt || item.status !== 'active' ? 'pending-tag' : 'live-tag'
              }
            >
              {item.loginLockedAt
                ? 'Khóa ĐN'
                : item.status === 'active'
                  ? item.mustChangePassword
                    ? 'Cần đổi MK'
                    : 'Hoạt động'
                  : item.status === 'disabled'
                    ? 'Đã khóa'
                    : item.status}
            </span>
            <div className="row-actions">
              <button type="button" onClick={() => openDialog('edit', item)} disabled={Boolean(pending)}>
                Sửa
              </button>
              <button type="button" onClick={() => openDialog('reset', item)} disabled={Boolean(pending) || !item.email}>
                Đặt lại MK
              </button>
              <button
                type="button"
                onClick={() => setSessionsUserId((prev) => (prev === item._id ? null : item._id))}
                disabled={Boolean(pending)}
              >
                {sessionsUserId === item._id ? 'Ẩn phiên' : 'Phiên'}
              </button>
              {item.loginLockedAt ? (
                <button
                  type="button"
                  onClick={() =>
                    runInRow(
                      `unlock-login-${item._id}`,
                      () => unlockLogin({ userId: item._id }),
                      'Đã mở khóa đăng nhập.',
                    )
                  }
                  disabled={Boolean(pending)}
                >
                  Mở khóa ĐN
                </button>
              ) : null}
              <button type="button" onClick={() => openDialog('status', item)} disabled={Boolean(pending)}>
                {item.status === 'active' ? 'Khóa' : 'Mở khóa'}
              </button>
              <button type="button" className="danger-button" onClick={() => openDialog('delete', item)} disabled={Boolean(pending)}>
                Xóa
              </button>
            </div>
            {sessionsUserId === item._id ? (
              <div className="admin-sessions-drawer">
                <DevicesPanel mode="admin" userId={item._id} />
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {dialog?.kind === 'edit' ? (
        <UserDialog
          title="Sửa tài khoản"
          subtitle={dialog.user.email}
          error={dialogError}
          busy={Boolean(pending)}
          onClose={closeDialog}
          onSubmit={submitEdit}
          submitLabel={pending === 'update' ? 'Đang lưu…' : 'Lưu thay đổi'}
        >
          <UserFormFields
            form={editForm}
            setForm={setEditForm}
            editing
            userId={dialog.user._id}
            departments={departments}
            positions={positions}
            groups={groups}
            systemRoles={systemRoles}
            units={data.units || []}
            users={users}
          />
        </UserDialog>
      ) : null}
      {dialog?.kind === 'reset' ? (
        <UserDialog
          title="Đặt lại mật khẩu"
          subtitle={dialog.user.email}
          error={dialogError}
          busy={Boolean(pending)}
          onClose={closeDialog}
          onSubmit={submitReset}
          submitLabel={pending ? 'Đang đặt lại…' : 'Đặt lại mật khẩu'}
        >
          <label>
            Mật khẩu tạm thời mới
            <input
              required
              minLength={8}
              type="password"
              autoComplete="new-password"
              value={resetPasswordValue}
              onChange={(e) => setResetPasswordValue(e.target.value)}
            />
            <small>Ít nhất 8 ký tự. Người dùng phải đổi mật khẩu khi đăng nhập; mọi phiên đang mở bị thu hồi.</small>
          </label>
        </UserDialog>
      ) : null}
      {dialog?.kind === 'status' ? (
        <ConfirmActionModal
          title={dialog.user.status === 'active' ? `Khóa tài khoản ${dialog.user.email}?` : `Mở lại tài khoản ${dialog.user.email}?`}
          description={
            [
              dialog.user.status === 'active'
                ? 'Người này không đăng nhập được cho tới khi được mở lại.'
                : 'Người này đăng nhập lại được bằng mật khẩu hiện tại.',
              dialogError,
            ].filter(Boolean).join(' ')
          }
          confirmLabel={dialog.user.status === 'active' ? 'Khóa' : 'Mở khóa'}
          tone={dialog.user.status === 'active' ? 'danger' : 'primary'}
          pending={Boolean(pending)}
          onCancel={closeDialog}
          onConfirm={confirmStatus}
        />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <ConfirmActionModal
          title={`Xóa tài khoản ${dialog.user.email}?`}
          description={['Thao tác này không thể hoàn tác.', dialogError].filter(Boolean).join(' ')}
          confirmLabel="Xóa"
          tone="danger"
          pending={Boolean(pending)}
          onCancel={closeDialog}
          onConfirm={confirmDelete}
        />
      ) : null}
      {toast ? (
        <div className={`users-toast ${toast.type}`} role="status" aria-live="polite">
          <span>{toast.text}</span>
          <button type="button" className="text-button" onClick={() => setToast(null)} aria-label="Đóng thông báo">
            Đóng
          </button>
        </div>
      ) : null}
    </section>
  );
}

function AssignUserPanel({ users, filterId = null, idField = '', isMember = null, onAssign, onUnassign, pending, label }) {
  const [userId, setUserId] = useState('');
  const [search, setSearch] = useState('');
  const memberOf = isMember || ((u) => u[idField] === filterId);
  const members = users.filter(memberOf);
  const candidates = users.filter((u) => u.status === 'active' && !memberOf(u));
  const matches = filterByPickerSearch(candidates, search, (u) => `${u.name || ''} ${u.email || ''}`);
  // Keep the current pick listed even when a later search no longer matches it.
  const selected = candidates.find((u) => u._id === userId);
  const options = selected && !matches.includes(selected) ? [selected, ...matches] : matches;
  return (
    <div className="assign-panel">
      <div className="assign-row">
        <input
          type="search"
          className="assign-search"
          placeholder="Tìm theo tên hoặc email…"
          aria-label={`Tìm user để thêm vào ${label}`}
          value={search}
          onChange={(e) => {
            const next = e.target.value;
            setSearch(next);
            const found = filterByPickerSearch(candidates, next, (u) => `${u.name || ''} ${u.email || ''}`);
            if (next.trim() && found.length === 1) setUserId(found[0]._id);
          }}
        />
        <select value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">
            {search.trim() ? (matches.length ? `Chọn trong ${matches.length} kết quả…` : 'Không tìm thấy user phù hợp') : 'Chọn người dùng…'}
          </option>
          {options.map((u) => (
            <option key={u._id} value={u._id}>
              {u.name || u.email} ({u.email})
            </option>
          ))}
        </select>
        <button
          type="button"
          className="primary-button small-btn"
          disabled={!userId || Boolean(pending)}
          onClick={async () => {
            if (!userId) return;
            await onAssign(userId);
            setUserId('');
            setSearch('');
          }}
        >
          + Thêm user vào {label}
        </button>
      </div>
      {members.length === 0 ? (
        <p className="muted">Chưa có user trong mục này.</p>
      ) : (
        <ul className="member-list">
          {members.map((u) => (
            <li key={u._id}>
              <span>
                <strong>{u.name || '—'}</strong> · {u.email}
              </span>
              <button type="button" className="text-button" disabled={Boolean(pending)} onClick={() => onUnassign(u._id)}>
                Gỡ
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DepartmentManagement() {
  const data = useQuery(anyApi.departments.list);
  const create = useMutation(anyApi.departments.create);
  const update = useMutation(anyApi.departments.update);
  const remove = useMutation(anyApi.departments.remove);
  const assignUser = useMutation(anyApi.departments.assignUser);
  const unassignUser = useMutation(anyApi.departments.unassignUser);
  const [form, setForm] = useState({ name: '', code: '' });
  const [editing, setEditing] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const { pending, feedback, run } = useFeedback();

  const departments = (data?.departments || []).filter((d) => d.active);
  const users = data?.users || [];

  const submit = async (event) => {
    event.preventDefault();
    if (editing) {
      const ok = await run('save', () => update({ id: editing._id, name: form.name, code: form.code }), 'Đã cập nhật tổ chuyên môn.');
      if (ok) {
        setEditing(null);
        setForm({ name: '', code: '' });
      }
    } else {
      const ok = await run('save', () => create({ name: form.name, code: form.code }), 'Đã thêm tổ chuyên môn. Có thể thêm user bên dưới.');
      if (ok) setForm({ name: '', code: '' });
    }
  };

  if (data === undefined) return <LoadingView label="Đang tải tổ chuyên môn…" />;

  return (
    <section className="admin-view modern-management departments-management">
      <div className="section-intro">
        <div>
          <span className="status-pill blue">Tổ chuyên môn</span>
          <h2>Thiết lập tổ chuyên môn</h2>
          <p>Thêm, sửa, xóa tổ chuyên môn. Mỗi user chỉ thuộc một tổ; tổ dùng cho phân quyền và giao việc theo tổ.</p>
        </div>
      </div>
      <div className={`feedback ${feedback.type}`} role="status" aria-live="polite">
        {feedback.text}
      </div>
      <form className="admin-form" onSubmit={submit}>
        <div className="form-heading">
          <strong>{editing ? `Sửa: ${editing.name}` : 'Thêm tổ chuyên môn'}</strong>
          {editing && (
            <button type="button" className="text-button" onClick={() => { setEditing(null); setForm({ name: '', code: '' }); }}>
              Hủy
            </button>
          )}
        </div>
        <label>
          Tên tổ chuyên môn
          <input required maxLength={120} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        </label>
        <label>
          Mã
          <input required maxLength={20} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} />
        </label>
        <button className="primary-button" disabled={Boolean(pending)}>
          {editing ? 'Lưu' : '+ Thêm tổ chuyên môn'}
        </button>
      </form>
      <div className="card-list">
        {departments.map((item) => (
          <article className="mgmt-card" key={item._id}>
            <div className="mgmt-card-head">
              <div>
                <strong>{item.name}</strong>
                <span className="code-tag">{item.code}</span>
              </div>
              <div className="row-actions">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(item);
                    setForm({ name: item.name, code: item.code });
                  }}
                  disabled={Boolean(pending)}
                >
                  Sửa
                </button>
                <button
                  type="button"
                  className="danger-button"
                  onClick={() => {
                    if (window.confirm(`Xóa tổ chuyên môn ${item.name}? Chỉ xóa được khi không còn user đang gán.`)) {
                      void run(`del-${item._id}`, () => remove({ id: item._id }), 'Đã xóa tổ chuyên môn.');
                    }
                  }}
                  disabled={Boolean(pending)}
                >
                  Xóa
                </button>
                <button type="button" onClick={() => setExpanded(expanded === item._id ? null : item._id)}>
                  {expanded === item._id ? 'Ẩn user' : 'Thêm user'}
                </button>
              </div>
            </div>
            {expanded === item._id && (
              <AssignUserPanel
                users={users}
                filterId={item._id}
                idField="departmentId"
                label="tổ chuyên môn"
                pending={pending}
                onAssign={(userId) => run('assign', () => assignUser({ departmentId: item._id, userId }), 'Đã gán user vào tổ chuyên môn.')}
                onUnassign={(userId) => run('unassign', () => unassignUser({ userId }), 'Đã gỡ user khỏi tổ chuyên môn.')}
              />
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

/** Trưởng phòng (một người) và Phó phòng (nhiều người), chọn trong thành viên của phòng ban. */
function UnitLeaders({ unit, members, pending, onSave }) {
  const head = String(unit.headUserId || '');
  const deputies = (unit.deputyUserIds || []).map(String);
  if (!members.length) return <p className="muted unit-leaders-empty">Thêm thành viên trước để chọn trưởng / phó phòng.</p>;
  const sorted = [...members].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
  const chosen = sorted.filter((u) => deputies.includes(String(u._id)));
  const available = sorted.filter((u) => String(u._id) !== head && !deputies.includes(String(u._id)));
  return (
    <div className="unit-leaders">
      <label>
        Trưởng phòng
        <select value={head} disabled={Boolean(pending)} onChange={(e) => onSave(e.target.value, deputies.filter((id) => id !== e.target.value))}>
          <option value="">Chưa chọn</option>
          {sorted.map((u) => <option key={u._id} value={String(u._id)}>{u.name || u.email}</option>)}
        </select>
      </label>
      {/* A picker, not one checkbox per member: a Phòng ban can have a hundred people. */}
      <label>
        Phó phòng
        <select value="" disabled={Boolean(pending) || !available.length} onChange={(e) => e.target.value && onSave(head, [...deputies, e.target.value])}>
          <option value="">{chosen.length ? 'Thêm phó phòng…' : 'Chưa chọn'}</option>
          {available.map((u) => <option key={u._id} value={String(u._id)}>{u.name || u.email}</option>)}
        </select>
      </label>
      {chosen.length ? (
        <ul className="unit-deputy-list">
          {chosen.map((u) => (
            <li key={u._id}>
              <span>{u.name || u.email}</span>
              <button
                type="button"
                disabled={Boolean(pending)}
                onClick={() => onSave(head, deputies.filter((id) => id !== String(u._id)))}
                aria-label={`Bỏ phó phòng ${u.name || u.email}`}
                title="Bỏ phó phòng"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function UnitManagement() {
  const data = useQuery(anyApi.units.list);
  const create = useMutation(anyApi.units.create);
  const update = useMutation(anyApi.units.update);
  const remove = useMutation(anyApi.units.remove);
  const addMember = useMutation(anyApi.units.addMember);
  const removeMember = useMutation(anyApi.units.removeMember);
  const setLeaders = useMutation(anyApi.units.setLeaders);
  const [form, setForm] = useState({ name: '', code: '' });
  const [editing, setEditing] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const { pending, feedback, run } = useFeedback();

  const units = (data?.units || []).filter((u) => u.active);
  const users = data?.users || [];

  const submit = async (event) => {
    event.preventDefault();
    if (editing) {
      const ok = await run('save', () => update({ id: editing._id, name: form.name, code: form.code }), 'Đã cập nhật phòng ban.');
      if (ok) {
        setEditing(null);
        setForm({ name: '', code: '' });
      }
    } else {
      const ok = await run('save', () => create({ name: form.name, code: form.code }), 'Đã thêm phòng ban. Có thể thêm user bên dưới.');
      if (ok) setForm({ name: '', code: '' });
    }
  };

  if (data === undefined) return <LoadingView label="Đang tải phòng ban…" />;

  return (
    <section className="admin-view modern-management units-management">
      <div className="section-intro">
        <div>
          <span className="status-pill blue">Phòng ban</span>
          <h2>Thiết lập phòng ban</h2>
          <p>Phòng ban là nhóm người dùng, không có phân quyền. Một user có thể thuộc nhiều phòng ban. Dùng để giao nhanh Công tác / Công việc.</p>
        </div>
      </div>
      <div className={`feedback ${feedback.type}`} role="status" aria-live="polite">
        {feedback.text}
      </div>
      <form className="admin-form" onSubmit={submit}>
        <div className="form-heading">
          <strong>{editing ? `Sửa: ${editing.name}` : 'Thêm phòng ban'}</strong>
          {editing && (
            <button type="button" className="text-button" onClick={() => { setEditing(null); setForm({ name: '', code: '' }); }}>
              Hủy
            </button>
          )}
        </div>
        <label>
          Tên phòng ban
          <input required maxLength={120} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        </label>
        <label>
          Mã
          <input required maxLength={20} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} />
        </label>
        <button className="primary-button" disabled={Boolean(pending)}>
          {editing ? 'Lưu' : '+ Thêm phòng ban'}
        </button>
      </form>
      <div className="card-list">
        {units.length === 0 ? <p className="muted">Chưa có phòng ban.</p> : null}
        {units.map((item) => {
          const memberIds = new Set((item.memberUserIds || []).map(String));
          return (
            <article className="mgmt-card" key={item._id}>
              <div className="mgmt-card-head">
                <div>
                  <strong>{item.name}</strong>
                  <span className="code-tag">{item.code}</span>
                  <span className="muted unit-member-count">{memberIds.size} thành viên</span>
                </div>
                <div className="row-actions">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(item);
                      setForm({ name: item.name, code: item.code });
                    }}
                    disabled={Boolean(pending)}
                  >
                    Sửa
                  </button>
                  <button
                    type="button"
                    className="danger-button"
                    onClick={() => {
                      if (window.confirm(`Xóa phòng ban ${item.name}? Chỉ xóa được khi phòng ban không còn thành viên.`)) {
                        void run(`del-${item._id}`, () => remove({ id: item._id }), 'Đã xóa phòng ban.');
                      }
                    }}
                    disabled={Boolean(pending)}
                  >
                    Xóa
                  </button>
                  <button type="button" onClick={() => setExpanded(expanded === item._id ? null : item._id)}>
                    {expanded === item._id ? 'Ẩn user' : 'Thêm user'}
                  </button>
                </div>
              </div>
              <UnitLeaders
                unit={item}
                members={users.filter((u) => memberIds.has(String(u._id)))}
                pending={pending}
                onSave={(headUserId, deputyUserIds) =>
                  run(`leaders-${item._id}`, () => setLeaders({ unitId: item._id, headUserId: headUserId || undefined, deputyUserIds }), 'Đã cập nhật trưởng / phó phòng.')}
              />
              {expanded === item._id && (
                <AssignUserPanel
                  users={users}
                  isMember={(u) => memberIds.has(String(u._id))}
                  label="phòng ban"
                  pending={pending}
                  onAssign={(userId) => run('assign', () => addMember({ unitId: item._id, userId }), 'Đã thêm user vào phòng ban.')}
                  onUnassign={(userId) => run('unassign', () => removeMember({ unitId: item._id, userId }), 'Đã gỡ user khỏi phòng ban.')}
                />
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function defaultAccessForm() {
  return Object.fromEntries(MATRIX_MENUS.map(([id]) => [id, id === 'notifications' ? 'view' : 'hidden']));
}

function PermissionGroupManagement() {
  const data = useQuery(anyApi.permissionGroups.list);
  const create = useMutation(anyApi.permissionGroups.create);
  const update = useMutation(anyApi.permissionGroups.update);
  const remove = useMutation(anyApi.permissionGroups.remove);
  const assignUser = useMutation(anyApi.permissionGroups.assignUser);
  const unassignUser = useMutation(anyApi.permissionGroups.unassignUser);
  const ensureCodes = useMutation(anyApi.permissionGroups.ensureCodes);
  const [form, setForm] = useState({ name: '', code: '', description: '', access: defaultAccessForm() });
  const [editing, setEditing] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [codesReady, setCodesReady] = useState(false);
  const { pending, feedback, run } = useFeedback();

  const groups = (data?.groups || []).filter((g) => g.active);
  const menus = data?.menus || MATRIX_MENUS.map(([id, label]) => ({ id, label }));
  const users = data?.users || [];

  useEffect(() => {
    if (!data || codesReady) return;
    let cancelled = false;
    (async () => {
      try {
        await ensureCodes({});
      } catch {
        // Non-blocking: import validation will still catch missing/invalid codes.
      } finally {
        if (!cancelled) setCodesReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [data, codesReady, ensureCodes]);

  const toMenuAccess = (accessMap) => menus.map((m) => ({ menu: m.id, access: accessMap[m.id] || 'hidden' }));

  const emptyForm = () => ({ name: '', code: '', description: '', access: defaultAccessForm() });

  const startEdit = (item) => {
    setEditing(item);
    const access = defaultAccessForm();
    for (const entry of item.menuAccess || []) {
      access[entry.menu] = entry.access === 'edit' ? 'view' : entry.access;
    }
    setForm({ name: item.name, code: item.code || '', description: item.description || '', access });
  };

  const submit = async (event) => {
    event.preventDefault();
    const menuAccess = toMenuAccess(form.access);
    if (editing) {
      const ok = await run(
        'save',
        () =>
          update({
            id: editing._id,
            name: form.name.trim(),
            code: form.code.trim(),
            description: form.description.trim() ? form.description.trim() : undefined,
            menuAccess,
          }),
        'Đã cập nhật nhóm quyền.',
      );
      if (ok) {
        setEditing(null);
        setForm(emptyForm());
      }
    } else {
      const ok = await run(
        'save',
        () =>
          create({
            name: form.name.trim(),
            code: form.code.trim(),
            description: form.description.trim() ? form.description.trim() : undefined,
            menuAccess,
          }),
        'Đã tạo nhóm quyền. Có thể thêm user bên dưới.',
      );
      if (ok) setForm(emptyForm());
    }
  };

  if (data === undefined) return <LoadingView label="Đang tải nhóm quyền…" />;

  return (
    <section className="admin-view modern-management permission-groups-management">
      <div className="section-intro">
        <div>
          <span className="status-pill blue">Nhóm quyền</span>
          <h2>Thiết lập nhóm quyền</h2>
          <p>
            Mỗi nhóm quy định quyền trên menu Quản trị hệ thống: Ẩn, Xem (thao tác nghiệp vụ trong phạm vi của mình), Xem tối cao (thao tác nghiệp vụ trên phạm vi toàn trường), Giám thị (chỉ menu Điểm danh), hoặc Nghiệp vụ / Quản lý bán trú (chỉ menu Bán trú).
            Giám thị chỉ dành cho menu Điểm danh (menu này chỉ có Ẩn hoặc Giám thị); các menu khác không thể chọn mức Giám thị.
            Mã nhóm quyền (tối đa 20 ký tự) dùng khi import user hàng loạt.
          </p>
        </div>
      </div>
      <div className={`feedback ${feedback.type}`} role="status" aria-live="polite">
        {feedback.text}
      </div>
      <form className="admin-form wide-form" onSubmit={submit}>
        <div className="form-heading">
          <strong>{editing ? `Sửa: ${editing.name}` : 'Thêm nhóm quyền'}</strong>
          {editing && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setEditing(null);
                setForm(emptyForm());
              }}
            >
              Hủy
            </button>
          )}
        </div>
        <label>
          Tên nhóm quyền
          <input required maxLength={120} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        </label>
        <div className="permission-code-field">
          <div className="field-label-row">
            <label htmlFor="permission-group-code">Mã nhóm quyền</label>
            <button
              type="button"
              className="field-help-trigger"
              aria-label="Quy tắc mã nhóm quyền"
              title="Chữ in hoa, số, _ hoặc -; tối đa 20 ký tự. Dùng trong file import user."
            >
              !
            </button>
          </div>
          <input
            id="permission-group-code"
            required
            maxLength={20}
            value={form.code}
            onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
          />
        </div>
        <label>
          Mô tả (tùy chọn)
          <input maxLength={500} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
        </label>
        <div className="perm-matrix" role="group" aria-label="Quyền menu">
          <div className="perm-matrix-head">
            <span>Menu</span>
            <span>Ẩn</span>
            <span>Xem</span>
            <span>Xem tối cao</span>
            <span>Giám thị</span>
            <span>Nghiệp vụ BT</span>
            <span>Quản lý BT</span>
          </div>
          {menus.map((menu) => (
            <div className="perm-matrix-row" key={menu.id}>
              <span>{menu.label}</span>
              {MATRIX_ACCESS_LEVELS.map((level) => {
                if (!isMatrixLevelAvailable(menu.id, level)) {
                  return (
                    <span key={level} className="radio-cell radio-cell-unavailable" aria-hidden="true">
                      —
                    </span>
                  );
                }
                const current = form.access[menu.id] === 'edit' ? 'view' : form.access[menu.id] || 'hidden';
                return (
                  <label key={level} className="radio-cell">
                    <input
                      type="radio"
                      name={`access-${menu.id}`}
                      checked={current === level}
                      onChange={() => setForm((f) => ({ ...f, access: { ...f.access, [menu.id]: level } }))}
                    />
                    <span className="sr-only">{ACCESS_LABELS[level]}</span>
                  </label>
                );
              })}
            </div>
          ))}
        </div>
        <button className="primary-button" disabled={Boolean(pending)}>
          {editing ? 'Lưu nhóm quyền' : '+ Thêm nhóm quyền'}
        </button>
      </form>
      <div className="card-list">
        {groups.map((item) => {
          const accessMap = Object.fromEntries((item.menuAccess || []).map((e) => [e.menu, e.access]));
          return (
            <article className="mgmt-card" key={item._id}>
              <div className="mgmt-card-head">
                <div>
                  <strong>{item.name}</strong>
                  <span className="code-tag">{item.code || 'CHƯA CÓ MÃ'}</span>
                  {item.description && <span className="muted-block">{item.description}</span>}
                </div>
                <div className="row-actions">
                  <button type="button" onClick={() => startEdit(item)} disabled={Boolean(pending)}>
                    Sửa
                  </button>
                  <button
                    type="button"
                    className="danger-button"
                    onClick={() => {
                      if (window.confirm(`Xóa nhóm quyền ${item.name}? Chỉ xóa được khi không còn user đang gán.`)) {
                        void run(`del-${item._id}`, () => remove({ id: item._id }), 'Đã xóa nhóm quyền.');
                      }
                    }}
                    disabled={Boolean(pending)}
                  >
                    Xóa
                  </button>
                  <button type="button" onClick={() => setExpanded(expanded === item._id ? null : item._id)}>
                    {expanded === item._id ? 'Ẩn user' : 'Thêm user'}
                  </button>
                </div>
              </div>
              <div className="perm-summary">
                {menus.map((menu) => (
                  <span key={menu.id} className={`access-chip ${accessMap[menu.id] || 'hidden'}`}>
                    {menu.label}: {ACCESS_LABELS[accessMap[menu.id] || 'hidden']}
                  </span>
                ))}
              </div>
              {expanded === item._id && (
                <AssignUserPanel
                  users={users}
                  filterId={item._id}
                  idField="permissionGroupId"
                  label="nhóm quyền"
                  pending={pending}
                  onAssign={(userId) =>
                    run('assign', () => assignUser({ permissionGroupId: item._id, userId }), 'Đã gán user vào nhóm quyền.')
                  }
                  onUnassign={(userId) => run('unassign', () => unassignUser({ userId }), 'Đã gỡ user khỏi nhóm quyền.')}
                />
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function PositionManagement() {
  const data = useQuery(anyApi.positions.list);
  const create = useMutation(anyApi.positions.create);
  const update = useMutation(anyApi.positions.update);
  const remove = useMutation(anyApi.positions.remove);
  const assignUser = useMutation(anyApi.positions.assignUser);
  const unassignUser = useMutation(anyApi.positions.unassignUser);
  const [form, setForm] = useState({ name: '', code: '', level: 3 });
  const [editing, setEditing] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const { pending, feedback, run } = useFeedback();

  const positions = (data?.positions || []).filter((p) => p.active);
  const users = data?.users || [];

  const submit = async (event) => {
    event.preventDefault();
    const level = Number(form.level);
    if (editing) {
      const ok = await run(
        'save',
        () => update({ id: editing._id, name: form.name, code: form.code, level }),
        'Đã cập nhật chức vụ.',
      );
      if (ok) {
        setEditing(null);
        setForm({ name: '', code: '', level: 3 });
      }
    } else {
      const ok = await run('save', () => create({ name: form.name, code: form.code, level }), 'Đã tạo chức vụ. Có thể thêm user bên dưới.');
      if (ok) setForm({ name: '', code: '', level: 3 });
    }
  };

  if (data === undefined) return <LoadingView label="Đang tải chức vụ…" />;

  return (
    <section className="admin-view modern-management positions-management">
      <div className="section-intro">
        <div>
          <span className="status-pill blue">Chức vụ</span>
          <h2>Thiết lập chức vụ</h2>
          <p>
            Cấp bậc 1–5 sao quyết định quy trình duyệt: cấp cao hơn duyệt được cấp thấp hơn; có thể duyệt thay cấp thấp hơn (ghi log người duyệt và thời điểm).
          </p>
        </div>
      </div>
      <div className={`feedback ${feedback.type}`} role="status" aria-live="polite">
        {feedback.text}
      </div>
      <div className="notice approval-note">
        <strong>Quy tắc duyệt:</strong>
        <span>Người có cấp sao cao hơn sẽ được phép duyệt người có cấp sao thấp hơn.</span>
        <span>Ví dụ: 5 sao duyệt cho 4 sao trở xuống, 4 sao duyệt cho 3 sao trở xuống… 1 sao không thể duyệt cho ai.</span>
      </div>
      <form className="admin-form" onSubmit={submit}>
        <div className="form-heading">
          <strong>{editing ? `Sửa: ${editing.name}` : 'Thêm chức vụ'}</strong>
          {editing && (
            <button type="button" className="text-button" onClick={() => { setEditing(null); setForm({ name: '', code: '', level: 3 }); }}>
              Hủy
            </button>
          )}
        </div>
        <label>
          Tên chức vụ
          <input required maxLength={120} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        </label>
        <label>
          Mã
          <input required maxLength={20} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} />
        </label>
        <label>
          Cấp bậc (1–5 sao)
          <select value={form.level} onChange={(e) => setForm((f) => ({ ...f, level: Number(e.target.value) }))}>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n} sao {n === 5 ? '(cao nhất)' : n === 1 ? '(thấp nhất)' : ''}
              </option>
            ))}
          </select>
          <StarRating level={form.level} />
        </label>
        <button className="primary-button" disabled={Boolean(pending)}>
          {editing ? 'Lưu chức vụ' : '+ Thêm chức vụ'}
        </button>
      </form>
      <div className="card-list">
        {positions.map((item) => (
          <article className="mgmt-card" key={item._id}>
            <div className="mgmt-card-head">
              <div>
                <strong>{item.name}</strong>
                <span className="code-tag">{item.code}</span>
                <div className="star-row">
                  <StarRating level={item.level} />
                  <span className="muted">Cấp {item.level}/5</span>
                </div>
              </div>
              <div className="row-actions">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(item);
                    setForm({ name: item.name, code: item.code, level: item.level });
                  }}
                  disabled={Boolean(pending)}
                >
                  Sửa
                </button>
                <button
                  type="button"
                  className="danger-button"
                  onClick={() => {
                    if (window.confirm(`Xóa chức vụ ${item.name}? Chỉ xóa được khi không còn user đang gán.`)) {
                      void run(`del-${item._id}`, () => remove({ id: item._id }), 'Đã xóa chức vụ.');
                    }
                  }}
                  disabled={Boolean(pending)}
                >
                  Xóa
                </button>
                <button type="button" onClick={() => setExpanded(expanded === item._id ? null : item._id)}>
                  {expanded === item._id ? 'Ẩn user' : 'Thêm user'}
                </button>
              </div>
            </div>
            {expanded === item._id && (
              <AssignUserPanel
                users={users}
                filterId={item._id}
                idField="positionId"
                label="chức vụ"
                pending={pending}
                onAssign={(userId) => run('assign', () => assignUser({ positionId: item._id, userId }), 'Đã gán user vào chức vụ.')}
                onUnassign={(userId) => run('unassign', () => unassignUser({ userId }), 'Đã gỡ user khỏi chức vụ.')}
              />
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function MustChangePasswordView() {
  const changeOwnPassword = useAction(anyApi.users.changeOwnPassword);
  const { signOut } = useAuthActions();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    setFeedback('');
    if (password.length < 8) return setFeedback('Mật khẩu mới phải có ít nhất 8 ký tự.');
    if (password !== confirmation) return setFeedback('Xác nhận mật khẩu không khớp.');
    setPending(true);
    try {
      await changeOwnPassword({ newPassword: password });
      setFeedback('Đã đổi mật khẩu. Đang mở không gian làm việc…');
      setPassword('');
      setConfirmation('');
    } catch (error) {
      setFeedback(messageFor(error));
    } finally {
      setPending(false);
    }
  };
  return (
    <section className="placeholder-view">
      <span className="placeholder-icon">!</span>
      <span className="status-pill blue">Bảo mật tài khoản</span>
      <h2>Đổi mật khẩu trước khi tiếp tục</h2>
      <p>Đây là lần đăng nhập đầu tiên hoặc mật khẩu vừa được quản trị viên đặt lại. Đổi mật khẩu của chính bạn để vào ứng dụng.</p>
      <form className="password-form" onSubmit={submit}>
        <label>
          Mật khẩu mới
          <input required minLength={8} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label>
          Xác nhận mật khẩu
          <input required minLength={8} type="password" autoComplete="new-password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
        </label>
        <p className="form-message" role="status" aria-live="polite">
          {feedback}
        </p>
        <button className="primary-button" disabled={pending}>
          {pending ? 'Đang cập nhật…' : 'Đổi mật khẩu và tiếp tục'}
        </button>
        <button
          type="button"
          className="text-button"
          onClick={() => {
            markAppSignOut();
            void signOut();
          }}
          disabled={pending}
        >
          Đăng xuất
        </button>
      </form>
    </section>
  );
}

function PlaceholderView({ title, access, isAdmin }) {
  const accessLabel = isAdmin
    ? 'Quản trị'
    : access === 'view_all'
      ? 'Xem tối cao'
      : 'Xem';
  return (
    <section className="placeholder-view">
      <span className="placeholder-icon">⌁</span>
      <span className="status-pill blue">{accessLabel}</span>
      <h2>{title}</h2>
      <p>
        Nội dung nghiệp vụ đang được hoàn thiện.
        {!isAdmin && access === 'view_all'
          ? ' Bạn có thể xem và thao tác dữ liệu của mọi user khi module sẵn sàng.'
          : !isAdmin
            ? ' Bạn có thể xem và thao tác nghiệp vụ trong phạm vi của mình khi module sẵn sàng.'
            : ''}
      </p>
    </section>
  );
}

function AccessDeniedView({ message }) {
  const { signOut } = useAuthActions();
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">THCS Lê Văn Tám DMS</p>
        <h1>Chưa thể truy cập</h1>
        <p>{message}</p>
        <button
          type="button"
          className="text-button"
          onClick={() => {
            markAppSignOut();
            void signOut();
          }}
        >
          Đăng xuất
        </button>
      </div>
    </main>
  );
}

function SignedOutView() {
  const { signIn } = useAuthActions();
  const requestPasswordReset = useAction(anyApi.users.requestPasswordReset);
  const [mode, setMode] = useState('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const submitSignIn = async (event) => {
    event.preventDefault();
    setError('');
    setInfo('');
    setPending(true);
    try {
      await signIn('password', { email: email.trim().toLowerCase(), password, flow: 'signIn' });
    } catch (err) {
      setError(signInMessageFor(err));
    } finally {
      setPending(false);
    }
  };

  const submitForgot = async (event) => {
    event.preventDefault();
    setError('');
    setInfo('');
    setPending(true);
    try {
      await requestPasswordReset({ email: email.trim().toLowerCase() });
      setInfo(
        'Nếu email tồn tại trong hệ thống, mật khẩu tạm đã được gửi. Hãy kiểm tra hộp thư rồi đăng nhập và đổi mật khẩu mới.',
      );
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setPending(false);
    }
  };

  const switchMode = (next) => {
    setMode(next);
    setError('');
    setInfo('');
    setPassword('');
  };

  return (
    <main className="auth-page">
      <div className="auth-card">
        <img src="/assets/logo-thcs-le-van-tam.png" alt="Logo Trường THCS Lê Văn Tám" />
        <p className="eyebrow">THCS Lê Văn Tám DMS</p>
        {mode === 'signIn' ? (
          <>
            <h1>Đăng nhập không gian nội bộ</h1>
            <p>Đăng nhập bằng email (Bảo mẫu: tên đăng nhập) và mật khẩu do nhà trường cấp. Không có đăng ký công khai.</p>
            <form className="password-form sign-in-form" onSubmit={submitSignIn}>
              <label>
                Email hoặc tên đăng nhập
                <input required type="text" inputMode="email" autoCapitalize="none" spellCheck={false} autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <label>
                Mật khẩu
                <input
                  required
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <label className="auth-show-password">
                <input
                  type="checkbox"
                  checked={showPassword}
                  onChange={(e) => setShowPassword(e.target.checked)}
                />
                Hiện mật khẩu
              </label>
              <p className={`form-message${info ? ' form-message-success' : ''}`} role="status" aria-live="polite">
                {error || info}
              </p>
              <button className="primary-button" disabled={pending}>
                {pending ? 'Đang đăng nhập…' : 'Đăng nhập'}
              </button>
              <button type="button" className="text-button auth-forgot-link" disabled={pending} onClick={() => switchMode('forgot')}>
                Quên mật khẩu?
              </button>
              <a className="text-button auth-forgot-link" href="/privacy">
                Chính sách bảo mật / Privacy policy
              </a>
              {isInApp() ? null : (
                <a className="text-button auth-forgot-link" href="/introduction">
                  Giới thiệu hệ thống
                </a>
              )}
            </form>
          </>
        ) : (
          <>
            <h1>Quên mật khẩu</h1>
            <p>Nhập email tài khoản. Nếu email có trong hệ thống, chúng tôi sẽ gửi mật khẩu tạm tới hộp thư của bạn. Bảo mẫu (đăng nhập bằng tên đăng nhập) nhờ quản trị đặt lại mật khẩu.</p>
            <form className="password-form sign-in-form" onSubmit={submitForgot}>
              <label>
                Email
                <input required type="text" inputMode="email" autoCapitalize="none" spellCheck={false} autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <p className={`form-message${info ? ' form-message-success' : ''}`} role="status" aria-live="polite">
                {error || info}
              </p>
              <button className="primary-button" disabled={pending}>
                {pending ? 'Đang gửi…' : 'Gửi mật khẩu tạm'}
              </button>
              <button type="button" className="text-button auth-forgot-link" disabled={pending} onClick={() => switchMode('signIn')}>
                Quay lại đăng nhập
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}

function MissingKeyView() {
  return (
    <main className="auth-page">
      <div className="auth-card setup-card">
        <img src="/assets/logo-thcs-le-van-tam.png" alt="Logo Trường THCS Lê Văn Tám" />
        <p className="eyebrow">THCS Lê Văn Tám DMS</p>
        <h1>Cần cấu hình hệ thống</h1>
        <p>Hệ thống chưa được cấu hình để xác thực người dùng. Vui lòng liên hệ quản trị viên để được hỗ trợ.</p>
      </div>
    </main>
  );
}

function Root() {
  if (isPublicIntroductionPath(window.location.pathname)) {
    return <IntroductionPage />;
  }
  // Public Góp ý form: plain ConvexProvider inside, never the auth provider (anonymous, no session token).
  if (isPublicFeedbackPath(window.location.pathname)) {
    return <FeedbackPublicPage client={convex} />;
  }
  if (isPublicPrivacyPath(window.location.pathname)) {
    return <PrivacyPolicyPage />;
  }
  if (isPublicAccountDeletionPath(window.location.pathname)) {
    return <AccountDeletionPage />;
  }
  if (!convex) return <MissingKeyView />;
  return (
    <ConvexAuthProvider client={convex}>
      <AuthLoading>
        <LoadingView label="Đang kiểm tra phiên đăng nhập…" />
      </AuthLoading>
      <Unauthenticated>{isInApp() ? <AppHandoffView /> : <SignedOutView />}</Unauthenticated>
      <Authenticated>
        <AuthenticatedApp />
      </Authenticated>
    </ConvexAuthProvider>
  );
}

/**
 * In the app shell the app signs in natively and hands this WebView a single-use code
 * (convex/appHandoff.ts). After "Đăng xuất", or when the app has no session, the app shows its
 * own sign-in screen instead.
 */
function AppHandoffView() {
  const { signIn } = useAuthActions();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    let cancelled = false;
    if (appSignOutRequested()) {
      setLeaving(true);
      postToApp({ type: 'signed-out' });
      return undefined;
    }
    void (async () => {
      // Network trouble: try again a few times, then let the app offer Thử lại (never sign out).
      for (let attempt = 0; attempt < 4 && !cancelled; attempt += 1) {
        if (attempt) await new Promise((resolve) => window.setTimeout(resolve, 1500 * attempt));
        const result = await requestAppHandoff();
        if (cancelled) return;
        if (result.signedOut) {
          setLeaving(true);
          postToApp({ type: 'signed-out' });
          return;
        }
        if (!result.code) continue;
        try {
          await signIn('app-handoff', { code: result.code });
          return;
        } catch (error) {
          console.error('App sign-in handoff failed', error);
        }
      }
      if (!cancelled) postToApp({ type: 'handoff-error' });
    })();
    return () => {
      cancelled = true;
    };
  }, [signIn]);
  return <LoadingView label={leaving ? 'Đang quay lại màn hình đăng nhập…' : 'Đang đăng nhập…'} />;
}

function LoadingView({ label }) {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">THCS Lê Văn Tám DMS</p>
        <h1>{label}</h1>
      </div>
    </main>
  );
}

installErrorLog();
installTextSize();
installAppBridge();
createRoot(document.getElementById('root')).render(<Root />);
