import { v } from "convex/values";
import {
  activePositionLevel,
  assignmentCreatorOrThrow,
  currentUserOrThrow,
  getWorkAssignerMode,
  getWorkVisibilityMode,
  isNannyRole,
  isOperationalManagerRole,
  isStaffDirectoryUser,
  NANNY_NOT_ALLOWED,
  resolveUserMenuAccess,
  WORK_ASSIGNER_MODE_ADMIN_MOD,
  WORK_ASSIGNER_MODE_SUPERVISOR,
} from "./lib";
import {
  canAssignOwnDepartment,
  canAssignWorkDepartment,
  canAssignViaUnit,
  canAssignWorkToUser,
  canCreateWorkDocuments,
  workSourceKind,
  type UnitLead,
  completionReviewerIds,
  canSeeArchivedWork,
  canSeeLiveWork,
  cleanWorkTitle,
  cleanCompletionNote,
  isWorkItemArchived,
  isWorkReleased,
  isWorkStatusCompleted,
  opsCanAssignWorkToUser,
  opsWorkAssigneeError,
  workMenuBadgeCount,
  workAssignmentPushUserIds,
  workListTitle,
} from "./assignmentPolicy";
import { loadUnitLeads } from "./unitRoster";
import { planWorkItems, type PlannedWorkItem } from "./workAssignmentPlan";
import { isAutoApproveDue } from "./autoApprovePolicy";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  claimDriveUploadCleanup,
  commitDriveUploadStage,
  completeDriveUploadCleanup,
  deleteConvexObject,
  finalizeDriveUploadStage,
  registerDriveUploadStage,
  releaseDriveUploadCleanup,
} from "./driveUploadStages";
import { storageProviderForKey } from "./fileObjects";
import {
  applyWorkApproval,
  applyWorkRejection,
  canApproveWorkDocument,
  canRejectWorkDocument,
  cleanWorkReturnReason,
  isDesignatedWorkApprover,
  isEligibleWorkApprover,
  isWorkApprovalLocked,
  workApprovalDecidedAt,
  workApprovalRequestText,
  workApprovalSubmission,
  workAssignmentsUnchanged,
  workDocumentEditPolicy,
  workDocumentFollowsApprovalFlow,
  workDocumentNeedsApproval,
  workDocumentRequiresApproval,
  workEditNeedsApproval,
  isOwnTeamWorkAssignment,
  ownTeamMemberIds,
  workHasSubmissions,
  workReturnReason,
} from "./workDocumentPolicy";
import {
  assertActiveDocumentType,
  listActiveDocumentTypes,
} from "./documentTypes";
import { requireDocumentTypeId, resolveDisplayedDocumentType } from "./documentTypePolicy";
import {
  isUserInModeratorScope,
  isWorkDocumentInModeratorScope,
  MODERATOR_DEPARTMENT_SCOPE_ERROR,
  moderatorDepartmentScope,
  workDocumentScopeAssignments,
} from "./moderatorScope";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const APPROVAL_HISTORY_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const ACCEPTED_EXTENSIONS = new Set(["pdf", "docx", "xlsx", "xls", "png", "jpg", "jpeg", "webp"]);

function todayInVietnam() {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function assertQualityPercent(value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error("INVALID_QUALITY_PERCENT");
  }
  return Math.round(value);
}

type CompletionRow = {
  userId: string;
  status: string;
  submittedAt: number;
  submittedLate: boolean;
  qualityPercent?: number;
  reviewedAt?: number;
  reviewedBy?: string;
  rejectionReason?: string;
  note?: string;
  driveFileId?: string;
  driveChecksum?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  documentTypeId?: string;
};

function completionsOf(item: any): CompletionRow[] {
  return Array.isArray(item?.completions) ? item.completions : [];
}

function completionForUser(item: any, userId: string): CompletionRow | null {
  return completionsOf(item).find((row) => String(row.userId) === String(userId)) || null;
}

function isUserApproved(item: any, userId: string) {
  const row = completionForUser(item, userId);
  if (row) return row.status === "approved";
  return (item.completedUserIds || []).some((id: string) => String(id) === String(userId));
}

function approvedUserIds(item: any) {
  const fromCompletions = completionsOf(item)
    .filter((row) => row.status === "approved")
    .map((row) => String(row.userId));
  if (fromCompletions.length) {
    return [...new Set(fromCompletions)];
  }
  return (item.completedUserIds || []).map(String);
}

function upsertCompletion(item: any, next: CompletionRow) {
  const current = completionsOf(item).filter((row) => String(row.userId) !== String(next.userId));
  return [...current, next];
}

function syncApprovedArrays(completions: CompletionRow[]) {
  const approved = completions.filter((row) => row.status === "approved");
  return {
    completedUserIds: approved.map((row) => row.userId),
    completedLateUserIds: approved.filter((row) => row.submittedLate).map((row) => row.userId),
  };
}

function extensionOf(fileName: string) {
  return fileName.trim().toLowerCase().split(".").pop() || "";
}

function fileTypeForName(fileName: string) {
  const types: Record<string, string> = {
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    jpeg: "image/jpeg",
    jpg: "image/jpeg",
    pdf: "application/pdf",
    png: "image/png",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
  return types[extensionOf(fileName)] || "application/octet-stream";
}

function assertDate(value: string) {
  const date = value.trim();
  if (!DATE_RE.test(date)) throw new Error("INVALID_WORK_DEADLINE");
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error("INVALID_WORK_DEADLINE");
  }
  return date;
}

function assertContent(value: string) {
  const content = value.trim();
  if (!content || content.length > 2000) throw new Error("INVALID_WORK_CONTENT");
  return content;
}

type DocumentAssignmentInput = {
  type?: "department" | "unit" | "individual";
  departmentId?: string;
  unitId?: string;
  userIds?: string[];
  content: string;
  deadline: string;
};

type ValidatedDocumentAssignment = {
  type: "department" | "unit" | "individual";
  departmentId: string;
  unitId?: string;
  /** individual: assignees; unit: eligible members at save time. */
  userIds: string[];
  content: string;
  deadline: string;
};

function validateDocumentFile(fileNameInput: string, fileSize: number) {
  const fileName = fileNameInput.trim();
  const extension = extensionOf(fileName);
  if (!fileName || fileName.length > 255 || !ACCEPTED_EXTENSIONS.has(extension)) {
    throw new Error("INVALID_WORK_FILE");
  }
  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_FILE_SIZE) {
    throw new Error("WORK_FILE_TOO_LARGE");
  }
  return { fileName, fileType: fileTypeForName(fileName) };
}

async function validateDocumentWorkflow(
  ctx: any,
  assignmentInputs: DocumentAssignmentInput[],
  approverInputs: string[],
) {
  if (!assignmentInputs.length) throw new Error("WORK_ASSIGNMENTS_REQUIRED");

  const hasUnitRows = assignmentInputs.some((assignment) => assignment.type === "unit");
  const [departments, users, positions, units, unitMembers] = await Promise.all([
    ctx.db.query("departments").collect(),
    ctx.db.query("users").collect(),
    ctx.db.query("positions").collect(),
    hasUnitRows ? ctx.db.query("units").collect() : Promise.resolve([]),
    hasUnitRows ? ctx.db.query("unitMembers").collect() : Promise.resolve([]),
  ]);
  const activeUsers = users.filter((user: any) => user.status === "active");
  const approverInputIds = new Set(approverInputs.map((id) => String(id).trim()).filter(Boolean));
  const assignments: ValidatedDocumentAssignment[] = assignmentInputs.map((assignment) => {
    const type = assignment.type === "individual" || assignment.type === "unit" ? assignment.type : "department";
    const content = assertContent(assignment.content);
    const deadline = assertDate(assignment.deadline);
    if (type === "unit") {
      const unitId = String(assignment.unitId || "").trim();
      const unit = units.find((item: any) => String(item._id) === unitId);
      if (!unitId || !unit?.active) throw new Error("INVALID_UNIT");
      // Members at save time; approvers review the document, they do not do it.
      const userIds: string[] = [
        ...new Set<string>(
          unitMembers
            .filter((row: any) => String(row.unitId) === unitId)
            .map((row: any) => String(row.userId))
            .filter((id: string) => activeUsers.some((user: any) =>
              String(user._id) === id && isStaffDirectoryUser(user),
            ))
            .filter((id: string) => !approverInputIds.has(id)),
        ),
      ];
      if (!userIds.length) throw new Error("WORK_UNIT_EMPTY");
      return { type, departmentId: "", unitId, userIds, content, deadline };
    }
    if (type === "department") {
      const departmentId = String(assignment.departmentId || "").trim();
      const department = departments.find((item: any) => String(item._id) === departmentId);
      if (!departmentId || !department?.active) throw new Error("INVALID_DEPARTMENT");
      return { type, departmentId, userIds: [], content, deadline };
    }

    const userIds = [
      ...new Set((assignment.userIds || []).map((id) => String(id).trim()).filter(Boolean)),
    ];
    if (!userIds.length) throw new Error("WORK_ASSIGNEES_REQUIRED");
    for (const userId of userIds) {
      const target = activeUsers.find((user: any) => String(user._id) === userId);
      if (!target) throw new Error("INVALID_WORK_ASSIGNEE");
      // Bảo mẫu (level 0) is "lower" than everyone: block it explicitly.
      if (!isStaffDirectoryUser(target)) throw new Error(NANNY_NOT_ALLOWED);
    }
    const firstUser = activeUsers.find((user: any) => String(user._id) === userIds[0]);
    return {
      type,
      departmentId: String(firstUser?.departmentId || ""),
      userIds,
      content,
      deadline,
    };
  });

  const departmentIds = assignments
    .filter((assignment) => assignment.type === "department")
    .map((assignment) => assignment.departmentId);
  if (new Set(departmentIds).size !== departmentIds.length) {
    throw new Error("WORK_DEPARTMENT_DUPLICATE");
  }
  const unitIds = assignments
    .filter((assignment) => assignment.type === "unit")
    .map((assignment) => String(assignment.unitId));
  if (new Set(unitIds).size !== unitIds.length) {
    throw new Error("WORK_UNIT_DUPLICATE");
  }

  const approverUserIds = [
    ...new Set(approverInputs.map((id) => String(id).trim()).filter(Boolean)),
  ];
  for (const userId of approverUserIds) {
    const approver = activeUsers.find((user: any) => String(user._id) === userId);
    if (
      !approver ||
      !isEligibleWorkApprover({
        status: approver.status,
        role: approver.role,
        level: activePositionLevel(approver, positions),
      })
    ) {
      throw new Error("INVALID_WORK_APPROVER");
    }
  }

  return { assignments, approverUserIds };
}

function storedAssignments(assignments: ValidatedDocumentAssignment[]) {
  return assignments.map((assignment) => ({
    type: assignment.type,
    departmentId: assignment.departmentId || undefined,
    unitId: assignment.type === "unit" ? assignment.unitId : undefined,
    // Unit rows (and a Tổ given by its tổ trưởng) keep the member snapshot (moderator scope, release pushes).
    userIds: assignment.type === "department" && !assignment.userIds.length ? undefined : assignment.userIds,
    content: assignment.content,
    deadline: assignment.deadline,
  }));
}

/**
 * Work items for the validated rows (`planWorkItems`): Phòng ban rows become
 * individual items and anyone reached twice gets personal work of their own.
 */
async function planDocumentWorkItems(
  ctx: any,
  assignments: ValidatedDocumentAssignment[],
  approverUserIds: string[],
) {
  const users = await activeUsersList(ctx);
  const approvers = new Set(approverUserIds.map(String));
  return planWorkItems(assignments, {
    // Same rule as `departmentRosterMembers` (Cá nhân exclusions are applied live).
    departmentRosterIds: (departmentId: string) => users
      .filter((user: any) =>
        String(user.departmentId || "") === String(departmentId)
        && isStaffDirectoryUser(user)
        && !isOperationalManagerRole(user.role)
        && !approvers.has(String(user._id)),
      )
      .map((user: any) => String(user._id)),
    departmentOfUser: (userId: string) =>
      String(users.find((user: any) => String(user._id) === String(userId))?.departmentId || ""),
  });
}

async function insertDocumentWorkItems(
  ctx: any,
  documentId: Id<"officeDocuments">,
  items: PlannedWorkItem[],
  actorUserId: Id<"users">,
  now: number,
) {
  for (const item of items) {
    await ctx.db.insert("workItems", {
      documentId,
      departmentId: item.departmentId || "",
      assignmentType: item.assignmentType,
      assigneeUserIds: item.assignmentType === "individual" ? item.assigneeUserIds : [],
      ...(item.unitId ? { unitId: item.unitId } : {}),
      ...(item.wholeDepartment ? { wholeDepartment: true } : {}),
      completedUserIds: [],
      completedLateUserIds: [],
      content: item.content,
      deadline: item.deadline,
      active: true,
      createdBy: actorUserId,
      updatedBy: actorUserId,
      createdAt: now,
      updatedAt: now,
    });
  }
}

async function relatedDocumentWork(ctx: any, documentId: Id<"officeDocuments">) {
  const workItems = (await ctx.db.query("workItems").collect()).filter(
    (item: any) => String(item.documentId) === String(documentId),
  );
  const workItemIds = new Set(workItems.map((item: any) => String(item._id)));
  const personalTasks = (await ctx.db.query("personalTasks").collect()).filter(
    (task: any) => workItemIds.has(String(task.workItemId)),
  );
  return { workItems, personalTasks };
}

/** Active work items and their active personal tasks: the rows whose submissions lock the document. */
function activeSubmissionRows(related: { workItems: any[]; personalTasks: any[] }) {
  const activeItems = related.workItems.filter((item: any) => item.active);
  const activeItemIds = new Set(activeItems.map((item: any) => String(item._id)));
  return [
    ...activeItems,
    ...related.personalTasks.filter(
      (task: any) => task.active && activeItemIds.has(String(task.workItemId)),
    ),
  ];
}

async function deactivateRelatedDocumentWork(
  ctx: any,
  related: { workItems: any[]; personalTasks: any[] },
  actorUserId: Id<"users">,
  now: number,
) {
  for (const task of related.personalTasks) {
    await ctx.db.patch(task._id, { active: false, updatedBy: actorUserId, updatedAt: now });
  }
  for (const item of related.workItems) {
    await ctx.db.patch(item._id, { active: false, updatedBy: actorUserId, updatedAt: now });
  }
  return {
    workItemCount: related.workItems.length,
    personalTaskCount: related.personalTasks.length,
  };
}

async function createWorkDriveCleanupJob(
  ctx: any,
  driveFileId: string | undefined,
  documentId: Id<"officeDocuments">,
  actorUserId: Id<"users">,
  now: number,
) {
  if (!driveFileId) return null;
  return await ctx.db.insert("driveCleanupJobs", {
    driveFileId,
    purpose: "work",
    resourceId: String(documentId),
    createdBy: actorUserId,
    active: true,
    createdAt: now,
    updatedAt: now,
  });
}

function assignmentTypeOf(item: any): "department" | "individual" {
  return item?.assignmentType === "individual" ? "individual" : "department";
}

