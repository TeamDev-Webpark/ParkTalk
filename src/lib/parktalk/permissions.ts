import { CONFIGURABLE_ROLES, DEFAULT_PERMISSIONS, LEGACY_BOARD_ACTIONS, LOCKED_SYSTEM_PERMISSIONS, PROJECT_ROLE_ACTIONS, PROJECT_ROLE_LABEL, ROLE_LABEL, STAGE, SYSTEM_ACTIONS } from "./constants.js";
import type { Action, Board, BoardAction, Database, Project, ProjectAction, ProjectRole, Role, Settings, SystemAction, Task, TaskStatus, User } from "./types.js";

export const BOARD_ACTIONS: readonly BoardAction[] = [
  "createTask", "editOthersTask", "assignTask", "selfAssign", "updateOwnTask", "changeDueDate", "reviewClose",
];

export function isBoardAction(action: Action): action is BoardAction {
  return BOARD_ACTIONS.some((boardAction) => boardAction === action);
}

export function isSystemAction(action: string): action is SystemAction {
  return SYSTEM_ACTIONS.some((systemAction) => systemAction === action);
}

/** A fresh board's permissions: every board action written out, so later defaults never leak in. */
export function defaultBoardPermissions(): NonNullable<Board["permissions"]> {
  return Object.fromEntries(Object.entries(DEFAULT_PERMISSIONS).map(([role, actions]) =>
    [role, Object.fromEntries(BOARD_ACTIONS.map((action) => [action, actions[action]]))],
  )) as NonNullable<Board["permissions"]>;
}

/** The locked value of a system cell, if the page may not change it. */
export function lockedSystemPermission(role: Role, action: SystemAction) {
  return LOCKED_SYSTEM_PERMISSIONS[role]?.[action];
}

/** What an account role is allowed at system level: Super Admin always, locked cells as locked, otherwise the saved setting (absent = denied). */
export function systemPermission(permissions: Settings["permissions"], role: Role, action: SystemAction) {
  if (role === "super_admin") return true;
  return lockedSystemPermission(role, action)?.value ?? permissions[role]?.[action] ?? false;
}

/**
 * A short, order-independent fingerprint of the system matrix. The permissions
 * page sends the one it was edited against, so a save over someone else's
 * newer change is refused instead of silently overwriting it.
 */
export function permissionsVersion(permissions: Settings["permissions"]) {
  return CONFIGURABLE_ROLES.flatMap((role) => SYSTEM_ACTIONS.map((action) => (systemPermission(permissions, role, action) ? "1" : "0"))).join("");
}

// ─── project roles ────────────────────────────────────────────────────────────

const PROJECT_ROLE_RANK: Record<ProjectRole, number> = { viewer: 0, member: 1, leader: 2, manager: 3 };

/**
 * What a user may do inside a project. It follows the project role only — the
 * account role decides nothing here except through Super Admin. The owner alone
 * (or Super Admin) transfers or deletes the project.
 */
export function canInProject(user: User | null, project: Project | undefined, action: ProjectAction): boolean {
  if (!user?.active || !project) return false;
  if (user.role === "super_admin") return true;
  if (action === "transferOwnership" || action === "deleteProject") return project.ownerId === user.id && isMember(project, user.id);
  const role = projectRoleOf(project, user.id);
  return !!role && PROJECT_ROLE_ACTIONS[role].includes(action);
}

export function canManageBoardPermissions(user: User | null, project: Project) {
  return canInProject(user, project, "configureBoards");
}

export function canDeleteProject(user: User | null, project: Project) {
  return canInProject(user, project, "deleteProject");
}

/** Managers whose account is still open — the people who can run the project. */
export function activeManagers(db: Database, project: Project) {
  return project.members.filter((m) => m.projectRole === "manager" && db.users.some((u) => u.id === m.userId && u.active));
}

/** The project roles `user` may hand out (or take away) in `project`. */
export function assignableProjectRoles(user: User | null, project: Project): ProjectRole[] {
  if (!user?.active) return [];
  if (user.role === "super_admin" || projectRoleOf(project, user.id) === "manager") return ["manager", "leader", "member", "viewer"];
  return canInProject(user, project, "manageMembers") ? ["member", "viewer"] : [];
}

/**
 * Why `actor` may not move `targetId` from `from` to `to` in `project`
 * (`null` = not a member / removed), or null when the change is allowed.
 * One rule set for invite, role change and removal, so none of them can be
 * used to get around another.
 */
