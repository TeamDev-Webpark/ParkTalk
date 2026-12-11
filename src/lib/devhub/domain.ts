import { CREATABLE_STATUSES, IMAGE_ATTACHMENT_EXTENSION, LIST_COLOR_PATTERN, STAGE, STATUS_LABEL, STATUS_ORDER, UNTIMED_STATUSES } from "./constants.js";
import {
  PermissionError,
  accountRoleChangeImpact,
  can,
  canDeleteProject,
  canInProject,
  canDeleteTask,
  canEditTask,
  canManageBoardPermissions,
  canReview,
  canViewProject,
  deactivateBlocker,
  defaultBoardPermissions,
  isBoardAction,
  isInvolved,
  isMember,
  takesPart,
  isSystemAction,
  lockedSystemPermission,
  moveDeniedReason,
  moveKind,
  permissionsVersion,
  projectRoleChangeDenied,
  systemPermission,
  userDeleteBlocker,
} from "./permissions.js";
import { HOUR, fmtDateTime } from "./time.js";
import type {
  Action,
  AuditLog,
  BoardAction,
  Database,
  NotificationType,
  Priority,
  Project,
  ProjectMember,
  Recurrence,
  Role,
  Settings,
  SystemAction,
  Task,
  TaskStatus,
  User,
} from "./types.js";

const uid = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const nowIso = () => new Date().toISOString();

function requirePerm(d: Database, user: User, action: Action, project?: Project, boardId?: string) {
  if (!can(d, user, action, project, boardId)) {
    throw new PermissionError("คุณไม่มีสิทธิ์ทำรายการนี้");
  }
}

function findTask(d: Database, id: string) {
  const t = d.tasks.find((x) => x.id === id);
  if (!t) throw new Error("ไม่พบงาน");
  return t;
}

function nextTaskId(db: Database, project: Project) {
  let counter = db.counters[project.id] ?? 0;
  let id: string;
  do {
    id = `${project.key}-${++counter}`;
  } while (db.tasks.some((task) => task.id === id));
  db.counters[project.id] = counter;
  return id;
}

function findProject(d: Database, id: string) {
  const p = d.projects.find((x) => x.id === id);
  if (!p) throw new Error("ไม่พบโครงการ");
  return p;
}

function validateParticipants(db: Database, project: Project, ids: (string | null | undefined)[]) {
  for (const id of ids) {
    if (id && (!takesPart(project, id) || !db.users.some((user) => user.id === id && user.active))) {
      throw new Error("ผู้รับผิดชอบ ผู้ตรวจรับ และผู้ร่วมงานต้องเป็นสมาชิกที่ใช้งานอยู่ในโครงการ");
    }
  }
}

/** A task may not be due before it starts. */
function ensureTaskDates(startDate: string | null | undefined, dueDate: string) {
  if (startDate && Date.parse(startDate) > Date.parse(dueDate)) throw new Error("วันเริ่มงานต้องไม่หลังกำหนดส่ง");
}

/** Project owners are active Project Managers or Super Admins, as in the create-project form. */
function ensureProjectOwner(d: Database, ownerId: string) {
  const owner = d.users.find((u) => u.id === ownerId && u.active);
  if (!owner || (owner.role !== "project_manager" && owner.role !== "super_admin")) {
    throw new Error("เจ้าของโครงการต้องเป็น Project Manager หรือ Super Admin ที่ใช้งานอยู่");
  }
}

/** The assignee may not also be the reviewer — nobody signs off their own work. */
function ensureNotSelfReview(assigneeId: string | null | undefined, reviewerId: string | null | undefined) {
  if (assigneeId && assigneeId === reviewerId) throw new Error("ผู้ตรวจรับต้องไม่ใช่คนเดียวกับผู้รับผิดชอบ");
}

/**
 * Users whose "@Full Name" appears in `body` as a whole mention. Longer names are
 * matched first and claim their text, so "@Ann Lee" does not also mention "Ann",
 * and "@Anna" does not mention "Ann".
 */
export function mentionedUsers<U extends { id: string; name: string }>(body: string, users: readonly U[]): U[] {
  const claimed: [number, number][] = [];
  const found: U[] = [];
  for (const user of [...users].sort((a, b) => b.name.length - a.name.length)) {
    const tag = `@${user.name}`;
    if (!user.name.trim()) continue;
    for (let at = body.indexOf(tag); at !== -1; at = body.indexOf(tag, at + 1)) {
      const end = at + tag.length;
      // Same boundaries as the comment highlighter: not inside a word or an e-mail address.
      if (at > 0 && /[\p{L}\p{N}_@]/u.test(body[at - 1])) continue;
      if (/^[\p{L}\p{M}\p{N}_]/u.test(body.slice(end, end + 1))) continue;
      if (claimed.some(([start, stop]) => at < stop && end > start)) continue;
      claimed.push([at, end]);
      if (!found.includes(user)) found.push(user);
    }
  }
  return found;
}

function nameOf(d: Database, userId: string | null) {
  if (!userId) return "ไม่มี";
  return d.users.find((u) => u.id === userId)?.name ?? userId;
}

function audit(
  d: Database,
  userId: string | null,
  action: string,
  entity: AuditLog["entity"],
  entityId: string,
  detail: string,
) {
  d.auditLogs.unshift({ id: uid("L"), userId, action, entity, entityId, detail, createdAt: nowIso() });
}

function activity(task: Task, userId: string, text: string) {
  task.activity.unshift({ id: uid("A"), userId, text, createdAt: nowIso() });
  task.updatedAt = nowIso();
}

/**
 * In-app + email notification. `dedupKey` stops the same event being sent twice
 * (planning doc: ป้องกัน Email ซ้ำในเหตุการณ์เดียวกัน).
 */
function notify(
  d: Database,
  userId: string | null | undefined,
  type: NotificationType,
  title: string,
  body: string,
  taskId: string | null,
  dedupKey?: string,
) {
  if (!userId) return;
  const user = d.users.find((u) => u.id === userId);
  if (!user || !user.active) return;
  if (dedupKey) {
    const key = `${dedupKey}:${userId}`;
    if (d.sentKeys.includes(key)) return;
    d.sentKeys.push(key);
  }
  const createdAt = nowIso();
  d.notifications.unshift({ id: uid("N"), userId, type, title, body, taskId, createdAt, read: false });
  if (d.settings.emailEnabled) {
    d.emails.unshift({
      id: uid("E"),
      to: user.email,
      toUserId: user.id,
      subject: `[Devhub] ${title}`,
      body: `เรียน ${user.name}\n\n${body}${taskId ? `\n\nเปิดงาน: /tasks/${taskId}` : ""}\n\n— Devhub`,
      createdAt,
      status: "queued",
      sentAt: null,
    });
  }
}

function leadersOf(project: Project) {
  return project.members.filter((m) => m.projectRole === "manager" || m.projectRole === "leader").map((m) => m.userId);
}

export interface TaskInput {
  listId?: string;
  projectId: string;
  boardId: string;
  title: string;
  description: string;
  priority: Priority;
  dueDate: string;
  startDate?: string | null;
  assigneeId?: string | null;
  collaboratorIds?: string[];
  reviewerId?: string | null;
  openForClaim?: boolean;
  recurrence?: Recurrence;
  /** list to start in; defaults to To Do when assigned, otherwise Open */
  status?: TaskStatus;
  labels?: string[];
}

export type TaskPatch = Partial<
  Pick<Task, "title" | "description" | "priority" | "boardId" | "reviewerId" | "collaboratorIds" | "startDate" | "openForClaim" | "recurrence" | "labels">
>;

export interface ProjectInput {
  name: string;
  key: string;
  description: string;
  ownerId: string;
}

export interface UserInput {
  name: string;
  email: string;
  role: Role;
  department: string;
  password: string;
}

