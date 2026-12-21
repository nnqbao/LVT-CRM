import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import { activePositionLevel, currentUserOrThrow } from "./lib";
import {
  canAccessTodo,
  canApproveTodoFor,
  canTickDone,
  cleanApprovalSettings,
  cleanReturnReason,
  cleanTodoInput,
  TODO_APPROVAL_FORBIDDEN,
  TODO_APPROVAL_NOT_PENDING,
  TODO_APPROVAL_SOURCE_TYPE,
  TODO_APPROVER_INVALID,
  TODO_DECISION_SOURCE_TYPE,
  TODO_PLAN_NOT_APPROVED,
  reminderNeedsJob,
  reminderShouldFire,
  sortTodosForList,
  TODO_SOURCE_TYPE,
} from "./personalTodoPolicy";

/**
 * "Việc của tôi". Every active account may use it, whatever its position level
 * or `work` menu access; only the owner ever reads or writes a todo.
 */
async function todoOwnerOrThrow(ctx: any) {
  const user = await currentUserOrThrow(ctx); // also rejects loginLockedAt
  if (user.status !== "active") throw new Error("USER_NOT_ACTIVE");
  if (user.mustChangePassword) throw new Error("PASSWORD_CHANGE_REQUIRED");
  return user;
}

async function ownTodoOrThrow(ctx: any, userId: string, id: Id<"personalTodos">) {
  const todo = await ctx.db.get(id);
  // Someone else's todo reads exactly like a missing one.
  if (!canAccessTodo(todo, userId)) throw new Error("TODO_NOT_FOUND");
  return todo;
}

async function cancelJob(ctx: any, jobId: Id<"_scheduled_functions"> | undefined) {
  if (!jobId) return;
  try {
    await ctx.scheduler.cancel(jobId);
  } catch {
    // Already ran or was cancelled; the job re-checks the row before acting anyway.
  }
}

async function scheduleReminder(ctx: any, todoId: Id<"personalTodos">, remindAt: number) {
  return await ctx.scheduler.runAt(remindAt, internal.personalTodos.fireReminder, { todoId, remindAt });
}

function publicTodo(row: any, names: Map<string, string> = new Map()) {
  return {
    _id: row._id,
    title: row.title,
    note: row.note || "",
    dueAt: row.dueAt ?? null,
    remindAt: row.remindAt ?? null,
    remindedAt: row.remindedAt ?? null,
    completedAt: row.completedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    approverUserId: row.approverUserId ? String(row.approverUserId) : null,
    approverName: row.approverUserId ? names.get(String(row.approverUserId)) || "" : "",
    approveBefore: Boolean(row.approveBefore),
    approveAfter: Boolean(row.approveAfter),
    planStatus: row.planStatus || "",
    planReason: row.planReason || "",
    doneStatus: row.doneStatus || "",
    doneReason: row.doneReason || "",
    doneSubmittedAt: row.doneSubmittedAt ?? null,
  };
}

const todoFields = {
  title: v.string(),
  note: v.optional(v.union(v.string(), v.null())),
  dueAt: v.optional(v.union(v.number(), v.null())),
  remindAt: v.optional(v.union(v.number(), v.null())),
  // Người duyệt: omitted = keep (older app builds), null/"" = none.
  approverUserId: v.optional(v.union(v.string(), v.null())),
  approveBefore: v.optional(v.boolean()),
  approveAfter: v.optional(v.boolean()),
};

async function personOf(ctx: any, user: any) {
  const positions = await ctx.db.query("positions").collect();
  return {
    _id: String(user._id),
    role: user.role,
    status: user.status,
    departmentId: user.departmentId ? String(user.departmentId) : undefined,
    level: activePositionLevel(user, positions),
  };
}

async function namesOf(ctx: any, ids: Iterable<string>) {
  const out = new Map<string, string>();
  for (const id of new Set(ids)) {
    const nid = ctx.db.normalizeId("users", id);
    const user = nid ? await ctx.db.get(nid) : null;
    if (user) out.set(id, user.name || user.email || "");
  }
  return out;
}

/** Validated approval settings for `owner`; the approver must pass canApproveTodoFor. */
async function approvalSettingsOrThrow(ctx: any, owner: any, input: { approverUserId?: string | null; approveBefore?: boolean; approveAfter?: boolean }) {
  const settings = cleanApprovalSettings(input);
  if (!settings.approverUserId) return settings;
  const nid = ctx.db.normalizeId("users", settings.approverUserId);
  const approver = nid ? await ctx.db.get(nid) : null;
  if (!approver || !canApproveTodoFor(await personOf(ctx, owner), await personOf(ctx, approver))) throw new Error(TODO_APPROVER_INVALID);
  return { ...settings, approverUserId: nid };
}

