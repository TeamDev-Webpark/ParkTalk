import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { authenticate, AuthRequest } from "../middleware/auth.js";

const router = Router();

// GET /api/projects
router.get("/", authenticate, async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const role = req.user!.role;

    // super_admin or project_manager can view all projects, others view their member projects
    let whereClause: any = { archived: false };
    if (role !== "super_admin" && role !== "project_manager") {
      whereClause = {
        archived: false,
        members: {
          some: { user_id: userId },
        },
      };
    }

    const projects = await prisma.projects.findMany({
      where: whereClause,
      include: {
        boards: {
          orderBy: { created_at: "asc" },
        },
        members: {
          include: {
            user: {
              select: { id: true, name: true, email: true, role: true, department: true, avatar_url: true, active: true },
            },
          },
        },
      },
      orderBy: { created_at: "asc" },
    });

    // Format output to match frontend structure
    const formatted = projects.map((p) => ({
      id: p.id,
      key: p.key,
      name: p.name,
      description: p.description || "",
      ownerId: p.owner_id,
      startDate: p.start_date ? p.start_date.toISOString() : undefined,
      endDate: p.end_date ? p.end_date.toISOString() : undefined,
      archived: p.archived,
      createdAt: p.created_at.toISOString(),
      boards: p.boards.map((b) => ({ id: b.id, name: b.name, permissions: b.permissions })),
      members: p.members.map((m) => ({
        userId: m.user_id,
        projectRole: m.project_role,
        user: m.user,
      })),
    }));

    res.json(formatted);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/projects (Create new project)
router.post("/", authenticate, async (req: AuthRequest, res) => {
  try {
    const { key, name, description, startDate, endDate } = req.body;
    const ownerId = req.user!.id;

    if (!key || !name) {
      return res.status(400).json({ error: "Key and name are required" });
    }

    const cleanKey = key.trim().toUpperCase();
    const existing = await prisma.projects.findUnique({ where: { key: cleanKey } });
    if (existing) {
      return res.status(400).json({ error: `Project key "${cleanKey}" already exists` });
    }

    const project = await prisma.projects.create({
      data: {
        key: cleanKey,
        name,
        description: description || "",
        owner_id: ownerId,
        start_date: startDate ? new Date(startDate) : null,
        end_date: endDate ? new Date(endDate) : null,
        boards: {
          create: [{ name: "General" }],
        },
        members: {
          create: [{ user_id: ownerId, project_role: "manager" }],
        },
        counters: {
          create: { current_val: 0 },
        },
      },
      include: {
        boards: true,
        members: true,
      },
    });

    res.status(201).json(project);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/projects/:id/boards (Create sub-board)
router.post("/:id/boards", authenticate, async (req, res) => {
  try {
    const id = req.params.id as string;
    const { name } = req.body;
    if (!name) return res.status(400).json({ error: "Board name is required" });

    const board = await prisma.boards.create({
      data: {
        project_id: id,
        name,
      },
    });
    res.status(201).json(board);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