// ─── deadline monitor ───────────────────────────────────────────────────────
/**
 * Checks every open task for due-soon / overdue and escalates to leaders.
 * Pure on the passed database so it can be unit-tested; dedup keys make it
 * safe to run as often as you like. Runs regardless of who is logged in.
 */
export function runDeadlineCheckOn(d: Database, now = Date.now()) {
  const s = d.settings;
  for (const task of d.tasks) {
    if (UNTIMED_STATUSES.includes(task.status) || !task.assigneeId) continue;
    const due = new Date(task.dueDate).getTime();
    const left = due - now;
    if (left > 0) {
      const hits = [...s.reminderHours].sort((a, b) => a - b).filter((h) => left <= h * HOUR);
      if (hits.length) {
        const h = hits[0];
        notify(d, task.assigneeId, "due_soon", `งาน ${task.id} ใกล้ครบกำหนด`, `"${task.title}" ครบกำหนด ${fmtDateTime(task.dueDate)} (ภายใน ${h} ชม.)`, task.id, `due_soon:${task.id}:${task.dueDate}:${h}`);
      }
      continue;
    }
    const overdueMs = now - due;
    const bucket = Math.floor(overdueMs / (Math.max(1, s.overdueRepeatHours) * HOUR));
    notify(d, task.assigneeId, "overdue", `งาน ${task.id} เลยกำหนดส่ง`, `"${task.title}" เลยกำหนด ${fmtDateTime(task.dueDate)} แล้ว กรุณาอัปเดตความคืบหน้า`, task.id, `overdue:${task.id}:${task.dueDate}:${bucket}`);
    if (overdueMs >= s.escalateAfterHours * HOUR) {
      const project = d.projects.find((p) => p.id === task.projectId);
      if (project) {
        leadersOf(project).forEach((l) =>
          notify(d, l, "overdue_escalation", `งาน ${task.id} เลยกำหนดเกิน ${s.escalateAfterHours} ชม.`, `"${task.title}" ของ ${nameOf(d, task.assigneeId)} เลยกำหนด ${fmtDateTime(task.dueDate)}`, task.id, `escalate:${task.id}:${task.dueDate}`),
        );
      }
    }
  }

}