/** Bell + push to the approver; never the todo's content (shown on lock screens). */
async function notifyApprover(ctx: any, todo: any, owner: any, step: "plan" | "done") {
  if (!todo.approverUserId) return;
  await ctx.scheduler.runAfter(0, internal.pushActions.sendToUsers, {
    userIds: [String(todo.approverUserId)],
    title: "Việc riêng chờ duyệt",
    body: `${owner.name || "Một đồng nghiệp"} gửi ${step === "plan" ? "duyệt trước khi làm" : "duyệt hoàn thành"}.`,
    kind: "todo",
    sourceType: TODO_APPROVAL_SOURCE_TYPE,
    sourceId: String(todo._id),
  });
}

async function notifyOwner(ctx: any, todo: any, step: "plan" | "done", approved: boolean) {
  await ctx.scheduler.runAfter(0, internal.pushActions.sendToUsers, {
    userIds: [String(todo.userId)],
    title: approved ? "Việc riêng đã được duyệt" : "Việc riêng bị trả lại",
    body: `${step === "plan" ? "Duyệt trước khi làm" : "Duyệt hoàn thành"}: ${todo.title}`,
    kind: "todo",
    sourceType: TODO_DECISION_SOURCE_TYPE,
    sourceId: String(todo._id),
  });
}

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await todoOwnerOrThrow(ctx);
    const rows = await ctx.db
      .query("personalTodos")
      .withIndex("by_user_active_due", (q) => q.eq("userId", user._id).eq("active", true))
      .collect();
    const { open, completed } = sortTodosForList(rows as any[]);
    const names = await namesOf(ctx, rows.filter((row: any) => row.approverUserId).map((row: any) => String(row.approverUserId)));
    return { open: open.map((row) => publicTodo(row, names)), completed: completed.map((row) => publicTodo(row, names)) };
  },
});

export const create = mutation({
  args: todoFields,
  handler: async (ctx, args) => {
    const user = await todoOwnerOrThrow(ctx);
    const now = Date.now();
    const input = cleanTodoInput(args, now);
    const approval = await approvalSettingsOrThrow(ctx, user, args);
    const id = await ctx.db.insert("personalTodos", {
      userId: user._id,
      title: input.title,
      note: input.note,
      dueAt: input.dueAt,
      remindAt: input.remindAt,
      ...(approval.approverUserId
        ? {
            approverUserId: approval.approverUserId,
            approveBefore: approval.approveBefore,
            approveAfter: approval.approveAfter,
            ...(approval.approveBefore ? { planStatus: "pending", planSubmittedAt: now } : {}),
          }
        : {}),
      active: true,
      createdAt: now,
      updatedAt: now,
    });
    if (approval.approverUserId && approval.approveBefore) await notifyApprover(ctx, { _id: id, approverUserId: approval.approverUserId }, user, "plan");
    if (input.remindAt !== undefined && reminderNeedsJob({ remindAt: input.remindAt }, now)) {
      const jobId = await scheduleReminder(ctx, id, input.remindAt);
      await ctx.db.patch(id, { reminderJobId: jobId });
    }
    return id;
  },
});

export const update = mutation({
  args: { id: v.id("personalTodos"), ...todoFields },
  handler: async (ctx, args) => {
    const user = await todoOwnerOrThrow(ctx);
    const todo = await ownTodoOrThrow(ctx, String(user._id), args.id);
    const now = Date.now();
    const input = cleanTodoInput(args, now, todo);
    const reminderChanged = input.remindAt !== todo.remindAt;
    const patch: Record<string, unknown> = {
      title: input.title,
      note: input.note,
      dueAt: input.dueAt,
      remindAt: input.remindAt,
      updatedAt: now,
    };
    // Người duyệt: omitted (older app builds) keeps the current settings.
    const approval =
      args.approverUserId === undefined
        ? { approverUserId: todo.approverUserId, approveBefore: Boolean(todo.approveBefore), approveAfter: Boolean(todo.approveAfter) }
        : await approvalSettingsOrThrow(ctx, user, args);
    let notifyPlan = false;
    if (!approval.approverUserId) {
      Object.assign(patch, {
        approverUserId: undefined, approveBefore: undefined, approveAfter: undefined,
        planStatus: undefined, planSubmittedAt: undefined, planDecidedAt: undefined, planReason: undefined,
        doneStatus: undefined, doneSubmittedAt: undefined, doneDecidedAt: undefined, doneReason: undefined,
      });
    } else {
      const changed =
        String(approval.approverUserId) !== String(todo.approverUserId || "") ||
        input.title !== todo.title || (input.note || "") !== (todo.note || "") || input.dueAt !== todo.dueAt;
      Object.assign(patch, { approverUserId: approval.approverUserId, approveBefore: approval.approveBefore, approveAfter: approval.approveAfter });
      if (approval.approveBefore) {
        // A changed plan (or a new approver) is approved again; an unchanged approved plan stays approved.
        if (changed || !todo.approveBefore || todo.planStatus !== "approved") {
          const wasPending = todo.planStatus === "pending" && todo.approveBefore && !changed;
          Object.assign(patch, { planStatus: "pending", planSubmittedAt: wasPending ? todo.planSubmittedAt : now, planDecidedAt: undefined, planReason: undefined });
          notifyPlan = !wasPending;
        }
      } else {
        Object.assign(patch, { planStatus: undefined, planSubmittedAt: undefined, planDecidedAt: undefined, planReason: undefined });
      }
      if (!approval.approveAfter && todo.doneStatus === "pending") {
        Object.assign(patch, { doneStatus: undefined, doneSubmittedAt: undefined, doneDecidedAt: undefined, doneReason: undefined });
      }
    }
    if (reminderChanged) {
      await cancelJob(ctx, todo.reminderJobId);
      patch.reminderJobId = undefined;
      patch.remindedAt = undefined;
      const next = { ...todo, remindAt: input.remindAt };
      if (input.remindAt !== undefined && reminderNeedsJob(next, now)) {
        patch.reminderJobId = await scheduleReminder(ctx, args.id, input.remindAt);
      }
    }
    await ctx.db.patch(args.id, patch);
    if (notifyPlan) await notifyApprover(ctx, { _id: args.id, approverUserId: approval.approverUserId }, user, "plan");
  },
});