async function requireWorkWrite(ctx: any) {
  // Trưởng / Phó phòng may create work for their Phòng ban even below 2★ (góp ý tập huấn 2026-12-21).
  const base = await assignmentCreatorOrThrow(ctx, () => true);
  const unitLeads = await loadUnitLeads(ctx, String(base.user._id));
  if (!canCreateWorkDocuments(base.user.role, base.level) && !unitLeads.length) throw new Error("ASSIGNMENT_CREATE_FORBIDDEN");
  const actor = { ...base, unitLeads, departmentScope: moderatorDepartmentScope(base.user) };
  if (actor.isOps) return actor;
  const menuAccess = await resolveUserMenuAccess(ctx, actor.user);
  if ((menuAccess.work || "hidden") === "hidden") {
    throw new Error("FORBIDDEN: work menu hidden");
  }
  return actor;
}

/** People the actor may give work to without BGH approval (admin/mod who is tổ trưởng / Trưởng phòng); [] for anyone else. */
function ownTeamOf(actor: { user: any; level: number; positions: any[]; unitLeads?: UnitLead[] }, users: any[]) {
  return ownTeamMemberIds(
    { _id: actor.user._id, role: actor.user.role, level: actor.level, departmentId: actor.user.departmentId },
    users
      .filter((user: any) => user.status === "active" && isStaffDirectoryUser(user))
      .map((user: any) => ({ _id: user._id, level: activePositionLevel(user, actor.positions), departmentId: user.departmentId })),
    actor.unitLeads,
  );
}

/** The Tổ the actor is tổ trưởng of (3★), "" for anyone else. */
function ownDepartmentOf(actor: { user: any; level: number }) {
  return canAssignOwnDepartment(actor.level, actor.user.departmentId) ? String(actor.user.departmentId) : "";
}

/** Everyone a tổ trưởng gives work to when choosing the whole Tổ: its active members below 3★, never the tổ trưởng. */
function ownDepartmentMemberIds(actor: { user: any; level: number; positions: any[] }, users: any[]) {
  const department = ownDepartmentOf(actor);
  if (!department) return [];
  return users
    .filter((user: any) =>
      user.status === "active"
      && isStaffDirectoryUser(user)
      && String(user._id) !== String(actor.user._id)
      && String(user.departmentId || "") === department
      && activePositionLevel(user, actor.positions) < 3)
    .map((user: any) => String(user._id));
}

function usersByIdMap(users: any[]) {
  return new Map<string, any>(users.map((user: any) => [String(user._id), user]));
}

/** Department-scoped moderators manage only documents whose every assignment is inside their department. */
function isDocumentInScope(
  scope: string | null,
  document: any,
  usersById: Map<string, { departmentId?: string | null }>,
) {
  return isWorkDocumentInModeratorScope(scope, workDocumentScopeAssignments(document), usersById);
}

function personalTaskInScope(
  scope: string | null,
  task: any,
  activeWorkItems: any[],
  docsById: Map<string, any>,
  usersById: Map<string, { departmentId?: string | null }>,
) {
  if (!scope) return true;
  const item = activeWorkItems.find((workItem: any) => String(workItem._id) === String(task.workItemId));
  const document = item ? docsById.get(String(item.documentId)) : null;
  return Boolean(document) && isDocumentInScope(scope, document, usersById);
}

async function documentInActorScope(ctx: any, scope: string | null, document: any) {
  if (!scope) return true;
  const users = await ctx.db.query("users").collect();
  return isDocumentInScope(scope, document, usersByIdMap(users));
}

/** Non-ops creator → target rule (BGH: any department, lower level; others: same department, lower level). */
function actorCanAssignUser(
  actor: { user: any; level: number; positions: any[]; unitLeads?: UnitLead[] },
  target: any,
) {
  // Phòng ban leaders: never admin/mod accounts, never Ban giám hiệu above the leader.
  const targetLevel = activePositionLevel(target, actor.positions);
  if (
    !isOperationalManagerRole(target.role) &&
    (targetLevel < 4 || actor.level > targetLevel) &&
    canAssignViaUnit(String(actor.user._id), String(target._id), actor.unitLeads || [])
  ) return true;
  return canAssignWorkToUser(
    {
      _id: String(actor.user._id),
      role: String(actor.user.role || ""),
      level: actor.level,
      departmentId: actor.user.departmentId,
    },
    {
      _id: String(target._id),
      level: activePositionLevel(target, actor.positions),
      departmentId: target.departmentId,
    },
  );
}

/** "unit" when some assignee is reachable only through the creator's Phòng ban leadership. */
function documentSourceFor(
  actor: { user: any; isOps: boolean; level: number; positions: any[]; unitLeads?: UnitLead[] },
  assignments: Array<{ type: string; userIds?: string[] }>,
  usersById: Map<string, any>,
) {
  const people = [...usersById.values()];
  if (isOwnTeamWorkAssignment(assignments, actor.user._id, ownTeamOf({ ...actor, unitLeads: [] }, people), ownDepartmentOf(actor))) return "department";
  if (isOwnTeamWorkAssignment(assignments, actor.user._id, ownTeamOf(actor, people), ownDepartmentOf(actor))) return "unit";
  let viaUnit = false;
  if (!actor.isOps && (actor.unitLeads || []).length) {
    for (const assignment of assignments) {
      if (assignment.type !== "individual") continue;
      for (const id of assignment.userIds || []) {
        const target = usersById.get(String(id));
        if (!target) continue;
        const asTeam = canAssignWorkToUser(
          { _id: String(actor.user._id), role: String(actor.user.role || ""), level: actor.level, departmentId: actor.user.departmentId },
          { _id: String(target._id), level: activePositionLevel(target, actor.positions), departmentId: target.departmentId },
        );
        if (!asTeam) viaUnit = true;
      }
    }
  }
  return workSourceKind({ creatorIsOps: actor.isOps, creatorLevel: actor.level, viaUnit });
}

/** Source of an existing document (older rows: from the creator's role / level). */
function workSourceOf(document: any, creator: any, positions: any[]): "bgh" | "department" | "unit" {
  if (document.sourceKind === "bgh" || document.sourceKind === "department" || document.sourceKind === "unit") return document.sourceKind;
  if (!creator) return "bgh";
  return workSourceKind({
    creatorIsOps: isOperationalManagerRole(creator.role),
    creatorLevel: activePositionLevel(creator, positions),
    viaUnit: false,
  });
}

async function assertWorkAssignmentsForActor(
  ctx: any,
  assignmentInputs: DocumentAssignmentInput[],
  actor: { user: any; isOps: boolean; level: number; positions: any[]; departmentScope: string | null; unitLeads?: UnitLead[] },
  approverInputs: string[] = [],
  options: { allowOpsAnyDepartment?: boolean } = {},
) {
  const { assignments, approverUserIds } = await validateDocumentWorkflow(
    ctx,
    assignmentInputs,
    approverInputs,
  );
  // People the admin/mod leads as tổ trưởng / Trưởng phòng are always allowed, whatever their Tổ or role.
  const team = new Set<string>(actor.isOps ? ownTeamOf(actor, await ctx.db.query("users").collect()) : []);
  if (actor.isOps && actor.departmentScope) {
    const users = await ctx.db.query("users").collect();
    const others = assignments
      .map((row: any) => (row.type === "individual" ? { ...row, userIds: row.userIds.filter((id: any) => !team.has(String(id))) } : row))
      .filter((row: any) => row.type !== "individual" || row.userIds.length);
    if (others.length && !isWorkDocumentInModeratorScope(actor.departmentScope, others, usersByIdMap(users))) {
      throw new Error(MODERATOR_DEPARTMENT_SCOPE_ERROR);
    }
  }
  if (actor.isOps) {
    // Văn thư/admin individual targets: self always; another admin/mod only in
    // the same department (an admin editing may keep/assign any admin/mod);
    // never Ban giám hiệu (level ≥ 4). Department assignments are still
    // allowed (handled by the department).
    for (const assignment of assignments) {
      if (assignment.type !== "individual") continue;
      for (const userId of assignment.userIds) {
        if (team.has(String(userId))) continue;
        const target = await ctx.db.get(userId);
        if (!target) continue;
        const error = opsWorkAssigneeError(
          { _id: String(actor.user._id), departmentId: actor.user.departmentId },
          {
            _id: String(target._id),
            role: target.role,
            level: activePositionLevel(target, actor.positions),
            departmentId: target.departmentId,
          },
          options,
        );
        if (error) throw new Error(error);
      }
    }
  }
  if (!actor.isOps) {
    for (const assignment of assignments) {
      // Phòng ban is a văn thư (admin/mod) quick pick.
      if (assignment.type === "unit") throw new Error("WORK_UNIT_FORBIDDEN");
      if (assignment.type !== "individual") {
        if (
          !canAssignWorkDepartment(actor.user.role, actor.level)
          && !canAssignOwnDepartment(actor.level, actor.user.departmentId, assignment.departmentId)
        ) {
          throw new Error("WORK_DEPARTMENT_FORBIDDEN");
        }
        continue;
      }
      for (const userId of assignment.userIds) {
        const target = await ctx.db.get(userId);
        if (!target || !actorCanAssignUser(actor, target)) {
          throw new Error("WORK_ASSIGNEE_NOT_SUBORDINATE");
        }
      }
    }
  }
  // A tổ trưởng's own Tổ becomes its members at save time (like a Phòng ban), so neither the tổ trưởng nor
  // anyone at or above their level receives it. An admin/mod only when the work skips BGH approval; otherwise
  // the row stays the ordinary Tổ assignment.
  const ownDepartment = ownDepartmentOf(actor);
  if (ownDepartment && (!actor.isOps || isOwnTeamWorkAssignment(assignments, actor.user._id, [...team], ownDepartment))) {
    const row = assignments.find((item) => item.type === "department" && item.departmentId === ownDepartment);
    if (row) {
      row.userIds = ownDepartmentMemberIds(actor, await ctx.db.query("users").collect());
      if (!row.userIds.length) throw new Error("WORK_DEPARTMENT_EMPTY");
    }
  }
  return { assignments, approverUserIds };
}

async function requireWorkAccess(ctx: any) {
  const user = await currentUserOrThrow(ctx);
  if (user.status !== "active") throw new Error("USER_NOT_ACTIVE");
  if (user.mustChangePassword) throw new Error("PASSWORD_CHANGE_REQUIRED");
  const menuAccess = await resolveUserMenuAccess(ctx, user);
  if (!isOperationalManagerRole(user.role) && menuAccess.work === "hidden") {
    throw new Error("FORBIDDEN: work menu hidden");
  }
  const positions = await ctx.db.query("positions").collect();
  return {
    user,
    access: isOperationalManagerRole(user.role) ? "view_all" : menuAccess.work,
    isAdmin: isOperationalManagerRole(user.role),
    departmentScope: moderatorDepartmentScope(user),
    level: isOperationalManagerRole(user.role) ? 5 : activePositionLevel(user, positions),
    positions,
  };
}

function completionStatus(tasks: any[], today = todayInVietnam()) {
  if (!tasks.length) return "unassigned";
  const statuses = tasks.map((task) => taskOverallStatus(task, today));
  if (statuses.every((status) => status === "completed" || status === "completed_late")) {
    return statuses.some((status) => status === "completed_late") ? "completed_late" : "completed";
  }
  if (statuses.some((status) => status === "pending_completion")) return "pending_completion";
  if (statuses.some((status) => status === "overdue" || status === "rejected_completion")) {
    return "not_completed";
  }
  return "in_progress";
}

function memberCompletionStatus(
  members: { _id: string }[],
  item: any,
  deadline: string,
  today = todayInVietnam(),
) {
  if (!members.length) return "completed";
  const allCompleted = members.every((member) => isUserApproved(item, String(member._id)));
  if (allCompleted) return "completed";
  const anyPending = members.some((member) => {
    const row = completionForUser(item, String(member._id));
    return row?.status === "pending_approval";
  });
  if (anyPending) return "pending_completion";
  if (deadline < today) return "not_completed";
  return "in_progress";
}

function taskStatus(task: any, userId: string, today = todayInVietnam()) {
  const row = completionForUser(task, userId);
  if (row?.status === "approved") {
    return row.submittedLate ? "completed_late" : "completed";
  }
  if (row?.status === "pending_approval") return "pending_completion";
  if (row?.status === "rejected") return "rejected_completion";
  if ((task.completedUserIds || []).some((id: string) => String(id) === String(userId))) {
    const late = (task.completedLateUserIds || []).some((id: string) => String(id) === String(userId));
    return late ? "completed_late" : "completed";
  }
  if (task.deadline < today) return "overdue";
  return "pending";
}

function taskOverallStatus(task: any, today = todayInVietnam()) {
  const completed = task.assigneeUserIds.every((id: string) => isUserApproved(task, String(id)));
  if (completed) {
    const anyLate = task.assigneeUserIds.some((id: string) => {
      const row = completionForUser(task, String(id));
      if (row) return row.status === "approved" && row.submittedLate;
      return (task.completedLateUserIds || []).some((lateId: string) => String(lateId) === String(id));
    });
    return anyLate ? "completed_late" : "completed";
  }
  if (task.assigneeUserIds.some((id: string) => completionForUser(task, String(id))?.status === "pending_approval")) {
    return "pending_completion";
  }
  if (task.assigneeUserIds.some((id: string) => completionForUser(task, String(id))?.status === "rejected")) {
    return "rejected_completion";
  }
  if (task.deadline < today) return "overdue";
  return "pending";
}

function documentAssignments(document: any) {
  if (Array.isArray(document.assignments) && document.assignments.length) {
    return document.assignments;
  }
  return [{
    type: "department",
    departmentId: document.departmentId,
    content: document.content,
    deadline: document.deadline,
  }];
}

function overallCompletionStatus(statuses: string[]) {
  if (!statuses.length || statuses.every((status) => status === "unassigned")) return "unassigned";
  if (statuses.every((status) => status === "completed" || status === "completed_late")) {
    return statuses.some((status) => status === "completed_late") ? "completed_late" : "completed";
  }
  if (statuses.some((status) => status === "pending_completion")) return "pending_completion";
  if (statuses.some((status) => status === "not_completed" || status === "overdue")) return "not_completed";
  return "in_progress";
}

function workItemsForDocument(workItems: any[], documentId: string) {
  return workItems.filter((workItem: any) => String(workItem.documentId) === String(documentId));
}

function isWorkManagementListVisible(args: {
  document: any;
  items: any[];
  actorUserId: string;
  actorRole: string;
  actorLevel: number;
  actorDepartmentId: string;
  visibilityMode: "creator" | "school";
  usersById: Map<string, { status?: string; departmentId?: string }>;
  departmentScope: string | null;
}) {
  const inModeratorScope = isDocumentInScope(args.departmentScope, args.document, args.usersById);
  const archived = args.items.some((item: any) => isWorkItemArchived(args.document, item, args.usersById))
    || isWorkItemArchived(args.document, { assignmentType: "department" }, args.usersById);
  if (archived) return canSeeArchivedWork(args.actorRole, inModeratorScope);
  const isAssignee = args.items.some((item: any) => {
    if (assignmentTypeOf(item) === "individual") {
      return (item.assigneeUserIds || []).some((id: string) => String(id) === String(args.actorUserId));
    }
    return String(item.departmentId || "") === String(args.actorDepartmentId || "");
  });
  return canSeeLiveWork({
    actorUserId: args.actorUserId,
    actorRole: args.actorRole,
    actorLevel: args.actorLevel,
    createdBy: String(args.document.createdBy),
    isAssignee,
    visibilityMode: args.visibilityMode,
    inModeratorScope,
    // Approvers review pending documents in their own "Chờ tôi duyệt" list (listMine),
    // so the management list keeps pending work to the creator and in-scope admin/mod.
    released: isWorkReleased(args.document),
  });
}

