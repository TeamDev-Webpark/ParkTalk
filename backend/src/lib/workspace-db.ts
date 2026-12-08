import type { Prisma } from "@prisma/client";
import { ACTIONS, DEFAULT_PERMISSIONS } from "../../../src/lib/parktalk/constants.js";
import type { Database, Role } from "../../../src/lib/parktalk/types.js";

type Row = Record<string, unknown>;
type Delegate = {
  findMany(): Promise<Row[]>;
  create(input: { data: Row }): Promise<unknown>;
  updateMany(input: { where: Row; data: Row }): Promise<unknown>;
  deleteMany(input: { where: Row }): Promise<unknown>;
};

const fields = (names: string) => names.split(" ").map((field) => field.split(":"));
const tables = {
  users: fields("id name email password:password_hash role department avatarUrl:avatar_url active createdAt:created_at"),
  projects: fields("id key name description ownerId:owner_id startDate:start_date endDate:end_date archived private:is_private createdAt:created_at"),
  boards: fields("id projectId:project_id name permissions"),
  project_members: fields("projectId:project_id userId:user_id projectRole:project_role"),
  project_task_counters: fields("projectId:project_id value:current_val"),
  tasks: fields("id projectId:project_id boardId:board_id title description priority status assigneeId:assignee_id reviewerId:reviewer_id openForClaim:open_for_claim startDate:start_date dueDate:due_date recurrence labels order:list_order approvedAt:approved_at inRevision:in_revision revisionCount:revision_count createdBy:created_by createdAt:created_at updatedAt:updated_at completedAt:completed_at"),
  task_collaborators: fields("taskId:task_id userId:user_id"),
  task_checklists: fields("id taskId:task_id text done order:item_order"),
  task_attachments: fields("id taskId:task_id name url addedBy:added_by addedAt:added_at"),
  task_comments: fields("id taskId:task_id userId:user_id body createdAt:created_at"),
  task_activities: fields("id taskId:task_id userId:user_id text createdAt:created_at"),
  notifications: fields("id userId:user_id type title body taskId:task_id read:is_read createdAt:created_at"),
  email_messages: fields("id to:to_email toUserId:to_user_id subject body status sentAt:sent_at createdAt:created_at"),
  audit_logs: fields("id userId:user_id action entity entityId:entity_id detail createdAt:created_at"),
  system_settings: fields("id companyName:company_name emailDomain:email_domain reminderHours:reminder_hours overdueRepeatHours:overdue_repeat_hours escalateAfterHours:escalate_after_hours emailEnabled:email_enabled workingHoursOnly:working_hours_only workStart:work_start workEnd:work_end permissions"),
  sent_dedup_keys: fields("key:dedup_key"),
};

type Table = keyof typeof tables;
type TableRows = Record<Table, Row[]>;
const tableNames = Object.keys(tables) as Table[];
const keys: Partial<Record<Table, string[]>> = {
  project_members: ["project_id", "user_id"],
  project_task_counters: ["project_id"],
  task_collaborators: ["task_id", "user_id"],
  sent_dedup_keys: ["dedup_key"],
};

function delegate(tx: Prisma.TransactionClient, table: Table): Delegate {
  return tx[table] as unknown as Delegate;
}

function decode(table: Table, row: Row) {
  return Object.fromEntries(tables[table].map(([field, column = field]) => {
    const value = row[column];
    return [field, value instanceof Date ? value.toISOString() : value];
  }));
}

function encode(table: Table, row: object): Row {
  const data = row as Row;
  return Object.fromEntries(tables[table].map(([field, column = field]) => {
    const value = data[field] ?? null;
    return [column, column === "start_date" || column === "end_date"
      ? typeof value === "string" ? new Date(value).toISOString() : value
      : value];
  }));
}

