import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { raw, Router, type Response } from "express";
import { createActions, runDeadlineCheckOn } from "../../../src/lib/parktalk/domain.js";
import { IMAGE_ATTACHMENT_EXTENSION, MAX_ATTACHMENT_BYTES } from "../../../src/lib/parktalk/constants.js";
import { assignableProjectRoles, can, PermissionError, visibleProjects } from "../../../src/lib/parktalk/permissions.js";
import type { Database } from "../../../src/lib/parktalk/types.js";
import { prisma } from "../lib/prisma.js";
import { loadDatabase, writeChanges } from "../lib/workspace-db.js";
import { authenticate, issueToken, type AuthRequest } from "../middleware/auth.js";
import { commands } from "./workspace.commands.js";

const router = Router();
const credentials = {
  hash: (password: string) => bcrypt.hashSync(password, 12),
  verify: (password: string, hash: string) => bcrypt.compareSync(password, hash),
};

function view(db: Database, userId: string) {
  const user = db.users.find((entry) => entry.id === userId && entry.active);
  if (!user) throw new PermissionError("กรุณาเข้าสู่ระบบ");
  const projects = visibleProjects(db, user);
  const projectIds = new Set(projects.map((project) => project.id));
  const admin = can(db, user, "manageUsers");
  const tasks = db.tasks.filter((task) => projectIds.has(task.projectId));
  const taskIds = new Set(tasks.map((task) => task.id));
  const canManageRoster = admin || can(db, user, "createProject") ||
    projects.some((project) => assignableProjectRoles(user, project).length > 0);
  const visibleUsers = new Set<string | null>([userId]);
  for (const project of projects) {
    visibleUsers.add(project.ownerId);
    project.members.forEach((member) => visibleUsers.add(member.userId));
  }
  for (const task of tasks) {
    visibleUsers.add(task.createdBy).add(task.assigneeId).add(task.reviewerId);
    task.collaboratorIds.forEach((id) => visibleUsers.add(id));
    task.comments.forEach((comment) => visibleUsers.add(comment.userId));
    task.attachments.forEach((attachment) => visibleUsers.add(attachment.addedBy));
    task.activity.forEach((entry) => visibleUsers.add(entry.userId));
  }
  return {
    userId,
    db: {
      ...db,
      projects,
      tasks,
      users: db.users.filter((entry) => canManageRoster || visibleUsers.has(entry.id)).map(({ password: _hash, favoriteProjectIds, ...entry }) => ({
        ...entry,
        email: canManageRoster || entry.id === userId ? entry.email : "",
        ...(entry.id === userId ? { favoriteProjectIds: favoriteProjectIds?.filter((id) => projectIds.has(id)) } : {}),
      })),
      notifications: db.notifications.filter((notice) => notice.userId === userId),
      emails: admin ? db.emails : db.emails.filter((message) => message.toUserId === userId),
      // "ดูประวัติการเปลี่ยนแปลง" covers the projects and tasks this user can see — never accounts or settings.
      auditLogs: admin ? db.auditLogs : can(db, user, "viewAuditLog")
        ? db.auditLogs.filter((log) => (log.entity === "project" && projectIds.has(log.entityId)) ||
          (log.entity === "task" && taskIds.has(log.entityId)))
        : [],
      counters: {},
      sentKeys: [],
    },
  };
}

async function transact<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>) {
  return prisma.$transaction(operation, { isolationLevel: "RepeatableRead", timeout: 20_000 });
}