function managementDocumentWorkStatus(document: any, items: any[], catalogData: any) {
  const excludedIndividuals = individualAssigneeIdsForDocument(items, document._id);
  const statuses = items.map((item: any) => {
    const type = assignmentTypeOf(item);
    const members = type === "individual"
      ? (item.assigneeUserIds || [])
          .map((id: string) =>
            catalogData.activeUsers.find((user: any) => String(user._id) === String(id)),
          )
          .filter(Boolean)
      : departmentRosterMembers(item, document, catalogData, excludedIndividuals);
    return adminModItemStatus(item, members);
  });
  return overallCompletionStatus(statuses);
}

/** Not-yet-released documents show their approval state instead of completion progress. */
function documentListStatus(document: any, items: any[], catalogData: any) {
  if (document.status === "pending") return "awaiting_approval";
  if (document.status === "rejected") return "approval_returned";
  return managementDocumentWorkStatus(document, items, catalogData);
}

function isActorAssignedToWorkItem(
  item: any,
  document: any,
  actorUserId: string,
  catalogData: any,
  excludedIndividuals: Set<string>,
) {
  const type = assignmentTypeOf(item);
  if (type === "individual") {
    return (item.assigneeUserIds || []).some((id: string) => String(id) === String(actorUserId));
  }
  const members = departmentRosterMembers(item, document, catalogData, excludedIndividuals);
  return members.some((member: any) => String(member._id) === String(actorUserId));
}

async function catalog(ctx: any) {
  const [users, departments, positions, documentTypes, units] = await Promise.all([
    ctx.db.query("users").collect(),
    ctx.db.query("departments").collect(),
    ctx.db.query("positions").collect(),
    ctx.db.query("documentTypes").collect(),
    ctx.db.query("units").collect(),
  ]);
  const unitMap = new Map(units.map((unit: any) => [String(unit._id), unit]));
  const activeUsers = users.filter((user: any) => user.status === "active");
  const departmentMap = new Map(
    departments.map((department: any) => [String(department._id), department]),
  );
  const positionMap = new Map(
    positions.map((position: any) => [String(position._id), position]),
  );
  const documentTypeMap = new Map(
    documentTypes.map((item: any) => [String(item._id), item]),
  );
  return { users, activeUsers, departments, positions, documentTypes, units, departmentMap, unitMap, positionMap, documentTypeMap };
}

/** completionReviewerIds over the loaded catalog: (document, item, submitterId) → who may approve that submission. */
async function completionReviewers(ctx: any, catalogData: any) {
  const people = catalogData.activeUsers.map((user: any) => ({
    _id: String(user._id),
    positionLevel: activePositionLevel(user, catalogData.positions),
    departmentId: user.departmentId,
    isOps: isOperationalManagerRole(String(user.role || "")),
  }));
  const byId = new Map<string, any>(people.map((person: any) => [person._id, person]));
  const roleById = new Map<string, string>(catalogData.users.map((user: any) => [String(user._id), String(user.role || "")]));
  const headOf = (unitId: string) => {
    const unit = catalogData.unitMap.get(String(unitId)) as any;
    return unit?.active && unit.headUserId ? String(unit.headUserId) : "";
  };
  const headsByMember = new Map<string, string[]>();
  for (const row of await ctx.db.query("unitMembers").collect()) {
    const head = headOf(String(row.unitId));
    if (!head) continue;
    headsByMember.set(String(row.userId), [...(headsByMember.get(String(row.userId)) || []), head]);
  }
  return (document: any, item: any, userId: string) => {
    const submitter = byId.get(String(userId)) || { _id: String(userId), positionLevel: 0, isOps: false };
    const creatorId = String(document.createdBy);
    // Work an admin/mod gave as Trưởng phòng is reviewed by them as Trưởng phòng, like any other leader's.
    const asUnitHead = document.sourceKind === "unit" && creatorId !== submitter._id
      && (headsByMember.get(submitter._id) || []).includes(creatorId);
    return completionReviewerIds({
      submitter,
      createdBy: String(document.createdBy),
      creatorIsOps: !asUnitHead && isOperationalManagerRole(roleById.get(creatorId) || ""),
      approverUserIds: document.approverUserIds || [],
      unitHeadIds: [
        ...(item.unitId ? [headOf(String(item.unitId))] : []),
        ...(submitter.isOps ? headsByMember.get(submitter._id) || [] : []),
      ].filter(Boolean),
      users: people,
    });
  };
}

async function workUnitOptions(ctx: any, units: any[], activeUsers: any[], departmentScope: string | null) {
  const members = await ctx.db.query("unitMembers").collect();
  const activeById = new Map(activeUsers.map((user: any) => [String(user._id), user]));
  return units
    .filter((unit: any) => unit.active)
    .map((unit: any) => {
      const memberUsers = members
        .filter((row: any) => String(row.unitId) === String(unit._id))
        .map((row: any) => activeById.get(String(row.userId)))
        .filter(Boolean);
      return { unit, memberUsers };
    })
    .filter(({ memberUsers }: any) =>
      memberUsers.length > 0
      && memberUsers.every((user: any) => isUserInModeratorScope(departmentScope, user)),
    )
    .sort((a: any, b: any) => a.unit.name.localeCompare(b.unit.name, "vi"))
    .map(({ unit, memberUsers }: any) => ({
      _id: unit._id,
      name: unit.name,
      code: unit.code,
      memberUserIds: memberUsers.map((user: any) => String(user._id)),
    }));
}

/** Label of what a work item targets: its Tổ chuyên môn, its Phòng ban, or "Cá nhân". */
function workItemTargetName(item: any, catalogData: any) {
  if (assignmentTypeOf(item) === "individual") {
    if (item.wholeDepartment) return String((catalogData.departmentMap.get(String(item.departmentId)) as any)?.name || "") || "Tổ chuyên môn";
    if (!item.unitId) return "Cá nhân";
    return String((catalogData.unitMap.get(String(item.unitId)) as any)?.name || "") || "Phòng ban";
  }
  return String((catalogData.departmentMap.get(String(item.departmentId)) as any)?.name || "")
    || "Chưa gán tổ chuyên môn";
}

async function resolveDocumentTypeForFile(
  ctx: any,
  hasFile: boolean,
  documentTypeId?: string | null,
) {
  const id = requireDocumentTypeId(hasFile, documentTypeId);
  if (!id) return undefined;
  await assertActiveDocumentType(ctx, id);
  return id;
}

function individualAssigneeIdsForDocument(workItems: any[], documentId: string) {
  const ids = new Set<string>();
  for (const item of workItems) {
    if (String(item.documentId) !== String(documentId)) continue;
    if (assignmentTypeOf(item) !== "individual") continue;
    for (const userId of item.assigneeUserIds || []) ids.add(String(userId));
  }
  return ids;
}

/** Live department roster for collective tasks (admin_mod mode). */
function departmentRosterMembers(
  item: any,
  document: any,
  catalogData: any,
  excludedIndividualIds: Set<string>,
) {
  return catalogData.activeUsers.filter((user: any) => {
    if (String(user.departmentId || "") !== String(item.departmentId || "")) return false;
    if (!isStaffDirectoryUser(user)) return false;
    if (isOperationalManagerRole(user.role)) return false;
    if ((document.approverUserIds || []).some((id: string) => String(id) === String(user._id))) {
      return false;
    }
    if (excludedIndividualIds.has(String(user._id))) return false;
    return true;
  });
}

function personView(user: any, catalogData: any, status?: string) {
  return {
    _id: user._id,
    name: user.name || user.email || "Chưa đặt tên",
    email: user.email || "",
    level: activePositionLevel(user, catalogData.positions),
    positionName:
      catalogData.positions.find((position: any) => String(position._id) === String(user.positionId))
        ?.name || "",
    ...(status ? { status } : {}),
  };
}

/** "Đã chỉnh sửa bởi …" fields: editor name resolved server-side, never an email. */
function lastEditedView(document: any, catalogData: any) {
  if (!document?.lastEditedBy || !document?.lastEditedAt) {
    return { lastEditedByName: null as string | null, lastEditedAt: null as number | null };
  }
  const editor = catalogData.users.find((user: any) => String(user._id) === String(document.lastEditedBy));
  return {
    lastEditedByName: String(editor?.name || "").trim() || "Người dùng",
    lastEditedAt: Number(document.lastEditedAt),
  };
}

type DocumentViewer = {
  userId: string;
  role: string;
  /** Creator, or an in-scope admin/moderator; anyone else gets read-only flags. */
  canManage: boolean;
};

/**
 * Per-document flags clients rely on (web + native): `canEdit`, `canDelete`,
 * `editRequiresReapproval`, `hasSubmissions`. `submissionRows` are the active
 * work items and personal tasks of the document.
 */
function documentEditFlags(document: any, submissionRows: any[], viewer: DocumentViewer | null) {
  const hasSubmissions = workHasSubmissions(submissionRows);
  if (!viewer) {
    return { canEdit: false, canDelete: false, editRequiresReapproval: false, hasSubmissions };
  }
  const policy = workDocumentEditPolicy({
    document,
    actorRole: viewer.role,
    canManage: viewer.canManage,
    hasSubmissions,
  });
  return {
    canEdit: policy.canEdit,
    canDelete: policy.canDelete,
    // Admin edit path back to BGH approval. Exception applied on save (and
    // mirrored by clients from the form): the admin as the only assignee.
    editRequiresReapproval: policy.canEdit && policy.editRequiresReapproval,
    hasSubmissions,
  };
}

async function documentView(
  ctx: any,
  document: any,
  catalogData: any,
  items: any[] = [],
  options: { viewer?: DocumentViewer | null; personalTasks?: any[] } = {},
) {
  const rejectedByUserIds = document.rejectedByUserIds || [];
  const assignments = documentAssignments(document).map((assignment: any) => {
    const type = assignment.type === "individual" || assignment.type === "unit" ? assignment.type : "department";
    return {
      type,
      departmentId: assignment.departmentId || "",
      unitId: type === "unit" ? String(assignment.unitId || "") : "",
      departmentName: type === "unit"
        ? catalogData.unitMap.get(String(assignment.unitId))?.name || "Phòng ban"
        : type === "department"
          ? catalogData.departmentMap.get(String(assignment.departmentId))?.name || "Chưa gán tổ chuyên môn"
          : "Cá nhân",
      userIds: assignment.userIds || [],
      content: assignment.content,
      deadline: assignment.deadline,
    };
  });
  const decisions = document.approvalDecisions || [];
  const approvers = document.approverUserIds
    .map((id: string) => catalogData.users.find((user: any) => String(user._id) === String(id)))
    .filter(Boolean)
    .map((user: any) => {
      const decision = decisions.find((row: any) => String(row.userId) === String(user._id));
      return {
        _id: user._id,
        name: user.name || user.email || "Chưa đặt tên",
        email: user.email || "",
        level: activePositionLevel(user, catalogData.positions),
        approved: document.approvedByUserIds.some((id: string) => String(id) === String(user._id)),
        rejected: rejectedByUserIds.some((id: string) => String(id) === String(user._id)),
        decidedAt: decision?.at ?? null,
        reason: decision?.reason || "",
      };
    });
  const creator = catalogData.users.find((user: any) => String(user._id) === String(document.createdBy));
  return {
    _id: document._id,
    title: workListTitle(document),
    fileName: document.fileName,
    fileType: document.fileType,
    fileSize: document.fileSize,
    fileUrl: null,
    privateFile: Boolean(document.driveFileId || document.fileId),
    ...resolveDisplayedDocumentType(
      Boolean(document.driveFileId || document.fileId),
      document.documentTypeId,
      catalogData.documentTypes || [],
    ),
    content: document.content,
    deadline: document.deadline,
    status: document.status,
    departmentId: document.departmentId,
    departmentName: assignments.find((item: any) => item.type === "department")?.departmentName
      || assignments[0]?.departmentName
      || "Chưa gán tổ chuyên môn",
    assignments,
    assignmentCount: assignments.length,
    approvers,
    approvalCount: document.approvedByUserIds.length,
    approvalTotal: document.approverUserIds.length,
    requiresApproval: workDocumentRequiresApproval({
      requiresApproval: document.requiresApproval,
      creatorRole: creator?.role,
    }),
    // Văn thư flow regardless of current assignments (an edit that adds anyone
    // besides the creator needs approval again).
    approvalFlow: workDocumentFollowsApprovalFlow({
      requiresApproval: document.requiresApproval,
      creatorRole: creator?.role,
    }),
    approvalLocked: isWorkApprovalLocked(document),
    autoApprovedAt: document.autoApprovedAt ?? null,
    submittedAt: document.submittedAt ?? document.createdAt,
    decidedAt: workApprovalDecidedAt(document),
    returnReason: workReturnReason(document),
    createdAt: document.createdAt,
    createdBy: document.createdBy,
    creatorName: creator ? creator.name || creator.email || "—" : "—",
    // Only the role kind, for the "Người tạo: … (Quản trị viên|Văn thư)" label.
    creatorRole: creator?.role === "admin" || creator?.role === "moderator" ? creator.role : "user",
    archived: false,
    ...lastEditedView(document, catalogData),
    ...documentEditFlags(
      document,
      activeSubmissionRows({ workItems: items, personalTasks: options.personalTasks || [] }),
      options.viewer ?? null,
    ),
  };
}

function adminModItemStatus(item: any, members: any[], today = todayInVietnam()) {
  if (assignmentTypeOf(item) === "individual") {
    const assignees = item.assigneeUserIds || [];
    if (!assignees.length) return "unassigned";
    const allDone = assignees.every((id: string) => isUserApproved(item, String(id)));
    if (allDone) {
      const anyLate = assignees.some((id: string) => {
        const row = completionForUser(item, String(id));
        if (row) return row.status === "approved" && row.submittedLate;
        return (item.completedLateUserIds || []).some((lateId: string) => String(lateId) === String(id));
      });
      return anyLate ? "completed_late" : "completed";
    }
    if (assignees.some((id: string) => completionForUser(item, String(id))?.status === "pending_approval")) {
      return "pending_completion";
    }
    if (item.deadline < today) return "not_completed";
    return "in_progress";
  }
  return memberCompletionStatus(members, item, item.deadline, today);
}

function userItemStatus(item: any, userId: string, today = todayInVietnam()) {
  const row = completionForUser(item, userId);
  if (row?.status === "approved") {
    return row.submittedLate ? "completed_late" : "completed";
  }
  if (row?.status === "pending_approval") return "pending_completion";
  if (row?.status === "rejected") return "rejected_completion";
  if ((item.completedUserIds || []).some((id: string) => String(id) === String(userId))) {
    const late = (item.completedLateUserIds || []).some((id: string) => String(id) === String(userId));
    return late ? "completed_late" : "completed";
  }
  if (item.deadline < today) return "overdue";
  return "pending_task";
}

function evidenceNameOf(row: CompletionRow | null) {
  return row?.driveFileId ? row.fileName || "bang-chung" : "";
}

const REVIEWED_COMPLETIONS_MAX = 100;