export function createActions(db: Database, sessionUserId: string, credentials: { hash(password: string): string; verify(password: string, hash: string): boolean }) {
  function actor(d: Database): User {
    const user = d.users.find((entry) => entry.id === sessionUserId && entry.active);
    if (!user) throw new PermissionError("กรุณาเข้าสู่ระบบ");
    return user;
  }

  function commit<T>(mutator: (data: Database) => T): T {
    return mutator(db);
  }

  /** Appends to the end of a list unless `beforeId` names the card to sit above. */
  function placeInList(d: Database, task: Task, beforeId: string | null | undefined) {
    const siblings = d.tasks
      .filter((t) => t.projectId === task.projectId && t.listId === task.listId &&
        (task.listId || t.status === task.status) && t.id !== task.id)
      .sort((a, b) => a.order - b.order);
    const at = beforeId ? siblings.findIndex((t) => t.id === beforeId) : -1;
    siblings.splice(at === -1 ? siblings.length : at, 0, task);
    siblings.forEach((t, i) => (t.order = i));
  }

  function createTask(input: TaskInput): Task {
    return commit((d) => {
      const user = actor(d);
      const project = findProject(d, input.projectId);
      const board = project.boards.find((entry) => entry.id === input.boardId);
      if (!board) throw new Error("ไม่พบ Board");
      if (input.listId && !board.lists?.some((list) => list.id === input.listId)) throw new Error("ไม่พบลิสต์ในบอร์ดนี้");
      requirePerm(d, user, "createTask", project, input.boardId);
      if (!input.title.trim()) throw new Error("กรุณาระบุชื่องาน");
      if (!input.dueDate) throw new Error("กรุณาระบุ Due Date");
      ensureTaskDates(input.startDate, input.dueDate);
      if (input.assigneeId && input.assigneeId !== user.id) requirePerm(d, user, "assignTask", project, input.boardId);
      validateParticipants(d, project, [input.assigneeId, input.reviewerId, ...(input.collaboratorIds ?? [])]);
      ensureNotSelfReview(input.assigneeId, input.reviewerId);
      const status = input.status ?? (input.assigneeId ? "todo" : "open");
      if (!CREATABLE_STATUSES.includes(status)) throw new Error(`สร้างการ์ดใหม่ใน ${STATUS_LABEL[status]} ไม่ได้ — งานต้องผ่าน Review ก่อน`);

      const id = nextTaskId(d, project);
      const now = nowIso();
      const task: Task = {
        id,
        projectId: project.id,
        boardId: input.boardId,
        listId: input.listId,
        title: input.title.trim(),
        description: input.description.trim(),
        priority: input.priority,
        status,
        assigneeId: input.assigneeId ?? null,
        collaboratorIds: input.collaboratorIds ?? [],
        reviewerId: input.reviewerId ?? null,
        openForClaim: !input.assigneeId && !!input.openForClaim,
        startDate: input.startDate ?? null,
        dueDate: input.dueDate,
        recurrence: input.recurrence ?? "none",
        labels: input.labels ?? [],
        order: 0,
        approvedAt: null,
        inRevision: false,
        checklist: [],
        attachments: [],
        comments: [],
      coverAttachmentId: undefined,
        activity: [],
        revisionCount: 0,
        createdBy: user.id,
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      };
      activity(task, user.id, `สร้างการ์ดใน ${STATUS_LABEL[status]}`);
      d.tasks.push(task);
      placeInList(d, task, null);
      audit(d, user.id, "create", "task", id, `สร้างงาน "${task.title}"`);
      if (task.assigneeId && task.assigneeId !== user.id) {
        notify(d, task.assigneeId, "assigned", `ได้รับมอบหมายงาน ${id}`, `${user.name} มอบหมายงาน "${task.title}" ให้คุณ\nกำหนดส่ง: ${fmtDateTime(task.dueDate)}`, id, `assigned:${id}:${task.assigneeId}:${now}`);
      }
      task.collaboratorIds.forEach((c) =>
        notify(d, c, "assigned", `ถูกเพิ่มเป็นผู้ร่วมงาน ${id}`, `${user.name} เพิ่มคุณเป็นผู้ร่วมงานใน "${task.title}"`, id),
      );
      return task;
    });
  }

  function updateTask(id: string, patch: TaskPatch) {
    commit((d) => {
      const user = actor(d);
      const task = findTask(d, id);
      if (!canEditTask(d, user, task)) throw new PermissionError("คุณไม่มีสิทธิ์แก้ไขงานนี้");
      const project = findProject(d, task.projectId);
      const destination = patch.boardId ?? task.boardId;
      if (destination !== task.boardId) {
        requirePerm(d, user, "createTask", project, destination);
      }
      if (("reviewerId" in patch || "collaboratorIds" in patch) &&
        (!can(d, user, "assignTask", project, task.boardId) || !can(d, user, "assignTask", project, destination))) {
        throw new PermissionError("เปลี่ยนผู้ตรวจรับ/ผู้ร่วมงานได้เฉพาะผู้มีสิทธิ์มอบหมายงาน");
      }
      validateParticipants(d, project, [patch.reviewerId, ...(patch.collaboratorIds ?? [])]);
      if ("reviewerId" in patch) ensureNotSelfReview(task.assigneeId, patch.reviewerId);
      if ("startDate" in patch) ensureTaskDates(patch.startDate, task.dueDate);
      const changes: string[] = [];
      (Object.keys(patch) as (keyof TaskPatch)[]).forEach((k) => {
        if (JSON.stringify(task[k]) !== JSON.stringify(patch[k])) changes.push(k);
      });
      if (!changes.length) return;
      const addedCollaborators = (patch.collaboratorIds ?? []).filter((c) => !task.collaboratorIds.includes(c));
      Object.assign(task, patch);
      if (changes.includes("boardId")) {
        task.listId = undefined;
        placeInList(d, task, null);
      }
      if (task.title.trim() === "") throw new Error("กรุณาระบุชื่องาน");
      activity(task, user.id, `แก้ไข ${changes.join(", ")}`);
      audit(d, user.id, "update", "task", id, `แก้ไข ${changes.join(", ")}`);
      addedCollaborators.forEach((c) =>
        notify(d, c, "assigned", `ถูกเพิ่มเป็นผู้ร่วมงาน ${id}`, `${user.name} เพิ่มคุณเป็นผู้ร่วมงานใน "${task.title}"`, id),
      );
    });
  }

  function deleteTask(id: string) {
    commit((d) => {
      const user = actor(d);
      const task = findTask(d, id);
      const project = findProject(d, task.projectId);
      if (!canDeleteTask(d, user, project, task)) {
        throw new PermissionError("คุณไม่มีสิทธิ์ลบงานนี้");
      }
      d.tasks = d.tasks.filter((t) => t.id !== id);
      d.notifications.forEach((notice) => { if (notice.taskId === id) notice.taskId = null; });
      audit(d, user.id, "delete", "task", id, `ลบงาน "${task.title}"`);
    });
  }

  /** Push: a leader assigns or reassigns, with a reason; old and new assignee are told. */
  function assignTask(id: string, assigneeId: string | null, reason: string) {
    commit((d) => {
      const user = actor(d);
      const task = findTask(d, id);
      const project = findProject(d, task.projectId);
      requirePerm(d, user, "assignTask", project, task.boardId);
      const previous = task.assigneeId;
      if (previous === assigneeId) return;
      if (assigneeId && (!takesPart(project, assigneeId) || !d.users.some((entry) => entry.id === assigneeId && entry.active))) {
        throw new Error("ผู้รับงานต้องเป็นสมาชิกที่ใช้งานอยู่ในโครงการ");
      }
      ensureNotSelfReview(assigneeId, task.reviewerId);
      if (previous && !reason.trim()) throw new Error("กรุณาระบุเหตุผลในการโยกย้ายงาน");
      task.assigneeId = assigneeId;
      task.openForClaim = false;
      if (assigneeId && task.status === "open") {
        task.status = "todo";
        placeInList(d, task, null);
      }
      const text = previous
        ? `โยกย้ายงานจาก ${nameOf(d, previous)} → ${nameOf(d, assigneeId)}${reason ? ` (เหตุผล: ${reason})` : ""}`
        : `มอบหมายงานให้ ${nameOf(d, assigneeId)}`;
      activity(task, user.id, text);
      audit(d, user.id, previous ? "reassign" : "assign", "task", id, text);
      const stamp = nowIso();
      if (assigneeId) {
        notify(d, assigneeId, previous ? "reassigned" : "assigned", `ได้รับมอบหมายงาน ${id}`, `${user.name} มอบหมายงาน "${task.title}" ให้คุณ\nกำหนดส่ง: ${fmtDateTime(task.dueDate)}${reason ? `\nเหตุผล: ${reason}` : ""}`, id, `assigned:${id}:${assigneeId}:${stamp}`);
      }
      if (previous) {
        notify(d, previous, "reassigned", `งาน ${id} ถูกโยกย้าย`, `${user.name} โยกย้ายงาน "${task.title}" ไปให้ ${nameOf(d, assigneeId)}${reason ? `\nเหตุผล: ${reason}` : ""}`, id, `unassigned:${id}:${previous}:${stamp}`);
      }
    });
  }

  /** Pull: a member claims a task that is open for claiming. */
  function claimTask(id: string) {
    commit((d) => {
      const user = actor(d);
      const task = findTask(d, id);
      const project = findProject(d, task.projectId);
      requirePerm(d, user, "selfAssign", project, task.boardId);
      if (task.assigneeId) throw new Error("งานนี้มีผู้รับผิดชอบแล้ว");
      if (!task.openForClaim) throw new Error("งานนี้ไม่ได้เปิดให้รับเอง");
      if (task.reviewerId === user.id) throw new Error("คุณเป็นผู้ตรวจรับของงานนี้ จึงรับงานเองไม่ได้");
      task.assigneeId = user.id;
      task.openForClaim = false;
      if (task.status === "open") {
        task.status = "todo";
        placeInList(d, task, null);
      }
      activity(task, user.id, "รับงานด้วยตนเอง");
      audit(d, user.id, "claim", "task", id, `${user.name} รับงานด้วยตนเอง`);
      leadersOf(project).forEach((l) =>
        l !== user.id && notify(d, l, "claimed", `${user.name} รับงาน ${id}`, `"${task.title}" ถูกรับโดย ${user.name}`, id),
      );
    });
  }

  function changeDueDate(id: string, dueDate: string, reason: string) {
    commit((d) => {
      const user = actor(d);
      const task = findTask(d, id);
      const project = findProject(d, task.projectId);
      requirePerm(d, user, "changeDueDate", project, task.boardId);
      if (!dueDate) throw new Error("กรุณาระบุ Due Date");
      if (task.dueDate === dueDate) return;
      if (!reason.trim()) throw new Error("กรุณาระบุเหตุผลในการเปลี่ยนกำหนดส่ง");
      ensureTaskDates(task.startDate, dueDate);
      const text = `เปลี่ยนกำหนดส่ง ${fmtDateTime(task.dueDate)} → ${fmtDateTime(dueDate)} (เหตุผล: ${reason})`;
      task.dueDate = dueDate;
      activity(task, user.id, text);
      audit(d, user.id, "change_due", "task", id, text);
      [task.assigneeId, ...task.collaboratorIds].forEach((u) =>
        u && u !== user.id && notify(d, u, "due_changed", `เปลี่ยนกำหนดส่งงาน ${id}`, `${user.name} ${text}`, id, `due:${id}:${dueDate}`),
      );
    });
  }

  /**
   * Moves a card to a list (and position). Leaving Review forward = approve;
   * leaving Review backward = send back for revision, which needs a reason.
   */
  function moveTask(id: string, to: TaskStatus, reason = "", beforeId: string | null = null, toWorkflow = false) {
    commit((d) => {
      const user = actor(d);
      const task = findTask(d, id);
      const denied = moveDeniedReason(d, user, task, to);
      if (denied) throw new PermissionError(denied);
      const from = task.status;
      const kind = moveKind(task, to);
      if (kind === "reorder") {
        if (toWorkflow) task.listId = undefined;
        placeInList(d, task, beforeId);
        task.updatedAt = nowIso();
        return;
      }
      if (kind === "revision" && !reason.trim()) throw new Error("กรุณาระบุเหตุผลที่ส่งกลับแก้ไข");

      task.status = to;
      if (toWorkflow) task.listId = undefined;
      placeInList(d, task, beforeId);
      if (to === "in_progress" && !task.startDate) task.startDate = nowIso();
      if (to === "done") task.completedAt = nowIso();
      if (from === "done") task.completedAt = null;
      if (to === "review") task.inRevision = false;
      if (kind === "approve") task.approvedAt = nowIso();
      if (kind === "revision") {
        task.revisionCount += 1;
        task.inRevision = true;
        task.approvedAt = null;
      }
      // Going back before Review (e.g. reopened from Testing) means it must be reviewed again.
      if (kind === "move" && STAGE[to] !== undefined && STAGE[to]! < STAGE.review!) task.approvedAt = null;

      const verb = kind === "approve" ? "ผ่านการตรวจ" : kind === "revision" ? "ส่งกลับแก้ไข" : "ย้าย";
      const text = `${verb} ${STATUS_LABEL[from]} → ${STATUS_LABEL[to]}${reason ? ` (เหตุผล: ${reason})` : ""}`;
      activity(task, user.id, text);
      audit(d, user.id, kind === "move" ? "move" : kind, "task", id, text);
      const stamp = nowIso();

      if (to === "review") {
        const project = findProject(d, task.projectId);
        const reviewers = task.reviewerId ? [task.reviewerId] : leadersOf(project);
        reviewers.forEach((r) =>
          r !== user.id && notify(d, r, "review_requested", `งาน ${id} รอตรวจรับ`, `${nameOf(d, task.assigneeId)} ส่งงาน "${task.title}" ให้ตรวจรับ`, id, `review:${id}:${stamp}`),
        );
      }
      if (kind === "revision") {
        notify(d, task.assigneeId, "revision", `งาน ${id} ถูกส่งกลับแก้ไข`, `${user.name} ส่งงาน "${task.title}" กลับแก้ไข\nเหตุผล: ${reason}`, id, `revision:${id}:${stamp}`);
      }
      if (kind === "approve" && task.assigneeId !== user.id) {
        notify(d, task.assigneeId, "approved", `งาน ${id} ผ่านการตรวจรับ`, `${user.name} ตรวจรับงาน "${task.title}" แล้ว → ${STATUS_LABEL[to]}`, id, `approved:${id}:${stamp}`);
      }
      if (to === "done") {
        if (kind !== "approve" && task.assigneeId && task.assigneeId !== user.id) {
          notify(d, task.assigneeId, "approved", `งาน ${id} ปิดงานแล้ว`, `${user.name} ปิดงาน "${task.title}" แล้ว`, id, `done:${id}:${stamp}`);
        }
        spawnRecurrence(d, task, user);
      }
    });
  }

  function moveTaskToList(id: string, listId: string, beforeId: string | null = null) {
    commit((d) => {
      const { user, task } = editable(d, id);
      const board = findProject(d, task.projectId).boards.find((entry) => entry.id === task.boardId);
      const list = board?.lists?.find((entry) => entry.id === listId);
      if (!list) throw new Error("ย้ายการ์ดได้เฉพาะลิสต์ในบอร์ดเดียวกัน");
      if (task.listId !== listId) activity(task, user.id, `ย้ายไปลิสต์ "${list.name}"`);
      task.listId = listId;
      placeInList(d, task, beforeId);
    });
  }

  function createBoardList(projectId: string, boardId: string, name: string) {
    return commit((d) => {
      const user = actor(d);
      const project = findProject(d, projectId);
      if (!canManageBoardPermissions(user, project)) throw new PermissionError("คุณไม่มีสิทธิ์สร้างลิสต์ในโครงการนี้");
      const board = project.boards.find((entry) => entry.id === boardId);
      if (!board) throw new Error("ไม่พบบอร์ด");
      const title = name.trim();
      if (!title || title.length > 100) throw new Error("ระบุชื่อลิสต์ไม่เกิน 100 ตัวอักษร");
      const lists = board.lists ??= [];
      if (lists.some((entry) => entry.name.toLowerCase() === title.toLowerCase())) throw new Error("ชื่อลิสต์นี้มีอยู่แล้ว");
      const list = { id: uid("L"), name: title };
      lists.push(list);
      audit(d, user.id, "create_list", "project", projectId, `สร้างลิสต์ "${title}" ในบอร์ด "${board.name}"`);
      return list;
    });
  }

  function findCustomList(project: Project, listId: string) {
    for (const board of project.boards) {
      const list = board.lists?.find((entry) => entry.id === listId);
      if (list) return { board, list };
    }
    throw new Error("ไม่พบลิสต์ในโครงการนี้");
  }

  function renameBoardList(projectId: string, listId: string, name: string) {
    commit((d) => {
      const user = actor(d);
      const project = findProject(d, projectId);
      if (!canManageBoardPermissions(user, project)) throw new PermissionError("คุณไม่มีสิทธิ์แก้ไขลิสต์ในโครงการนี้");
      const { board, list } = findCustomList(project, listId);
      const title = name.trim();
      if (!title || title.length > 100) throw new Error("ระบุชื่อลิสต์ไม่เกิน 100 ตัวอักษร");
      if (title === list.name) return;
      if (board.lists!.some((entry) => entry.id !== listId && entry.name.toLowerCase() === title.toLowerCase())) throw new Error("ชื่อลิสต์นี้มีอยู่แล้ว");
      audit(d, user.id, "rename_list", "project", projectId, `เปลี่ยนชื่อลิสต์ "${list.name}" เป็น "${title}"`);
      list.name = title;
    });
  }

  /** Removes a custom list; its cards go back to their status columns rather than disappearing. */
  function deleteBoardList(projectId: string, listId: string) {
    commit((d) => {
      const user = actor(d);
      const project = findProject(d, projectId);
      if (!canManageBoardPermissions(user, project)) throw new PermissionError("คุณไม่มีสิทธิ์ลบลิสต์ในโครงการนี้");
      const { board, list } = findCustomList(project, listId);
      board.lists = board.lists!.filter((entry) => entry.id !== listId);
      if (project.listColors) delete project.listColors[listId];
      d.tasks
        .filter((t) => t.projectId === projectId && t.listId === listId)
        .sort((a, b) => a.order - b.order)
        .forEach((t) => {
          t.listId = undefined;
          placeInList(d, t, null);
          activity(t, user.id, `ลบลิสต์ "${list.name}" — ย้ายการ์ดกลับไปคอลัมน์สถานะ`);
        });
      audit(d, user.id, "delete_list", "project", projectId, `ลบลิสต์ "${list.name}" ในบอร์ด "${board.name}"`);
    });
  }

  function setListColor(projectId: string, listId: string, color: string | null) {
    commit((d) => {
      const user = actor(d);
      const project = findProject(d, projectId);
      if (!canManageBoardPermissions(user, project)) throw new PermissionError("คุณไม่มีสิทธิ์เปลี่ยนสีลิสต์ในโครงการนี้");
      const status = STATUS_ORDER.find((entry) => entry === listId);
      const custom = project.boards.flatMap((board) => board.lists ?? []).find((list) => list.id === listId);
      if (!status && !custom) throw new Error("ไม่พบลิสต์ในโครงการนี้");
      if (color !== null && !LIST_COLOR_PATTERN.test(color)) throw new Error("ใช้รหัสสีรูปแบบ #RRGGBB");
      const colors = project.listColors ??= {};
      const next = color?.toLowerCase();
      if (colors[listId] === next) return;
      if (next) colors[listId] = next;
      else delete colors[listId];
      audit(d, user.id, "list_color", "project", project.id, `${status ? STATUS_LABEL[status] : custom?.name} · ${next ?? "สีเริ่มต้น"}`);
    });
  }

  /** Rewrites the order of a whole list (column "sort" menu). */
  function reorderList(ids: string[]) {
    commit((d) => {
      const user = actor(d);
      const tasks = ids.map((id) => findTask(d, id));
      const orders = tasks.map((task) => task.order).sort((a, b) => a - b);
      tasks.forEach((task, i) => {
        if (!can(d, user, "assignTask", findProject(d, task.projectId), task.boardId)) {
          throw new PermissionError("คุณไม่มีสิทธิ์จัดลำดับรายการนี้");
        }
        task.order = orders[i];
      });
    });
  }

  function spawnRecurrence(d: Database, task: Task, user: User) {
    if (task.recurrence === "none") return;
    // One follow-up per round: closing the same round again after a reopen must not spawn another copy.
    const roundKey = `recur:${task.id}:${task.dueDate}`;
    if (d.sentKeys.includes(roundKey)) return;
    d.sentKeys.push(roundKey);
    const project = findProject(d, task.projectId);
    const due = new Date(task.dueDate);
    if (task.recurrence === "daily") due.setDate(due.getDate() + 1);
    if (task.recurrence === "weekly") due.setDate(due.getDate() + 7);
    if (task.recurrence === "monthly") due.setMonth(due.getMonth() + 1);
    const id = nextTaskId(d, project);
    const now = nowIso();
    const next: Task = {
      ...structuredClone(task),
      id,
      status: task.assigneeId ? "todo" : "open",
      dueDate: due.toISOString(),
      approvedAt: null,
      inRevision: false,
      startDate: null,
      checklist: task.checklist.map((c) => ({ ...c, id: uid("C"), done: false })),
      comments: [],
      attachments: [],
      coverAttachmentId: undefined,
      activity: [],
      revisionCount: 0,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    };
    activity(next, user.id, `สร้างอัตโนมัติจากงานเกิดซ้ำ ${task.id}`);
    d.tasks.push(next);
    placeInList(d, next, null);
    audit(d, user.id, "create", "task", id, `สร้างงานเกิดซ้ำจาก ${task.id}`);
    notify(d, next.assigneeId, "assigned", `งานเกิดซ้ำ ${id}`, `"${next.title}" รอบใหม่ กำหนดส่ง ${fmtDateTime(next.dueDate)}`, id);
  }

  // checklist / attachments / comments ────────────────────────────────────────
  function editable(d: Database, id: string) {
    const user = actor(d);
    const task = findTask(d, id);
    if (!canEditTask(d, user, task)) throw new PermissionError("คุณไม่มีสิทธิ์แก้ไขงานนี้");
    return { user, task };
  }

  function addChecklistItem(id: string, text: string) {
    commit((d) => {
      const { user, task } = editable(d, id);
      if (!text.trim()) throw new Error("กรุณาระบุรายการ");
      task.checklist.push({ id: uid("C"), text: text.trim(), done: false });
      activity(task, user.id, `เพิ่ม checklist "${text.trim()}"`);
    });
  }

  function toggleChecklistItem(id: string, itemId: string) {
    commit((d) => {
      const { user, task } = editable(d, id);
      const item = task.checklist.find((c) => c.id === itemId);
      if (!item) return;
      item.done = !item.done;
      activity(task, user.id, `${item.done ? "ทำเสร็จ" : "ยกเลิก"} checklist "${item.text}"`);
    });
  }

  function removeChecklistItem(id: string, itemId: string) {
    commit((d) => {
      const { user, task } = editable(d, id);
      const item = task.checklist.find((c) => c.id === itemId);
      task.checklist = task.checklist.filter((c) => c.id !== itemId);
      if (item) activity(task, user.id, `ลบ checklist "${item.text}"`);
    });
  }

  function addAttachment(id: string, name: string, url: string) {
    const link = url.trim();
    if (!/^https?:\/\//i.test(link)) throw new Error("ลิงก์ต้องขึ้นต้นด้วย http:// หรือ https://");
    return attach(id, name.trim() || link.slice(0, 255), () => link, "ลิงก์");
  }

  function addFileAttachment(id: string, name: string) {
    return attach(id, name, (attachmentId) => `/workspace/files/${attachmentId}`, "ไฟล์");
  }

  function setTaskCover(id: string, attachmentId: string | null) {
    commit((d) => {
      const { user, task } = editable(d, id);
      if (attachmentId) {
        const attachment = task.attachments.find((entry) => entry.id === attachmentId);
        if (!attachment || attachment.url !== `/workspace/files/${attachmentId}` || !IMAGE_ATTACHMENT_EXTENSION.test(attachment.name)) {
          throw new Error("เลือกไฟล์รูปภาพที่แนบกับงานนี้");
        }
      }
      task.coverAttachmentId = attachmentId ?? undefined;
      activity(task, user.id, attachmentId ? "ตั้งภาพปกการ์ด" : "นำภาพปกการ์ดออก");
    });
  }

  function attach(id: string, name: string, getUrl: (attachmentId: string) => string, kind: string) {
    return commit((d) => {
      const { user, task } = editable(d, id);
      const attachmentId = uid("F");
      const attachment = { id: attachmentId, name, url: getUrl(attachmentId), addedBy: user.id, addedAt: nowIso() };
      task.attachments.push(attachment);
      activity(task, user.id, `แนบ${kind} "${name}"`);
      return attachment;
    });
  }

  function removeAttachment(id: string, attachmentId: string) {
    commit((d) => {
      const { user, task } = editable(d, id);
      task.attachments = task.attachments.filter((a) => a.id !== attachmentId);
      if (task.coverAttachmentId === attachmentId) task.coverAttachmentId = undefined;
      activity(task, user.id, "ลบไฟล์แนบ");
    });
  }

  function addComment(id: string, body: string) {
    commit((d) => {
      const user = actor(d);
      const task = findTask(d, id);
      const project = findProject(d, task.projectId);
      // "ดูทุก Project" and the viewer role are read-only: only working members (and Super Admin) take part.
      if (!takesPart(project, user.id) && user.role !== "super_admin") {
        throw new PermissionError("คอมเมนต์ได้เฉพาะสมาชิกโครงการที่ไม่ใช่ผู้ชม");
      }
      if (!body.trim()) throw new Error("กรุณาพิมพ์ความคิดเห็น");
      const comment = { id: uid("M"), userId: user.id, body: body.trim(), createdAt: nowIso() };
      task.comments.push(comment);
      activity(task, user.id, "แสดงความคิดเห็น");
      // @mentions — members whose "@Full Name" appears in the comment
      const members = project.members
        .map((m) => d.users.find((u) => u.id === m.userId))
        .filter((u): u is User => !!u);
      mentionedUsers(body, members)
        .filter((u) => u.id !== user.id)
        .forEach((u) =>
          notify(d, u.id, "mention", `${user.name} กล่าวถึงคุณใน ${id}`, `"${body.trim()}"`, id, `mention:${comment.id}`),
        );
    });
  }

  // ─── projects ───────────────────────────────────────────────────────────────

  function createProject(input: ProjectInput): Project {
    return commit((d) => {
      const user = actor(d);
      requirePerm(d, user, "createProject");
      const key = input.key.trim().toUpperCase();
      if (!input.name.trim()) throw new Error("กรุณาระบุชื่อโครงการ");
      if (!/^[A-Z]{2,5}$/.test(key)) throw new Error("รหัสโครงการต้องเป็นตัวอักษรภาษาอังกฤษ 2–5 ตัว");
      if (d.projects.some((p) => p.key === key)) throw new Error("รหัสโครงการนี้ถูกใช้แล้ว");
      ensureProjectOwner(d, input.ownerId);
      const id = uid("P");
      const members: ProjectMember[] = [{ userId: input.ownerId, projectRole: "manager" }];
      // The creator runs the project with the owner — as manager only if their account may lead projects.
      if (input.ownerId !== user.id && user.role !== "super_admin") {
        members.push({ userId: user.id, projectRole: systemPermission(d.settings.permissions, user.role, "leadProjects") ? "manager" : "leader" });
      }
      const project: Project = {
        id,
        key,
        name: input.name.trim(),
        description: input.description.trim(),
        ownerId: input.ownerId,
        members,
        boards: [{ id: uid("B"), name: "Main", permissions: defaultBoardPermissions() }],
        archived: false,
        private: false,
        createdAt: nowIso(),
      };
      d.projects.push(project);
      d.counters[id] = 0;
      audit(d, user.id, "create", "project", id, `สร้างโครงการ "${project.name}"`);
      return project;
    });
  }

  /** `null` clears a project date. */
  function updateProject(id: string, patch: Partial<Pick<Project, "name" | "description" | "ownerId" | "archived" | "private"> & { startDate: string | null; endDate: string | null }>) {
    commit((d) => {
      const user = actor(d);
      const project = findProject(d, id);
      if (!canInProject(user, project, "editProject")) throw new PermissionError("คุณไม่มีสิทธิ์แก้ไขโครงการนี้");
      if (patch.ownerId !== undefined && patch.ownerId !== project.ownerId && !canInProject(user, project, "transferOwnership")) {
        throw new PermissionError("โอนความเป็นเจ้าของได้เฉพาะเจ้าของโครงการหรือ Super Admin");
      }
      if (patch.name !== undefined && !patch.name.trim()) throw new Error("กรุณาระบุชื่อโครงการ");
      const startDate = "startDate" in patch ? patch.startDate : project.startDate;
      const endDate = "endDate" in patch ? patch.endDate : project.endDate;
      if (startDate && endDate && Date.parse(endDate) < Date.parse(startDate)) throw new Error("วันสิ้นสุดต้องไม่ก่อนวันเริ่มโครงการ");
      if (patch.ownerId !== undefined && patch.ownerId !== project.ownerId) {
        ensureProjectOwner(d, patch.ownerId);
        // The owner manages the project, so make sure they are on it.
        const owner = d.users.find((u) => u.id === patch.ownerId)!;
        const membership = project.members.find((m) => m.userId === owner.id);
        if (membership) membership.projectRole = "manager";
        else if (owner.role !== "super_admin") project.members.push({ userId: owner.id, projectRole: "manager" });
      }
      Object.assign(project, patch, {
        ...("startDate" in patch ? { startDate: patch.startDate ?? undefined } : {}),
        ...("endDate" in patch ? { endDate: patch.endDate ?? undefined } : {}),
      });
      if (patch.name !== undefined) project.name = patch.name.trim();
      if (patch.description !== undefined) project.description = patch.description.trim();
      audit(d, user.id, "update", "project", id, `แก้ไขโครงการ (${Object.keys(patch).join(", ")})`);
      // Made private: whoever saw it only through "ดูทุก Project" keeps nothing that points into it.
      if (patch.private) d.users.forEach((u) => forgetProject(d, u.id, project));
    });
  }

  function deleteProject(id: string) {
    commit((d) => {
      const user = actor(d);
      const project = findProject(d, id);
      if (!canDeleteProject(user, project)) throw new PermissionError("คุณไม่มีสิทธิ์ลบโครงการนี้");

      const tasks = d.tasks.filter((task) => task.projectId === id);
      const taskIds = new Set(tasks.map((task) => task.id));
      const commentIds = new Set(tasks.flatMap((task) => task.comments.map((comment) => comment.id)));
      d.projects = d.projects.filter((entry) => entry.id !== id);
      d.tasks = d.tasks.filter((task) => task.projectId !== id);
      d.notifications = d.notifications.filter((notice) => !notice.taskId || !taskIds.has(notice.taskId));
      d.emails = d.emails.filter((email) => {
        if (email.status !== "queued") return true;
        const taskLink = /\n\nเปิดงาน: \/tasks\/([^\n]+)\n\n— (?:Devhub|ParkTalk)$/.exec(email.body);
        return !taskLink || !taskIds.has(taskLink[1]);
      });
      d.sentKeys = d.sentKeys.filter((key) => {
        const [event, reference] = key.split(":", 2);
        return event === "mention" ? !commentIds.has(reference) : !taskIds.has(reference);
      });
      delete d.counters[id];
      for (const member of d.users) {
        member.favoriteProjectIds = member.favoriteProjectIds?.filter((projectId) => projectId !== id);
      }
      audit(d, user.id, "delete", "project", id, `ลบโครงการ "${project.name}" (${project.key}) พร้อม ${project.boards.length} บอร์ดและ ${tasks.length} งาน`);
    });
  }

  function addMember(projectId: string, userId: string, projectRole: ProjectMember["projectRole"]) {
    commit((d) => {
      const user = actor(d);
      const project = findProject(d, projectId);
      if (isMember(project, userId)) throw new Error("ผู้ใช้นี้เป็นสมาชิกอยู่แล้ว");
      const denied = projectRoleChangeDenied(d, user, project, userId, null, projectRole);
      if (denied) throw new PermissionError(denied);
      project.members.push({ userId, projectRole });
      audit(d, user.id, "add_member", "project", projectId, `เพิ่ม ${nameOf(d, userId)} (${projectRole})`);
    });
  }

  function setMemberRole(projectId: string, userId: string, projectRole: ProjectMember["projectRole"]) {
    commit((d) => {
      const user = actor(d);
      const project = findProject(d, projectId);
      const m = project.members.find((x) => x.userId === userId);
      if (!m) throw new Error("ผู้ใช้นี้ไม่ได้เป็นสมาชิกโครงการ");
      const denied = projectRoleChangeDenied(d, user, project, userId, m.projectRole, projectRole);
      if (denied) throw new PermissionError(denied);
      if (m.projectRole === projectRole) return;
      audit(d, user.id, "member_role", "project", projectId, `${nameOf(d, userId)}: ${m.projectRole} → ${projectRole}`);
      m.projectRole = projectRole;
      // A viewer only reads: cards they hold or review would be stuck with them.
      if (projectRole === "viewer") releaseOpenWork(d, user, userId, `${nameOf(d, userId)} เปลี่ยนเป็นผู้ชม`, projectId);
    });
  }

  function removeMember(projectId: string, userId: string) {
    commit((d) => {
      const user = actor(d);
      const project = findProject(d, projectId);
      if (userId === project.ownerId) throw new Error("ไม่สามารถถอดเจ้าของโครงการได้");
      const target = project.members.find((m) => m.userId === userId);
      if (!target) return;
      const denied = projectRoleChangeDenied(d, user, project, userId, target.projectRole, null);
      if (denied) throw new PermissionError(denied);
      project.members = project.members.filter((m) => m.userId !== userId);
      releaseOpenWork(d, user, userId, `ถอด ${nameOf(d, userId)} ออกจากโครงการ`, projectId);
      forgetProject(d, userId, project);
      audit(d, user.id, "remove_member", "project", projectId, `ถอด ${nameOf(d, userId)}`);
    });
  }

  function createBoard(projectId: string, name: string) {
    commit((d) => {
      const user = actor(d);
      const project = findProject(d, projectId);
      if (!canInProject(user, project, "createBoard")) throw new PermissionError("สร้าง Board ได้เฉพาะผู้ดูแลโครงการและหัวหน้าทีม");
      if (!name.trim()) throw new Error("กรุณาระบุชื่อ Board");
      project.boards.push({ id: uid("B"), name: name.trim(), permissions: defaultBoardPermissions() });
      audit(d, user.id, "create_board", "project", projectId, `สร้าง Board "${name.trim()}"`);
    });
  }

  function deleteBoard(projectId: string, boardId: string) {
    commit((d) => {
      const user = actor(d);
      const project = findProject(d, projectId);
      if (!canInProject(user, project, "deleteBoard")) throw new PermissionError("ลบ Board ได้เฉพาะผู้ดูแลโครงการ");
      if (d.tasks.some((t) => t.boardId === boardId)) throw new Error("ย้ายหรือลบงานใน Board นี้ก่อน");
      if (project.boards.length <= 1) throw new Error("โครงการต้องมีอย่างน้อย 1 Board");
      for (const list of project.boards.find((board) => board.id === boardId)?.lists ?? []) {
        if (project.listColors) delete project.listColors[list.id];
      }
      project.boards = project.boards.filter((b) => b.id !== boardId);
      audit(d, user.id, "delete_board", "project", projectId, "ลบ Board");
    });
  }

  /**
   * What someone who can no longer see `project` still carries of it: the
   * favourite, and notifications and unsent emails about its tasks, which would
   * only open a "not found" page. Mail already sent stays as a record.
   */
  function forgetProject(d: Database, userId: string, project: Project) {
    if (canViewProject(d, d.users.find((u) => u.id === userId) ?? null, project)) return;
    const taskIds = new Set(d.tasks.filter((t) => t.projectId === project.id).map((t) => t.id));
    const target = d.users.find((u) => u.id === userId);
    if (target?.favoriteProjectIds) target.favoriteProjectIds = target.favoriteProjectIds.filter((id) => id !== project.id);
    d.notifications = d.notifications.filter((n) => n.userId !== userId || !n.taskId || !taskIds.has(n.taskId));
    d.emails = d.emails.filter((email) => {
      if (email.toUserId !== userId || email.status !== "queued") return true;
      const taskLink = /\n\nเปิดงาน: \/tasks\/([^\n]+)\n\n— (?:Devhub|ParkTalk)$/.exec(email.body);
      return !taskLink || !taskIds.has(taskLink[1]);
    });
  }

  /**
   * Takes `userId` off every unfinished task (in one project, or everywhere):
   * unstarted work returns to Open for someone else, and leaders are told what was released.
   */
  function releaseOpenWork(d: Database, actorUser: User, userId: string, why: string, projectId?: string) {
    const released = new Map<string, string[]>();
    d.tasks
      .filter((t) => (!projectId || t.projectId === projectId) && t.status !== "done")
      .forEach((t) => {
        if (t.assigneeId === userId) {
          t.assigneeId = null;
          // Work not yet handed in goes back to Open so someone can pick it up.
          if (t.status === "todo" || t.status === "in_progress") {
            t.status = "open";
            placeInList(d, t, null);
          }
          activity(t, actorUser.id, `${why} — งานไม่มีผู้รับผิดชอบ`);
          released.set(t.projectId, [...(released.get(t.projectId) ?? []), t.id]);
        }
        if (t.reviewerId === userId) {
          t.reviewerId = null;
          activity(t, actorUser.id, `${why} — งานไม่มีผู้ตรวจรับ`);
        }
        t.collaboratorIds = t.collaboratorIds.filter((c) => c !== userId);
      });
    for (const [pid, ids] of released) {
      const project = d.projects.find((p) => p.id === pid);
      if (!project) continue;
      leadersOf(project).forEach((leader) => leader !== actorUser.id &&
        notify(d, leader, "reassigned", `งาน ${ids.length} รายการไม่มีผู้รับผิดชอบ`, `${why}\nงานที่ต้องมอบหมายใหม่: ${ids.join(", ")}`, ids.length === 1 ? ids[0] : null));
    }
  }

  // ─── users ──────────────────────────────────────────────────────────────────

  function createUser(input: UserInput) {
    commit((d) => {
      const user = actor(d);
      requirePerm(d, user, "manageUsers");
      const email = input.email.trim().toLowerCase();
      if (!input.name.trim()) throw new Error("กรุณาระบุชื่อ");
      if (!email.endsWith(`@${d.settings.emailDomain}`)) throw new Error(`ต้องใช้อีเมลบริษัท (@${d.settings.emailDomain})`);
      if (d.users.some((u) => u.email.toLowerCase() === email)) throw new Error("อีเมลนี้มีบัญชีอยู่แล้ว");
      if (input.password.length < 8) throw new Error("รหัสผ่านอย่างน้อย 8 ตัวอักษร");
      const id = uid("U");
      d.users.push({ id, name: input.name.trim(), email, role: input.role, department: input.department.trim(), password: credentials.hash(input.password), active: true, createdAt: nowIso() });
      audit(d, user.id, "create", "user", id, `สร้างบัญชี ${email} (${input.role})`);
      notify(d, id, "assigned", "ยินดีต้อนรับสู่ Devhub", `บัญชีของคุณถูกสร้างโดย ${user.name}\nเข้าสู่ระบบด้วยอีเมล ${email}`, null);
    });
  }

  function setFavoriteProject(id: string, favorite: boolean) {
    commit((d) => {
      const user = actor(d);
      if (!canViewProject(d, user, findProject(d, id))) throw new PermissionError("คุณไม่ได้อยู่ในโครงการนี้");
      const favorites = new Set(user.favoriteProjectIds ?? []);
      if (favorite) favorites.add(id);
      else favorites.delete(id);
      user.favoriteProjectIds = [...favorites];
    });
  }

  function updateProfile(name: string, department: string) {
    commit((d) => {
      const user = actor(d);
      const trimmedName = name.trim();
      const trimmedDepartment = department.trim();
      if (!trimmedName) throw new Error("กรุณาระบุชื่อ");
      if (user.name === trimmedName && user.department === trimmedDepartment) return;
      user.name = trimmedName;
      user.department = trimmedDepartment;
      audit(d, user.id, "update", "user", user.id, "แก้ไขข้อมูลโปรไฟล์");
    });
  }

  function updateProfileAvatar(expectedUserId: string, avatarUrl: string | null) {
    commit((d) => {
      const user = actor(d);
      if (user.id !== expectedUserId) throw new PermissionError("บัญชีเปลี่ยนระหว่างแก้ไขโปรไฟล์ กรุณาลองอีกครั้ง");
      if (avatarUrl !== null && (avatarUrl.length > 200_000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(avatarUrl))) {
        throw new Error("รูปโปรไฟล์ไม่ถูกต้องหรือมีขนาดใหญ่เกินไป");
      }
      if (avatarUrl === null) delete user.avatarUrl;
      else user.avatarUrl = avatarUrl;
      audit(d, user.id, "update", "user", user.id, avatarUrl ? "เปลี่ยนรูปโปรไฟล์" : "ลบรูปโปรไฟล์");
    });
  }

  function changePassword(currentPassword: string, newPassword: string) {
    commit((d) => {
      const user = actor(d);
      if (!credentials.verify(currentPassword, user.password ?? "")) throw new Error("รหัสผ่านปัจจุบันไม่ถูกต้อง");
      if (newPassword.length < 8) throw new Error("รหัสผ่านอย่างน้อย 8 ตัวอักษร");
      user.password = credentials.hash(newPassword);
      audit(d, user.id, "change_password", "user", user.id, "เปลี่ยนรหัสผ่านของตนเอง");
    });
  }

  function updateUser(id: string, patch: Partial<Pick<User, "name" | "role" | "department">>) {
    commit((d) => {
      const user = actor(d);
      requirePerm(d, user, "manageUsers");
      if (id === user.id && patch.role && patch.role !== user.role) throw new PermissionError("ไม่สามารถปรับ Role ของตนเองได้");
      const target = d.users.find((u) => u.id === id);
      if (!target) throw new Error("ไม่พบผู้ใช้");
      if (patch.name !== undefined && !patch.name.trim()) throw new Error("กรุณาระบุชื่อ");
      if (patch.role && patch.role !== target.role) {
        const impact = accountRoleChangeImpact(d, id, patch.role);
        if (impact.blockers.length) throw new Error(`เปลี่ยน Role ไม่ได้: ${impact.blockers.join("; ")}`);
        for (const project of impact.demoted) {
          const membership = project.members.find((m) => m.userId === id)!;
          membership.projectRole = "leader";
          audit(d, user.id, "member_role", "project", project.id, `${target.name}: manager → leader (Role บัญชีเปลี่ยนเป็น ${patch.role})`);
          for (const manager of project.members.filter((m) => m.projectRole === "manager" && m.userId !== user.id)) {
            notify(d, manager.userId, "reassigned", `บทบาทใน ${project.name} เปลี่ยน`, `${target.name} เปลี่ยนจากผู้ดูแลโครงการเป็นหัวหน้าทีม เพราะ Role บัญชีเปลี่ยน`, null);
          }
        }
        for (const project of impact.leaves) {
          // Super Admin sees and acts in every project, so a membership would only blur the roster.
          project.members = project.members.filter((m) => m.userId !== id);
          audit(d, user.id, "remove_member", "project", project.id, `ถอด ${target.name} (เป็น Super Admin แล้ว)`);
        }
      }
      Object.assign(target, patch);
      if (patch.name !== undefined) target.name = patch.name.trim();
      if (patch.department !== undefined) target.department = patch.department.trim();
      audit(d, user.id, "update", "user", id, `แก้ไขบัญชี ${target.email} (${Object.keys(patch).join(", ")})`);
    });
  }

  function setUserActive(id: string, active: boolean) {
    commit((d) => {
      const user = actor(d);
      requirePerm(d, user, "manageUsers");
      if (id === user.id) throw new PermissionError("ไม่สามารถปิดบัญชีของตนเองได้");
      const target = d.users.find((u) => u.id === id);
      if (!target) throw new Error("ไม่พบผู้ใช้");
      if (target.active === active) return;
      const blocker = active ? null : deactivateBlocker(d, id);
      if (blocker) throw new Error(`ปิดบัญชีไม่ได้: ${blocker}`);
      target.active = active;
      if (!active) releaseOpenWork(d, user, id, `ปิดบัญชี ${target.name}`);
      audit(d, user.id, active ? "activate" : "deactivate", "user", id, `${active ? "เปิด" : "ปิด"}บัญชี ${target.email} (ประวัติงานยังคงอยู่)`);
    });
  }

  function deleteUser(id: string) {
    commit((d) => {
      const user = actor(d);
      requirePerm(d, user, "manageUsers");
      if (id === user.id) throw new PermissionError("ไม่สามารถลบบัญชีของตนเองได้");
      const target = d.users.find((u) => u.id === id);
      if (!target) throw new Error("ไม่พบผู้ใช้");
      const blocker = userDeleteBlocker(d, id);
      if (blocker) throw new Error(`ลบบัญชีนี้ไม่ได้เพราะ${blocker} — ให้ปิดบัญชีแทน`);
      d.users = d.users.filter((u) => u.id !== id);
      d.notifications = d.notifications.filter((n) => n.userId !== id);
      for (const email of d.emails) if (email.toUserId === id) email.toUserId = null;
      // The database clears these actors on delete (ON DELETE SET NULL); clear them here too.
      for (const log of d.auditLogs) if (log.userId === id) log.userId = null;
      // Earlier entries about this account keep its ID; this one keeps who it was.
      audit(d, user.id, "delete", "user", id, `ลบบัญชี ${target.name} <${target.email}> (${target.role}) อย่างถาวร`);
    });
  }

  function resetPassword(id: string, password: string) {
    commit((d) => {
      const user = actor(d);
      requirePerm(d, user, "manageUsers");
      if (password.length < 8) throw new Error("รหัสผ่านอย่างน้อย 8 ตัวอักษร");
      const target = d.users.find((u) => u.id === id);
      if (!target) throw new Error("ไม่พบผู้ใช้");
      target.password = credentials.hash(password);
      audit(d, user.id, "reset_password", "user", id, `ตั้งรหัสผ่านใหม่ให้ ${target.email}`);
    });
  }

  // ─── settings ───────────────────────────────────────────────────────────────
  function updateSettings(patch: Partial<Omit<Settings, "permissions">>) {
    commit((d) => {
      const user = actor(d);
      requirePerm(d, user, "manageUsers");
      const next = { ...d.settings, ...patch };
      if (next.workStart >= next.workEnd) throw new Error("เวลาเริ่มงานต้องก่อนเวลาเลิกงาน");
      if (!next.reminderHours.length) throw new Error("เลือกเวลาแจ้งเตือนล่วงหน้าอย่างน้อย 1 ค่า");
      if (!next.emailDomain?.trim()) throw new Error("กรุณาระบุโดเมนอีเมลบริษัท");
      Object.assign(d.settings, patch);
      audit(d, user.id, "update", "settings", "settings", `แก้ไขการตั้งค่า (${Object.keys(patch).join(", ")})`);
    });
  }

  /** Refuses a cell the system page may not change. */
  function ensureSettablePermission(role: Role, action: Action): asserts action is SystemAction {
    if (isBoardAction(action)) throw new PermissionError("กรุณาตั้งค่าสิทธิ์นี้ในบอร์ด");
    if (action === "manageUsers") throw new PermissionError("สิทธิ์จัดการระบบสงวนไว้สำหรับ Super Admin");
    if (!isSystemAction(action)) throw new PermissionError("สิทธิ์นี้ตั้งค่าที่หน้าโครงการ");
    if (role === "super_admin") throw new PermissionError("สิทธิ์นี้ของ Super Admin ปิดไม่ได้");
    const locked = lockedSystemPermission(role, action);
    if (locked) throw new PermissionError(`สิทธิ์นี้ล็อกไว้: ${locked.reason}`);
  }

  function setPermission(role: Role, action: Action, value: boolean) {
    setPermissions([{ role, action, value }], permissionsVersion(db.settings.permissions));
  }

  /**
   * Saves several cells of the system matrix at once. `expectedVersion` is the
   * matrix the page was edited against; if someone saved in between, nothing
   * is written. One audit entry lists every cell with its old and new value.
   */
  function setPermissions(changes: { role: Role; action: Action; value: boolean }[], expectedVersion: string) {
    commit((d) => {
      const user = actor(d);
      requirePerm(d, user, "manageUsers");
      if (permissionsVersion(d.settings.permissions) !== expectedVersion) {
        throw new Error("มีผู้อื่นแก้สิทธิ์ไปก่อนแล้ว — โหลดหน้าใหม่แล้วตรวจอีกครั้ง");
      }
      const changed: string[] = [];
      const lines: string[] = [];
      for (const { role, action, value } of changes) {
        ensureSettablePermission(role, action);
        const before = systemPermission(d.settings.permissions, role, action);
        if (before === value) continue;
        d.settings.permissions[role][action] = value;
        changed.push(`${role}.${action}`);
        lines.push(`${role} · ${action}: ${before ? "อนุญาต" : "ไม่อนุญาต"} → ${value ? "อนุญาต" : "ไม่อนุญาต"}`);
      }
      if (!lines.length) return;
      audit(d, user.id, "permission", "settings", changed.length === 1 ? changed[0] : "permissions", lines.join("\n"));
    });
  }

  function setBoardPermission(projectId: string, boardId: string, role: Role, action: BoardAction, value: boolean) {
    commit((d) => {
      const user = actor(d);
      const project = findProject(d, projectId);
      if (!canManageBoardPermissions(user, project)) throw new PermissionError("คุณไม่มีสิทธิ์ตั้งค่าบอร์ดนี้");
      const board = project.boards.find((b) => b.id === boardId);
      if (!board) throw new Error("ไม่พบ Board");
      if (!isBoardAction(action)) throw new PermissionError("สิทธิ์นี้ตั้งค่าในบอร์ดไม่ได้");
      if (role === "super_admin") {
        throw new PermissionError("สิทธิ์นี้ของ Super Admin ปิดไม่ได้");
      }
      board.permissions ??= defaultBoardPermissions();
      board.permissions[role][action] = value;
      audit(d, user.id, "permission", "project", project.id, `Board "${board.name}" · ${role} · ${action} = ${value ? "อนุญาต" : "ไม่อนุญาต"}`);
    });
  }

  // ─── notifications ──────────────────────────────────────────────────────────
  function markRead(id: string) {
    commit((d) => {
      const n = d.notifications.find((x) => x.id === id);
      if (n?.userId === actor(d).id) n.read = true;
    });
  }

  function markAllRead(userId: string) {
    if (actor(db).id !== userId) throw new PermissionError("คุณไม่มีสิทธิ์ทำรายการนี้");
    commit((d) => d.notifications.forEach((n) => n.userId === userId && (n.read = true)));
  }

  return {
    createTask,
    updateTask,
    deleteTask,
    assignTask,
    claimTask,
    changeDueDate,
    moveTask,
    moveTaskToList,
    createBoardList,
    renameBoardList,
    deleteBoardList,
    setListColor,
    reorderList,
    addChecklistItem,
    toggleChecklistItem,
    removeChecklistItem,
    addAttachment,
    addFileAttachment,
    setTaskCover,
    removeAttachment,
    addComment,
    createProject,
    updateProject,
    deleteProject,
    addMember,
    setMemberRole,
    removeMember,
    createBoard,
    deleteBoard,
    createUser,
    setFavoriteProject,
    updateProfile,
    updateProfileAvatar,
    changePassword,
    updateUser,
    setUserActive,
    deleteUser,
    resetPassword,
    updateSettings,
    setPermission,
    setPermissions,
    setBoardPermission,
    markRead,
    markAllRead,
  };
}