export function projectRoleChangeDenied(db: Database, actor: User | null, project: Project, targetId: string, from: ProjectRole | null, to: ProjectRole | null): string | null {
  if (!actor?.active) return "กรุณาเข้าสู่ระบบ";
  if (from === to) return null;
  const allowed = assignableProjectRoles(actor, project);
  for (const role of [from, to]) {
    if (role && !allowed.includes(role)) {
      return allowed.length
        ? `บทบาท${PROJECT_ROLE_LABEL[role]}ปรับได้เฉพาะผู้ดูแลโครงการ`
        : "คุณไม่มีสิทธิ์จัดการสมาชิกในโครงการนี้";
    }
  }
  if (targetId === actor.id && actor.role !== "super_admin") return "ไม่สามารถปรับบทบาทของตนเองได้";
  const target = db.users.find((u) => u.id === targetId);
  if (to && (!target?.active || target.role === "super_admin")) return "เลือกได้เฉพาะบัญชีที่เปิดใช้งานและไม่มีบทบาท Super Admin";
  if (targetId === project.ownerId && to !== "manager") return "เจ้าของโครงการต้องเป็นผู้ดูแลโครงการเสมอ — โอนความเป็นเจ้าของก่อน";
  if (to === "manager" && target && !systemPermission(db.settings.permissions, target.role, "leadProjects")) {
    return `บัญชี ${ROLE_LABEL[target.role]} ยังไม่ได้รับสิทธิ์เป็นผู้ดูแลโครงการ (ตั้งได้ที่หน้าสิทธิ์ระดับระบบ)`;
  }
  if (from === "manager" && to !== "manager" && !activeManagers(db, project).some((m) => m.userId !== targetId)) {
    return "โครงการต้องมีผู้ดูแลโครงการอย่างน้อย 1 คน — แต่งตั้งคนอื่นก่อน";
  }
  return null;
}

/** Highest project role a user may hold, given their account role. */
export function projectRoleCeiling(db: Database, role: Role): ProjectRole {
  return systemPermission(db.settings.permissions, role, "leadProjects") ? "manager" : "leader";
}

export function outranks(a: ProjectRole, b: ProjectRole) {
  return PROJECT_ROLE_RANK[a] > PROJECT_ROLE_RANK[b];
}

/**
 * What changing `userId`'s account role to `role` does to their projects: the
 * manager seats they lose (they stay on as leader), and what blocks the change.
 */
export function accountRoleChangeImpact(db: Database, userId: string, role: Role) {
  const user = db.users.find((u) => u.id === userId);
  const demoted: Project[] = [];
  const blockers: string[] = [];
  if (!user || user.role === role) return { demoted, blockers, leaves: [] as Project[] };
  const memberOf = db.projects.filter((p) => isMember(p, userId));
  if (role === "super_admin") return { demoted, blockers, leaves: memberOf };
  for (const project of db.projects) {
    if (project.ownerId === userId && role !== "project_manager") blockers.push(`เป็นเจ้าของโครงการ "${project.name}" — โอนความเป็นเจ้าของก่อน`);
  }
  if (projectRoleCeiling(db, role) !== "manager") {
    for (const project of memberOf) {
      if (projectRoleOf(project, userId) !== "manager" || project.ownerId === userId) continue;
      if (!activeManagers(db, project).some((m) => m.userId !== userId)) {
        blockers.push(`เป็นผู้ดูแลคนเดียวของ "${project.name}" — แต่งตั้งผู้ดูแลคนอื่นก่อน`);
      } else {
        demoted.push(project);
      }
    }
  }
  return { demoted, blockers, leaves: [] as Project[] };
}

/** Why an account may not be closed, or null. Closing the owner would leave projects nobody can transfer. */
export function deactivateBlocker(db: Database, userId: string): string | null {
  const owned = db.projects.filter((p) => p.ownerId === userId);
  if (owned.length) return `เป็นเจ้าของโครงการ ${owned.map((p) => `"${p.name}"`).join(", ")} — โอนความเป็นเจ้าของก่อน`;
  const sole = db.projects.filter((p) => projectRoleOf(p, userId) === "manager" && !activeManagers(db, p).some((m) => m.userId !== userId));
  if (sole.length) return `เป็นผู้ดูแลคนเดียวของ ${sole.map((p) => `"${p.name}"`).join(", ")} — แต่งตั้งผู้ดูแลคนอื่นก่อน`;
  return null;
}