export const setCompleted = mutation({
  args: { id: v.id("personalTodos"), done: v.boolean() },
  handler: async (ctx, args) => {
    const user = await todoOwnerOrThrow(ctx);
    const todo = await ownTodoOrThrow(ctx, String(user._id), args.id);
    const now = Date.now();
    if (args.done) {
      if (todo.completedAt) return;
      if (!canTickDone(todo)) throw new Error(TODO_PLAN_NOT_APPROVED);
      if (todo.approverUserId && todo.approveAfter) {
        // Duyệt khi hoàn thành: done only once the approver approves.
        if (todo.doneStatus === "pending") return;
        await ctx.db.patch(args.id, { doneStatus: "pending", doneSubmittedAt: now, doneDecidedAt: undefined, doneReason: undefined, updatedAt: now });
        await notifyApprover(ctx, todo, user, "done");
        return;
      }
      await cancelJob(ctx, todo.reminderJobId);
      await ctx.db.patch(args.id, { completedAt: now, reminderJobId: undefined, updatedAt: now });
      return;
    }
    if (!todo.completedAt) {
      // Withdraw a completion still waiting for the approver.
      if (todo.doneStatus === "pending") await ctx.db.patch(args.id, { doneStatus: undefined, doneSubmittedAt: undefined, updatedAt: now });
      return;
    }
    const reopened = { ...todo, completedAt: undefined };
    const patch: Record<string, unknown> = { completedAt: undefined, doneStatus: undefined, doneSubmittedAt: undefined, doneDecidedAt: undefined, doneReason: undefined, updatedAt: now };
    // Reopening re-arms a reminder that is still ahead.
    if (reminderNeedsJob(reopened, now) && !todo.reminderJobId) {
      patch.reminderJobId = await scheduleReminder(ctx, args.id, todo.remindAt as number);
    }
    await ctx.db.patch(args.id, patch);
  },
});

export const remove = mutation({
  args: { id: v.id("personalTodos") },
  handler: async (ctx, args) => {
    const user = await todoOwnerOrThrow(ctx);
    const todo = await ownTodoOrThrow(ctx, String(user._id), args.id);
    const now = Date.now();
    await cancelJob(ctx, todo.reminderJobId);
    await ctx.db.patch(args.id, { active: false, reminderJobId: undefined, updatedAt: now });
  },
});

/* ------------------------------------------------------------------ người duyệt */

/** Who may approve the current user's todos (Ban giám hiệu, or a higher level in the same Tổ chuyên môn). */
export const approverOptions = query({
  args: {},
  handler: async (ctx) => {
    const user = await todoOwnerOrThrow(ctx);
    const [users, positions, departments] = await Promise.all([
      ctx.db.query("users").withIndex("by_status", (q: any) => q.eq("status", "active")).collect(),
      ctx.db.query("positions").collect(),
      ctx.db.query("departments").collect(),
    ]);
    const level = (row: any) => activePositionLevel(row, positions as any);
    const owner = { _id: String(user._id), role: user.role, status: user.status, departmentId: user.departmentId ? String(user.departmentId) : undefined, level: level(user) };
    return users
      .filter((row: any) => canApproveTodoFor(owner, { _id: String(row._id), role: row.role, status: row.status, departmentId: row.departmentId ? String(row.departmentId) : undefined, level: level(row) }))
      .map((row: any) => ({
        _id: String(row._id),
        name: row.name || row.email || "",
        level: level(row),
        positionName: (positions as any[]).find((p) => String(p._id) === String(row.positionId))?.name || "",
        departmentName: (departments as any[]).find((d) => String(d._id) === String(row.departmentId))?.name || "",
      }))
      .sort((a: any, b: any) => b.level - a.level || a.name.localeCompare(b.name, "vi"));
  },
});