function descending(rows: Row[]) {
  return rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export async function loadDatabase(tx: Prisma.TransactionClient): Promise<Database> {
  const pairs = await Promise.all(tableNames.map(async (table) =>
    [table, (await delegate(tx, table).findMany()).map((row) => decode(table, row))] as const,
  ));
  const rows = Object.fromEntries(pairs) as TableRows;
  const covers = await tx.$queryRaw<{ task_id: string; attachment_id: string }[]>`SELECT task_id, attachment_id FROM task_covers`;
  const coversByTask = new Map(covers.map(({ task_id, attachment_id }) => [task_id, attachment_id]));
  const lists = await tx.$queryRaw<{ id: string; board_id: string; name: string }[]>`SELECT id, board_id, name FROM board_lists ORDER BY created_at, id`;
  const taskLists = await tx.$queryRaw<{ task_id: string; list_id: string }[]>`SELECT task_id, list_id FROM task_board_lists`;
  const listByTask = new Map(taskLists.map(({ task_id, list_id }) => [task_id, list_id]));
  const listColors = await tx.$queryRaw<{ project_id: string; colors: Record<string, string> }[]>`SELECT project_id, colors FROM project_list_colors`;
  const colorsByProject = new Map(listColors.map(({ project_id, colors }) => [project_id, colors]));
  const favorites = await tx.$queryRaw<{ user_id: string; project_id: string }[]>`SELECT user_id, project_id FROM user_project_favorites`;
  const favoriteIds = new Map<string, string[]>();
  for (const favorite of favorites) {
    const ids = favoriteIds.get(favorite.user_id) ?? [];
    ids.push(favorite.project_id);
    favoriteIds.set(favorite.user_id, ids);
  }
  const forTask = (table: Table) => {
    const grouped = new Map<unknown, Row[]>();
    for (const { taskId, ...row } of rows[table]) {
      const group = grouped.get(taskId) ?? [];
      group.push(row);
      grouped.set(taskId, group);
    }
    return (id: unknown) => grouped.get(id) ?? [];
  };
  const collaborators = forTask("task_collaborators");
  const checklist = forTask("task_checklists");
  const attachments = forTask("task_attachments");
  const comments = forTask("task_comments");
  const activities = forTask("task_activities");

  const { id: _id, ...settings } = rows.system_settings[0] ?? {};
  if (!settings.companyName) throw new Error("System settings row missing. Apply database/schema.sql.");
  const permissions = settings.permissions as Database["settings"]["permissions"] | null;
  // Only known actions are kept, so keys retired from the matrix (createBoard, inviteMember) stop travelling with it.
  settings.permissions = Object.fromEntries(
    (Object.keys(DEFAULT_PERMISSIONS) as Role[]).map((role) =>
      [role, Object.fromEntries(ACTIONS.map((action) => [action, permissions?.[role]?.[action] ?? DEFAULT_PERMISSIONS[role][action]]))],
    ),
  );

  return {
    version: 3,
    users: rows.users.map(({ avatarUrl, ...user }) => ({ ...user, avatarUrl: avatarUrl ?? undefined, favoriteProjectIds: favoriteIds.get(String(user.id)) ?? [] })),
    projects: rows.projects.map((project) => ({
      ...project,
      description: project.description ?? "",
      startDate: project.startDate ?? undefined,
      endDate: project.endDate ?? undefined,
      private: project.private ?? false,
      listColors: colorsByProject.get(String(project.id)),
      boards: rows.boards.filter((board) => board.projectId === project.id)
        .map(({ projectId: _project, permissions: boardPermissions, ...board }) => ({
          ...board,
          lists: lists.filter((list) => list.board_id === board.id).map(({ id, name }) => ({ id, name })),
          permissions: boardPermissions ?? {},
        })),
      members: rows.project_members.filter((member) => member.projectId === project.id)
        .map(({ projectId: _project, ...member }) => member),
    })),
    tasks: rows.tasks.map((task) => ({
      ...task,
      coverAttachmentId: coversByTask.get(String(task.id)),
      listId: listByTask.get(String(task.id)),
      description: task.description ?? "",
      collaboratorIds: collaborators(task.id).map((row) => row.userId),
      checklist: checklist(task.id).sort((a, b) => Number(a.order) - Number(b.order)).map(({ order: _order, ...item }) => item),
      attachments: descending(attachments(task.id)).reverse(),
      comments: descending(comments(task.id)).reverse(),
      activity: descending(activities(task.id)),
    })),
    notifications: descending(rows.notifications),
    emails: descending(rows.email_messages),
    auditLogs: descending(rows.audit_logs),
    settings,
    counters: Object.fromEntries(rows.project_task_counters.map((row) => [row.projectId, row.value])),
    sentKeys: rows.sent_dedup_keys.map((row) => row.key),
  } as unknown as Database;
}

function flatten(db: Database): TableRows {
  const { projects, tasks } = db;
  const data: Record<Table, object[]> = {
    users: db.users,
    projects: projects.map((project) => ({ ...project, private: project.private ?? false })),
    boards: projects.flatMap((project) => project.boards.map((board) => ({ ...board, permissions: board.permissions ?? {}, projectId: project.id }))),
    project_members: projects.flatMap((project) => project.members.map((member) => ({ ...member, projectId: project.id }))),
    project_task_counters: Object.entries(db.counters).map(([projectId, value]) => ({ projectId, value })),
    tasks,
    task_collaborators: tasks.flatMap((task) => task.collaboratorIds.map((userId) => ({ taskId: task.id, userId }))),
    task_checklists: tasks.flatMap((task) => task.checklist.map((item, order) => ({ ...item, order, taskId: task.id }))),
    task_attachments: tasks.flatMap((task) => task.attachments.map((item) => ({ ...item, taskId: task.id }))),
    task_comments: tasks.flatMap((task) => task.comments.map((item) => ({ ...item, taskId: task.id }))),
    task_activities: tasks.flatMap((task) => task.activity.map((item) => ({ ...item, taskId: task.id }))),
    notifications: db.notifications,
    email_messages: db.emails,
    audit_logs: db.auditLogs,
    system_settings: [{ ...db.settings, id: 1 }],
    sent_dedup_keys: db.sentKeys.map((key) => ({ key })),
  };
  return Object.fromEntries(tableNames.map((table) =>
    [table, data[table].map((row) => encode(table, row))],
  )) as TableRows;
}

function rowKey(table: Table, row: Row) {
  return Object.fromEntries((keys[table] ?? ["id"]).map((key) => [key, row[key]]));
}

export async function writeChanges(tx: Prisma.TransactionClient, before: Database, after: Database) {
  const previous = flatten(before);
  const next = flatten(after);
  const deletions = new Map<Table, Row[]>();
  for (const table of tableNames) {
    const existing = new Map(previous[table].map((row) => [JSON.stringify(rowKey(table, row)), row]));
    const model = delegate(tx, table);
    for (const row of next[table]) {
      const where = rowKey(table, row);
      const key = JSON.stringify(where);
      const old = existing.get(key);
      existing.delete(key);
      if (!old) {
        await model.create({ data: row });
      } else {
        const changed = Object.fromEntries(Object.entries(row).filter(([column, value]) =>
          !(column in where) && JSON.stringify(value) !== JSON.stringify(old[column]),
        ));
        if (Object.keys(changed).length) await model.updateMany({ where, data: changed });
      }
    }
    deletions.set(table, [...existing.values()].map((row) => rowKey(table, row)));
  }
  const oldLists = new Set(before.projects.flatMap((project) => project.boards.flatMap((board) => (board.lists ?? []).map((list) => list.id))));
  const previousColors = new Map(before.projects.map(({ id, listColors }) => [id, listColors ?? {}]));
  for (const project of after.projects) {
    const colors = project.listColors ?? {};
    if (JSON.stringify(previousColors.get(project.id) ?? {}) !== JSON.stringify(colors)) {
      if (Object.keys(colors).length) {
        await tx.$executeRaw`INSERT INTO project_list_colors (project_id, colors) VALUES (${project.id}, CAST(${JSON.stringify(colors)} AS jsonb)) ON CONFLICT (project_id) DO UPDATE SET colors = EXCLUDED.colors`;
      } else {
        await tx.$executeRaw`DELETE FROM project_list_colors WHERE project_id = ${project.id}`;
      }
    }
    for (const board of project.boards) {
      for (const list of board.lists ?? []) {
        if (!oldLists.has(list.id)) {
          await tx.$executeRaw`INSERT INTO board_lists (id, board_id, name) VALUES (${list.id}, ${board.id}, ${list.name})`;
        }
      }
    }
  }
  const oldTaskLists = new Map(before.tasks.map((task) => [task.id, task.listId]));
  for (const { id, listId } of after.tasks) {
    if (oldTaskLists.get(id) === listId) continue;
    if (listId) {
      await tx.$executeRaw`INSERT INTO task_board_lists (task_id, list_id) VALUES (${id}, ${listId}) ON CONFLICT (task_id) DO UPDATE SET list_id = EXCLUDED.list_id`;
    } else {
      await tx.$executeRaw`DELETE FROM task_board_lists WHERE task_id = ${id}`;
    }
  }
  // Renamed and removed custom lists (cards have already left a removed list above).
  const keptLists = new Map(after.projects.flatMap((project) => project.boards.flatMap((board) => (board.lists ?? []).map((list) => [list.id, list.name] as const))));
  for (const list of before.projects.flatMap((project) => project.boards.flatMap((board) => board.lists ?? []))) {
    const name = keptLists.get(list.id);
    if (name === undefined) await tx.$executeRaw`DELETE FROM board_lists WHERE id = ${list.id}`;
    else if (name !== list.name) await tx.$executeRaw`UPDATE board_lists SET name = ${name} WHERE id = ${list.id}`;
  }
  const oldUsers = new Map(before.users.map((user) => [user.id, user]));
  const oldCovers = new Map(before.tasks.map((task) => [task.id, task.coverAttachmentId]));
  for (const { id, coverAttachmentId } of after.tasks) {
    if (oldCovers.get(id) === coverAttachmentId) continue;
    if (coverAttachmentId) {
      await tx.$executeRaw`INSERT INTO task_covers (task_id, attachment_id) VALUES (${id}, ${coverAttachmentId}) ON CONFLICT (task_id) DO UPDATE SET attachment_id = EXCLUDED.attachment_id`;
    } else {
      await tx.$executeRaw`DELETE FROM task_covers WHERE task_id = ${id}`;
    }
  }
  for (const user of after.users) {
    const oldIds = new Set(oldUsers.get(user.id)?.favoriteProjectIds ?? []);
    const newIds = new Set(user.favoriteProjectIds ?? []);
    for (const projectId of newIds) {
      if (!oldIds.has(projectId)) {
        await tx.$executeRaw`INSERT INTO user_project_favorites (user_id, project_id) VALUES (${user.id}, ${projectId}) ON CONFLICT DO NOTHING`;
      }
    }
    for (const projectId of oldIds) {
      if (!newIds.has(projectId)) {
        await tx.$executeRaw`DELETE FROM user_project_favorites WHERE user_id = ${user.id} AND project_id = ${projectId}`;
      }
    }
  }
  for (const table of [...tableNames].reverse()) {
    const removed = deletions.get(table)!;
    if (removed.length) await delegate(tx, table).deleteMany({ where: { OR: removed } });
  }
}