/** Completions already approved that the actor may review, newest first: note and file bằng chứng stay viewable. */
function reviewedCompletionsFor(
  items: any[],
  documentsById: Map<string, any>,
  catalogData: any,
  reviewersOf: (document: any, item: any, userId: string) => Set<string>,
  actorId: string,
) {
  const rows: Array<{ item: any; document: any; row: CompletionRow }> = [];
  for (const item of items) {
    const document = documentsById.get(String(item.documentId));
    if (!document || !isWorkReleased(document)) continue;
    for (const row of completionsOf(item)) {
      if (row.status === "approved" && String(row.userId) !== actorId && reviewersOf(document, item, row.userId).has(actorId)) {
        rows.push({ item, document, row });
      }
    }
  }
  const nameOf = (id: string | undefined) => {
    const person = catalogData.users.find((user: any) => String(user._id) === String(id || ""));
    return person?.name || person?.email || "—";
  };
  return rows
    .sort((a, b) => (b.row.reviewedAt || b.row.submittedAt) - (a.row.reviewedAt || a.row.submittedAt))
    .slice(0, REVIEWED_COMPLETIONS_MAX)
    .map(({ item, document, row }) => ({
      workItemId: item._id,
      userId: row.userId,
      userName: nameOf(row.userId),
      reviewerName: nameOf(row.reviewedBy),
      reviewedAt: row.reviewedAt || null,
      qualityPercent: row.qualityPercent ?? null,
      submittedLate: row.submittedLate,
      documentTitle: workListTitle(document),
      content: item.content,
      note: row.note || "",
      evidenceFileName: evidenceNameOf(row),
    }));
}

function completionView(item: any, userId: string, catalogData: any) {
  const row = completionForUser(item, userId);
  if (!row) return null;
  const reviewer = row.reviewedBy
    ? catalogData.activeUsers.find((user: any) => String(user._id) === String(row.reviewedBy))
    : null;
  return {
    status: row.status,
    submittedAt: row.submittedAt,
    submittedLate: row.submittedLate,
    qualityPercent: row.qualityPercent ?? null,
    rejectionReason: row.rejectionReason || "",
    note: row.note || "",
    evidenceFileName: row.driveFileId ? row.fileName || "bang-chung" : "",
    reviewedAt: row.reviewedAt || null,
    reviewerName: reviewer ? reviewer.name || reviewer.email || "—" : null,
  };
}

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireWorkAccess(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

export const authorizeFileUpload = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireWorkAccess(ctx);
    return { userId: String(actor.user._id) };
  },
});

export const registerDriveUpload = mutation({
  args: { cleanupToken: v.string(), driveFileId: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireWorkAccess(ctx);
    await registerDriveUploadStage(ctx, args, String(actor.user._id), "work");
  },
});

export const claimStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireWorkAccess(ctx);
    return await claimDriveUploadCleanup(ctx, args, String(actor.user._id), "work");
  },
});

export const finalizeStagedUpload = mutation({
  args: { cleanupToken: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireWorkAccess(ctx);
    await finalizeDriveUploadStage(ctx, args.cleanupToken, String(actor.user._id), "work");
  },
});

export const completeStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireWorkAccess(ctx);
    await completeDriveUploadCleanup(ctx, args, String(actor.user._id), "work");
  },
});

export const releaseStagedUploadCleanup = mutation({
  args: { cleanupToken: v.string(), claimId: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireWorkAccess(ctx);
    await releaseDriveUploadCleanup(ctx, args, String(actor.user._id), "work");
  },
});

export const isDriveFileReferenced = query({
  args: { driveFileId: v.string() },
  handler: async (ctx, args) => {
    await requireWorkWrite(ctx);
    const documents = await ctx.db
      .query("officeDocuments")
      .withIndex("by_drive_file", (q: any) => q.eq("driveFileId", args.driveFileId))
      .collect();
    return {
      referenced: documents.some(
        (document: any) => document.active && document.driveFileId === args.driveFileId,
      ),
    };
  },
});

export const authorizeDriveCleanupJob = query({
  args: { cleanupJobId: v.id("driveCleanupJobs") },
  handler: async (ctx, args) => {
    const actor = await requireWorkWrite(ctx);
    const job = await ctx.db.get(args.cleanupJobId);
    if (
      !job?.active
      || job.purpose !== "work"
      || String(job.createdBy) !== String(actor.user._id)
    ) {
      throw new Error("WORK_CLEANUP_JOB_NOT_FOUND");
    }
    const references = await ctx.db
      .query("officeDocuments")
      .withIndex("by_drive_file", (q: any) => q.eq("driveFileId", job.driveFileId))
      .collect();
    if (references.some((document: any) => document.active)) {
      throw new Error("WORK_FILE_STILL_REFERENCED");
    }
    return { driveFileId: job.driveFileId };
  },
});

export const completeDriveCleanupJob = mutation({
  args: { cleanupJobId: v.id("driveCleanupJobs") },
  handler: async (ctx, args) => {
    const actor = await requireWorkWrite(ctx);
    const job = await ctx.db.get(args.cleanupJobId);
    if (
      !job?.active
      || job.purpose !== "work"
      || String(job.createdBy) !== String(actor.user._id)
    ) {
      throw new Error("WORK_CLEANUP_JOB_NOT_FOUND");
    }
    const references = await ctx.db
      .query("officeDocuments")
      .withIndex("by_drive_file", (q: any) => q.eq("driveFileId", job.driveFileId))
      .collect();
    if (references.some((document: any) => document.active)) {
      throw new Error("WORK_FILE_STILL_REFERENCED");
    }
    await deleteConvexObject(ctx, job.driveFileId);
    const now = Date.now();
    await ctx.db.patch(args.cleanupJobId, {
      active: false,
      updatedAt: now,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      targetEmail: actor.user.email,
      action: "work.drive_cleanup.complete",
      details: JSON.stringify({
        cleanupJobId: args.cleanupJobId,
        documentId: job.resourceId,
        driveFileId: job.driveFileId,
      }),
      at: now,
    });
  },
});

export const authorizeFileDownload = query({
  args: { documentId: v.id("officeDocuments") },
  handler: async (ctx, args) => {
    const access = await requireWorkAccess(ctx);
    const document = await ctx.db.get(args.documentId);
    if (!document?.active || (!document.driveFileId && !document.fileId)) {
      throw new Error("WORK_FILE_NOT_FOUND");
    }

    let allowed = String(document.createdBy) === String(access.user._id)
      || (access.isAdmin && await documentInActorScope(ctx, access.departmentScope, document));
    if (!allowed) {
      allowed = document.approverUserIds.some(
        (id: string) => String(id) === String(access.user._id),
      );
    }

    if (!allowed && isWorkReleased(document)) {
      const workItems = (await ctx.db.query("workItems").collect()).filter(
        (item: any) => item.active && String(item.documentId) === String(document._id),
      );
      const excludedIndividuals = individualAssigneeIdsForDocument(workItems, document._id);
      allowed = workItems.some((item: any) => {
        if (assignmentTypeOf(item) === "individual") {
          return (item.assigneeUserIds || []).some(
            (id: string) => String(id) === String(access.user._id),
          );
        }
        return (
          String(item.departmentId || "") === String(access.user.departmentId || "")
          && !excludedIndividuals.has(String(access.user._id))
        );
      });
    }

    if (!allowed) throw new Error("WORK_FILE_FORBIDDEN");
    return {
      driveFileId: document.driveFileId || null,
      storageId: document.fileId || null,
      storageUrl: document.driveFileId || !document.fileId
        ? null
        : await ctx.storage.getUrl(document.fileId),
      driveChecksum: document.driveChecksum || null,
      fileName: document.fileName,
      fileType: document.fileType,
      fileSize: document.fileSize,
    };
  },
});

/**
 * File bằng chứng of one submission (owner 2026-12-22): only the submitter and whoever may approve that
 * submission (completionReviewerIds). Not the văn thư who created the work, not other assignees.
 */
export const authorizeEvidenceDownload = query({
  args: { workItemId: v.string(), userId: v.string() },
  handler: async (ctx, args) => {
    const access = await requireWorkAccess(ctx);
    const id = ctx.db.normalizeId("workItems", args.workItemId);
    const item = id ? await ctx.db.get(id) : null;
    const documentId = item?.active ? ctx.db.normalizeId("officeDocuments", item.documentId) : null;
    const document = documentId ? await ctx.db.get(documentId) : null;
    if (!item || !isWorkReleased(document)) throw new Error("WORK_FILE_NOT_FOUND");
    const actorId = String(access.user._id);
    if (actorId !== args.userId) {
      const reviewersOf = await completionReviewers(ctx, await catalog(ctx));
      if (!reviewersOf(document, item, args.userId).has(actorId)) throw new Error("WORK_FILE_FORBIDDEN");
    }
    const row = completionForUser(item, args.userId);
    if (!row?.driveFileId) throw new Error("WORK_FILE_NOT_FOUND");
    return {
      driveFileId: row.driveFileId,
      driveChecksum: row.driveChecksum || null,
      fileName: row.fileName || "bang-chung",
      fileType: row.fileType || "",
      fileSize: row.fileSize || 0,
    };
  },
});

async function activeUsersList(ctx: any) {
  return (await ctx.db.query("users").collect()).filter((row: any) => row.status === "active");
}

/** Push the released work to its assignees (never before approval). */
async function notifyWorkAssignees(
  ctx: any,
  args: {
    assignments: Array<{ type?: string; userIds?: string[]; departmentId?: string }>;
    documentId: string;
    title: string;
    body: string;
    /** The actor never gets a push for work they assigned to themselves. */
    skipUserId?: string;
  },
) {
  const users = await activeUsersList(ctx);
  const recipients = workAssignmentPushUserIds({ assignments: args.assignments, users })
    .filter((id) => !args.skipUserId || id !== String(args.skipUserId));
  if (!recipients.length) return;
  await ctx.scheduler.runAfter(0, internal.pushActions.sendToUsers, {
    userIds: recipients,
    title: args.title,
    body: args.body,
    kind: "work",
    sourceType: "department_work",
    sourceId: args.documentId,
  });
}

/** Push "Công việc chờ duyệt" to the designated approvers of a (re)submitted document. */
async function notifyWorkApprovers(
  ctx: any,
  args: {
    approverUserIds: string[];
    documentId: string;
    title: string;
    resubmitted: boolean;
    /** Set when someone other than the creator (re)submitted, e.g. an admin edit. */
    editorName?: string | null;
  },
) {
  if (!args.approverUserIds.length) return;
  const { pushBody } = workApprovalRequestText({ title: args.title, editorName: args.editorName });
  await ctx.scheduler.runAfter(0, internal.pushActions.sendToUsers, {
    userIds: args.approverUserIds.map(String),
    title: args.resubmitted ? "Công việc chờ duyệt lại" : "Công việc chờ duyệt",
    body: pushBody,
    kind: "work",
    sourceType: "approval",
    sourceId: args.documentId,
  });
}

export const formOptions = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireWorkWrite(ctx);
    const visibilityMode = await getWorkVisibilityMode(ctx);
    const catalogData = await catalog(ctx);
    const { departments, positions, units } = catalogData;
    // Bảo mẫu never appear in the assignee / Phòng ban / approver pickers.
    const activeUsers = catalogData.activeUsers.filter(isStaffDirectoryUser);
    const opsTarget = (user: any) => ({
      _id: String(user._id),
      role: user.role,
      level: activePositionLevel(user, positions),
      departmentId: user.departmentId,
    });
    const opsActor = { _id: String(actor.user._id), departmentId: actor.user.departmentId };
    const isAdminActor = actor.user.role === "admin";
    const ownTeamUserIds = ownTeamOf(actor, activeUsers);
    const ownTeam = new Set(ownTeamUserIds);
    const users = activeUsers.filter((user: any) => {
      if (ownTeam.has(String(user._id))) return true;
      if (actor.isOps) {
        return isUserInModeratorScope(actor.departmentScope, user)
          && opsCanAssignWorkToUser(opsActor, opsTarget(user), { allowOpsAnyDepartment: isAdminActor });
      }
      return actorCanAssignUser(actor, user);
    });
    // Admin/mod accounts of another department: an admin may keep/assign them
    // only when editing an existing document (never on create).
    const editOnlyUser = (user: any) => isAdminActor
      && !ownTeam.has(String(user._id))
      && !opsCanAssignWorkToUser(opsActor, opsTarget(user));
    const ownDepartmentId = ownDepartmentOf(actor);
    const ownDepartmentOnly = !canAssignWorkDepartment(actor.user.role, actor.level);
    const canAssignDepartments = !ownDepartmentOnly || Boolean(ownDepartmentId);
    const personOption = (user: any) => ({
      _id: user._id,
      name: user.name || user.email || "Chưa đặt tên",
      email: user.email || "",
      role: user.role,
      departmentId: user.departmentId,
      departmentName:
        departments.find((department: any) => String(department._id) === String(user.departmentId))
          ?.name || "",
      positionName:
        positions.find((position: any) => String(position._id) === String(user.positionId))?.name
        || "",
      level: activePositionLevel(user, positions),
      isSelf: String(user._id) === String(actor.user._id),
    });
    const assigneeOption = (user: any) => ({
      ...personOption(user),
      ...(editOnlyUser(user) ? { editOnly: true } : {}),
    });
    return {
      canCreate: true,
      isOps: actor.isOps,
      /**
       * Documents created by admin/mod need Ban giám hiệu approval before
       * release, unless the only assignee is the creator (`selfUserId`).
       */
      requiresApproval: actor.isOps,
      /** Admin/mod who is tổ trưởng / Trưởng phòng: work given only to these people is released without approval. */
      ownTeamUserIds,
      /** The Tổ the actor leads: they may choose it whole; `ownDepartmentSize` people get the work. */
      ownDepartmentId,
      ownDepartmentSize: ownDepartmentMemberIds(actor, activeUsers).length,
      selfUserId: actor.user._id,
      canAssignDepartments,
      departmentScope: actor.departmentScope,
      visibilityMode,
      assignerMode: WORK_ASSIGNER_MODE_ADMIN_MOD,
      departments: canAssignDepartments
        ? departments
            .filter((department: any) => department.active)
            .filter((department: any) => !ownDepartmentOnly || String(department._id) === ownDepartmentId)
            .filter((department: any) =>
              !actor.isOps
              || !actor.departmentScope
              || String(department._id) === String(actor.departmentScope),
            )
            .sort((a: any, b: any) => a.name.localeCompare(b.name, "vi"))
            .map((department: any) => ({
              _id: department._id,
              name: department.name,
              code: department.code,
            }))
        : [],
      users: users
        .map(assigneeOption)
        .sort((a: any, b: any) => a.name.localeCompare(b.name, "vi")),
      // Phòng ban quick pick (admin/mod only). A department-scoped moderator
      // sees the units whose every active member is in their department.
      units: actor.isOps ? await workUnitOptions(ctx, units, activeUsers, actor.departmentScope) : [],
      documentTypes: await listActiveDocumentTypes(ctx),
      // Approvers are school-wide Ban giám hiệu, even for a department-scoped moderator.
      approvers: actor.isOps
        ? activeUsers
            .filter((user: any) =>
              isEligibleWorkApprover({
                status: user.status,
                role: user.role,
                level: activePositionLevel(user, positions),
              }),
            )
            .map(personOption)
            .sort((a: any, b: any) => b.level - a.level || a.name.localeCompare(b.name, "vi"))
        : [],
    };
  },
});