/** Todos that name the current user as approver: pending first, then decided in the last 14 days. */
export const listToApprove = query({
  args: {},
  handler: async (ctx) => {
    const user = await todoOwnerOrThrow(ctx);
    const rows = await ctx.db
      .query("personalTodos")
      .withIndex("by_approver_active", (q: any) => q.eq("approverUserId", user._id).eq("active", true))
      .collect();
    const since = Date.now() - 14 * 24 * 3600 * 1000;
    const keep = rows.filter(
      (row: any) =>
        row.planStatus === "pending" || row.doneStatus === "pending" ||
        (row.planDecidedAt || 0) > since || (row.doneDecidedAt || 0) > since,
    );
    const owners = await namesOf(ctx, keep.map((row: any) => String(row.userId)));
    const pendingOf = (row: any) => (row.planStatus === "pending" ? "plan" : row.doneStatus === "pending" ? "done" : "");
    return keep
      .map((row: any) => ({
        _id: row._id,
        ownerName: owners.get(String(row.userId)) || "",
        title: row.title,
        note: row.note || "",
        dueAt: row.dueAt ?? null,
        approveBefore: Boolean(row.approveBefore),
        approveAfter: Boolean(row.approveAfter),
        planStatus: row.planStatus || "",
        doneStatus: row.doneStatus || "",
        completedAt: row.completedAt ?? null,
        pending: pendingOf(row),
        submittedAt: row.planStatus === "pending" ? row.planSubmittedAt : row.doneSubmittedAt ?? null,
      }))
      .sort((a: any, b: any) => Number(Boolean(b.pending)) - Number(Boolean(a.pending)) || (b.submittedAt || 0) - (a.submittedAt || 0));
  },
});

/** Approver decision on one step: approve, or return with a reason. */
export const decide = mutation({
  args: { id: v.id("personalTodos"), step: v.string(), approve: v.boolean(), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await todoOwnerOrThrow(ctx);
    const todo = await ctx.db.get(args.id);
    if (!todo || !todo.active || String(todo.approverUserId || "") !== String(user._id)) throw new Error(TODO_APPROVAL_FORBIDDEN);
    if (args.step !== "plan" && args.step !== "done") throw new Error(TODO_APPROVAL_NOT_PENDING);
    const step = args.step as "plan" | "done";
    const status = step === "plan" ? todo.planStatus : todo.doneStatus;
    if (status !== "pending") throw new Error(TODO_APPROVAL_NOT_PENDING);
    const reason = args.approve ? undefined : cleanReturnReason(args.reason);
    const now = Date.now();
    if (step === "plan") {
      await ctx.db.patch(args.id, { planStatus: args.approve ? "approved" : "returned", planDecidedAt: now, planReason: reason, updatedAt: now });
    } else if (args.approve) {
      await cancelJob(ctx, todo.reminderJobId);
      await ctx.db.patch(args.id, { doneStatus: "approved", doneDecidedAt: now, doneReason: undefined, completedAt: now, reminderJobId: undefined, updatedAt: now });
    } else {
      await ctx.db.patch(args.id, { doneStatus: "returned", doneDecidedAt: now, doneReason: reason, updatedAt: now });
    }
    await notifyOwner(ctx, todo, step, args.approve);
  },
});

/**
 * Scheduled at `remindAt`. Acts only when the todo is still active, open and
 * still points at this exact reminder; marks it fired (bell item) and pushes
 * to the owner's devices.
 */
export const fireReminder = internalMutation({
  args: { todoId: v.id("personalTodos"), remindAt: v.number() },
  handler: async (ctx, args) => {
    const todo = await ctx.db.get(args.todoId);
    if (!reminderShouldFire(todo, args.remindAt) || !todo) return { fired: false };
    const owner = await ctx.db.get(todo.userId);
    const now = Date.now();
    await ctx.db.patch(args.todoId, { remindedAt: Math.max(now, args.remindAt), reminderJobId: undefined });
    if (!owner || owner.status !== "active" || owner.loginLockedAt) return { fired: false };
    await ctx.scheduler.runAfter(0, internal.pushActions.sendToUsers, {
      userIds: [String(owner._id)],
      title: "Nhắc việc",
      body: todo.title,
      kind: "todo",
      sourceType: TODO_SOURCE_TYPE,
      sourceId: String(args.todoId),
    });
    return { fired: true };
  },
});
