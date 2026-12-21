/**
 * "Việc của tôi": private to-dos for every active account.
 * Pure rules only (no Convex server imports) so tests can load them directly.
 *
 * - Strictly owner-only: nobody else (admin and moderator included) reads or
 *   writes another user's todos.
 * - Independent of the `work` menu access and of work documents/approval.
 */

export const TODO_TITLE_MAX = 200;
export const TODO_NOTE_MAX = 2000;
export const TODO_COMPLETED_LIMIT = 30;
export const TODO_SOURCE_TYPE = "todo_reminder";

export type PersonalTodoRow = {
  _id: string;
  userId: string;
  title: string;
  note?: string;
  dueAt?: number;
  remindAt?: number;
  remindedAt?: number;
  reminderJobId?: string;
  completedAt?: number;
  active: boolean;
  createdAt: number;
  updatedAt: number;
};

/** Owner-only, active rows. Everything else reads as not found (no existence leak). */
export function canAccessTodo(
  todo: { userId?: string; active?: boolean } | null | undefined,
  userId: string,
): boolean {
  if (!todo || todo.active === false) return false;
  return Boolean(userId) && String(todo.userId || "") === String(userId);
}

function cleanTime(value: number | null | undefined) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) throw new Error("INVALID_TODO_TIME");
  return Math.floor(value);
}

/**
 * Validates a create/update payload. A reminder must lie in the future when it
 * is new or changed; an unchanged reminder that already fired may stay as is.
 */
export function cleanTodoInput(
  args: { title: string; note?: string | null; dueAt?: number | null; remindAt?: number | null },
  now: number,
  previous?: { remindAt?: number } | null,
) {
  const title = String(args.title ?? "").trim();
  if (!title || title.length > TODO_TITLE_MAX) throw new Error("INVALID_TODO_TITLE");
  const note = String(args.note ?? "").trim();
  if (note.length > TODO_NOTE_MAX) throw new Error("INVALID_TODO_NOTE");
  const dueAt = cleanTime(args.dueAt);
  const remindAt = cleanTime(args.remindAt);
  if (remindAt !== undefined && remindAt <= now && remindAt !== previous?.remindAt) {
    throw new Error("TODO_REMIND_IN_PAST");
  }
  return { title, note: note || undefined, dueAt, remindAt };
}

/** Whether a (re)scheduled reminder job must be created for this remindAt. */
export function reminderNeedsJob(
  todo: { remindAt?: number; completedAt?: number; active?: boolean },
  now: number,
) {
  return todo.active !== false && !todo.completedAt && typeof todo.remindAt === "number" && todo.remindAt > now;
}

/** The scheduled job only fires for the exact reminder it was created for. */
export function reminderShouldFire(
  todo: { remindAt?: number; completedAt?: number; active?: boolean } | null | undefined,
  scheduledRemindAt: number,
) {
  if (!todo || todo.active === false || todo.completedAt) return false;
  return todo.remindAt === scheduledRemindAt;
}