export const createDocument = mutation({
  args: {
    title: v.string(),
    fileId: v.optional(v.id("_storage")),
    driveFileId: v.optional(v.string()),
    driveChecksum: v.optional(v.string()),
    cleanupToken: v.optional(v.string()),
    fileName: v.optional(v.string()),
    fileType: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    assignments: v.array(
      v.object({
        type: v.optional(v.union(v.literal("department"), v.literal("unit"), v.literal("individual"))),
        departmentId: v.optional(v.string()),
        unitId: v.optional(v.string()),
        userIds: v.optional(v.array(v.string())),
        content: v.string(),
        deadline: v.string(),
      }),
    ),
    approverUserIds: v.optional(v.array(v.string())),
    documentTypeId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireWorkWrite(ctx);
    const title = cleanWorkTitle(args.title);
    const hasFile = Boolean(args.driveFileId || args.fileId);
    const documentTypeId = await resolveDocumentTypeForFile(ctx, hasFile, args.documentTypeId);
    const file = hasFile
      ? validateDocumentFile(args.fileName || "", args.fileSize || 0)
      : { fileName: "", fileType: "" };
    if (args.driveFileId && !args.cleanupToken) throw new Error("UPLOAD_NOT_FOUND");
    // Creator-based rule: admin/mod (văn thư) documents need Ban giám hiệu
    // approval, except when the creator assigned the work only to themselves or,
    // as tổ trưởng / Trưởng phòng, to the people they lead.
    const allUsers = await ctx.db.query("users").collect();
    const requiresApproval = workDocumentNeedsApproval({
      followsApprovalFlow: workDocumentFollowsApprovalFlow({ creatorRole: actor.user.role }),
      assignments: args.assignments,
      creatorId: actor.user._id,
      teamUserIds: ownTeamOf(actor, allUsers),
      ownDepartmentId: ownDepartmentOf(actor),
    });
    const { assignments, approverUserIds } = await assertWorkAssignmentsForActor(
      ctx,
      args.assignments,
      actor,
      requiresApproval ? args.approverUserIds || [] : [],
    );
    const approval = workApprovalSubmission(requiresApproval, approverUserIds);

    const now = Date.now();
    if (args.driveFileId && args.cleanupToken) {
      await commitDriveUploadStage(
        ctx,
        { cleanupToken: args.cleanupToken, driveFileId: args.driveFileId },
        String(actor.user._id),
        "work",
      );
    }
    const firstAssignment = assignments[0];
    const documentId = await ctx.db.insert("officeDocuments", {
      fileId: args.fileId,
      driveFileId: args.driveFileId,
      driveChecksum: args.driveChecksum,
      storageProvider: args.driveFileId ? storageProviderForKey(args.driveFileId) : "convex",
      fileName: file.fileName,
      fileType: file.fileType,
      fileSize: hasFile ? args.fileSize || 0 : 0,
      documentTypeId,
      title,
      departmentId: firstAssignment.departmentId || "",
      content: firstAssignment.content,
      deadline: firstAssignment.deadline,
      assignments: storedAssignments(assignments),
      ...approval,
      submittedAt: now,
      sourceKind: documentSourceFor(actor, assignments as any, usersByIdMap(allUsers)),
      active: true,
      createdBy: actor.user._id,
      updatedBy: actor.user._id,
      createdAt: now,
      updatedAt: now,
    });

    await insertDocumentWorkItems(
      ctx,
      documentId,
      await planDocumentWorkItems(ctx, assignments, approval.approverUserIds),
      actor.user._id,
      now,
    );

    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      action: "work.document.create",
      details: JSON.stringify({
        documentId,
        title,
        assignmentCount: assignments.length,
        departmentCount: assignments.filter((item) => item.type === "department").length,
        unitCount: assignments.filter((item) => item.type === "unit").length,
        individualCount: assignments.filter((item) => item.type === "individual").length,
        requiresApproval: approval.requiresApproval,
        approverCount: approval.approverUserIds.length,
      }),
      at: now,
    });
    if (approval.requiresApproval) {
      await notifyWorkApprovers(ctx, {
        approverUserIds: approval.approverUserIds,
        documentId: String(documentId),
        title,
        resubmitted: false,
      });
    } else {
      await notifyWorkAssignees(ctx, {
        assignments,
        documentId: String(documentId),
        title: "Công việc mới",
        body: title,
        skipUserId: String(actor.user._id),
      });
    }
    return documentId;
  },
});

export const updateDocument = mutation({
  args: {
    documentId: v.id("officeDocuments"),
    title: v.optional(v.string()),
    driveFileId: v.optional(v.string()),
    driveChecksum: v.optional(v.string()),
    cleanupToken: v.optional(v.string()),
    fileName: v.optional(v.string()),
    fileType: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    assignments: v.array(
      v.object({
        type: v.optional(v.union(v.literal("department"), v.literal("unit"), v.literal("individual"))),
        departmentId: v.optional(v.string()),
        unitId: v.optional(v.string()),
        userIds: v.optional(v.array(v.string())),
        content: v.string(),
        deadline: v.string(),
      }),
    ),
    approverUserIds: v.optional(v.array(v.string())),
    documentTypeId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireWorkWrite(ctx);
    const document = await ctx.db.get(args.documentId);
    if (!document?.active) throw new Error("WORK_DOCUMENT_NOT_FOUND");
    const relatedBefore = await relatedDocumentWork(ctx, args.documentId);
    // Out-of-scope documents fall back to ordinary creator rules for a scoped moderator.
    const managesAsOps = actor.isOps
      && await documentInActorScope(ctx, actor.departmentScope, document);
    if (!managesAsOps && String(document.createdBy) !== String(actor.user._id)) {
      throw new Error(actor.isOps ? MODERATOR_DEPARTMENT_SCOPE_ERROR : "WORK_UPDATE_FORBIDDEN");
    }
    // Any submission makes the document read-only for everyone. The first
    // approval locks it too, except for `admin`, whose edit sends an
    // approved/released document back to Ban giám hiệu (`editRequiresReapproval`).
    const editPolicy = workDocumentEditPolicy({
      document,
      actorRole: actor.user.role,
      canManage: true,
      hasSubmissions: workHasSubmissions(activeSubmissionRows(relatedBefore)),
    });
    if (editPolicy.editError) throw new Error(editPolicy.editError);

    const replacementRequested =
      args.driveFileId !== undefined
      || args.driveChecksum !== undefined
      || args.cleanupToken !== undefined
      || args.fileName !== undefined
      || args.fileType !== undefined
      || args.fileSize !== undefined;
    let replacement: {
      driveFileId: string;
      driveChecksum?: string;
      cleanupToken: string;
      fileName: string;
      fileType: string;
      fileSize: number;
    } | null = null;
    if (replacementRequested) {
      if (!args.driveFileId || !args.cleanupToken || args.fileName === undefined || args.fileSize === undefined) {
        throw new Error("WORK_REPLACEMENT_FILE_REQUIRED");
      }
      const file = validateDocumentFile(args.fileName, args.fileSize);
      replacement = {
        driveFileId: args.driveFileId,
        driveChecksum: args.driveChecksum,
        cleanupToken: args.cleanupToken,
        fileName: file.fileName,
        fileType: file.fileType,
        fileSize: args.fileSize,
      };
    }

    const creator = await ctx.db.get(document.createdBy as Id<"users">);
    // Admin re-approval path: approval again unless the editing admin is the
    // only assignee. Otherwise the creator-based rule (workDocumentNeedsApproval).
    const allUsers = await ctx.db.query("users").collect();
    const requiresApproval = workEditNeedsApproval({
      editRequiresReapproval: editPolicy.editRequiresReapproval,
      followsApprovalFlow: workDocumentFollowsApprovalFlow({
        requiresApproval: document.requiresApproval,
        creatorRole: creator?.role,
      }),
      assignments: args.assignments,
      creatorId: document.createdBy,
      editorId: actor.user._id,
      teamUserIds: ownTeamOf(actor, allUsers),
      ownDepartmentId: ownDepartmentOf(actor),
      approvalLocked: isWorkApprovalLocked(document),
    });
    const { assignments, approverUserIds } = await assertWorkAssignmentsForActor(
      ctx,
      args.assignments,
      actor,
      requiresApproval ? args.approverUserIds ?? document.approverUserIds ?? [] : [],
      // Admin may keep/assign admin/mod accounts of any department when editing.
      { allowOpsAnyDepartment: actor.user.role === "admin" },
    );
    // Editing resets every prior decision and resubmits approval-required documents.
    const approval = workApprovalSubmission(requiresApproval, approverUserIds);
    if (replacement) {
      await commitDriveUploadStage(
        ctx,
        { cleanupToken: replacement.cleanupToken, driveFileId: replacement.driveFileId },
        String(actor.user._id),
        "work",
      );
    }

    const related = relatedBefore;
    // Same assignments → keep the existing work graph (items, personal tasks);
    // otherwise replace it atomically with the document update.
    const plannedItems = await planDocumentWorkItems(ctx, assignments, approval.approverUserIds);
    const keepWorkItems = workAssignmentsUnchanged(
      related.workItems.filter((item: any) => item.active),
      plannedItems,
    );
    const now = Date.now();
    const firstAssignment = assignments[0];
    const title = args.title !== undefined ? cleanWorkTitle(args.title) : document.title;
    const requestedType = args.documentTypeId !== undefined ? args.documentTypeId : document.documentTypeId;
    const documentTypeId = await resolveDocumentTypeForFile(
      ctx,
      Boolean(replacement) || Boolean(requestedType),
      requestedType,
    );
    await ctx.db.patch(args.documentId, {
      ...(replacement
        ? {
            fileId: undefined,
            driveFileId: replacement.driveFileId,
            driveChecksum: replacement.driveChecksum,
            storageProvider: storageProviderForKey(replacement.driveFileId),
            fileName: replacement.fileName,
            fileType: replacement.fileType,
            fileSize: replacement.fileSize,
          }
        : {}),
      ...(documentTypeId ? { documentTypeId } : {}),
      ...(title ? { title } : {}),
      departmentId: firstAssignment.departmentId || "",
      content: firstAssignment.content,
      deadline: firstAssignment.deadline,
      assignments: storedAssignments(assignments),
      ...approval,
      ...(approval.requiresApproval ? { submittedAt: now } : {}),
      // An edit replaces any earlier system approval (it goes through the rules again).
      autoApprovedAt: undefined,
      ...(String(document.createdBy) === String(actor.user._id)
        ? { sourceKind: documentSourceFor(actor, assignments as any, usersByIdMap(allUsers)) }
        : {}),
      // "Đã chỉnh sửa bởi …": set on every successful edit only (not create/approve/reject).
      lastEditedBy: String(actor.user._id),
      lastEditedAt: now,
      updatedBy: actor.user._id,
      updatedAt: now,
    });
    const deactivated = keepWorkItems
      ? { workItemCount: 0, personalTaskCount: 0 }
      : await (async () => {
          await insertDocumentWorkItems(ctx, args.documentId, plannedItems, actor.user._id, now);
          return await deactivateRelatedDocumentWork(ctx, related, actor.user._id, now);
        })();

    const supersededDriveFileId = replacement && document.driveFileId !== replacement.driveFileId
      ? document.driveFileId
      : undefined;
    const cleanupJobId = await createWorkDriveCleanupJob(
      ctx,
      supersededDriveFileId,
      args.documentId,
      actor.user._id,
      now,
    );
    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      targetEmail: actor.user.email,
      action: "work.document.update",
      details: JSON.stringify({
        documentId: args.documentId,
        replacementFile: Boolean(replacement),
        cleanupJobId,
        assignmentCount: assignments.length,
        requiresApproval: approval.requiresApproval,
        approverCount: approval.approverUserIds.length,
        reapproval: editPolicy.editRequiresReapproval && approval.requiresApproval,
        keptWorkItems: keepWorkItems,
        deactivatedWorkItemCount: deactivated.workItemCount,
        deactivatedPersonalTaskCount: deactivated.personalTaskCount,
      }),
      at: now,
    });
    const displayTitle = workListTitle({
      title,
      fileName: replacement?.fileName || document.fileName,
      content: firstAssignment.content,
    });
    if (approval.requiresApproval) {
      await notifyWorkApprovers(ctx, {
        approverUserIds: approval.approverUserIds,
        documentId: String(args.documentId),
        title: displayTitle,
        resubmitted: true,
        editorName: String(actor.user._id) !== String(document.createdBy)
          ? String(actor.user.name || "").trim() || "Người dùng"
          : null,
      });
    } else {
      await notifyWorkAssignees(ctx, {
        assignments,
        documentId: String(args.documentId),
        title: "Công việc đã cập nhật",
        body: displayTitle,
        skipUserId: String(actor.user._id),
      });
    }
    return { documentId: args.documentId, cleanupJobId };
  },
});

export const deleteDocument = mutation({
  args: { documentId: v.id("officeDocuments") },
  handler: async (ctx, args) => {
    const actor = await requireWorkWrite(ctx);
    const document = await ctx.db.get(args.documentId);
    if (!document?.active) throw new Error("WORK_DOCUMENT_NOT_FOUND");
    const related = await relatedDocumentWork(ctx, args.documentId);
    const managesAsOps = actor.isOps
      && await documentInActorScope(ctx, actor.departmentScope, document);
    if (!managesAsOps && String(document.createdBy) !== String(actor.user._id)) {
      throw new Error(actor.isOps ? MODERATOR_DEPARTMENT_SCOPE_ERROR : "WORK_UPDATE_FORBIDDEN");
    }
    // Delete stays locked after the first approval for everyone (admin included),
    // and any submission makes the document read-only.
    if (isWorkApprovalLocked(document)) throw new Error("WORK_DOCUMENT_IMMUTABLE");
    const deletePolicy = workDocumentEditPolicy({
      document,
      actorRole: actor.user.role,
      canManage: true,
      hasSubmissions: workHasSubmissions(activeSubmissionRows(related)),
    });
    if (deletePolicy.deleteError) throw new Error(deletePolicy.deleteError);

    const now = Date.now();
    await ctx.db.patch(args.documentId, {
      active: false,
      updatedBy: actor.user._id,
      updatedAt: now,
    });
    const deactivated = await deactivateRelatedDocumentWork(ctx, related, actor.user._id, now);
    const cleanupJobId = await createWorkDriveCleanupJob(
      ctx,
      document.driveFileId,
      args.documentId,
      actor.user._id,
      now,
    );
    await ctx.db.insert("auditLogs", {
      actorUserId: actor.user._id,
      targetEmail: actor.user.email,
      action: "work.document.delete",
      details: JSON.stringify({
        documentId: args.documentId,
        cleanupJobId,
        deactivatedWorkItemCount: deactivated.workItemCount,
        deactivatedPersonalTaskCount: deactivated.personalTaskCount,
      }),
      at: now,
    });
    return { documentId: args.documentId, cleanupJobId };
  },
});

export const finalizeDriveMigration = internalMutation({
  args: {
    documentId: v.id("officeDocuments"),
    driveFileId: v.string(),
    driveChecksum: v.string(),
  },
  handler: async (ctx, args) => {
    const document = await ctx.db.get(args.documentId);
    if (!document?.active) throw new Error("WORK_DOCUMENT_NOT_FOUND");
    if (document.driveFileId) {
      return { applied: false, driveFileId: document.driveFileId };
    }
    if (document.fileId) await ctx.storage.delete(document.fileId);
    await ctx.db.patch(args.documentId, {
      fileId: undefined,
      driveFileId: args.driveFileId,
      driveChecksum: args.driveChecksum,
      storageProvider: "google_drive",
      updatedAt: Date.now(),
    });
    return { applied: true, driveFileId: args.driveFileId };
  },
});

export const driveMigrationStatus = internalQuery({
  args: { documentId: v.id("officeDocuments") },
  handler: async (ctx, args) => {
    const document = await ctx.db.get(args.documentId);
    if (!document?.active) throw new Error("WORK_DOCUMENT_NOT_FOUND");
    return {
      migrated: Boolean(document.driveFileId),
      driveFileId: document.driveFileId || null,
    };
  },
});

