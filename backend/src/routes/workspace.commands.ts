import { z } from "zod";
import { LIST_COLOR_PATTERN } from "../../../src/lib/parktalk/constants.js";
import type { createActions } from "../../../src/lib/parktalk/domain.js";

const id = z.string().min(1).max(36);
const title = z.string().trim().min(1).max(255);
const name = title.max(150);
const text = z.string().max(20_000);
const reason = text.max(2000);
const date = z.string().datetime({ offset: true });
const projectDate = z.string().refine((value) => /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value) && Number.isFinite(Date.parse(value)));
const status = z.enum(["open", "todo", "in_progress", "review", "testing", "deploy", "done", "standby", "documents"]);
const role = z.enum(["super_admin", "project_manager", "team_leader", "developer"]);
const projectRole = z.enum(["manager", "leader", "member", "viewer"]);
const boardAction = z.enum(["createTask", "editOthersTask", "assignTask", "selfAssign", "updateOwnTask", "changeDueDate", "reviewClose"]);
const systemAction = z.enum(["createProject", "viewAllProjects", "viewAuditLog", "leadProjects"]);
const password = z.string().min(8).refine((value) => Buffer.byteLength(value) <= 72, "รหัสผ่านยาวเกิน 72 ไบต์");
const enabled = z.boolean();
const collaboratorIds = z.array(id).max(200).transform((ids) => [...new Set(ids)]);
const taskFields = z.object({
  boardId: id,
  startDate: date.nullable(),
  title,
  description: text,
  priority: z.enum(["critical", "high", "medium", "low"]),
  collaboratorIds,
  reviewerId: id.nullable(),
  openForClaim: enabled,
  recurrence: z.enum(["none", "daily", "weekly", "monthly"]),
  labels: z.array(z.string().max(100)).max(50),
});

export const commands = {
  createTask: z.tuple([taskFields.partial().required({ boardId: true, title: true, description: true, priority: true }).extend({
    listId: id.optional(),
    projectId: id, dueDate: date, startDate: date.nullable().optional(),
    assigneeId: id.nullable().optional(), status: status.optional(),
  })]),
  updateTask: z.tuple([id, taskFields.partial()]),
  deleteTask: z.tuple([id]),
  assignTask: z.tuple([id, id.nullable(), reason]),
  claimTask: z.tuple([id]),
  changeDueDate: z.tuple([id, date, reason]),
  moveTask: z.union([z.tuple([id, status]), z.tuple([id, status, reason]), z.tuple([id, status, reason, id.nullable()]), z.tuple([id, status, reason, id.nullable(), enabled])]),
  moveTaskToList: z.tuple([id, id, id.nullable()]),
  createBoardList: z.tuple([id, id, title.max(100)]),
  renameBoardList: z.tuple([id, id, title.max(100)]),
  deleteBoardList: z.tuple([id, id]),
  setListColor: z.tuple([id, id, z.string().regex(LIST_COLOR_PATTERN).nullable()]),
  reorderList: z.tuple([z.array(id).max(5000).transform((ids) => [...new Set(ids)])]),
  addChecklistItem: z.tuple([id, title]),
  toggleChecklistItem: z.tuple([id, id]),
  removeChecklistItem: z.tuple([id, id]),
  addAttachment: z.tuple([id, z.string().max(255), z.string().trim().url().max(2048).regex(/^https?:\/\//i)]),
  removeAttachment: z.tuple([id, id]),
  setTaskCover: z.tuple([id, id.nullable()]),
  addComment: z.tuple([id, text]),
  createProject: z.tuple([z.object({ name: title, key: z.string().max(20), description: text, ownerId: id })]),
  updateProject: z.tuple([id, z.object({
    name: title, description: text, ownerId: id,
    startDate: projectDate.nullable(), endDate: projectDate.nullable(), archived: enabled, private: enabled,
  }).partial()]),
  deleteProject: z.tuple([id]),
  addMember: z.tuple([id, id, projectRole]),
  setMemberRole: z.tuple([id, id, projectRole]),
  removeMember: z.tuple([id, id]),
  createBoard: z.tuple([id, title.max(100)]),
  deleteBoard: z.tuple([id, id]),
  createUser: z.tuple([z.object({ name, email: z.string().trim().email().max(255), role, department: z.string().max(100), password })]),
  setFavoriteProject: z.tuple([id, enabled]),
  updateProfile: z.tuple([name, z.string().max(100)]),
  updateProfileAvatar: z.tuple([id, z.string().max(200_000).nullable()]),
  changePassword: z.tuple([z.string().max(1024), password]),
  updateUser: z.tuple([id, z.object({ name, role, department: z.string().max(100) }).partial()]),
  setUserActive: z.tuple([id, enabled]),
  deleteUser: z.tuple([id]),
  resetPassword: z.tuple([id, password]),
  updateSettings: z.tuple([z.object({
    companyName: name, emailDomain: z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/).max(100),
    reminderHours: z.array(z.number().int().positive().max(8760)).max(50),
    overdueRepeatHours: z.number().int().positive().max(8760), escalateAfterHours: z.number().int().nonnegative().max(8760),
    emailEnabled: enabled, workingHoursOnly: enabled,
    workStart: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/), workEnd: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  }).partial()]),
  setPermission: z.tuple([role, systemAction, enabled]),
  setPermissions: z.tuple([z.array(z.object({ role, action: systemAction, value: enabled })).min(1).max(100), z.string().max(100)]),
  setBoardPermission: z.tuple([id, id, role, boardAction, enabled]),
  markRead: z.tuple([id]),
  markAllRead: z.tuple([id]),
} satisfies Record<Exclude<keyof ReturnType<typeof createActions>, "addFileAttachment">, z.ZodTypeAny>;