export class PermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermissionError";
  }
}

export function isMember(project: Project | undefined, userId: string) {
  return !!project?.members.some((m) => m.userId === userId);
}

/** A member who works in the project — everyone but a viewer, who only reads. */
export function takesPart(project: Project | undefined, userId: string) {
  const role = projectRoleOf(project, userId);
  return !!role && role !== "viewer";
}

/** The members who can hold, review or join work: viewers are left out of every picker. */
export function workingMembers(project: Project) {
  return project.members.filter((m) => m.projectRole !== "viewer");
}

export function projectRoleOf(project: Project | undefined, userId: string) {
  return project?.members.find((m) => m.userId === userId)?.projectRole ?? null;
}

/**
 * Account permissions. Board actions are scoped to projects the user belongs to
 * (Super Admin acts everywhere); system actions do not depend on a project.
 * What happens to a project itself is `canInProject`.
 */
export function can(db: Database, user: User | null, action: Action, project?: Project, boardId?: string): boolean {
  if (!user || !user.active) return false;
  if (action === "manageUsers") return user.role === "super_admin";
  if (isBoardAction(action)) {
    return (project ? [project] : db.projects).some((p) =>
      (user.role === "super_admin" || takesPart(p, user.id)) &&
      p.boards.some((board) => (boardId === undefined || board.id === boardId) &&
        boardPermission(board, user.role, action)),
    );
  }
  return systemPermission(db.settings.permissions, user.role, action);
}

export function boardPermission(board: Board, role: User["role"], action: BoardAction) {
  if (role === "super_admin") return true;
  const saved = board.permissions?.[role]?.[action];
  if (saved !== undefined) return saved;
  return LEGACY_BOARD_ACTIONS.includes(action) ? DEFAULT_PERMISSIONS[role][action] : false;
}

export function canViewProject(db: Database, user: User | null, project: Project) {
  if (!user) return false;
  if (user.role === "super_admin" || isMember(project, user.id)) return true;
  return !project.private && can(db, user, "viewAllProjects");
}

/** Whether `user` sees `project`, and the one reason that decides it — for the admin's "ดูสิทธิ์ในมุมผู้ใช้" page. */
export function projectAccess(db: Database, user: User, project: Project): { visible: boolean; reason: string } {
  if (!user.active) return { visible: false, reason: "ปิดบัญชี" };
  if (user.role === "super_admin") return { visible: true, reason: "Super Admin เห็นทุกโครงการ" };
  const role = projectRoleOf(project, user.id);
  if (role) return { visible: true, reason: `เป็น${PROJECT_ROLE_LABEL[role]}ของโครงการ${role === "viewer" ? " — อ่านอย่างเดียว" : ""}` };
  if (project.private) return { visible: false, reason: "โครงการส่วนตัว และไม่ได้เป็นสมาชิก" };
  if (systemPermission(db.settings.permissions, user.role, "viewAllProjects")) return { visible: true, reason: "มีสิทธิ์ดูทุก Project — อ่านอย่างเดียว" };
  return { visible: false, reason: "ไม่ได้เป็นสมาชิก" };
}

export function visibleProjects(db: Database, user: User | null) {
  return db.projects.filter((p) => canViewProject(db, user, p));
}

export function isInvolved(task: Task, userId: string) {
  return task.assigneeId === userId || task.collaboratorIds.includes(userId);
}

export function canEditTask(db: Database, user: User | null, task: Task) {
  const project = db.projects.find((p) => p.id === task.projectId);
  if (!user || !project) return false;
  if (can(db, user, "editOthersTask", project, task.boardId)) return true;
  return (isInvolved(task, user.id) || task.createdBy === user.id) && can(db, user, "updateOwnTask", project, task.boardId);
}

export function canDeleteTask(db: Database, user: User | null, project: Project, task: Task) {
  return can(db, user, "editOthersTask", project, task.boardId) ||
    (task.createdBy === user?.id && can(db, user, "updateOwnTask", project, task.boardId));
}

export function canReview(db: Database, user: User | null, task: Task) {
  if (!user?.active) return false;
  const project = db.projects.find((p) => p.id === task.projectId);
  if (!project?.boards.some((board) => board.id === task.boardId)) return false;
  if (task.reviewerId === user.id && takesPart(project, user.id)) return true;
  return can(db, user, "reviewClose", project, task.boardId);
}