async function mutate<T>(operation: (db: Database) => T, afterWrite?: (tx: Prisma.TransactionClient, result: T) => Promise<unknown>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(41522839)`;
        const before = await loadDatabase(tx);
        const db = structuredClone(before);
        const result = operation(db);
        await writeChanges(tx, before, db);
        await afterWrite?.(tx, result);
        return result;
      }, { isolationLevel: "Serializable", timeout: 20_000 });
    } catch (error) {
      if (attempt >= 2 || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034") throw error;
    }
  }
}

export async function checkDeadlines() {
  await mutate((db) => runDeadlineCheckOn(db));
}

router.use(authenticate);

const read = (select: (workspace: ReturnType<typeof view>, req: AuthRequest) => unknown) => async (req: AuthRequest, res: Response) => {
  try {
    const result = await transact(async (tx) => view(await loadDatabase(tx), req.user!.id));
    res.set("Cache-Control", "no-store").json(select(result, req));
  } catch (error) {
    if (error instanceof PermissionError) return res.status(401).json({ error: error.message });
    console.error("Workspace read failed", error);
    res.status(503).json({ error: "โหลดข้อมูลจากฐานข้อมูลไม่ได้ กรุณาลองอีกครั้ง" });
  }
};

router.get("/", read((workspace) => workspace));

const readFileBody = raw({ type: "application/octet-stream", limit: MAX_ATTACHMENT_BYTES, inflate: false });
router.post("/tasks/:taskId/files", (req, res, next) => {
  readFileBody(req, res, (error?: { status?: number }) => {
    if (!error) return next();
    res.status(error.status === 413 ? 413 : 400).json({
      error: error.status === 413 ? "ไฟล์ต้องมีขนาดไม่เกิน 10 MB" : "อ่านไฟล์ที่อัปโหลดไม่ได้",
    });
  });
}, async (req: AuthRequest, res) => {
  let name: string;
  try {
    name = decodeURIComponent(req.get("X-File-Name") ?? "").trim();
  } catch {
    return res.status(400).json({ error: "ชื่อไฟล์ไม่ถูกต้อง" });
  }
  if (!name || name.length > 255 || /[\x00-\x1f\x7f/\\]/.test(name) || !Buffer.isBuffer(req.body) || !req.body.length) {
    return res.status(400).json({ error: "ชื่อไฟล์ไม่ถูกต้องหรือไฟล์ว่าง" });
  }
  const bytes: Buffer = req.body;
  const asCover = req.query.cover === "1";
  if (asCover && !IMAGE_ATTACHMENT_EXTENSION.test(name)) {
    return res.status(400).json({ error: "ภาพปกต้องเป็นไฟล์รูปภาพ" });
  }
  try {
    const userId = req.user!.id;
    const response = await mutate((db) => {
      const actions = createActions(db, userId, credentials);
      const taskId = String(req.params.taskId);
      const result = actions.addFileAttachment(taskId, name);
      if (asCover) actions.setTaskCover(taskId, result.id);
      return { ...view(db, userId), result };
    }, (tx, { result }) => tx.$executeRaw`INSERT INTO task_attachment_files (attachment_id, contents) VALUES (${result.id}, ${bytes})`);
    res.status(201).set("Cache-Control", "no-store").json(response);
  } catch (error) {
    if (error instanceof PermissionError) return res.status(403).json({ error: error.message });
    console.error("File upload failed", error instanceof Error ? error.name : "Unknown error");
    res.status(503).json({ error: "อัปโหลดไฟล์ไม่ได้ กรุณาลองอีกครั้ง" });
  }
});

router.get("/files/:id", async (req: AuthRequest, res) => {
  try {
    const file = await transact(async (tx) => {
      const id = String(req.params.id);
      const { db } = view(await loadDatabase(tx), req.user!.id);
      const attachment = db.tasks.flatMap((task) => task.attachments).find((entry) => entry.id === id);
      if (!attachment) return null;
      const [row] = await tx.$queryRaw<{ contents: Uint8Array }[]>`SELECT contents FROM task_attachment_files WHERE attachment_id = ${id}`;
      return row ? { name: attachment.name, contents: Buffer.from(row.contents) } : null;
    });
    if (!file) return res.status(404).json({ error: "ไม่พบไฟล์แนบ" });
    res.attachment(file.name).type("application/octet-stream").set({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    }).send(file.contents);
  } catch (error) {
    if (error instanceof PermissionError) return res.status(401).json({ error: error.message });
    console.error("File download failed", error instanceof Error ? error.name : "Unknown error");
    res.status(503).json({ error: "ดาวน์โหลดไฟล์ไม่ได้ กรุณาลองอีกครั้ง" });
  }
});

router.post("/actions/:name", async (req: AuthRequest, res) => {
  const name = req.params.name as keyof typeof commands;
  if (!Object.hasOwn(commands, name)) return res.status(404).json({ error: "ไม่พบคำสั่ง" });
  return runAction(name, req.body, req, res);
});

async function runAction(name: keyof typeof commands, args: unknown, req: AuthRequest, res: Response, select: (workspace: ReturnType<typeof view> & { result: unknown }) => unknown = (workspace) => workspace, status = 200) {
  const input = commands[name].safeParse(args);
  if (!input.success) return res.status(400).json({ error: "ข้อมูลที่ส่งมาไม่ถูกต้อง", fields: input.error.flatten().fieldErrors });
  const userId = req.user!.id;
  try {
    const response = await mutate((db) => {
      if (!db.users.some((user) => user.id === userId && user.active)) throw new PermissionError("กรุณาเข้าสู่ระบบ");
      const actions = createActions(db, userId, credentials);
      const execute = actions[name] as (...args: unknown[]) => unknown;
      const result = execute(...input.data);
      return { ...view(db, userId), result };
    });
    const body = select(response);
    // A password change revokes every earlier token; hand this device a fresh one so it stays signed in.
    if (name === "changePassword" && body && typeof body === "object") {
      const user = await prisma.users.findUniqueOrThrow({ where: { id: userId }, select: { id: true, email: true, role: true, name: true, password_hash: true } });
      Object.assign(body, { token: issueToken(user) });
    }
    res.status(status).set("Cache-Control", "no-store").json(body);
  } catch (error) {
    if (error instanceof PermissionError) return res.status(403).json({ error: error.message });
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (["P2002", "P2003", "P2025", "P2034"].includes(error.code)) {
        return res.status(409).json({ error: "ข้อมูลเปลี่ยนแปลงหรือมีรายการอ้างอิงที่ใช้ไม่ได้ กรุณาโหลดหน้าใหม่" });
      }
    } else if (error instanceof Error && /[\u0E00-\u0E7F]/.test(error.message) && !error.message.includes("\n")) {
      return res.status(400).json({ error: error.message });
    }
    console.error("Workspace action failed", name, error instanceof Error ? error.name : "Unknown error");
    res.status(503).json({ error: "บันทึกข้อมูลไม่ได้ กรุณาลองอีกครั้ง" });
  }
}

export const workspaceResources = Router();
workspaceResources.get("/projects", authenticate, read(({ db }) => db.projects));
workspaceResources.get("/tasks", authenticate, read(({ db, userId }, req) => {
  const { projectId, boardId, status, priority, assigneeId } = req.query;
  return db.tasks.filter((task) =>
    (!projectId || task.projectId === projectId) &&
    (!boardId || boardId === "all" || task.boardId === boardId) &&
    (!status || task.status === status) &&
    (!priority || priority === "all" || task.priority === priority) &&
    (!assigneeId || task.assigneeId === (assigneeId === "mine" ? userId : assigneeId === "unassigned" ? null : assigneeId)),
  ).sort((left, right) => left.order - right.order);
}));
workspaceResources.get("/users", authenticate, read(({ db }) =>
  db.users.map(({ avatarUrl, createdAt, favoriteProjectIds: _favorites, ...user }) => ({
    ...user, avatar_url: avatarUrl ?? null, created_at: createdAt,
  })),
));
workspaceResources.get("/notifications", authenticate, read(({ db }) => db.notifications));
workspaceResources.get("/settings", authenticate, read(({ db }) => db.settings));
workspaceResources.get("/audit-logs", authenticate, read(({ db }) => db.auditLogs.slice(0, 100)));

workspaceResources.post("/projects", authenticate, (req: AuthRequest, res) =>
  runAction("createProject", [{ description: "", ...req.body, ownerId: req.body?.ownerId ?? req.user!.id }], req, res, ({ result }) => result, 201),
);
workspaceResources.post("/projects/:id/boards", authenticate, (req: AuthRequest, res) =>
  runAction("createBoard", [req.params.id, req.body?.name], req, res,
    ({ db }) => db.projects.find((project) => project.id === req.params.id)?.boards.at(-1), 201),
);
workspaceResources.post("/tasks", authenticate, (req: AuthRequest, res) =>
  runAction("createTask", [{ description: "", priority: "medium", ...req.body }], req, res, ({ result }) => result, 201),
);
workspaceResources.patch("/tasks/:id/move", authenticate, (req, res) =>
  runAction("moveTask", [req.params.id, req.body?.status, req.body?.reason ?? "", req.body?.beforeId ?? null], req, res,
    ({ db }) => db.tasks.find((task) => task.id === req.params.id)),
);
workspaceResources.post("/tasks/:id/claim", authenticate, (req, res) =>
  runAction("claimTask", [req.params.id], req, res, ({ db }) => db.tasks.find((task) => task.id === req.params.id)),
);
workspaceResources.post("/tasks/:id/comments", authenticate, (req, res) =>
  runAction("addComment", [req.params.id, req.body?.body], req, res,
    ({ db }) => db.tasks.find((task) => task.id === req.params.id)?.comments.at(-1), 201),
);
workspaceResources.post("/tasks/:id/checklists", authenticate, (req, res) =>
  runAction("addChecklistItem", [req.params.id, req.body?.text], req, res,
    ({ db }) => db.tasks.find((task) => task.id === req.params.id)?.checklist.at(-1), 201),
);
workspaceResources.patch("/tasks/:id", authenticate, (req, res) =>
  runAction("updateTask", [req.params.id, req.body], req, res, ({ db }) => db.tasks.find((task) => task.id === req.params.id)),
);
workspaceResources.post("/users", authenticate, (req, res) =>
  runAction("createUser", [{ role: "developer", department: "Development", ...req.body }], req, res,
    ({ db }) => db.users.find((user) => user.email === req.body?.email?.trim().toLowerCase()), 201),
);
workspaceResources.patch("/users/:id", authenticate, (req, res) =>
  runAction("updateUser", [req.params.id, req.body], req, res, ({ db }) => db.users.find((user) => user.id === req.params.id)),
);
workspaceResources.patch("/settings", authenticate, (req, res) =>
  runAction("updateSettings", [req.body], req, res, ({ db }) => db.settings),
);
workspaceResources.patch("/notifications/read-all", authenticate, (req: AuthRequest, res) =>
  runAction("markAllRead", [req.user!.id], req, res, () => ({ success: true })),
);
workspaceResources.patch("/notifications/:id/read", authenticate, (req, res) =>
  runAction("markRead", [req.params.id], req, res, ({ db }) => db.notifications.find((notice) => notice.id === req.params.id) ?? null),
);

export default router;
