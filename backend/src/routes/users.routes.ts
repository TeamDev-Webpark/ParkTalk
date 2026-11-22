import { Router } from "express";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma.js";
import { authenticate } from "../middleware/auth.js";

const router = Router();

// GET /api/users
router.get("/", authenticate, async (_req, res) => {
  try {
    const users = await prisma.users.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: true,
        avatar_url: true,
        active: true,
        created_at: true,
      },
      orderBy: { created_at: "asc" },
    });
    res.json(users);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/users (Create new user)
router.post("/", authenticate, async (req, res) => {
  try {
    const { name, email, role, department, password } = req.body;
    if (!name || !email || typeof password !== "string" || password.length < 8) {
      return res.status(400).json({ error: "Name, email and a password with at least eight characters are required" });
    }

    const existing = await prisma.users.findUnique({ where: { email } });
    if (existing) {
      return res.status(400).json({ error: "Email is already registered" });
    }

    const salt = await bcrypt.genSalt(10);
    const password_hash = await bcrypt.hash(password, salt);

    const newUser = await prisma.users.create({
      data: {
        name,
        email: email.trim().toLowerCase(),
        password_hash,
        role: role || "developer",
        department: department || "Development",
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: true,
        avatar_url: true,
        active: true,
        created_at: true,
      },
    });

    res.status(201).json(newUser);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PATCH /api/users/:id
router.patch("/:id", authenticate, async (req, res) => {
  try {
    const id = req.params.id as string;
    const { name, role, department, active, password } = req.body;

    const data: any = {};
    if (name !== undefined) data.name = name;
    if (role !== undefined) data.role = role;
    if (department !== undefined) data.department = department;
    if (active !== undefined) data.active = active;
    if (password) {
      const salt = await bcrypt.genSalt(10);
      data.password_hash = await bcrypt.hash(password, salt);
    }

    const updated = await prisma.users.update({
      where: { id },
      data,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: true,
        avatar_url: true,
        active: true,
        created_at: true,
      },
    });

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