export type MoveKind = "none" | "reorder" | "move" | "approve" | "revision";

/** What a move from the task's list to `to` means in the review workflow. */
export function moveKind(task: Task, to: TaskStatus): MoveKind {
  if (task.status === to) return "reorder";
  const target = STAGE[to];
  if (task.status === "review" && target !== undefined) {
    return target > STAGE.review! ? "approve" : "revision";
  }
  return "move";
}

/** Returns null when allowed, or a reason (Thai) when the move is refused. */
export function moveDeniedReason(db: Database, user: User | null, task: Task, to: TaskStatus): string | null {
  if (!user) return "กรุณาเข้าสู่ระบบ";
  const project = db.projects.find((p) => p.id === task.projectId);
  if (!project || !canViewProject(db, user, project)) return "คุณไม่ได้อยู่ในโครงการนี้";
  const kind = moveKind(task, to);

  if (kind === "reorder") return canEditTask(db, user, task) ? null : "คุณไม่มีสิทธิ์จัดลำดับงานนี้";

  // Leaving Review is the reviewer's decision (pass → forward, fail → back with a reason).
  if (task.status === "review") {
    if (!canReview(db, user, task)) return "งานที่รอตรวจ ย้ายได้เฉพาะผู้ตรวจรับหรือหัวหน้าทีม";
    if (kind === "approve" && task.assigneeId === user.id && user.role !== "super_admin") {
      return "ผู้รับผิดชอบตรวจรับงานของตนเองไม่ได้";
    }
    return null;
  }
  if (task.status === "done") {
    return canReview(db, user, task) ? null : "งานที่ปิดแล้วเปิดใหม่ได้เฉพาะผู้ตรวจรับหรือหัวหน้าทีม";
  }
  if (to === "review" && !task.assigneeId) return "ต้องมีผู้รับผิดชอบก่อนส่งตรวจ";

  const target = STAGE[to];
  const passedReview = !task.reviewerId || !!task.approvedAt;
  if (target !== undefined && target > STAGE.review! && !passedReview) {
    return "งานที่ต้องตรวจรับต้องผ่าน Review ก่อน";
  }
  if (to === "done" && !canReview(db, user, task)) {
    return "ปิดงาน (Done) ได้เฉพาะผู้ตรวจรับหรือหัวหน้าทีม";
  }
  if (canEditTask(db, user, task)) return null;
  return "คุณไม่มีสิทธิ์ย้ายงานของผู้อื่น";
}

/**
 * Why an account cannot be deleted outright, or null when nothing refers to it.
 * An account with work history is closed instead, so tasks, comments and the
 * audit log keep naming who did what.
 */
export function userDeleteBlocker(d: Database, userId: string): string | null {
  if (d.projects.some((p) => p.ownerId === userId)) return "เป็นเจ้าของโครงการ";
  if (d.projects.some((p) => p.members.some((m) => m.userId === userId))) return "เป็นสมาชิกโครงการ";
  for (const t of d.tasks) {
    if (t.createdBy === userId || t.assigneeId === userId || t.reviewerId === userId || t.collaboratorIds.includes(userId)) return "มีงานที่เกี่ยวข้อง";
    if (t.comments.some((c) => c.userId === userId)) return "มีคอมเมนต์ในงาน";
    if (t.attachments.some((a) => a.addedBy === userId)) return "มีไฟล์แนบในงาน";
    if (t.activity.some((a) => a.userId === userId)) return "มีประวัติในงาน";
  }
  // What the owner did to their own account (sign-up, profile, password) is not work history.
  if (d.auditLogs.some((l) => l.userId === userId && !isOwnAccountLog(l, userId))) return "มีรายการใน Audit Log ที่ทำโดยบัญชีนี้";
  return null;
}

export function isOwnAccountLog(log: { userId: string | null; entity: string; entityId: string }, userId: string) {
  return log.entity === "user" && log.entityId === userId && log.userId === userId;
}

/** The name in a "delete user" audit entry, so entries the deleted owner made can still name them. */
export function deletedUserName(logs: readonly { action: string; entity: string; entityId: string; detail: string }[], userId: string) {
  const entry = logs.find((l) => l.action === "delete" && l.entity === "user" && l.entityId === userId);
  return entry?.detail.match(/^ลบบัญชี (.+?) </)?.[1] ?? null;
}