/** Open first (earliest due, undated last), then the most recently completed. */
export function sortTodosForList<T extends PersonalTodoRow>(rows: T[], completedLimit = TODO_COMPLETED_LIMIT) {
  const active = rows.filter((row) => row.active !== false);
  const open = active
    .filter((row) => !row.completedAt)
    .sort((a, b) => {
      const aDue = a.dueAt ?? Number.POSITIVE_INFINITY;
      const bDue = b.dueAt ?? Number.POSITIVE_INFINITY;
      return aDue - bDue || b.createdAt - a.createdAt;
    });
  const completed = active
    .filter((row) => row.completedAt)
    .sort((a, b) => Number(b.completedAt) - Number(a.completedAt))
    .slice(0, completedLimit);
  return { open, completed };
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Epoch ms → `HH:mm dd/MM/yyyy` (Asia/Ho_Chi_Minh). */
export function formatTodoMoment(ms: number) {
  const date = new Date(Number(ms) + VN_OFFSET_MS);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} ${pad(date.getUTCDate())}/${pad(
    date.getUTCMonth() + 1,
  )}/${date.getUTCFullYear()}`;
}

/** In-app bell item for a reminder that has fired and is still relevant. */
export function todoReminderNotificationItem(todo: PersonalTodoRow) {
  if (todo.active === false || todo.completedAt || !todo.remindAt || !todo.remindedAt) return null;
  if (todo.remindedAt < todo.remindAt) return null;
  return {
    kind: "todo" as const,
    key: `todo:${TODO_SOURCE_TYPE}:${String(todo._id)}:${todo.remindAt}`,
    sourceType: TODO_SOURCE_TYPE,
    sourceId: String(todo._id),
    title: todo.title,
    description: todo.dueAt ? `Hạn chót ${formatTodoMoment(todo.dueAt)}` : "Nhắc việc cá nhân",
    dueAt: todo.dueAt || todo.remindAt,
    milestoneHours: 0,
    milestoneLabel: "Nhắc việc",
    availableAt: todo.remindAt,
  };
}

/* ------------------------------------------------------------------ người duyệt (owner 2026-12-21) */
/**
 * A personal todo may name one approver (optional) and one or both steps: "Duyệt trước khi làm" (the
 * owner cannot tick it done until approved) and "Duyệt khi hoàn thành" (ticking sends it to the approver,
 * who approves → done or returns with a reason). Approver = an active non-ops account (role "user") that
 * is either Ban giám hiệu (level ≥ 4) or in the owner's Tổ chuyên môn with a strictly higher level; never
 * the owner. The approver sees only the todos that name them.
 */
export const TODO_APPROVAL_SOURCE_TYPE = "todo_approval";
export const TODO_DECISION_SOURCE_TYPE = "todo_decision";
export const TODO_APPROVER_INVALID = "TODO_APPROVER_INVALID";
export const TODO_APPROVAL_STEP_REQUIRED = "TODO_APPROVAL_STEP_REQUIRED";
export const TODO_PLAN_NOT_APPROVED = "TODO_PLAN_NOT_APPROVED";
export const TODO_APPROVAL_FORBIDDEN = "TODO_APPROVAL_FORBIDDEN";
export const TODO_APPROVAL_NOT_PENDING = "TODO_APPROVAL_NOT_PENDING";
export const TODO_RETURN_REASON_INVALID = "TODO_RETURN_REASON_INVALID";
export const TODO_RETURN_REASON_MAX = 500;

type PersonLike = { _id: string; role?: string; status?: string; departmentId?: string; level: number };

export function canApproveTodoFor(owner: PersonLike, approver: PersonLike | null | undefined): boolean {
  if (!approver || approver.status !== "active" || approver.role !== "user") return false;
  if (String(approver._id) === String(owner._id)) return false;
  if (approver.level >= 4) return true;
  return Boolean(owner.departmentId) && String(approver.departmentId || "") === String(owner.departmentId) && approver.level > owner.level;
}

/** Steps without an approver are meaningless; an approver needs at least one step. */
export function cleanApprovalSettings(input: { approverUserId?: string | null; approveBefore?: boolean; approveAfter?: boolean }) {
  const approverUserId = String(input.approverUserId || "").trim() || undefined;
  if (!approverUserId) return { approverUserId: undefined, approveBefore: false, approveAfter: false };
  const approveBefore = Boolean(input.approveBefore);
  const approveAfter = Boolean(input.approveAfter);
  if (!approveBefore && !approveAfter) throw new Error(TODO_APPROVAL_STEP_REQUIRED);
  return { approverUserId, approveBefore, approveAfter };
}

/** Owner may tick done only when no plan approval is needed or it was approved. */
export function canTickDone(todo: { approverUserId?: string; approveBefore?: boolean; planStatus?: string }) {
  return !todo.approverUserId || !todo.approveBefore || todo.planStatus === "approved";
}

export function cleanReturnReason(reason: unknown) {
  const text = String(reason ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  if (!text || text.length > TODO_RETURN_REASON_MAX) throw new Error(TODO_RETURN_REASON_INVALID);
  return text;
}

const STEP_LABEL = { plan: "Duyệt trước khi làm", done: "Duyệt hoàn thành" } as const;
const DECISION_BELL_MS = 14 * 24 * 60 * 60 * 1000;

/** Approver's bell: one item per pending step (owner name + step only, never the todo text). */
export function todoApprovalBellItems(todo: any, ownerName: string) {
  const items: any[] = [];
  for (const step of ["plan", "done"] as const) {
    const status = step === "plan" ? todo.planStatus : todo.doneStatus;
    const at = step === "plan" ? todo.planSubmittedAt : todo.doneSubmittedAt;
    if (todo.active === false || status !== "pending" || !at) continue;
    items.push({
      kind: "todo" as const,
      key: `todo:${TODO_APPROVAL_SOURCE_TYPE}:${String(todo._id)}:${step}:${at}`,
      sourceType: TODO_APPROVAL_SOURCE_TYPE,
      sourceId: String(todo._id),
      title: "Việc riêng chờ duyệt",
      description: `${ownerName || "Đồng nghiệp"} · ${STEP_LABEL[step]}`,
      dueAt: todo.dueAt || at,
      milestoneHours: 0,
      milestoneLabel: "Chờ duyệt",
      availableAt: at,
    });
  }
  return items;
}

/** Owner's bell: decisions of the last 14 days on their own todo. */
export function todoDecisionBellItems(todo: any, now: number) {
  const items: any[] = [];
  for (const step of ["plan", "done"] as const) {
    const status = step === "plan" ? todo.planStatus : todo.doneStatus;
    const at = step === "plan" ? todo.planDecidedAt : todo.doneDecidedAt;
    if (todo.active === false || (status !== "approved" && status !== "returned") || !at || at < now - DECISION_BELL_MS) continue;
    items.push({
      kind: "todo" as const,
      key: `todo:${TODO_DECISION_SOURCE_TYPE}:${String(todo._id)}:${step}:${at}`,
      sourceType: TODO_DECISION_SOURCE_TYPE,
      sourceId: String(todo._id),
      title: status === "approved" ? "Việc riêng đã được duyệt" : "Việc riêng bị trả lại",
      description: `${STEP_LABEL[step]}: ${todo.title}`,
      dueAt: todo.dueAt || at,
      milestoneHours: 0,
      milestoneLabel: status === "approved" ? "Đã duyệt" : "Bị trả lại",
      availableAt: at,
    });
  }
  return items;
}
