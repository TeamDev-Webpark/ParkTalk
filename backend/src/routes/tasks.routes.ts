import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { authenticate, AuthRequest } from "../middleware/auth.js";

const router = Router();

// GET /api/tasks (list with optional filters)
router.get("/", authenticate, async (req: AuthRequest, res) => {
  try {
    const { projectId, boardId, assigneeId, status, priority } = req.query;

    const where: any = {};
    if (projectId) where.project_id = String(projectId);
    if (boardId && boardId !== "all") where.board_id = String(boardId);
    if (assigneeId) {
      if (assigneeId === "unassigned") where.assignee_id = null;
      else if (assigneeId === "mine") where.assignee_id = req.user!.id;
      else where.assignee_id = String(assigneeId);
    }
    if (status) where.status = status;
    if (priority && priority !== "all") where.priority = priority;

    const tasks = await prisma.tasks.findMany({
      where,
      include: {
        collaborators: true,
        checklists: { orderBy: { item_order: "asc" } },
        attachments: { orderBy: { added_at: "asc" } },
        comments: { orderBy: { created_at: "asc" } },
        activities: { orderBy: { created_at: "desc" } },
      },
      orderBy: { list_order: "asc" },
    });

    // Format to match frontend Task interface
    const formatted = tasks.map((t) => ({
      id: t.id,
      projectId: t.project_id,
      boardId: t.board_id,
      title: t.title,
      description: t.description || "",
      priority: t.priority,
      status: t.status,
      assigneeId: t.assignee_id,
      collaboratorIds: t.collaborators.map((c) => c.user_id),
      reviewerId: t.reviewer_id,
      openForClaim: t.open_for_claim,
      startDate: t.start_date ? t.start_date.toISOString() : null,
      dueDate: t.due_date.toISOString(),
      recurrence: t.recurrence,
      labels: t.labels,
      order: t.list_order,
      approvedAt: t.approved_at ? t.approved_at.toISOString() : null,
      inRevision: t.in_revision,
      revisionCount: t.revision_count,
      createdBy: t.created_by,
      createdAt: t.created_at.toISOString(),
      updatedAt: t.updated_at.toISOString(),
      completedAt: t.completed_at ? t.completed_at.toISOString() : null,
      checklist: t.checklists.map((c) => ({ id: c.id, text: c.text, done: c.done })),
      attachments: t.attachments.map((a) => ({ id: a.id, name: a.name, url: a.url, addedBy: a.added_by, addedAt: a.added_at.toISOString() })),
      comments: t.comments.map((c) => ({ id: c.id, userId: c.user_id, body: c.body, createdAt: c.created_at.toISOString() })),
      activity: t.activities.map((ac) => ({ id: ac.id, userId: ac.user_id, text: ac.text, createdAt: ac.created_at.toISOString() })),
    }));

    res.json(formatted);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/tasks (Create new task with auto sequence ID)
router.post("/", authenticate, async (req: AuthRequest, res) => {
  try {
    const {
      projectId,
      boardId,
      title,
      description,
      priority,
      status,
      assigneeId,
      reviewerId,
      openForClaim,
      startDate,
      dueDate,
      recurrence,
      labels,
    } = req.body;

    const userId = req.user!.id;

    if (!projectId || !title) {
      return res.status(400).json({ error: "projectId and title are required" });
    }

    // Allocate next task ID using project_task_counters
    const project = await prisma.projects.findUnique({
      where: { id: projectId },
      include: { boards: true },
    });
    if (!project) return res.status(404).json({ error: "Project not found" });

    const counter = await prisma.project_task_counters.upsert({
      where: { project_id: projectId },
      update: { current_val: { increment: 1 } },
      create: { project_id: projectId, current_val: 1 },
    });

    const taskId = `${project.key}-${counter.current_val}`;
    const targetBoardId = boardId || project.boards[0]?.id;

    const task = await prisma.tasks.create({
      data: {
        id: taskId,
        project_id: projectId,
        board_id: targetBoardId,
        title,
        description: description || "",
        priority: priority || "medium",
        status: status || "todo",
        assignee_id: assigneeId || null,
        reviewer_id: reviewerId || null,
        open_for_claim: !!openForClaim,
        start_date: startDate ? new Date(startDate) : null,
        due_date: dueDate ? new Date(dueDate) : new Date(Date.now() + 3 * 24 * 3600_000),
        recurrence: recurrence || "none",
        labels: labels || [],
        created_by: userId,
        activities: {
          create: [{ user_id: userId, text: "สร้างการ์ด" }],
        },
      },
      include: {
        collaborators: true,
        checklists: true,
        attachments: true,
        comments: true,
        activities: true,
      },
    });

    res.status(201).json(task);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PATCH /api/tasks/:id/move (Kanban Move / Drag-and-drop)
router.patch("/:id/move", authenticate, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const { status, beforeId, reason } = req.body;
    const userId = req.user!.id;

    const currentTask = await prisma.tasks.findUnique({ where: { id } });
    if (!currentTask) return res.status(404).json({ error: "Task not found" });

    const updateData: any = {};
    if (status) {
      updateData.status = status;
      if (status === "done") {
        updateData.completed_at = new Date();
      } else if (currentTask.status === "done") {
        updateData.completed_at = null;
      }

      // Check revision transition (e.g. from review back to todo/in_progress)
      if (currentTask.status === "review" && (status === "todo" || status === "in_progress")) {
        updateData.in_revision = true;
        updateData.revision_count = { increment: 1 };
      } else if (status === "review") {
        updateData.in_revision = false;
      }
    }

    const activityText = reason
      ? `ย้ายไป ${status} (${reason})`
      : status !== currentTask.status
      ? `ย้ายไป ${status}`
      : "สลับลำดับการ์ด";

    const updated = await prisma.tasks.update({
      where: { id },
      data: {
        ...updateData,
        activities: {
          create: [{ user_id: userId, text: activityText }],
        },
      },
      include: {
        collaborators: true,
        checklists: true,
        attachments: true,
        comments: true,
        activities: { orderBy: { created_at: "desc" } },
      },
    });

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/tasks/:id/claim (Self claim task)
router.post("/:id/claim", authenticate, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const userId = req.user!.id;

    const updated = await prisma.tasks.update({
      where: { id },
      data: {
        assignee_id: userId,
        open_for_claim: false,
        activities: {
          create: [{ user_id: userId, text: "กดรับงานนี้ด้วยตนเอง" }],
        },
      },
    });

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/tasks/:id/comments (Add comment)
router.post("/:id/comments", authenticate, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const { body } = req.body;
    const userId = req.user!.id;

    if (!body || !body.trim()) return res.status(400).json({ error: "Comment body is required" });

    const comment = await prisma.task_comments.create({
      data: {
        task_id: id,
        user_id: userId,
        body: body.trim(),
      },
    });

    await prisma.task_activities.create({
      data: {
        task_id: id,
        user_id: userId,
        text: "เพิ่มความคิดเห็น",
      },
    });

    res.status(201).json(comment);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/tasks/:id/checklists
router.post("/:id/checklists", authenticate, async (req, res) => {
  try {
    const id = req.params.id as string;
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "Text is required" });

    const item = await prisma.task_checklists.create({
      data: {
        task_id: id,
        text: text.trim(),
        done: false,
      },
    });
    res.status(201).json(item);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PATCH /api/checklists/:checklistId
router.patch("/checklists/:checklistId", authenticate, async (req, res) => {
  try {
    const checklistId = req.params.checklistId as string;
    const { done, text } = req.body;

    const data: any = {};
    if (done !== undefined) data.done = done;
    if (text !== undefined) data.text = text;

    const item = await prisma.task_checklists.update({
      where: { id: checklistId },
      data,
    });
    res.json(item);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PATCH /api/tasks/:id (General update)
router.patch("/:id", authenticate, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const {
      title,
      description,
      priority,
      status,
      assigneeId,
      reviewerId,
      dueDate,
      startDate,
      openForClaim,
      labels,
    } = req.body;

    const data: any = {};
    if (title !== undefined) data.title = title;
    if (description !== undefined) data.description = description;
    if (priority !== undefined) data.priority = priority;
    if (status !== undefined) data.status = status;
    if (assigneeId !== undefined) data.assignee_id = assigneeId;
    if (reviewerId !== undefined) data.reviewer_id = reviewerId;
    if (dueDate !== undefined) data.due_date = new Date(dueDate);
    if (startDate !== undefined) data.start_date = startDate ? new Date(startDate) : null;
    if (openForClaim !== undefined) data.open_for_claim = openForClaim;
    if (labels !== undefined) data.labels = labels;

    const updated = await prisma.tasks.update({
      where: { id },
      data,
      include: {
        collaborators: true,
        checklists: true,
        attachments: true,
        comments: true,
        activities: true,
      },
    });

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