export const listAdmin = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireWorkWrite(ctx);
    const visibilityMode = await getWorkVisibilityMode(ctx);
    const [documents, workItems, personalTasks, catalogData] = await Promise.all([
      ctx.db.query("officeDocuments").collect(),
      ctx.db.query("workItems").collect(),
      ctx.db.query("personalTasks").collect(),
      catalog(ctx),
    ]);
    const activeDocuments = documents.filter((document: any) => document.active);
    const activeWorkItems = workItems.filter((item: any) => item.active);
    const activePersonalTasks = personalTasks.filter((task: any) => task.active);
    const usersById = new Map<string, { status?: string; departmentId?: string }>(
      catalogData.users.map((user: any) => [String(user._id), user]),
    );
    const visibleDocuments = activeDocuments.filter((document: any) =>
      isWorkManagementListVisible({
        document,
        items: workItemsForDocument(activeWorkItems, document._id),
        actorUserId: String(actor.user._id),
        actorRole: actor.user.role,
        actorLevel: actor.level,
        actorDepartmentId: String(actor.user.departmentId || ""),
        visibilityMode,
        usersById,
        departmentScope: actor.departmentScope,
      }),
    );
    const reviewersOf = await completionReviewers(ctx, catalogData);
    const views = await Promise.all(
      visibleDocuments.map(async (document: any) => {
        const items = activeWorkItems.filter(
          (workItem: any) => String(workItem.documentId) === String(document._id),
        );
        const excludedIndividuals = individualAssigneeIdsForDocument(items, document._id);
        const assignmentViews = items.map((item: any) => {
          const type = assignmentTypeOf(item);
          const members = type === "individual"
            ? (item.assigneeUserIds || [])
                .map((id: string) =>
                  catalogData.activeUsers.find((user: any) => String(user._id) === String(id)),
                )
                .filter(Boolean)
            : departmentRosterMembers(item, document, catalogData, excludedIndividuals);
          const approvedIds = approvedUserIds(item);
          const actorId = String(actor.user._id);
          return {
            _id: item._id,
            type,
            departmentId: item.departmentId,
            // Edit form prefill (individual rows); ids only, names come from members.
            userIds: type === "individual" ? (item.assigneeUserIds || []).map(String) : [],
            departmentName: workItemTargetName(item, catalogData),
            unitId: String(item.unitId || ""),
            content: item.content,
            deadline: item.deadline,
            status: adminModItemStatus(item, members),
            taskCount: members.length,
            taskCompletedCount: members.filter((member: any) =>
              approvedIds.some((id: string) => String(id) === String(member._id)),
            ).length,
            members: members.map((member: any) => ({
              ...personView(member, catalogData, userItemStatus(item, String(member._id))),
              qualityPercent: completionForUser(item, String(member._id))?.qualityPercent ?? null,
              rejectionReason: completionForUser(item, String(member._id))?.rejectionReason || "",
              // Only for whoever may open it (authorizeEvidenceDownload re-checks).
              evidenceFileName:
                String(member._id) === actorId || reviewersOf(document, item, String(member._id)).has(actorId)
                  ? evidenceNameOf(completionForUser(item, String(member._id)))
                  : "",
            })),
          };
        });
        // UX only (server re-checks): a scoped moderator cannot manage out-of-scope
        // documents they did not create, even when they see them as an assignee.
        const isCreator = String(document.createdBy) === String(actor.user._id);
        const outOfScopeForMod = Boolean(actor.departmentScope)
          && !isCreator
          && !isDocumentInScope(actor.departmentScope, document, usersById);
        // Non-ops viewers (e.g. Ban giám hiệu in school mode) only manage their own documents.
        const readOnly = outOfScopeForMod || (!actor.isOps && !isCreator);
        const itemIds = new Set(items.map((item: any) => String(item._id)));
        const view = await documentView(ctx, document, catalogData, items, {
          viewer: { userId: String(actor.user._id), role: String(actor.user.role || ""), canManage: !readOnly },
          personalTasks: activePersonalTasks.filter((task: any) => itemIds.has(String(task.workItemId))),
        });
        return {
          ...view,
          // Rows as saved (Tổ / Phòng ban / Cá nhân) for the edit form; the
          // list below shows the work items they produced.
          formAssignments: view.assignments,
          assignments: assignmentViews,
          workStatus: documentListStatus(document, items, catalogData),
          taskCount: assignmentViews.reduce(
            (total: number, assignment: any) => total + assignment.taskCount,
            0,
          ),
        };
      }),
    );
    const pendingCompletionReviews = [];
    for (const item of activeWorkItems) {
      const document = activeDocuments.find(
        (row: any) => String(row._id) === String(item.documentId),
      );
      if (!document || !isWorkReleased(document)) continue;
      for (const row of completionsOf(item)) {
        if (row.status !== "pending_approval" || !reviewersOf(document, item, row.userId).has(String(actor.user._id))) continue;
        const person = catalogData.activeUsers.find(
          (user: any) => String(user._id) === String(row.userId),
        );
        pendingCompletionReviews.push({
          kind: "work_item",
          workItemId: item._id,
          taskId: null,
          userId: row.userId,
          userName: person?.name || person?.email || "—",
          content: item.content,
          deadline: item.deadline,
          submittedAt: row.submittedAt,
          submittedLate: row.submittedLate,
          note: row.note || "",
          evidenceFileName: row.driveFileId ? row.fileName || "bang-chung" : "",
          type: assignmentTypeOf(item),
          departmentName: workItemTargetName(item, catalogData),
          unitId: String(item.unitId || ""),
        });
      }
    }

    return {
      assignerMode: WORK_ASSIGNER_MODE_ADMIN_MOD,
      visibilityMode,
      canCreate: true,
      isOps: actor.isOps,
      documents: views.sort((a, b) => b.createdAt - a.createdAt),
      documentTypes: await listActiveDocumentTypes(ctx),
      reviewedCompletions: reviewedCompletionsFor(
        activeWorkItems, new Map(activeDocuments.map((row: any) => [String(row._id), row])), catalogData, reviewersOf, String(actor.user._id),
      ),
      pendingCompletionReviews: pendingCompletionReviews.sort(
        (a, b) => a.deadline.localeCompare(b.deadline) || a.submittedAt - b.submittedAt,
      ),
    };
  },
});

/** Designated Ban giám hiệu approver gate (never admin/moderator, level 4+). */
async function requireDocumentApprover(ctx: any, documentId: Id<"officeDocuments">) {
  const access = await requireWorkAccess(ctx);
  if (access.isAdmin) throw new Error("ADMIN_USE_MANAGEMENT");
  const document = await ctx.db.get(documentId);
  if (!document?.active) throw new Error("WORK_DOCUMENT_NOT_FOUND");
  if (
    !isDesignatedWorkApprover(document, String(access.user._id))
    || !isEligibleWorkApprover({ status: access.user.status, role: access.user.role, level: access.level })
  ) {
    throw new Error("WORK_APPROVER_FORBIDDEN");
  }
  return { access, document };
}

export const approveDocument = mutation({
  args: { documentId: v.id("officeDocuments") },
  handler: async (ctx, args) => {
    const { access, document } = await requireDocumentApprover(ctx, args.documentId);
    const userId = String(access.user._id);
    if (document.approvedByUserIds.some((id: string) => String(id) === userId)) return;
    if (!canApproveWorkDocument(document, userId)) throw new Error("WORK_DOCUMENT_ALREADY_DECIDED");
    const now = Date.now();
    const next = applyWorkApproval(document, userId, now);
    await ctx.db.patch(args.documentId, {
      ...next,
      updatedBy: access.user._id,
      updatedAt: now,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: access.user._id,
      targetEmail: access.user.email,
      action: "work.document.approve",
      details: JSON.stringify({ documentId: args.documentId, status: next.status }),
      at: now,
    });
    if (next.status !== "approved") return;
    const title = workListTitle(document);
    await ctx.scheduler.runAfter(0, internal.pushActions.sendToUsers, {
      userIds: [String(document.createdBy)],
      title: "Công việc đã được duyệt",
      body: title,
      kind: "work",
      sourceType: "work_approved",
      sourceId: String(args.documentId),
    });
    await notifyWorkAssignees(ctx, {
      assignments: documentAssignments(document),
      documentId: String(args.documentId),
      title: "Công việc mới",
      body: title,
    });
  },
});

/**
 * Tự duyệt 18:00 (owner 2026-12-21): a document still waiting for Ban Giám hiệu at 18:00 of the day it
 * was submitted (next day when submitted after 18:00) is released by the system. Run by convex/crons.ts.
 * Returned (rejected) documents and edits since are untouched: only status "pending" with no return.
 */
export const autoApprovePending = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const pending = await ctx.db
      .query("officeDocuments")
      .withIndex("by_status_active", (q) => q.eq("status", "pending").eq("active", true))
      .collect();
    let released = 0;
    for (const document of pending) {
      if ((document.rejectedByUserIds || []).length) continue;
      if (!isAutoApproveDue(document.submittedAt ?? document.createdAt, now)) continue;
      await ctx.db.patch(document._id, { status: "approved", autoApprovedAt: now, updatedAt: now });
      await ctx.db.insert("auditLogs", {
        actorUserId: "system",
        action: "work.document.auto_approve",
        details: JSON.stringify({ documentId: document._id }),
        at: now,
      });
      const title = workListTitle(document);
      await ctx.scheduler.runAfter(0, internal.pushActions.sendToUsers, {
        userIds: [String(document.createdBy)],
        title: "Công việc đã được duyệt tự động",
        body: `${title} · Duyệt tự động bởi hệ thống lúc 18:00`,
        kind: "work",
        sourceType: "work_approved",
        sourceId: String(document._id),
      });
      await notifyWorkAssignees(ctx, {
        assignments: documentAssignments(document),
        documentId: String(document._id),
        title: "Công việc mới",
        body: title,
      });
      released += 1;
    }
    return { released };
  },
});

export const rejectDocument = mutation({
  args: { documentId: v.id("officeDocuments"), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { access, document } = await requireDocumentApprover(ctx, args.documentId);
    const userId = String(access.user._id);
    if ((document.rejectedByUserIds || []).some((id: string) => String(id) === userId)) return;
    if (!canRejectWorkDocument(document)) throw new Error("WORK_DOCUMENT_ALREADY_DECIDED");
    const reason = cleanWorkReturnReason(args.reason);
    const now = Date.now();
    const next = applyWorkRejection(document, userId, reason, now);
    // Work items stay as they are: a returned document is not released, and the
    // creator's edit replaces them (or delete deactivates them).
    await ctx.db.patch(args.documentId, {
      ...next,
      updatedBy: access.user._id,
      updatedAt: now,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: access.user._id,
      targetEmail: access.user.email,
      action: "work.document.reject",
      details: JSON.stringify({ documentId: args.documentId, status: next.status }),
      at: now,
    });
    await ctx.scheduler.runAfter(0, internal.pushActions.sendToUsers, {
      userIds: [String(document.createdBy)],
      title: "Công việc bị trả lại",
      body: `${workListTitle(document)}: ${reason}`,
      kind: "work",
      sourceType: "work_returned",
      sourceId: String(args.documentId),
    });
  },
});

export const createPersonalTask = mutation({
  args: {
    workItemId: v.id("workItems"),
    title: v.string(),
    assigneeUserIds: v.array(v.id("users")),
    deadline: v.string(),
  },
  handler: async (ctx, args) => {
    const assignerMode = await getWorkAssignerMode(ctx);
    if (assignerMode !== WORK_ASSIGNER_MODE_SUPERVISOR) {
      throw new Error("WORK_SUPERVISOR_MODE_REQUIRED");
    }
    const access = await requireWorkAccess(ctx);
    if (access.isAdmin || (access.level !== 2 && access.level !== 3)) {
      throw new Error("WORK_ASSIGNER_REQUIRED");
    }
    const item = await ctx.db.get(args.workItemId);
    if (!item?.active) throw new Error("WORK_ITEM_NOT_FOUND");
    if (assignmentTypeOf(item) === "individual") throw new Error("WORK_ITEM_NOT_ASSIGNABLE");
    if (String(item.departmentId) !== String(access.user.departmentId)) {
      throw new Error("WORK_DEPARTMENT_FORBIDDEN");
    }
    const document = await ctx.db.get(item.documentId as Id<"officeDocuments">);
    if (!isWorkReleased(document)) throw new Error("WORK_NOT_APPROVED");
    const title = args.title.trim();
    if (!title || title.length > 200) throw new Error("INVALID_PERSONAL_WORK_TITLE");
    const deadline = assertDate(args.deadline);
    const selectedIds = [...new Set(args.assigneeUserIds.map((id) => String(id)))];
    if (!selectedIds.length) throw new Error("WORK_ASSIGNEES_REQUIRED");
    const users = await ctx.db.query("users").collect();
    const positions = await ctx.db.query("positions").collect();
    for (const userId of selectedIds) {
      const target = users.find((user: any) => String(user._id) === userId && user.status === "active");
      if (target && isNannyRole(target.role)) throw new Error(NANNY_NOT_ALLOWED);
      if (
        !target ||
        String(target.departmentId || "") !== String(access.user.departmentId || "") ||
        activePositionLevel(target, positions) >= access.level
      ) {
        throw new Error("INVALID_WORK_ASSIGNEE");
      }
    }
    const now = Date.now();
    const taskId = await ctx.db.insert("personalTasks", {
      workItemId: args.workItemId,
      title,
      assigneeUserIds: selectedIds,
      completedUserIds: [],
      completedLateUserIds: [],
      deadline,
      active: true,
      createdBy: access.user._id,
      updatedBy: access.user._id,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.pushActions.sendToUsers, {
      userIds: selectedIds,
      title: "Bạn có công việc mới",
      body: title,
      kind: "work",
      sourceType: "personal_task",
      sourceId: String(taskId),
    });
    return taskId;
  },
});

export const completePersonalTask = mutation({
  args: {
    taskId: v.id("personalTasks"),
    qualityPercent: v.optional(v.number()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requireWorkAccess(ctx);
    const task = await ctx.db.get(args.taskId);
    if (!task?.active) throw new Error("PERSONAL_WORK_NOT_FOUND");
    if (!task.assigneeUserIds.some((id: string) => String(id) === String(access.user._id))) {
      throw new Error("PERSONAL_WORK_FORBIDDEN");
    }
    const parentItem = await ctx.db.get(task.workItemId as Id<"workItems">);
    if (!parentItem?.active) throw new Error("WORK_ITEM_NOT_FOUND");
    const parentDocument = await ctx.db.get(parentItem.documentId as Id<"officeDocuments">);
    if (!isWorkReleased(parentDocument)) {
      throw new Error("WORK_NOT_APPROVED");
    }
    const existing = completionForUser(task, String(access.user._id));
    if (existing?.status === "approved" || existing?.status === "pending_approval") return;
    if (!existing && isUserApproved(task, String(access.user._id))) return;

    const late = task.deadline < todayInVietnam();
    const now = Date.now();
    const note = cleanCompletionNote(args.note);
    const bypassReview = access.isAdmin && args.qualityPercent !== undefined;
    if (access.isAdmin && args.qualityPercent === undefined) {
      throw new Error("QUALITY_PERCENT_REQUIRED");
    }
    if (bypassReview) {
      const qualityPercent = assertQualityPercent(args.qualityPercent as number);
      const completions = upsertCompletion(task, {
        userId: String(access.user._id),
        status: "approved",
        submittedAt: now,
        submittedLate: late,
        qualityPercent,
        reviewedAt: now,
        reviewedBy: String(access.user._id),
        ...(note ? { note } : {}),
      });
      const synced = syncApprovedArrays(completions);
      await ctx.db.patch(args.taskId, {
        completions,
        ...synced,
        updatedBy: access.user._id,
        updatedAt: now,
      });
      return;
    }

    const completions = upsertCompletion(task, {
      userId: String(access.user._id),
      status: "pending_approval",
      submittedAt: now,
      submittedLate: late,
      ...(note ? { note } : {}),
    });
    await ctx.db.patch(args.taskId, {
      completions,
      updatedBy: access.user._id,
      updatedAt: now,
    });
  },
});

export const completeWorkItem = mutation({
  args: {
    workItemId: v.id("workItems"),
    qualityPercent: v.optional(v.number()),
    driveFileId: v.optional(v.string()),
    driveChecksum: v.optional(v.string()),
    cleanupToken: v.optional(v.string()),
    fileName: v.optional(v.string()),
    fileType: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    note: v.optional(v.string()),
    documentTypeId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requireWorkAccess(ctx);
    const item = await ctx.db.get(args.workItemId);
    if (!item?.active) throw new Error("WORK_ITEM_NOT_FOUND");
    const document = await ctx.db.get(item.documentId as Id<"officeDocuments">);
    if (!isWorkReleased(document)) throw new Error("WORK_NOT_APPROVED");

    const catalogData = await catalog(ctx);
    const siblingItems = (await ctx.db.query("workItems").collect()).filter(
      (row: any) => row.active && String(row.documentId) === String(item.documentId),
    );
    const excludedIndividuals = individualAssigneeIdsForDocument(siblingItems, item.documentId);
    const type = assignmentTypeOf(item);
    let allowed = false;
    if (type === "individual") {
      allowed = (item.assigneeUserIds || []).some((id: string) => String(id) === String(access.user._id));
    } else {
      const members = departmentRosterMembers(item, document, catalogData, excludedIndividuals);
      allowed = members.some((member: any) => String(member._id) === String(access.user._id));
    }
    if (!allowed) throw new Error("WORK_ITEM_FORBIDDEN");

    const existing = completionForUser(item, String(access.user._id));
    if (existing?.status === "approved" || existing?.status === "pending_approval") return;
    if (!existing && isUserApproved(item, String(access.user._id))) return;

    const hasEvidence = Boolean(args.driveFileId);
    const documentTypeId = await resolveDocumentTypeForFile(ctx, hasEvidence, args.documentTypeId);
    const note = cleanCompletionNote(args.note);
    let evidence: {
      driveFileId?: string;
      driveChecksum?: string;
      fileName?: string;
      fileType?: string;
      fileSize?: number;
      documentTypeId?: string;
    } = {};
    if (hasEvidence) {
      if (!args.cleanupToken || args.fileName === undefined || args.fileSize === undefined) {
        throw new Error("WORK_EVIDENCE_REQUIRED");
      }
      const file = validateDocumentFile(args.fileName, args.fileSize);
      await commitDriveUploadStage(
        ctx,
        { cleanupToken: args.cleanupToken, driveFileId: args.driveFileId as string },
        String(access.user._id),
        "work",
      );
      evidence = {
        driveFileId: args.driveFileId,
        driveChecksum: args.driveChecksum,
        fileName: file.fileName,
        fileType: file.fileType,
        fileSize: args.fileSize,
        documentTypeId,
      };
    }

    const late = item.deadline < todayInVietnam();
    const now = Date.now();
    // Admin/mod score their own to-do only when nobody above them reviews it.
    const reviewers = (await completionReviewers(ctx, catalogData))(document, item, String(access.user._id));
    if (access.isAdmin && args.qualityPercent !== undefined && reviewers.has(String(access.user._id))) {
      const qualityPercent = assertQualityPercent(args.qualityPercent as number);
      const completions = upsertCompletion(item, {
        userId: String(access.user._id),
        status: "approved",
        submittedAt: now,
        submittedLate: late,
        qualityPercent,
        reviewedAt: now,
        reviewedBy: String(access.user._id),
        ...evidence,
        ...(note ? { note } : {}),
      });
      const synced = syncApprovedArrays(completions);
      await ctx.db.patch(args.workItemId, {
        completions,
        ...synced,
        updatedBy: access.user._id,
        updatedAt: now,
      });
      return;
    }

    const completions = upsertCompletion(item, {
      userId: String(access.user._id),
      status: "pending_approval",
      submittedAt: now,
      submittedLate: late,
      ...evidence,
      ...(note ? { note } : {}),
    });
    await ctx.db.patch(args.workItemId, {
      completions,
      updatedBy: access.user._id,
      updatedAt: now,
    });
  },
});

export const reviewWorkCompletion = mutation({
  args: {
    workItemId: v.id("workItems"),
    userId: v.string(),
    decision: v.union(v.literal("approve"), v.literal("reject")),
    qualityPercent: v.optional(v.number()),
    rejectionReason: v.optional(v.string()),
    deadline: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requireWorkAccess(ctx);
    const item = await ctx.db.get(args.workItemId);
    if (!item?.active) throw new Error("WORK_ITEM_NOT_FOUND");
    const document = await ctx.db.get(item.documentId as Id<"officeDocuments">);
    if (!isWorkReleased(document)) throw new Error("WORK_NOT_APPROVED");
    const reviewersOf = await completionReviewers(ctx, await catalog(ctx));
    if (!reviewersOf(document, item, args.userId).has(String(access.user._id))) {
      throw new Error("WORK_COMPLETION_REVIEWER_REQUIRED");
    }
    const existing = completionForUser(item, args.userId);
    if (!existing || existing.status !== "pending_approval") {
      throw new Error("WORK_COMPLETION_NOT_PENDING");
    }
    const now = Date.now();
    const nextDeadline = args.deadline ? assertDate(args.deadline) : item.deadline;
    if (args.decision === "approve") {
      if (args.qualityPercent === undefined) throw new Error("QUALITY_PERCENT_REQUIRED");
      const qualityPercent = assertQualityPercent(args.qualityPercent);
      const completions = upsertCompletion(item, {
        ...existing,
        status: "approved",
        qualityPercent,
        reviewedAt: now,
        reviewedBy: String(access.user._id),
        rejectionReason: undefined,
      });
      const synced = syncApprovedArrays(completions);
      await ctx.db.patch(args.workItemId, {
        completions,
        ...synced,
        deadline: nextDeadline,
        updatedBy: access.user._id,
        updatedAt: now,
      });
      return;
    }
    const reason = String(args.rejectionReason || "").trim();
    if (!reason || reason.length > 500) throw new Error("INVALID_REJECTION_REASON");
    const completions = upsertCompletion(item, {
      ...existing,
      status: "rejected",
      reviewedAt: now,
      reviewedBy: String(access.user._id),
      rejectionReason: reason,
      qualityPercent: undefined,
    });
    const synced = syncApprovedArrays(completions);
    await ctx.db.patch(args.workItemId, {
      completions,
      ...synced,
      deadline: nextDeadline,
      updatedBy: access.user._id,
      updatedAt: now,
    });
  },
});

export const reviewPersonalCompletion = mutation({
  args: {
    taskId: v.id("personalTasks"),
    userId: v.string(),
    decision: v.union(v.literal("approve"), v.literal("reject")),
    qualityPercent: v.optional(v.number()),
    rejectionReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const assignerMode = await getWorkAssignerMode(ctx);
    const access = await requireWorkAccess(ctx);
    const task = await ctx.db.get(args.taskId);
    if (!task?.active) throw new Error("PERSONAL_WORK_NOT_FOUND");
    const parentItem = await ctx.db.get(task.workItemId as Id<"workItems">);
    if (!parentItem?.active) throw new Error("WORK_ITEM_NOT_FOUND");
    const parentDocument = await ctx.db.get(parentItem.documentId as Id<"officeDocuments">);
    if (!isWorkReleased(parentDocument)) {
      throw new Error("WORK_NOT_APPROVED");
    }
    const existing = completionForUser(task, args.userId);
    if (!existing || existing.status !== "pending_approval") {
      throw new Error("WORK_COMPLETION_NOT_PENDING");
    }

    const target = await ctx.db.get(args.userId as Id<"users">);
    const targetLevel = target ? activePositionLevel(target, access.positions) : 0;
    let canReview = access.isAdmin
      && await documentInActorScope(ctx, access.departmentScope, parentDocument);
    if (!canReview && assignerMode === WORK_ASSIGNER_MODE_SUPERVISOR) {
      // L2/L3 review level-1 subordinates only (matches listMine badge/UI).
      canReview =
        (access.level === 2 || access.level === 3) &&
        targetLevel === 1 &&
        String(target?.departmentId || "") === String(access.user.departmentId || "");
    }
    if (!canReview) throw new Error("WORK_COMPLETION_REVIEWER_REQUIRED");

    const now = Date.now();
    if (args.decision === "approve") {
      if (args.qualityPercent === undefined) throw new Error("QUALITY_PERCENT_REQUIRED");
      const qualityPercent = assertQualityPercent(args.qualityPercent);
      const completions = upsertCompletion(task, {
        ...existing,
        status: "approved",
        qualityPercent,
        reviewedAt: now,
        reviewedBy: String(access.user._id),
        rejectionReason: undefined,
      });
      const synced = syncApprovedArrays(completions);
      await ctx.db.patch(args.taskId, {
        completions,
        ...synced,
        updatedBy: access.user._id,
        updatedAt: now,
      });
      return;
    }
    const reason = String(args.rejectionReason || "").trim();
    if (!reason || reason.length > 500) throw new Error("INVALID_REJECTION_REASON");
    const completions = upsertCompletion(task, {
      ...existing,
      status: "rejected",
      reviewedAt: now,
      reviewedBy: String(access.user._id),
      rejectionReason: reason,
      qualityPercent: undefined,
    });
    const synced = syncApprovedArrays(completions);
    await ctx.db.patch(args.taskId, {
      completions,
      ...synced,
      updatedBy: access.user._id,
      updatedAt: now,
    });
  },
});

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const access = await requireWorkAccess(ctx);
    const assignerMode = await getWorkAssignerMode(ctx);
    const [documents, workItems, personalTasks, catalogData] = await Promise.all([
      ctx.db.query("officeDocuments").collect(),
      ctx.db.query("workItems").collect(),
      ctx.db.query("personalTasks").collect(),
      catalog(ctx),
    ]);
    const activeDocuments = documents.filter((document: any) => document.active);
    const activeWorkItems = workItems.filter((item: any) => item.active);
    const docsById = new Map(activeDocuments.map((document: any) => [String(document._id), document]));
    const tasksByItem = new Map<string, any[]>();
    for (const task of personalTasks.filter((item: any) => item.active)) {
      const list = tasksByItem.get(String(task.workItemId)) || [];
      list.push(task);
      tasksByItem.set(String(task.workItemId), list);
    }

    // Documents this Ban giám hiệu member was designated to approve (any decision state).
    // Decided documents stay listed for 30 days so the approver can see the outcome.
    const decidedSince = Date.now() - APPROVAL_HISTORY_MS;
    const visibleApprovalDocs = access.isAdmin
      ? []
      : activeDocuments.filter((document: any) =>
          isDesignatedWorkApprover(document, String(access.user._id))
          && (
            document.status === "pending"
            || (workApprovalDecidedAt(document) ?? document.updatedAt ?? 0) >= decidedSince
          ),
        );

    const approvalViews = await Promise.all(
      visibleApprovalDocs.map(async (document: any) => {
        const items = activeWorkItems.filter(
          (workItem: any) => String(workItem.documentId) === String(document._id),
        );
        const excludedIndividuals = individualAssigneeIdsForDocument(items, document._id);
        const assignments = items.map((item: any) => {
          if (assignerMode === WORK_ASSIGNER_MODE_ADMIN_MOD) {
            const type = assignmentTypeOf(item);
            const members = type === "individual"
              ? (item.assigneeUserIds || [])
                  .map((id: string) =>
                    catalogData.activeUsers.find((user: any) => String(user._id) === String(id)),
                  )
                  .filter(Boolean)
              : departmentRosterMembers(item, document, catalogData, excludedIndividuals);
            return {
              _id: item._id,
              type,
              departmentId: item.departmentId,
              departmentName: workItemTargetName(item, catalogData),
              unitId: String(item.unitId || ""),
              content: item.content,
              deadline: item.deadline,
              status: adminModItemStatus(item, members),
              taskCount: members.length,
            };
          }
          const tasks = tasksByItem.get(String(item._id)) || [];
          return {
            _id: item._id,
            type: assignmentTypeOf(item),
            departmentId: item.departmentId,
            departmentName:
              String((catalogData.departmentMap.get(String(item.departmentId)) as any)?.name || "")
              || "Chưa gán tổ chuyên môn",
            content: item.content,
            deadline: item.deadline,
            status: completionStatus(tasks),
            taskCount: tasks.length,
          };
        });
        const itemIds = new Set(items.map((item: any) => String(item._id)));
        return {
          // Approvers never edit or delete here (no viewer → read-only flags); the creator does.
          ...(await documentView(ctx, document, catalogData, items, {
            personalTasks: [...itemIds].flatMap((id) => tasksByItem.get(id) || []),
          })),
          awaitingMyDecision: canApproveWorkDocument(document, String(access.user._id)),
          canReject:
            canApproveWorkDocument(document, String(access.user._id)) && canRejectWorkDocument(document),
          assignments,
          workStatus: overallCompletionStatus(
            assignments.map((assignment: any) => assignment.status),
          ),
          taskCount: assignments.reduce(
            (total: number, assignment: any) => total + assignment.taskCount,
            0,
          ),
        };
      }),
    );

    if (assignerMode === WORK_ASSIGNER_MODE_ADMIN_MOD) {
      const reviewersOf = await completionReviewers(ctx, catalogData);
      const myWorkItems = [];
      for (const item of activeWorkItems) {
        const document = docsById.get(String(item.documentId));
        if (!document || !isWorkReleased(document)) continue;
        const siblings = activeWorkItems.filter(
          (row: any) => String(row.documentId) === String(item.documentId),
        );
        const excludedIndividuals = individualAssigneeIdsForDocument(siblings, item.documentId);
        const type = assignmentTypeOf(item);
        let members: any[] = [];
        let isMine = false;
        if (type === "individual") {
          members = (item.assigneeUserIds || [])
            .map((id: string) =>
              catalogData.activeUsers.find((user: any) => String(user._id) === String(id)),
            )
            .filter(Boolean);
          isMine = (item.assigneeUserIds || []).some(
            (id: string) => String(id) === String(access.user._id),
          );
        } else {
          members = departmentRosterMembers(item, document, catalogData, excludedIndividuals);
          isMine = members.some((member: any) => String(member._id) === String(access.user._id));
        }
        if (!isMine) continue;
        const myCompletion = completionView(item, String(access.user._id), catalogData);
        myWorkItems.push({
          _id: item._id,
          source: workSourceOf(
            document,
            catalogData.activeUsers.find((user: any) => String(user._id) === String(document.createdBy)),
            catalogData.positions,
          ),
          type,
          content: item.content,
          deadline: item.deadline,
          departmentId: item.departmentId,
          departmentName: workItemTargetName(item, catalogData),
          unitId: String(item.unitId || ""),
          status: userItemStatus(item, String(access.user._id)),
          collectiveStatus: adminModItemStatus(item, members),
          // Văn thư never approve: their work waits for BGH / tổ trưởng / trưởng phòng ban (completionReviewerIds).
          reviewedByLeaders: !reviewersOf(document, item, String(access.user._id)).has(String(document.createdBy)),
          documentId: document._id,
          documentTitle: workListTitle(document),
          documentContent: document.content,
          ...lastEditedView(document, catalogData),
          fileName: document.fileName,
          fileUrl: null,
          privateFile: Boolean(document.driveFileId || document.fileId),
          completion: myCompletion,
          qualityPercent: myCompletion?.qualityPercent ?? null,
          rejectionReason: myCompletion?.status === "rejected" ? myCompletion.rejectionReason : "",
          members: type === "department"
            ? members.map((member: any) => ({
                ...personView(member, catalogData, userItemStatus(item, String(member._id))),
                qualityPercent: completionForUser(item, String(member._id))?.qualityPercent ?? null,
              }))
            : [],
          pendingMembers: type === "department"
            ? members
                .filter((member: any) => {
                  const status = userItemStatus(item, String(member._id));
                  return status === "pending_task" || status === "overdue" || status === "rejected_completion"
                    || status === "pending_completion";
                })
                .map((member: any) => ({
                  ...personView(member, catalogData, userItemStatus(item, String(member._id))),
                  qualityPercent: completionForUser(item, String(member._id))?.qualityPercent ?? null,
                }))
            : [],
        });
      }

      const pendingCompletionReviews = [];
      for (const item of activeWorkItems) {
        const document = docsById.get(String(item.documentId));
        if (!document || !isWorkReleased(document)) continue;
          for (const row of completionsOf(item)) {
            if (row.status !== "pending_approval" || !reviewersOf(document, item, row.userId).has(String(access.user._id))) continue;
            const person = catalogData.activeUsers.find(
              (user: any) => String(user._id) === String(row.userId),
            );
            pendingCompletionReviews.push({
              kind: "work_item",
              workItemId: item._id,
              taskId: null,
              userId: row.userId,
              userName: person?.name || person?.email || "—",
              content: item.content,
              deadline: item.deadline,
              submittedAt: row.submittedAt,
              submittedLate: row.submittedLate,
              note: row.note || "",
          evidenceFileName: row.driveFileId ? row.fileName || "bang-chung" : "",
              type: assignmentTypeOf(item),
              departmentName: workItemTargetName(item, catalogData),
              unitId: String(item.unitId || ""),
            });
          }
      }

      return {
        userId: access.user._id,
        level: access.level,
        isAdmin: access.isAdmin,
        canCreate: canCreateWorkDocuments(access.user.role, access.level) || (await loadUnitLeads(ctx, String(access.user._id))).length > 0,
        assignerMode: WORK_ASSIGNER_MODE_ADMIN_MOD,
        assignableUsers: [],
        approvals: approvalViews.sort(
          (a, b) => Number(b.awaitingMyDecision) - Number(a.awaitingMyDecision)
            || (b.submittedAt || 0) - (a.submittedAt || 0),
        ),
        departmentWorks: [],
        personalTasks: [],
        myTasks: myWorkItems.sort((a, b) => a.deadline.localeCompare(b.deadline)),
        documentTypes: await listActiveDocumentTypes(ctx),
        reviewedCompletions: reviewedCompletionsFor(activeWorkItems, docsById, catalogData, reviewersOf, String(access.user._id)),
        pendingCompletionReviews: pendingCompletionReviews.sort(
          (a, b) => a.deadline.localeCompare(b.deadline) || a.submittedAt - b.submittedAt,
        ),
      };
    }

    // Supervisor mode (legacy)
    const visibleItems = access.level >= 2 && access.level <= 3
      ? activeWorkItems.filter((item: any) => {
          const document = docsById.get(String(item.documentId));
          return (
            document?.status === "approved" &&
            assignmentTypeOf(item) === "department" &&
            String(item.departmentId) === String(access.user.departmentId || "")
          );
        })
      : [];

    const departmentWorkViews = await Promise.all(
      visibleItems.map(async (item: any) => {
        const document = docsById.get(String(item.documentId));
        if (!document) return null;
        return {
          ...(await workItemViewWithContext(
            ctx,
            document,
            item,
            tasksByItem.get(String(item._id)) || [],
            catalogData,
          )),
          canAssign: access.level === 2 || access.level === 3,
        };
      }),
    );

    const personalTaskViews = await Promise.all(
      personalTasks
        .filter((task: any) =>
          task.active &&
          task.assigneeUserIds.some((id: string) => String(id) === String(access.user._id)),
        )
        .map(async (task: any) => {
          const item = activeWorkItems.find(
            (workItem: any) => String(workItem._id) === String(task.workItemId),
          );
          const document = item ? docsById.get(String(item.documentId)) : null;
          if (document && document.status !== "approved") return null;
          const completion = completionView(task, String(access.user._id), catalogData);
          return {
            _id: task._id,
            title: task.title,
            deadline: task.deadline,
            status: taskStatus(task, String(access.user._id)),
            documentId: document?._id ?? null,
            documentTitle: document ? workListTitle(document) : "",
            documentContent: document?.content || "",
            ...lastEditedView(document, catalogData),
            fileName: document?.fileName || "",
            fileUrl: null,
            privateFile: Boolean(document?.driveFileId || document?.fileId),
            departmentName: item
              ? String((catalogData.departmentMap.get(String(item.departmentId)) as any)?.name || "")
              : "",
            completion,
            qualityPercent: completion?.qualityPercent ?? null,
            rejectionReason: completion?.status === "rejected" ? completion.rejectionReason : "",
          };
        }),
    );

    const pendingCompletionReviews = [];
    for (const task of personalTasks.filter((item: any) => item.active)) {
      for (const row of completionsOf(task)) {
        if (row.status !== "pending_approval") continue;
        const target = catalogData.activeUsers.find(
          (user: any) => String(user._id) === String(row.userId),
        );
        const targetLevel = target ? activePositionLevel(target, catalogData.positions) : 0;
        const canReview = (
          access.isAdmin
          && personalTaskInScope(
            access.departmentScope,
            task,
            activeWorkItems,
            docsById,
            usersByIdMap(catalogData.users),
          )
        )
          || (
            (access.level === 2 || access.level === 3) &&
            targetLevel > 0 &&
            targetLevel < access.level &&
            String(target?.departmentId || "") === String(access.user.departmentId || "")
          );
        if (!canReview) continue;
        if (!access.isAdmin && targetLevel >= 2) continue;
        const item = activeWorkItems.find(
          (workItem: any) => String(workItem._id) === String(task.workItemId),
        );
        pendingCompletionReviews.push({
          kind: "personal_task",
          workItemId: item?._id || null,
          taskId: task._id,
          userId: row.userId,
          userName: target?.name || target?.email || "—",
          content: task.title,
          deadline: task.deadline,
          submittedAt: row.submittedAt,
          submittedLate: row.submittedLate,
          note: row.note || "",
          type: "individual",
          departmentName: item
            ? String((catalogData.departmentMap.get(String(item.departmentId)) as any)?.name || "")
            : "",
        });
      }
    }

    return {
      userId: access.user._id,
      level: access.level,
      isAdmin: access.isAdmin,
      assignerMode,
      assignableUsers:
        access.level === 2 || access.level === 3
          ? catalogData.activeUsers
              .filter(
                (user: any) =>
                  isStaffDirectoryUser(user) &&
                  String(user.departmentId || "") === String(access.user.departmentId || "") &&
                  activePositionLevel(user, catalogData.positions) < access.level,
              )
              .map((user: any) => ({
                _id: user._id,
                name: user.name || user.email || "Chưa đặt tên",
                positionName:
                  catalogData.positions.find(
                    (position: any) => String(position._id) === String(user.positionId),
                  )?.name || "Chưa gán chức vụ",
                email: user.email || "",
                level: activePositionLevel(user, catalogData.positions),
              }))
              .sort((a: any, b: any) => b.level - a.level || a.name.localeCompare(b.name, "vi"))
          : [],
      approvals: approvalViews.sort(
        (a, b) => Number(b.awaitingMyDecision) - Number(a.awaitingMyDecision)
          || (b.submittedAt || 0) - (a.submittedAt || 0),
      ),
      departmentWorks: departmentWorkViews.filter(Boolean),
      personalTasks: personalTaskViews.filter(Boolean).sort((a: any, b: any) =>
        a.deadline.localeCompare(b.deadline),
      ),
      myTasks: [],
      documentTypes: await listActiveDocumentTypes(ctx),
      pendingCompletionReviews: pendingCompletionReviews.sort(
        (a, b) => a.deadline.localeCompare(b.deadline) || a.submittedAt - b.submittedAt,
      ),
    };
  },
});

async function workItemViewWithContext(
  ctx: any,
  document: any,
  item: any,
  tasks: any[],
  catalogData: any,
) {
  const department = catalogData.departmentMap.get(String(item.departmentId));
  return {
    _id: item._id,
    documentId: item.documentId,
    content: item.content,
    deadline: item.deadline,
    departmentId: item.departmentId,
    departmentName: department?.name || "Chưa gán tổ chuyên môn",
    status: completionStatus(tasks),
    tasks: tasks.map((task: any) => ({
      _id: task._id,
      title: task.title,
      deadline: task.deadline,
      assigneeUserIds: task.assigneeUserIds,
      assignees: task.assigneeUserIds
        .map((id: string) => catalogData.activeUsers.find((user: any) => String(user._id) === String(id)))
        .filter(Boolean)
        .map((user: any) => ({
          _id: user._id,
          name: user.name || user.email || "Chưa đặt tên",
          email: user.email || "",
          level: activePositionLevel(user, catalogData.positions),
          status: taskStatus(task, String(user._id)),
        })),
      status: taskOverallStatus(task),
    })),
    ...lastEditedView(document, catalogData),
    document: await documentView(ctx, document, catalogData, [item], { personalTasks: tasks }),
  };
}

export const badge = query({
  args: {},
  handler: async (ctx) => {
    const access = await requireWorkAccess(ctx);
    const assignerMode = await getWorkAssignerMode(ctx);
    const visibilityMode = await getWorkVisibilityMode(ctx);
    const canCreate = canCreateWorkDocuments(access.user.role, access.level) || (await loadUnitLeads(ctx, String(access.user._id))).length > 0;
    const [documents, workItems, personalTasks] = await Promise.all([
      ctx.db.query("officeDocuments").collect(),
      ctx.db.query("workItems").collect(),
      ctx.db.query("personalTasks").collect(),
    ]);
    const catalogData = await catalog(ctx);
    const activeDocuments = documents.filter((document: any) => document.active);
    const activeWorkItems = workItems.filter((item: any) => item.active);
    const docsById = new Map(activeDocuments.map((document: any) => [String(document._id), document]));
    const usersById = new Map<string, { status?: string; departmentId?: string }>(
      catalogData.users.map((user: any) => [String(user._id), user]),
    );
    const tasksByItem = new Map<string, any[]>();
    for (const task of personalTasks.filter((item: any) => item.active)) {
      const list = tasksByItem.get(String(task.workItemId)) || [];
      list.push(task);
      tasksByItem.set(String(task.workItemId), list);
    }

    // Documents waiting for this Ban giám hiệu member's approval decision.
    let pendingApprovalCount = access.isAdmin
      ? 0
      : activeDocuments.filter((document: any) =>
          canApproveWorkDocument(document, String(access.user._id)),
        ).length;
    if (assignerMode === WORK_ASSIGNER_MODE_ADMIN_MOD) {
      const reviewersOf = await completionReviewers(ctx, catalogData);
      for (const item of activeWorkItems) {
        const document = docsById.get(String(item.documentId));
        if (!document || !isWorkReleased(document)) continue;
        pendingApprovalCount += completionsOf(item).filter(
          (row: any) => row.status === "pending_approval" && reviewersOf(document, item, row.userId).has(String(access.user._id)),
        ).length;
      }
    } else {
      for (const task of personalTasks.filter((item: any) => item.active)) {
        for (const row of completionsOf(task)) {
          if (row.status !== "pending_approval") continue;
          const target = catalogData.activeUsers.find(
            (user: any) => String(user._id) === String(row.userId),
          );
          const targetLevel = target ? activePositionLevel(target, catalogData.positions) : 0;
          const canReview = (
            access.isAdmin
            && personalTaskInScope(access.departmentScope, task, activeWorkItems, docsById, usersById)
          )
            || (
              (access.level === 2 || access.level === 3) &&
              targetLevel > 0 &&
              targetLevel < access.level &&
              String(target?.departmentId || "") === String(access.user.departmentId || "")
            );
          if (!canReview) continue;
          if (!access.isAdmin && targetLevel >= 2) continue;
          pendingApprovalCount += 1;
        }
      }
    }

    let incompleteMineCount = 0;
    if (assignerMode === WORK_ASSIGNER_MODE_ADMIN_MOD) {
      for (const item of activeWorkItems) {
        const document = docsById.get(String(item.documentId));
        if (!document || !isWorkReleased(document)) continue;
        const siblings = workItemsForDocument(activeWorkItems, item.documentId);
        const excludedIndividuals = individualAssigneeIdsForDocument(siblings, item.documentId);
        if (!isActorAssignedToWorkItem(
          item,
          document,
          String(access.user._id),
          catalogData,
          excludedIndividuals,
        )) continue;
        if (!isWorkStatusCompleted(userItemStatus(item, String(access.user._id)))) {
          incompleteMineCount += 1;
        }
      }
    } else if (access.level === 2 || access.level === 3) {
      incompleteMineCount = activeWorkItems.filter((item: any) => {
        const document = docsById.get(String(item.documentId));
        return (
          document?.status === "approved" &&
          assignmentTypeOf(item) === "department" &&
          String(item.departmentId) === String(access.user.departmentId || "") &&
          !isWorkStatusCompleted(completionStatus(tasksByItem.get(String(item._id)) || []))
        );
      }).length;
    } else {
      incompleteMineCount = personalTasks.filter((task: any) => {
        if (!task.active) return false;
        if (!task.assigneeUserIds.some((id: string) => String(id) === String(access.user._id))) {
          return false;
        }
        return !isWorkStatusCompleted(taskStatus(task, String(access.user._id)));
      }).length;
    }

    let incompleteCreatedCount = 0;
    if (canCreate) {
      for (const document of activeDocuments) {
        // Non-ops creators (incl. Ban giám hiệu, who may see school-wide documents)
        // only count what they created themselves.
        if (!access.isAdmin && String(document.createdBy) !== String(access.user._id)) continue;
        const items = workItemsForDocument(activeWorkItems, document._id);
        if (!isWorkManagementListVisible({
          document,
          items,
          actorUserId: String(access.user._id),
          actorRole: access.user.role,
          actorLevel: access.level,
          actorDepartmentId: String(access.user.departmentId || ""),
          visibilityMode,
          usersById,
          departmentScope: access.departmentScope,
        })) continue;
        if (!isWorkStatusCompleted(managementDocumentWorkStatus(document, items, catalogData))) {
          incompleteCreatedCount += 1;
        }
      }
    }

    return {
      count: workMenuBadgeCount({
        pendingApprovalCount,
        incompleteMineCount,
        incompleteCreatedCount,
      }),
      level: access.level,
      assignerMode,
    };
  },
});
